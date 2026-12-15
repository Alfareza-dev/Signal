import { Prisma } from '@prisma/client';
import { KeywordChannelSyncReport } from '@signal/shared';
import { connectPrismaSafely, prisma } from './prisma';
import { createRedisConnectionSafely } from './queues/connection';
import { createClusterQueue, createClusterWorker } from './queues/cluster.queue';
import { closeEventsPublisher } from './queues/events-publisher';
import { createScrapeQueue, createScrapeWorker } from './queues/scrape.queue';
import { createSocialAuthWorker } from './queues/social-auth.queue';
import { startKeywordScheduler } from './scheduler';

async function resetStaleRunningKeywordsOnStartup() {
  try {
    const stuckKeywords = await prisma.keyword.findMany({
      where: { syncStatus: { in: ['running', 'queued'] } },
      select: { id: true, lastSyncReport: true },
    });
    await prisma.scrapeLog
      .updateMany({
        where: { status: 'running' },
        data: {
          status: 'cancelled',
          message: 'Dihentikan otomatis karena layanan dimulai ulang',
          errorMessage: 'Layanan dimulai ulang',
          finishedAt: new Date(),
        },
      })
      .catch(() => undefined);

    if (stuckKeywords.length === 0) return;

    const syncedAt = new Date().toISOString();
    for (const kw of stuckKeywords) {
      const existingReports = Array.isArray(kw.lastSyncReport)
        ? (kw.lastSyncReport as unknown as KeywordChannelSyncReport[])
        : [];
      const recoveryEntry: KeywordChannelSyncReport = {
        source: 'system',
        channel: 'system',
        status: 'cancelled',
        collectedCount: 0,
        addedCount: 0,
        message: 'Dihentikan otomatis karena layanan dimulai ulang',
        syncedAt,
      };
      await prisma.keyword.updateMany({
        where: { id: kw.id, syncStatus: { in: ['running', 'queued'] } },
        data: {
          syncStatus: 'idle',
          syncStartedAt: null,
          lastSyncReport: [
            ...existingReports,
            recoveryEntry,
          ] as unknown as Prisma.InputJsonValue,
        },
      });
    }
    console.log(
      `[worker] Reset ${stuckKeywords.length} keyword berstatus running saat startup.`
    );
  } catch (err) {
    console.warn(
      '[worker] Gagal mereset keyword running saat startup:',
      err instanceof Error ? err.message : ''
    );
  }
}

async function bootstrap() {
  console.log('[worker] Starting @signal/worker...');

  const dbOk = await connectPrismaSafely();
  if (dbOk) {
    await resetStaleRunningKeywordsOnStartup();
  }
  const redis = await createRedisConnectionSafely();

  if (!dbOk || !redis) {
    console.warn(
      '[worker] Berjalan dalam mode offline-ready (DB atau Redis belum aktif).'
    );
  }

  let stopScheduler: (() => void) | null = null;
  const activeWorkers: { close: (force?: boolean) => Promise<void> }[] = [];

  if (redis) {
    const clusterQueue = createClusterQueue(redis);
    const scrapeQueue = createScrapeQueue(redis);
    activeWorkers.push(
      createClusterWorker(redis),
      createScrapeWorker(redis, clusterQueue),
      createSocialAuthWorker(redis)
    );
    stopScheduler = startKeywordScheduler(scrapeQueue);
  }

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('[worker] Shutting down gracefully...');
    if (stopScheduler) stopScheduler();
    await Promise.allSettled(activeWorkers.map((w) => w.close(true)));
    await closeEventsPublisher();
    if (redis) {
      try {
        await redis.quit();
      } catch {
        // ignore
      }
    }
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[worker] Fatal startup error:', err);
  process.exit(1);
});
