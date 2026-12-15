import { SourcePlatform } from '@signal/shared';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { prisma } from '../prisma';
import { executeKeywordScrape } from '../scrapers';
import { createPlaywrightSessionPool } from '../scrapers/playwright-fallback';

export const SCRAPE_QUEUE_NAME = 'scrape-queue';
export const SCRAPE_WORKER_CONCURRENCY = Math.min(
  2,
  Math.max(
    1,
    Number.parseInt(process.env.SCRAPE_WORKER_CONCURRENCY || '1', 10) || 1
  )
);

export type ScrapeJobData =
  | {
      type: 'sync-keyword';
      keywordId: string;
      clearRaw?: boolean;
      onlySources?: SourcePlatform[];
      batchId?: string;
    }
  | { type: 'sync-version'; versionId: string };

export function createScrapeQueue(connection: IORedis) {
  return new Queue<ScrapeJobData>(SCRAPE_QUEUE_NAME, { connection });
}

export function createScrapeWorker(
  connection: IORedis,
  clusterQueue?: Queue<{ versionId: string }>
) {
  const worker = new Worker<ScrapeJobData>(
    SCRAPE_QUEUE_NAME,
    async (job) => {
      if (job.data.type === 'sync-keyword') {
        const res = await executeKeywordScrape(job.data.keywordId, {
          clearRaw: Boolean(job.data.clearRaw),
          onlySources: job.data.onlySources,
          batchId: job.data.batchId,
          redis: connection,
        });
        if (!res.cancelled && res.addedCount > 0 && clusterQueue) {
          const activeAnalysisCount = await prisma.finding.count({
            where: {
              versionId: res.versionId,
              isIncludedInAnalysis: true,
              empathyQuadrant: { in: ['Says', 'Thinks', 'Feels', 'Does'] },
            },
          });
          if (activeAnalysisCount > 0) {
            await clusterQueue.add(
              'run-local-clustering',
              { versionId: res.versionId },
              { removeOnComplete: 50, removeOnFail: 100 }
            );
          }
        }
        return res;
      }

      if (job.data.type === 'sync-version') {
        const keywords = await prisma.keyword.findMany({
          where: { versionId: job.data.versionId },
          orderBy: [{ syncStartedAt: 'asc' }, { createdAt: 'asc' }],
        });
        let totalAdded = 0;
        const sessionPool = createPlaywrightSessionPool();
        try {
          for (let i = 0; i < keywords.length; i += 1) {
            const kw = keywords[i];
            if (i > 0) {
              await new Promise((resolve) => setTimeout(resolve, 1000));
            }
            const cancelVal =
              connection.status === 'ready'
                ? await connection
                    .get(`signal:cancel:keyword:${kw.id}`)
                    .catch(() => null)
                : null;
            if (cancelVal === '1') {
              await connection
                .del(`signal:cancel:keyword:${kw.id}`)
                .catch(() => undefined);
              await prisma.keyword
                .updateMany({
                  where: { id: kw.id, syncStatus: { in: ['running', 'queued'] } },
                  data: { syncStatus: 'idle', syncStartedAt: null },
                })
                .catch(() => undefined);
              continue;
            }
            try {
              const res = await executeKeywordScrape(kw.id, {
                redis: connection,
                sessionPool,
              });
              totalAdded += res.addedCount;
            } catch (err) {
              console.warn(
                `[scrape-queue] Keyword ${kw.id} failed in sync-version:`,
                err instanceof Error ? err.message : ''
              );
              await prisma.keyword
                .updateMany({
                  where: { id: kw.id, syncStatus: { in: ['running', 'queued'] } },
                  data: { syncStatus: 'error', syncStartedAt: null },
                })
                .catch(() => undefined);
            }
          }
        } finally {
          await sessionPool.closeAll();
        }
        if (totalAdded > 0 && clusterQueue) {
          const activeAnalysisCount = await prisma.finding.count({
            where: {
              versionId: job.data.versionId,
              isIncludedInAnalysis: true,
              empathyQuadrant: { in: ['Says', 'Thinks', 'Feels', 'Does'] },
            },
          });
          if (activeAnalysisCount > 0) {
            await clusterQueue.add(
              'run-local-clustering',
              { versionId: job.data.versionId },
              { removeOnComplete: 50, removeOnFail: 100 }
            );
          }
        }
        return { versionId: job.data.versionId, addedCount: totalAdded };
      }

      return null;
    },
    {
      connection,
      concurrency: SCRAPE_WORKER_CONCURRENCY,
      lockDuration: 300_000,
      lockRenewTime: 60_000,
      stalledInterval: 150_000,
      maxStalledCount: 2,
    }
  );

  worker.on('error', (err) => {
    console.warn('[scrape-queue] Worker error:', err.message);
  });

  worker.on('completed', (job) => {
    console.log(`[scrape-queue] Job ${job.id} completed.`);
  });

  worker.on('failed', (job, err) => {
    console.warn(`[scrape-queue] Job ${job?.id} failed:`, err.message);
  });

  return worker;
}
