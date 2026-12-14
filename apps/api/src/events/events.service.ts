import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  AiBulkJobStateDto,
  WorkspaceRealtimeEvent,
  WorkspaceRealtimeEventType,
} from '@signal/shared';
import IORedis from 'ioredis';
import { Subject } from 'rxjs';

export const WORKSPACE_EVENTS_CHANNEL = 'signal:workspace-events';

@Injectable()
export class EventsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventsService.name);
  private readonly eventsSubject = new Subject<WorkspaceRealtimeEvent>();
  private pubClient: IORedis | null = null;
  private subClient: IORedis | null = null;
  private redisSubscribed = false;

  async onModuleInit() {
    const redisUrl =
      process.env.REDIS_URL ||
      `redis://${process.env.REDIS_HOST || '127.0.0.1'}:${process.env.REDIS_PORT || '6379'}`;

    let initialConnected = false;
    const pub = new IORedis(redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy: (times) =>
        initialConnected ? Math.min(times * 500, 5000) : null,
    });
    pub.on('error', () => {
      // Handled gracefully
    });

    try {
      await pub.connect();
      await pub.ping();
      initialConnected = true;
      const sub = pub.duplicate({
        maxRetriesPerRequest: null,
        lazyConnect: false,
      });
      sub.on('error', () => {
        // Handled gracefully
      });
      sub.on('message', (channel, raw) => {
        if (channel !== WORKSPACE_EVENTS_CHANNEL) return;
        try {
          const parsed = JSON.parse(raw) as WorkspaceRealtimeEvent;
          if (parsed && parsed.ownerId && parsed.type) {
            this.eventsSubject.next(parsed);
          }
        } catch {
          // Ignore malformed event
        }
      });
      await sub.subscribe(WORKSPACE_EVENTS_CHANNEL);
      this.pubClient = pub;
      this.subClient = sub;
      this.redisSubscribed = true;
      this.logger.log(
        `Redis Pub/Sub realtime aktif pada kanal ${WORKSPACE_EVENTS_CHANNEL}.`
      );
    } catch {
      this.logger.warn(
        'Redis Pub/Sub belum aktif; event realtime berjalan lokal dalam proses API.'
      );
      try {
        pub.disconnect();
      } catch {
        // ignore
      }
    }
  }

  async onModuleDestroy() {
    try {
      if (this.subClient) {
        await this.subClient.unsubscribe(WORKSPACE_EVENTS_CHANNEL).catch(() => {});
        await this.subClient.quit();
      }
    } catch {
      // ignore
    }
    try {
      await this.pubClient?.quit();
    } catch {
      // ignore
    }
    this.eventsSubject.complete();
  }

  subscribeUser(
    ownerId: string,
    listener: (event: WorkspaceRealtimeEvent) => void
  ): () => void {
    const subscription = this.eventsSubject.subscribe((event) => {
      if (event.ownerId === ownerId) {
        listener(event);
      }
    });
    return () => subscription.unsubscribe();
  }

  async emitWorkspaceEvent(params: {
    type: WorkspaceRealtimeEventType;
    ownerId?: string | null;
    projectId?: string;
    versionId?: string;
    keywordId?: string;
    job?: AiBulkJobStateDto;
  }) {
    if (!params.ownerId) return;
    const payload: WorkspaceRealtimeEvent = {
      type: params.type,
      ownerId: params.ownerId,
      projectId: params.projectId,
      versionId: params.versionId,
      keywordId: params.keywordId,
      ...(params.job ? { job: params.job } : {}),
      ts: new Date().toISOString(),
    };

    if (
      this.redisSubscribed &&
      this.pubClient &&
      this.pubClient.status === 'ready'
    ) {
      try {
        await this.pubClient.publish(
          WORKSPACE_EVENTS_CHANNEL,
          JSON.stringify(payload)
        );
        return;
      } catch {
        // Fallback to local subject below
      }
    }

    this.eventsSubject.next(payload);
  }
}
