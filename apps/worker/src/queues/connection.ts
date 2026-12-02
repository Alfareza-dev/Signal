import IORedis from 'ioredis';
import { workerEnv } from '../config/env';

export async function createRedisConnectionSafely(): Promise<IORedis | null> {
  const client = new IORedis(workerEnv.redisUrl, {
    maxRetriesPerRequest: null,
    lazyConnect: true,
    retryStrategy: () => null, // Do not hang or crash if Redis is offline
  });

  client.on('error', () => {
    // Handled gracefully below
  });

  try {
    await client.connect();
    await client.ping();
    console.log('[worker:redis] Redis connected.');
    return client;
  } catch (err) {
    console.warn(
      '[worker:redis] Redis belum aktif, antrean BullMQ berjalan dalam mode standby/offline-ready.',
      err instanceof Error ? err.message : ''
    );
    try {
      client.disconnect();
    } catch {
      // ignore
    }
    return null;
  }
}
