import { ClusteringScope } from '@signal/shared';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { runLocalSemanticClustering } from '../clustering/localClusterer';

export const CLUSTER_QUEUE_NAME = 'cluster-queue';

export interface ClusterJobData {
  versionId: string;
  similarityThreshold?: number;
  scope?: ClusteringScope;
}

export function createClusterQueue(connection: IORedis) {
  return new Queue<ClusterJobData>(CLUSTER_QUEUE_NAME, { connection });
}

export function createClusterWorker(connection: IORedis) {
  const worker = new Worker<ClusterJobData>(
    CLUSTER_QUEUE_NAME,
    async (job) => {
      return runLocalSemanticClustering(job.data.versionId, {
        similarityThreshold: job.data.similarityThreshold,
        scope: job.data.scope,
      });
    },
    {
      connection,
      concurrency: 1,
      lockDuration: 300_000,
      lockRenewTime: 60_000,
      stalledInterval: 150_000,
      maxStalledCount: 2,
    }
  );

  worker.on('error', (err) => {
    console.warn('[cluster-queue] Worker error:', err.message);
  });

  worker.on('completed', (job) => {
    console.log(`[cluster-queue] Job ${job.id} completed.`);
  });

  worker.on('failed', (job, err) => {
    console.warn(`[cluster-queue] Job ${job?.id} failed:`, err.message);
  });

  return worker;
}
