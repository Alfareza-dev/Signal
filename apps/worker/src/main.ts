import { connectPrismaSafely, prisma } from './prisma';
import { createRedisConnectionSafely } from './queues/connection';
import { createClusterQueue, createClusterWorker } from './queues/cluster.queue';
import { createScrapeQueue, createScrapeWorker } from './queues/scrape.queue';
import { createSocialAuthWorker } from './queues/social-auth.queue';
import { startKeywordScheduler } from './scheduler';

async function bootstrap() {
  console.log('[worker] Starting @signal/worker...');

  const dbOk = await connectPrismaSafely();
  const redis = await createRedisConnectionSafely();

  if (!dbOk || !redis) {
    console.warn(
      '[worker] Berjalan dalam mode offline-ready (DB atau Redis belum aktif).'
    );
  }

  let stopScheduler: (() => void) | null = null;

  if (redis) {
    const clusterQueue = createClusterQueue(redis);
    const scrapeQueue = createScrapeQueue(redis);
    createClusterWorker(redis);
    createScrapeWorker(redis, clusterQueue);
    createSocialAuthWorker(redis);
    stopScheduler = startKeywordScheduler(scrapeQueue);
  }

  const shutdown = async () => {
    console.log('[worker] Shutting down gracefully...');
    if (stopScheduler) stopScheduler();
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
