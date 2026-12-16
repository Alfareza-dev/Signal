import { Queue } from 'bullmq';
import { isMissingSchemaTableError, prisma } from './prisma';
import { ScrapeJobData } from './queues/scrape.queue';

interface KeywordScheduleJson {
  enabled?: boolean;
  scheduleStatus?: 'active' | 'paused';
  date?: string;
  time?: string;
  frequency?: 'Per Jam' | 'Sekali' | 'Harian' | 'Mingguan';
}

function resolveIanaTimeZone(rawTz?: string): string {
  const s = (rawTz || '').toLowerCase();
  if (s.includes('makassar') || s.includes('wita')) return 'Asia/Makassar';
  if (s.includes('jayapura') || s.includes('wit')) return 'Asia/Jayapura';
  return 'Asia/Jakarta';
}

function formatNowInTimeZone(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const dateStr = `${get('year')}-${get('month')}-${get('day')}`;
  const hourStr = get('hour');
  return { dateStr, hourStr };
}

export function startKeywordScheduler(
  scrapeQueue: Queue<ScrapeJobData> | null
) {
  let missingSchemaWarned = false;

  const tick = async () => {
    if (!scrapeQueue) return;

    try {
      const keywords = await prisma.keyword.findMany({
        include: {
          version: {
            select: {
              project: { select: { ownerId: true } },
            },
          },
        },
      });
      const ownerIds = Array.from(
        new Set(keywords.map((k) => k.version.project.ownerId).filter(Boolean))
      );
      const settingsRows =
        ownerIds.length > 0
          ? await prisma.workspaceSetting.findMany({
              where: { userId: { in: ownerIds } },
            })
          : [];
      const settingsByUserId = new Map(
        settingsRows.map((row) => [row.userId, row])
      );

      if (missingSchemaWarned) {
        missingSchemaWarned = false;
        console.log(
          '[worker:scheduler] Tabel database terdeteksi, penjadwal aktif kembali.'
        );
      }

      const now = new Date();
      for (const kw of keywords) {
        const sched = (kw.schedule || {}) as KeywordScheduleJson;
        const isActive =
          sched.enabled === true || sched.scheduleStatus === 'active';
        if (!isActive) continue;

        if (kw.syncStatus === 'running' || kw.syncStatus === 'queued') continue;

        const userSetting = settingsByUserId.get(kw.version.project.ownerId);
        const timeZone = resolveIanaTimeZone(userSetting?.schedulerTimezone);
        const defaultTime = userSetting?.schedulerDefaultTime || '09:00';
        const maxRetries = userSetting?.maxRetries ?? 3;
        const { dateStr, hourStr } = formatNowInTimeZone(now, timeZone);
        const currentHourKey = `${dateStr}T${hourStr}`;

        // Dedupe BullMQ via jobId hanya bertahan selama job selesai masih
        // tersimpan (removeOnComplete: 50). Saat job lain menggesernya, tick
        // berikutnya di jam yang sama akan menjadwalkan ulang keyword ini.
        // Lewati keyword yang sudah selesai sinkron pada jam berjalan.
        if (kw.lastSyncedAt) {
          const last = formatNowInTimeZone(kw.lastSyncedAt, timeZone);
          if (`${last.dateStr}T${last.hourStr}` === currentHourKey) continue;
        }

        const targetTime = sched.time || defaultTime;
        const freq = sched.frequency || 'Harian';
        if (freq !== 'Per Jam' && hourStr !== targetTime.slice(0, 2)) continue;
        if (freq === 'Sekali' && sched.date && sched.date !== dateStr) {
          continue;
        }
        if (freq === 'Mingguan' && sched.date) {
          const anchorDay = new Date(`${sched.date}T00:00:00Z`).getUTCDay();
          const todayDay = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
          if (!Number.isNaN(anchorDay) && anchorDay !== todayDay) {
            continue;
          }
        }

        const dedupeJobId = `sched-${kw.id}-${currentHourKey}`;
        await scrapeQueue.add(
          'sync-keyword',
          { type: 'sync-keyword', keywordId: kw.id },
          {
            jobId: dedupeJobId,
            attempts: Math.max(1, maxRetries),
            backoff: { type: 'exponential', delay: 2000 },
            removeOnComplete: 50,
            removeOnFail: 100,
          }
        );
      }
    } catch (err) {
      if (isMissingSchemaTableError(err)) {
        if (!missingSchemaWarned) {
          missingSchemaWarned = true;
          console.warn(
            '[worker:scheduler] Tabel database belum tersedia (migrasi belum dijalankan). Jalankan "pnpm db:migrate && pnpm db:seed" di root project.'
          );
        }
        return;
      }
      console.warn(
        '[worker:scheduler] Lewati siklus jadwal:',
        err instanceof Error ? err.message : ''
      );
    }
  };

  const interval = setInterval(tick, 60_000);
  console.log('[worker:scheduler] Penjadwal keyword aktif (interval 60 detik).');
  return () => clearInterval(interval);
}
