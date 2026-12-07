import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { SocialPlatformKey } from '@signal/shared';
import { Queue, QueueEvents } from 'bullmq';
import IORedis from 'ioredis';

export interface SocialLoginJobPayload {
  platform: SocialPlatformKey;
  username: string;
  password: string;
  verificationCode?: string;
}

export interface SocialLoginJobResult {
  status: 'connected' | 'requires_verification' | 'error';
  cookieString?: string;
  message: string;
}

@Injectable()
export class WorkerBridgeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkerBridgeService.name);
  private redis: IORedis | null = null;
  private eventsRedis: IORedis | null = null;
  private scrapeQueue: Queue | null = null;
  private clusterQueue: Queue | null = null;
  private socialAuthQueue: Queue | null = null;
  private socialAuthEvents: QueueEvents | null = null;

  async onModuleInit() {
    const redisUrl =
      process.env.REDIS_URL ||
      `redis://${process.env.REDIS_HOST || '127.0.0.1'}:${process.env.REDIS_PORT || '6379'}`;

    let initialConnected = false;
    const client = new IORedis(redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy: (times) =>
        initialConnected ? Math.min(times * 500, 5000) : null,
    });
    client.on('error', () => {
      // Handled gracefully
    });

    try {
      await client.connect();
      await client.ping();
      initialConnected = true;
      const eventsConn = client.duplicate({
        maxRetriesPerRequest: null,
        lazyConnect: false,
      });
      eventsConn.on('error', () => {
        // Handled gracefully
      });

      const defaultJobOptions = {
        removeOnComplete: 50,
        removeOnFail: 100,
      };

      this.redis = client;
      this.eventsRedis = eventsConn;
      this.scrapeQueue = new Queue('scrape-queue', {
        connection: client,
        defaultJobOptions,
      });
      this.clusterQueue = new Queue('cluster-queue', {
        connection: client,
        defaultJobOptions,
      });
      this.socialAuthQueue = new Queue('social-auth-queue', {
        connection: client,
        defaultJobOptions,
      });
      this.socialAuthEvents = new QueueEvents('social-auth-queue', {
        connection: eventsConn,
      });
      this.logger.log('Redis terhubung, BullMQ worker bridge aktif.');
    } catch {
      this.logger.warn(
        'Redis belum aktif, endpoint sinkronisasi akan menjalankan fallback langsung.'
      );
      try {
        client.disconnect();
      } catch {
        // ignore
      }
    }
  }

  async onModuleDestroy() {
    await this.socialAuthEvents?.close();
    await this.socialAuthQueue?.close();
    await this.scrapeQueue?.close();
    await this.clusterQueue?.close();
    if (this.eventsRedis) {
      try {
        await this.eventsRedis.quit();
      } catch {
        // ignore
      }
    }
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
      {
        attempts: Math.max(1, attempts),
        backoff: { type: 'exponential', delay: 2000 },
      }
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
      {
        attempts: Math.max(1, attempts),
        backoff: { type: 'exponential', delay: 2000 },
      }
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

  async captureSocialSession(
    payload: SocialLoginJobPayload
  ): Promise<SocialLoginJobResult | null> {
    if (!this.socialAuthQueue || !this.socialAuthEvents) {
      return null;
    }

    const job = await this.socialAuthQueue.add(
      'capture-social-session',
      payload,
      {
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: true,
      }
    );

    const result = (await job.waitUntilFinished(
      this.socialAuthEvents,
      45000
    )) as SocialLoginJobResult;

    return result;
  }
}
