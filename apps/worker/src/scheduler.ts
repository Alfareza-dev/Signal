import { Queue } from 'bullmq';
import { prisma } from './prisma';
import { ScrapeJobData } from './queues/scrape.queue';

interface KeywordScheduleJson {
  enabled?: boolean;
  scheduleStatus?: 'active' | 'paused';
  time?: string;
  frequency?: 'Sekali' | 'Harian' | 'Mingguan';
}

export function startKeywordScheduler(
  scrapeQueue: Queue<ScrapeJobData> | null
) {
  const tick = async () => {
    if (!scrapeQueue) return;

    try {
      const [settings, keywords] = await Promise.all([
        prisma.workspaceSetting.findUnique({ where: { id: 'default' } }),
        prisma.keyword.findMany(),
      ]);

      const defaultTime = settings?.schedulerDefaultTime || '09:00';
      const maxRetries = settings?.maxRetries ?? 3;
      const now = new Date();
      const currentHourKey = `${now.toISOString().slice(0, 13)}`; // YYYY-MM-DDTHH
      const currentHhMm = now.toTimeString().slice(0, 5);

      for (const kw of keywords) {
        const sched = (kw.schedule || {}) as KeywordScheduleJson;
        const isActive =
          sched.enabled === true || sched.scheduleStatus === 'active';
        if (!isActive) continue;

        const targetTime = sched.time || defaultTime;
        // Trigger if hour matches targetTime's hour
        if (currentHhMm.slice(0, 2) !== targetTime.slice(0, 2)) continue;

        const dedupeJobId = `sched-${kw.id}-${currentHourKey}`;
        await scrapeQueue.add(
          'sync-keyword',
          { type: 'sync-keyword', keywordId: kw.id },
          {
            jobId: dedupeJobId,
            attempts: Math.max(1, maxRetries),
            backoff: { type: 'exponential', delay: 2000 },
          }
        );
      }
    } catch (err) {
      console.warn(
        '[worker:scheduler] Skip tick (DB/Redis unavailable):',
        err instanceof Error ? err.message : ''
      );
    }
  };

  const interval = setInterval(tick, 60_000);
  console.log('[worker:scheduler] Cron scheduler active (60s interval).');
  return () => clearInterval(interval);
}
