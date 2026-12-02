import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';

@Injectable()
export class WorkerBridgeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkerBridgeService.name);
  private redis: IORedis | null = null;
  private scrapeQueue: Queue | null = null;
  private clusterQueue: Queue | null = null;

  async onModuleInit() {
    const redisUrl =
      process.env.REDIS_URL ||
      `redis://${process.env.REDIS_HOST || '127.0.0.1'}:${process.env.REDIS_PORT || '6379'}`;

    const client = new IORedis(redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy: () => null,
    });
    client.on('error', () => {
      // Handled gracefully
    });

    try {
      await client.connect();
      await client.ping();
      this.redis = client;
      this.scrapeQueue = new Queue('scrape-queue', { connection: client });
      this.clusterQueue = new Queue('cluster-queue', { connection: client });
      this.logger.log('Redis connected — BullMQ worker bridge active.');
    } catch {
      this.logger.warn(
        'Redis belum aktif — endpoint sync/clustering akan menjalankan fallback sinkron.'
      );
      try {
        client.disconnect();
      } catch {
        // ignore
      }
    }
  }

  async onModuleDestroy() {
    await this.scrapeQueue?.close();
    await this.clusterQueue?.close();
    if (this.redis) {
      try {
        await this.redis.quit();
      } catch {
        // ignore
      }
    }
  }

  async enqueueScrapeKeyword(
    keywordId: string,
    attempts = 3
  ): Promise<{ queued: true; jobId: string } | null> {
    if (!this.scrapeQueue) return null;
    const job = await this.scrapeQueue.add(
      'sync-keyword',
      { type: 'sync-keyword', keywordId },
      { attempts: Math.max(1, attempts), backoff: { type: 'exponential', delay: 2000 } }
    );
    return { queued: true, jobId: String(job.id) };
  }

  async enqueueScrapeVersion(
    versionId: string,
    attempts = 3
  ): Promise<{ queued: true; jobId: string } | null> {
    if (!this.scrapeQueue) return null;
    const job = await this.scrapeQueue.add(
      'sync-version',
      { type: 'sync-version', versionId },
      { attempts: Math.max(1, attempts), backoff: { type: 'exponential', delay: 2000 } }
    );
    return { queued: true, jobId: String(job.id) };
  }

  async enqueueLocalClustering(
    versionId: string
  ): Promise<{ queued: true; jobId: string } | null> {
    if (!this.clusterQueue) return null;
    const job = await this.clusterQueue.add('run-local-clustering', {
      versionId,
    });
    return { queued: true, jobId: String(job.id) };
  }
}
