import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import {
  captureSocialSessionCookie,
  SocialLoginCaptureInput,
  SocialLoginCaptureResult,
} from '../auth/socialLoginCapture';

export const SOCIAL_AUTH_QUEUE_NAME = 'social-auth-queue';

export function createSocialAuthQueue(connection: IORedis) {
  return new Queue<SocialLoginCaptureInput, SocialLoginCaptureResult>(
    SOCIAL_AUTH_QUEUE_NAME,
    { connection }
  );
}

export function createSocialAuthWorker(connection: IORedis) {
  const worker = new Worker<SocialLoginCaptureInput, SocialLoginCaptureResult>(
    SOCIAL_AUTH_QUEUE_NAME,
    async (job) => {
      return captureSocialSessionCookie(job.data);
    },
    {
      connection,
      concurrency: 1,
      lockDuration: 180_000,
      stalledInterval: 120_000,
    }
  );

  worker.on('error', (err) => {
    console.warn('[social-auth-queue] Worker error:', err.message);
  });

  worker.on('completed', (job) => {
    console.log(
      `[social-auth-queue] Job ${job.id} (${job.data.platform}) finished.`
    );
  });

  worker.on('failed', (job, err) => {
    console.warn(
      `[social-auth-queue] Job ${job?.id} failed:`,
      err.message
    );
  });

  return worker;
}
