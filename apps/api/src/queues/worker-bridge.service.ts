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

  async checkScrapeWorkerAvailability(): Promise<
    | { available: true }
    | {
        available: false;
        reason: 'redis_offline' | 'worker_offline';
        warning: string;
      }
  > {
    if (!this.redis || this.redis.status !== 'ready' || !this.scrapeQueue) {
      return {
        available: false,
        reason: 'redis_offline',
        warning:
          'Koneksi Redis belum aktif. Worker antrean tidak dapat dihubungi.',
      };
    }

    try {
      await this.redis.ping();
      const workers = await this.scrapeQueue.getWorkers();
      if (!workers || workers.length === 0) {
        return {
          available: false,
          reason: 'worker_offline',
          warning:
            'Worker scraping (@signal/worker) sedang tidak aktif/offline. Jalankan worker agar Play Store dan kanal sosial dapat ditarik.',
        };
      }
      return { available: true };
    } catch {
      return {
        available: false,
        reason: 'redis_offline',
        warning:
          'Gagal memeriksa antrean Redis/worker. Jalankan ulang Redis dan @signal/worker.',
      };
    }
  }

  async hasActiveKeywordJob(keywordId: string): Promise<string | null> {
    if (!this.scrapeQueue) return null;
    try {
      const jobs = await this.scrapeQueue.getJobs([
        'active',
        'waiting',
        'delayed',
      ]);
      const match = jobs.find(
        (j) =>
          j?.data &&
          (j.data as { type?: string; keywordId?: string }).type ===
            'sync-keyword' &&
          (j.data as { keywordId?: string }).keywordId === keywordId
      );
      return match ? String(match.id) : null;
    } catch {
      return null;
    }
  }

  async enqueueScrapeKeyword(
    keywordId: string,
    attempts = 3,
    clearRaw = false
  ): Promise<
    | {
        queued: true;
        jobId: string;
        alreadyRunning?: boolean;
      }
    | {
        queued: false;
        reason: 'redis_offline' | 'worker_offline';
        warning: string;
      }
  > {
    const avail = await this.checkScrapeWorkerAvailability();
    if (!avail.available || !this.scrapeQueue) {
      return {
        queued: false,
        reason: avail.available ? 'worker_offline' : avail.reason,
        warning: avail.available
          ? 'Worker scraping tidak tersedia.'
          : avail.warning,
      };
    }

    const existingJobId = await this.hasActiveKeywordJob(keywordId);
    if (existingJobId) {
      return { queued: true, jobId: existingJobId, alreadyRunning: true };
    }

    const job = await this.scrapeQueue.add(
      'sync-keyword',
      { type: 'sync-keyword', keywordId, clearRaw },
      {
        jobId: `sync-kw-${keywordId}-${Date.now()}`,
        attempts: Math.max(1, attempts),
        backoff: { type: 'exponential', delay: 2000 },
      }
    );
    return { queued: true, jobId: String(job.id) };
  }

  async enqueueScrapeVersion(
    versionId: string,
    attempts = 3
  ): Promise<
    | {
        queued: true;
        jobId: string;
        alreadyRunning?: boolean;
      }
    | {
        queued: false;
        reason: 'redis_offline' | 'worker_offline';
        warning: string;
      }
  > {
    const avail = await this.checkScrapeWorkerAvailability();
    if (!avail.available || !this.scrapeQueue) {
      return {
        queued: false,
        reason: avail.available ? 'worker_offline' : avail.reason,
        warning: avail.available
          ? 'Worker scraping tidak tersedia.'
          : avail.warning,
      };
    }

    try {
      const jobs = await this.scrapeQueue.getJobs([
        'active',
        'waiting',
        'delayed',
      ]);
      const existing = jobs.find(
        (j) =>
          j?.data &&
          (j.data as { type?: string; versionId?: string }).type ===
            'sync-version' &&
          (j.data as { versionId?: string }).versionId === versionId
      );
      if (existing) {
        return {
          queued: true,
          jobId: String(existing.id),
          alreadyRunning: true,
        };
      }
    } catch {
      // proceed
    }

    const job = await this.scrapeQueue.add(
      'sync-version',
      { type: 'sync-version', versionId },
      {
        jobId: `sync-ver-${versionId}-${Date.now()}`,
        attempts: Math.max(1, attempts),
        backoff: { type: 'exponential', delay: 2000 },
      }
    );
    return { queued: true, jobId: String(job.id) };
  }

  async enqueueLocalClustering(
    versionId: string
  ): Promise<{ queued: true; jobId: string } | null> {
    if (!this.clusterQueue || !this.redis || this.redis.status !== 'ready') {
      return null;
    }
    const workers = await this.clusterQueue.getWorkers().catch(() => []);
    if (!workers || workers.length === 0) return null;
    const job = await this.clusterQueue.add('run-local-clustering', {
      versionId,
    });
    return { queued: true, jobId: String(job.id) };
  }

  async captureSocialSession(
    payload: SocialLoginJobPayload
  ): Promise<SocialLoginJobResult | null> {
    if (
      !this.socialAuthQueue ||
      !this.socialAuthEvents ||
      !this.redis ||
      this.redis.status !== 'ready'
    ) {
      return null;
    }

    const workers = await this.socialAuthQueue.getWorkers().catch(() => []);
    if (!workers || workers.length === 0) {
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
