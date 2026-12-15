import { Keyword, Prisma } from '@prisma/client';
import { KeywordChannelSyncReport } from '@signal/shared';
import { PrismaService } from '../prisma/prisma.service';

export function clampTimeoutSeconds(raw?: number | null): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 60;
  return Math.min(300, Math.max(15, Math.round(num)));
}

export function clampTargetPerChannel(raw?: number | null): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 25;
  return Math.min(500, Math.max(1, Math.round(num)));
}

/**
 * Resets keywords stuck in `syncStatus = 'running'` longer than
 * `(activeSourceCount * timeoutSeconds) + 45` seconds back to `'idle'`.
 */
export async function recoverStaleRunningKeywords<
  T extends Pick<
    Keyword,
    | 'id'
    | 'sources'
    | 'timeoutSeconds'
    | 'syncStatus'
    | 'syncStartedAt'
    | 'lastSyncedAt'
    | 'createdAt'
    | 'lastSyncReport'
  > & { versionId?: string },
>(prisma: PrismaService, keywords: T[]): Promise<T[]> {
  const nowMs = Date.now();
  const staleUpdates: Promise<unknown>[] = [];

  const isInFlight = (st?: string | null) =>
    st === 'running' || st === 'queued';

  const runningPerVersion = new Map<string, number>();
  for (const kw of keywords) {
    if (isInFlight(kw.syncStatus)) {
      const vKey = kw.versionId || '__single__';
      runningPerVersion.set(vKey, (runningPerVersion.get(vKey) || 0) + 1);
    }
  }

  const next = keywords.map((kw) => {
    if (!isInFlight(kw.syncStatus)) return kw;

    const sourcesList = Array.isArray(kw.sources) ? kw.sources : [];
    const activeSourcesCount = Math.max(1, sourcesList.length);
    const timeoutSec = clampTimeoutSeconds(kw.timeoutSeconds);
    const siblingMultiplier = Math.max(
      1,
      runningPerVersion.get(kw.versionId || '__single__') || 1
    );
    const staleThresholdMs =
      siblingMultiplier * (activeSourcesCount * timeoutSec + 45) * 1000;
    const anchorDate = kw.syncStartedAt || kw.lastSyncedAt || kw.createdAt;
    const elapsedMs = nowMs - new Date(anchorDate).getTime();

    if (elapsedMs <= staleThresholdMs) {
      return kw;
    }

    const existingReports = Array.isArray(kw.lastSyncReport)
      ? (kw.lastSyncReport as unknown as KeywordChannelSyncReport[])
      : [];
    const recoveryReport: KeywordChannelSyncReport = {
      source: 'system',
      channel: 'system',
      status: 'cancelled',
      collectedCount: 0,
      addedCount: 0,
      message: 'Dihentikan otomatis karena melebihi batas waktu maksimum',
      syncedAt: new Date().toISOString(),
    };
    const nextReports = [...existingReports, recoveryReport];

    staleUpdates.push(
      prisma.scrapeLog
        .updateMany({
          where: { keywordId: kw.id, status: 'running' },
          data: {
            status: 'cancelled',
            message: 'Dihentikan otomatis karena melebihi batas waktu maksimum',
            errorMessage: 'Melebihi batas waktu maksimum',
            finishedAt: new Date(),
          },
        })
        .catch(() => undefined)
    );
    staleUpdates.push(
      prisma.keyword
        .updateMany({
          where: { id: kw.id, syncStatus: { in: ['running', 'queued'] } },
          data: {
            syncStatus: 'idle',
            syncStartedAt: null,
            lastSyncReport: nextReports as unknown as Prisma.InputJsonValue,
          },
        })
        .catch(() => undefined)
    );

    return {
      ...kw,
      syncStatus: 'idle',
      syncStartedAt: null,
      lastSyncReport: nextReports as unknown as Prisma.JsonValue,
    };
  });

  if (staleUpdates.length > 0) {
    await Promise.all(staleUpdates);
  }

  return next;
}
