import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { REMOTE_LOGIN_JOB_NAME, RemoteLoginJobPayload } from '@signal/shared';
import {
  captureSocialSessionCookie,
  SocialLoginCaptureInput,
  SocialLoginCaptureResult,
} from '../auth/socialLoginCapture';
import { runRemoteLoginSession } from '../auth/remoteLoginSession';
import {
  acquirePlaywrightSlot,
  releasePlaywrightSlot,
} from '../scrapers/playwright-fallback';

/** Credentials login gives up waiting for a Playwright slot before the API's 75s wait does. */
const CREDENTIALS_SLOT_WAIT_MS = 45_000;

async function captureWithinPlaywrightSlot(
  input: SocialLoginCaptureInput
): Promise<SocialLoginCaptureResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CREDENTIALS_SLOT_WAIT_MS);
  try {
    await acquirePlaywrightSlot(controller.signal);
  } catch {
    return {
      status: 'error',
      message:
        'Browser server sedang sibuk memproses tugas lain. Coba lagi beberapa saat lagi.',
    };
  } finally {
    clearTimeout(timer);
  }
  try {
    return await captureSocialSessionCookie(input);
  } finally {
    releasePlaywrightSlot();
  }
}

export const SOCIAL_AUTH_QUEUE_NAME = 'social-auth-queue';

export function createSocialAuthQueue(connection: IORedis) {
  return new Queue<SocialLoginCaptureInput, SocialLoginCaptureResult>(
    SOCIAL_AUTH_QUEUE_NAME,
    { connection }
  );
}

export function createSocialAuthWorker(connection: IORedis) {
  const worker = new Worker(
    SOCIAL_AUTH_QUEUE_NAME,
    async (job) => {
      if (job.name === REMOTE_LOGIN_JOB_NAME) {
        return runRemoteLoginSession(connection, job.data as RemoteLoginJobPayload);
      }
      return captureWithinPlaywrightSlot(job.data as SocialLoginCaptureInput);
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
      `[social-auth-queue] Job ${job.id} ${job.name} (${(job.data as { platform?: string }).platform}) finished.`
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
