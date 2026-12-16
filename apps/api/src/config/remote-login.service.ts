import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  REMOTE_LOGIN_META_TTL_SECONDS,
  REMOTE_LOGIN_TERMINAL_STATES,
  REMOTE_LOGIN_VIEWPORT,
  remoteLoginInChannel,
  remoteLoginLastFrameKey,
  remoteLoginLastStatusKey,
  remoteLoginMetaKey,
  remoteLoginOutChannel,
  remoteLoginUserLockKey,
  RemoteLoginJobResult,
  RemoteLoginStartResponseDto,
  RemoteLoginStreamEvent,
  sanitizeRemoteLoginInput,
  SocialPlatformKey,
} from '@signal/shared';
import IORedis from 'ioredis';
import { WorkerBridgeService } from '../queues/worker-bridge.service';
import { ConfigService } from './config.service';

interface RemoteLoginMeta {
  userId: string;
  platform: SocialPlatformKey;
  accountId?: string;
  label?: string;
  jobId?: string;
}

type Listener = (raw: string) => void;

/**
 * API side of "Login di Browser Server": enqueues the worker job, keeps the
 * session's owner in Redis, relays the worker's frames to that owner only,
 * forwards their input, and saves the captured cookies when the job ends.
 */
@Injectable()
export class RemoteLoginService implements OnModuleDestroy {
  private readonly logger = new Logger(RemoteLoginService.name);
  private sub: IORedis | null = null;
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(
    private readonly workerBridge: WorkerBridgeService,
    private readonly configService: ConfigService
  ) {}

  async onModuleDestroy() {
    if (this.sub) {
      try {
        await this.sub.quit();
      } catch {
        // ignore
      }
    }
  }

  private redis(): IORedis {
    const client = this.workerBridge.redisClient;
    if (!client) {
      throw new ServiceUnavailableException(
        'Layanan antrean belum aktif. Gunakan tab "Ekstensi" atau "Token Manual".'
      );
    }
    return client;
  }

