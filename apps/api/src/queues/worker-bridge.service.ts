import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  ClusteringScope,
  REMOTE_LOGIN_JOB_NAME,
  REMOTE_LOGIN_QUEUE_TIMEOUT_MS,
  REMOTE_LOGIN_SESSION_TIMEOUT_MS,
  RemoteLoginJobPayload,
  RemoteLoginJobResult,
  SocialPlatformKey,
  SourcePlatform,
} from '@signal/shared';
import { Queue, QueueEvents } from 'bullmq';
import IORedis from 'ioredis';

export interface SocialLoginJobPayload {
  userId: string;
  platform: SocialPlatformKey;
  username: string;
  password: string;
  verificationCode?: string;
}

export interface SocialLoginJobResult {
  status: 'connected' | 'requires_verification' | 'error';
  cookieString?: string;
  detectedUsername?: string;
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
          'Layanan antrean penarikan data belum aktif. Pastikan layanan antrean dan pengumpul data sedang berjalan.',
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
            'Layanan pengumpul data otomatis sedang tidak aktif. Aktifkan layanan latar agar Play Store dan platform sosial dapat dipindai.',
        };
      }
      return { available: true };
    } catch {
      return {
        available: false,
        reason: 'redis_offline',
        warning:
          'Gagal memeriksa status layanan penarikan data. Pastikan layanan antrean aktif dan coba lagi.',
      };
    }
  }

  async hasActiveKeywordJob(
    keywordId: string,
    versionId?: string
  ): Promise<string | null> {
    if (!this.scrapeQueue) return null;
    try {
      const jobs = await this.scrapeQueue.getJobs([
        'active',
        'waiting',
        'delayed',
      ]);
      const match = jobs.find((j) => {
        const data = j?.data as
          | { type?: string; keywordId?: string; versionId?: string }
          | undefined;
        if (!data) return false;
        if (data.type === 'sync-keyword' && data.keywordId === keywordId) {
          return true;
        }
        if (
          versionId &&
          data.type === 'sync-version' &&
          data.versionId === versionId
        ) {
          return true;
        }
        return false;
      });
      return match ? String(match.id) : null;
    } catch {
      return null;
    }
  }

  async setCancelKeywordFlag(keywordId: string, ttlSeconds = 600) {
    if (!this.redis || this.redis.status !== 'ready') return;
    try {
      await this.redis.set(
        `signal:cancel:keyword:${keywordId}`,
        '1',
        'EX',
        ttlSeconds
      );
    } catch {
      // ignore
    }
  }

  async clearCancelKeywordFlag(keywordId: string) {
    if (!this.redis || this.redis.status !== 'ready') return;
    try {
      await this.redis.del(`signal:cancel:keyword:${keywordId}`);
    } catch {
      // ignore
    }
  }

  async cancelQueuedKeywordJobs(keywordId: string): Promise<number> {
    if (!this.scrapeQueue) return 0;
    let removed = 0;
    try {
      const jobs = await this.scrapeQueue.getJobs(['waiting', 'delayed']);
      for (const job of jobs) {
        const data = job?.data as
          | { type?: string; keywordId?: string }
          | undefined;
        if (data?.type === 'sync-keyword' && data.keywordId === keywordId) {
          await job.remove().catch(() => undefined);
          removed += 1;
        }
      }
    } catch {
      // ignore
    }
    return removed;
  }

  async cancelQueuedVersionJobs(versionId: string): Promise<number> {
    if (!this.scrapeQueue) return 0;
    let removed = 0;
    try {
      const jobs = await this.scrapeQueue.getJobs(['waiting', 'delayed']);
      for (const job of jobs) {
        const data = job?.data as
          | { type?: string; versionId?: string }
          | undefined;
        if (data?.type === 'sync-version' && data.versionId === versionId) {
          await job.remove().catch(() => undefined);
          removed += 1;
        }
      }
    } catch {
      // ignore
    }
    return removed;
  }

  async enqueueScrapeKeyword(
    keywordId: string,
    attempts = 3,
    clearRaw = false,
    onlySources?: SourcePlatform[],
    batchId?: string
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
          ? 'Layanan pengumpul data otomatis tidak tersedia.'
          : avail.warning,
      };
    }

    const existingJobId = await this.hasActiveKeywordJob(keywordId);
    if (existingJobId) {
      return { queued: true, jobId: existingJobId, alreadyRunning: true };
    }

    const job = await this.scrapeQueue.add(
      'sync-keyword',
      {
        type: 'sync-keyword',
        keywordId,
        clearRaw,
        ...(onlySources && onlySources.length > 0 ? { onlySources } : {}),
        ...(batchId ? { batchId } : {}),
      },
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
          ? 'Layanan pengumpul data otomatis tidak tersedia.'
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
    versionId: string,
    options?: { similarityThreshold?: number; scope?: ClusteringScope }
  ): Promise<{ queued: true; jobId: string } | null> {
    if (!this.clusterQueue || !this.redis || this.redis.status !== 'ready') {
      return null;
    }
    const workers = await this.clusterQueue.getWorkers().catch(() => []);
    if (!workers || workers.length === 0) return null;
    const job = await this.clusterQueue.add('run-local-clustering', {
      versionId,
      ...(options?.similarityThreshold !== undefined
        ? { similarityThreshold: options.similarityThreshold }
        : {}),
      ...(options?.scope ? { scope: options.scope } : {}),
    });
    return { queued: true, jobId: String(job.id) };
  }

  /**
   * Enqueues a debounced (default ~2000ms) re-clustering job per ResearchVersion
   * so rapid consecutive include/exclude clicks collapse into one clustering pass.
   */
  async enqueueDebouncedClustering(
    versionId: string,
    delayMs = 2000
  ): Promise<{ queued: true; jobId: string } | null> {
    if (!this.clusterQueue || !this.redis || this.redis.status !== 'ready') {
      return null;
    }
    const workers = await this.clusterQueue.getWorkers().catch(() => []);
    if (!workers || workers.length === 0) return null;

    const primaryJobId = `debounced-cluster-${versionId}`;
    let targetJobId = primaryJobId;

    const existing = await this.clusterQueue
      .getJob(primaryJobId)
      .catch(() => null);
    if (existing) {
      const state = await existing.getState().catch(() => null);
      if (state === 'active') {
        targetJobId = `debounced-cluster-${versionId}-next`;
        const nextJob = await this.clusterQueue
          .getJob(targetJobId)
          .catch(() => null);
        if (nextJob) {
          const nextState = await nextJob.getState().catch(() => null);
          if (nextState !== 'active') {
            await nextJob.remove().catch(() => undefined);
          }
        }
      } else {
        await existing.remove().catch(() => undefined);
      }
    }

    const job = await this.clusterQueue.add(
      'run-local-clustering',
      {
        versionId,
        scope: 'valid_only' as ClusteringScope,
      },
      {
        jobId: targetJobId,
        delay: Math.max(500, delayMs),
        removeOnComplete: true,
        removeOnFail: true,
      }
    );
    return { queued: true, jobId: String(job.id) };
  }

  /** A fresh connection for pub/sub or key access, or null when Redis is offline. */
  duplicateRedis(): IORedis | null {
    if (!this.redis || this.redis.status !== 'ready') return null;
    const dup = this.redis.duplicate({ maxRetriesPerRequest: null });
    dup.on('error', () => {
      // Handled gracefully
    });
    return dup;
  }

  get redisClient(): IORedis | null {
    return this.redis && this.redis.status === 'ready' ? this.redis : null;
  }

  /**
   * Enqueues a remote ("Login di Browser Server") session on the social-auth
   * queue and resolves with the worker's result when it ends. Returns null
   * when no worker is available.
   */
  async enqueueRemoteLogin(
    payload: RemoteLoginJobPayload
  ): Promise<{ jobId: string; finished: Promise<RemoteLoginJobResult> } | null> {
    if (
      !this.socialAuthQueue ||
      !this.socialAuthEvents ||
      !this.redis ||
      this.redis.status !== 'ready'
    ) {
      return null;
    }
    const workers = await this.socialAuthQueue.getWorkers().catch(() => []);
    if (!workers || workers.length === 0) return null;

    const job = await this.socialAuthQueue.add(REMOTE_LOGIN_JOB_NAME, payload, {
      jobId: `remote-login-${payload.sessionId}`,
      attempts: 1,
      removeOnComplete: true,
      removeOnFail: true,
    });
    // Queue wait for the social-auth worker + Playwright slot + live session + slack.
    const waitMs =
      REMOTE_LOGIN_QUEUE_TIMEOUT_MS * 2 + REMOTE_LOGIN_SESSION_TIMEOUT_MS + 90_000;
    const finished = job.waitUntilFinished(
      this.socialAuthEvents,
      waitMs
    ) as Promise<RemoteLoginJobResult>;
    return { jobId: String(job.id), finished };
  }

  /** Removes a remote login job that has not started yet. */
  async removeWaitingRemoteLogin(jobId: string): Promise<boolean> {
    if (!this.socialAuthQueue) return false;
    try {
      const job = await this.socialAuthQueue.getJob(jobId);
      if (!job) return false;
      const state = await job.getState();
      if (state === 'waiting' || state === 'delayed') {
        await job.remove();
        return true;
      }
    } catch {
      // ignore
    }
    return false;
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
      75000
    )) as SocialLoginJobResult;

    return result;
  }
}
