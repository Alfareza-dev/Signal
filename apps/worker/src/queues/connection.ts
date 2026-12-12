import IORedis from 'ioredis';
import { workerEnv } from '../config/env';

export async function createRedisConnectionSafely(): Promise<IORedis | null> {
  let everConnected = false;
  const client = new IORedis(workerEnv.redisUrl, {
    maxRetriesPerRequest: null,
    lazyConnect: true,
    retryStrategy: (times) =>
      everConnected ? Math.min(times * 500, 15_000) : null,
  });

  client.on('error', () => {
    // Handled gracefully below
  });

  try {
    await client.connect();
    await client.ping();
    everConnected = true;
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