  private async readMeta(sessionId: string): Promise<RemoteLoginMeta | null> {
    if (!/^[a-f0-9-]{36}$/.test(sessionId)) return null;
    const raw = await this.redis().get(remoteLoginMetaKey(sessionId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as RemoteLoginMeta;
    } catch {
      return null;
    }
  }

  /** Ownership check: a session is invisible to anyone but its requester. */
  async requireOwnedMeta(userId: string, sessionId: string) {
    const meta = await this.readMeta(sessionId);
    if (!meta || meta.userId !== userId) {
      throw new NotFoundException('Sesi login tidak ditemukan atau sudah berakhir.');
    }
    return meta;
  }

  private async publishStatus(sessionId: string, event: RemoteLoginStreamEvent) {
    const raw = JSON.stringify(event);
    const redis = this.workerBridge.redisClient;
    if (!redis) return;
    await redis
      .set(remoteLoginLastStatusKey(sessionId), raw, 'EX', REMOTE_LOGIN_META_TTL_SECONDS)
      .catch(() => undefined);
    await redis.publish(remoteLoginOutChannel(sessionId), raw).catch(() => undefined);
  }

  async start(
    userId: string,
    platform: SocialPlatformKey,
    options: { accountId?: string; label?: string }
  ): Promise<RemoteLoginStartResponseDto> {
    const redis = this.redis();

    // One remote session per user: a new start replaces the previous one.
    const lockKey = remoteLoginUserLockKey(userId);
    const previous = await redis.get(lockKey);
    if (previous) {
      await this.cancel(userId, previous).catch(() => undefined);
    }

    const sessionId = randomUUID();
    const meta: RemoteLoginMeta = {
      userId,
      platform,
      accountId: options.accountId?.trim() || undefined,
      label: options.label?.trim() || undefined,
    };
    await redis.set(
      remoteLoginMetaKey(sessionId),
      JSON.stringify(meta),
      'EX',
      REMOTE_LOGIN_META_TTL_SECONDS
    );

    const enqueued = await this.workerBridge.enqueueRemoteLogin({
      sessionId,
      userId,
      platform,
    });
    if (!enqueued) {
      await redis.del(remoteLoginMetaKey(sessionId)).catch(() => undefined);
      throw new ServiceUnavailableException(
        'Layanan browser server belum aktif. Jalankan worker atau gunakan tab lain.'
      );
    }
    meta.jobId = enqueued.jobId;
    await redis.set(
      remoteLoginMetaKey(sessionId),
      JSON.stringify(meta),
      'EX',
      REMOTE_LOGIN_META_TTL_SECONDS
    );
    await redis.set(lockKey, sessionId, 'EX', REMOTE_LOGIN_META_TTL_SECONDS);

    void this.finalize(sessionId, meta, enqueued.finished);

    return { sessionId, platform, viewport: { ...REMOTE_LOGIN_VIEWPORT } };
  }

  private async finalize(
    sessionId: string,
    meta: RemoteLoginMeta,
    finished: Promise<RemoteLoginJobResult>
  ) {
    let result: RemoteLoginJobResult;
    try {
      result = await finished;
    } catch (err) {
      this.logger.warn(
        `Remote login ${sessionId} tidak selesai: ${err instanceof Error ? err.message : ''}`
      );
      result = {
        status: 'error',
        message: 'Browser server berhenti merespons. Silakan coba lagi.',
      };
    }

    if (result.status === 'connected' && result.cookieString) {
      try {
        const persisted = await this.configService.saveRemoteLoginSession(
          meta.userId,
          meta.platform,
          result.cookieString,
          {
            accountId: meta.accountId,
            label: meta.label,
            detectedUsername: result.detectedUsername,
          }
        );
        await this.publishStatus(sessionId, {
          type: 'status',
          state: 'connected',
          message: `Akun ${persisted.account.label} terhubung dan terenkripsi.`,
          accountLabel: persisted.account.label,
        });
      } catch (err) {
        await this.publishStatus(sessionId, {
          type: 'status',
          state: 'error',
          message:
            err instanceof Error && err.message
              ? err.message
              : 'Sesi tertangkap tetapi gagal disimpan.',
        });
      }
    } else {
      await this.publishStatus(sessionId, {
        type: 'status',
        state: result.status === 'connected' ? 'error' : result.status,
        message: result.message,
      });
    }

    const redis = this.workerBridge.redisClient;
    if (redis) {
      const lockKey = remoteLoginUserLockKey(meta.userId);
      if ((await redis.get(lockKey).catch(() => null)) === sessionId) {
        await redis.del(lockKey).catch(() => undefined);
      }
      await redis.del(remoteLoginLastFrameKey(sessionId)).catch(() => undefined);
    }
  }

  async sendInput(userId: string, sessionId: string, rawEvents: unknown) {
    await this.requireOwnedMeta(userId, sessionId);
    const list = Array.isArray(rawEvents) ? rawEvents.slice(0, 40) : [rawEvents];
    const events = list
      .map((e) => sanitizeRemoteLoginInput(e))
      .filter((e): e is NonNullable<typeof e> => e !== null);
    if (events.length === 0) {
      throw new BadRequestException('Input tidak valid.');
    }
    const redis = this.redis();
    const channel = remoteLoginInChannel(sessionId);
    for (const ev of events) {
      await redis.publish(channel, JSON.stringify(ev));
    }
    return { ok: true, accepted: events.length };
  }

  async cancel(userId: string, sessionId: string) {
    const meta = await this.requireOwnedMeta(userId, sessionId);
    const redis = this.redis();
    await redis.publish(remoteLoginInChannel(sessionId), JSON.stringify({ type: 'cancel' }));
    if (meta.jobId) {
      // A job still waiting for the worker never sees the cancel message.
      const removed = await this.workerBridge.removeWaitingRemoteLogin(meta.jobId);
      if (removed) {
        await this.publishStatus(sessionId, {
          type: 'status',
          state: 'cancelled',
          message: 'Login di browser server dibatalkan.',
        });
      }
    }
    return { ok: true };
  }

  private async ensureSubscriber(): Promise<IORedis> {
    if (this.sub && this.sub.status === 'ready') return this.sub;
    const sub = this.workerBridge.duplicateRedis();
    if (!sub) {
      throw new ServiceUnavailableException('Layanan antrean belum aktif.');
    }
    sub.on('pmessage', (_pattern, channel: string, raw: string) => {
      const match = channel.match(/^signal:remote-login:([a-f0-9-]{36}):out$/);
      if (!match) return;
      const set = this.listeners.get(match[1]);
      if (!set) return;
      for (const l of set) l(raw);
    });
    await sub.psubscribe('signal:remote-login:*:out');
    this.sub = sub;
    return sub;
  }

  /**
   * Subscribes the owner to a session's frames and status. Replays the last
   * status and frame first so a stream that connects late is not blank.
   */
  async subscribe(
    userId: string,
    sessionId: string,
    listener: Listener
  ): Promise<() => void> {
    await this.requireOwnedMeta(userId, sessionId);
    await this.ensureSubscriber();
    let set = this.listeners.get(sessionId);
    if (!set) {
      set = new Set();
      this.listeners.set(sessionId, set);
    }
    set.add(listener);

    const redis = this.redis();
    const [lastStatus, lastFrame] = await Promise.all([
      redis.get(remoteLoginLastStatusKey(sessionId)).catch(() => null),
      redis.get(remoteLoginLastFrameKey(sessionId)).catch(() => null),
    ]);
    if (lastStatus) listener(lastStatus);
    if (lastFrame) {
      const terminal = lastStatus
        ? REMOTE_LOGIN_TERMINAL_STATES.has(
            (JSON.parse(lastStatus) as { state: never }).state
          )
        : false;
      if (!terminal) listener(lastFrame);
    }

    return () => {
      const current = this.listeners.get(sessionId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) this.listeners.delete(sessionId);
    };
  }
}
