import {
  WorkspaceRealtimeEvent,
  WorkspaceRealtimeEventType,
} from '@signal/shared';
import IORedis from 'ioredis';
import { workerEnv } from '../config/env';

export const WORKSPACE_EVENTS_CHANNEL = 'signal:workspace-events';

let cachedPublisher: IORedis | null = null;
let publisherConnecting: Promise<IORedis | null> | null = null;

async function getPublisherClient(): Promise<IORedis | null> {
  if (cachedPublisher && cachedPublisher.status === 'ready') {
    return cachedPublisher;
  }
  if (publisherConnecting) {
    return publisherConnecting;
  }

  publisherConnecting = (async () => {
    const client = new IORedis(workerEnv.redisUrl, {
      maxRetriesPerRequest: 2,
      lazyConnect: true,
      retryStrategy: () => null,
    });
    client.on('error', () => {
      // Handled gracefully
    });
    try {
      await client.connect();
      await client.ping();
      cachedPublisher = client;
      return client;
    } catch {
      try {
        client.disconnect();
      } catch {
        // ignore
      }
      return null;
    } finally {
      publisherConnecting = null;
    }
  })();

  return publisherConnecting;
}

export async function publishWorkspaceEvent(params: {
  type: WorkspaceRealtimeEventType;
  ownerId?: string | null;
  projectId?: string;
  versionId?: string;
  keywordId?: string;
}) {
  if (!params.ownerId) return;
  try {
    const pub = await getPublisherClient();
    if (!pub || pub.status !== 'ready') return;
    const payload: WorkspaceRealtimeEvent = {
      type: params.type,
      ownerId: params.ownerId,
      projectId: params.projectId,
      versionId: params.versionId,
      keywordId: params.keywordId,
      ts: new Date().toISOString(),
    };
    await pub.publish(WORKSPACE_EVENTS_CHANNEL, JSON.stringify(payload));
  } catch {
    // Non-fatal: fallback polling still synchronizes UI
  }
}

export async function closeEventsPublisher() {
  if (!cachedPublisher) return;
  try {
    await cachedPublisher.quit();
  } catch {
    // ignore
  } finally {
    cachedPublisher = null;
  }
}
