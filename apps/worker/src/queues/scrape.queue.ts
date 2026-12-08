import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { prisma } from '../prisma';
import { executeKeywordScrape } from '../scrapers';

export const SCRAPE_QUEUE_NAME = 'scrape-queue';

export type ScrapeJobData =
  | { type: 'sync-keyword'; keywordId: string; clearRaw?: boolean }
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
        });
        if (res.addedCount > 0 && clusterQueue) {
          await clusterQueue.add('run-local-clustering', {
            versionId: res.versionId,
          });
        }
        return res;
      }

      if (job.data.type === 'sync-version') {
        const keywords = await prisma.keyword.findMany({
          where: { versionId: job.data.versionId },
        });
        let totalAdded = 0;
        for (const kw of keywords) {
          const res = await executeKeywordScrape(kw.id);
          totalAdded += res.addedCount;
        }
        if (totalAdded > 0 && clusterQueue) {
          await clusterQueue.add('run-local-clustering', {
            versionId: job.data.versionId,
          });
        }
        return { versionId: job.data.versionId, addedCount: totalAdded };
      }

      return null;
    },
    {
      connection,
      concurrency: 2,
    }
  );

  worker.on('completed', (job) => {
    console.log(`[scrape-queue] Job ${job.id} completed.`);
  });

  worker.on('failed', (job, err) => {
    console.warn(`[scrape-queue] Job ${job?.id} failed:`, err.message);
  });

  return worker;
}
