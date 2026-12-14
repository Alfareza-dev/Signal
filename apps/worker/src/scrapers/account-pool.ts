import {
  ChannelSyncStatus,
  mergeStoredSocialSession,
  SocialPlatformKey,
  SourcePlatform,
  StoredSocialCookie,
} from '@signal/shared';
import { decryptSecret, encryptSecret } from '../common/secret-crypto';
import { prisma } from '../prisma';
import { SessionCookiesConfig } from './types';

export interface PickedSocialAccount {
  accountId: string | null;
  label: string | null;
  cookie: string;
  hasConfiguredSlots: boolean;
  fallbackStatus?: ChannelSyncStatus;
  fallbackMessage?: string;
}

export function mapSourcePlatformToSocialKey(
  platform: SourcePlatform
): SocialPlatformKey | null {
  if (platform === 'X / Twitter') return 'twitter';
  if (platform === 'Instagram') return 'instagram';
  if (platform === 'TikTok') return 'tiktok';
  if (platform === 'Threads') return 'threads';
  if (platform === 'Facebook') return 'facebook';
  return null;
}

/**
 * Merges incoming Set-Cookie response headers into a serialized Cookie request header.
 */
export function mergeCookieHeader(
  existingCookie: string,
  setCookieHeaders: string[]
): string {
  const jar = new Map<string, string>();
  for (const part of existingCookie.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (name && val) {
      jar.set(name, val);
    }
  }

  for (const header of setCookieHeaders) {
    const firstSegment = header.split(';')[0]?.trim();
    if (!firstSegment) continue;
    const eqIdx = firstSegment.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = firstSegment.slice(0, eqIdx).trim();
    const val = firstSegment.slice(eqIdx + 1).trim();
    const lowerHeader = header.toLowerCase();
    if (
      !val ||
      val === 'deleted' ||
      lowerHeader.includes('max-age=0')
    ) {
      continue;
    }
    if (name) {
      jar.set(name, val);
    }
  }

  return Array.from(jar.entries())
    .map(([name, val]) => `${name}=${val}`)
    .join('; ');
}

export function computeRateLimitCooldownMs(
  consecutiveFailures: number,
  retryAfterMs?: number
): number {
  const tierMinutes =
    consecutiveFailures <= 1 ? 15 : consecutiveFailures === 2 ? 45 : 120;
  const baseMs = tierMinutes * 60_000;
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return Math.min(180 * 60_000, Math.max(baseMs, retryAfterMs));
  }
  return baseMs;
}

export async function syncWorkspaceSessionCookiesCache(
  userId: string
): Promise<void> {
  if (!userId) return;
  const [settings, accounts] = await Promise.all([
    prisma.workspaceSetting.findUnique({ where: { userId } }),
    prisma.socialScraperAccount.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'asc' }],
    }),
  ]);
  if (!settings) return;

  const now = new Date();
  const existing = (settings.sessionCookies || {}) as Record<string, unknown>;
  const nextCookies: Record<string, string> = {
    twitter: '',
    instagram: '',
    tiktok: '',
    threads: '',
    facebook: '',
  };

  for (const key of Object.keys(nextCookies) as SocialPlatformKey[]) {
    const platformRows = accounts.filter((row) => row.platform === key);
    if (platformRows.length === 0) {
      const legacyVal =
        typeof existing[key] === 'string' ? (existing[key] as string).trim() : '';
      try {
        nextCookies[key] = legacyVal ? encryptSecret(decryptSecret(legacyVal)) : '';
      } catch {
        nextCookies[key] = '';
      }
      continue;
    }
    const activeRow = platformRows.find(
      (row) =>
        row.active &&
        row.sessionEnc.trim().length > 0 &&
        (row.status === 'active' ||
          (row.status === 'rate_limited' &&
            row.cooldownUntil != null &&
            row.cooldownUntil.getTime() <= now.getTime()))
    );
    nextCookies[key] = activeRow ? activeRow.sessionEnc.trim() : '';
  }

  await prisma.workspaceSetting.update({
    where: { userId },
    data: { sessionCookies: nextCookies },
  });
}

/**
 * Selects the least-recently-used active account for a social platform (round-robin) owned by userId.
 * Automatically recovers rate-limited accounts whose cooldownUntil has elapsed.
 * Falls back to WorkspaceSetting.sessionCookies only when no SocialScraperAccount slots exist for that user.
 */
export async function pickSocialAccountForScrape(
  userId: string,
  platformKey: SocialPlatformKey,
  fallbackCookies: SessionCookiesConfig,
  excludeIds?: Set<string>
): Promise<PickedSocialAccount> {
  if (!userId) {
    return {
      accountId: null,
      label: null,
      cookie: '',
      hasConfiguredSlots: false,
      fallbackStatus: 'skipped_unauthenticated',
      fallbackMessage: 'Pemilik project tidak ditemukan untuk memilih akun media sosial.',
    };
  }
  const allRows = await prisma.socialScraperAccount.findMany({
    where: { userId, platform: platformKey },
    orderBy: [{ createdAt: 'asc' }],
  });

  if (allRows.length === 0) {
    let fallbackCookie = '';
    try {
      fallbackCookie = decryptSecret(fallbackCookies[platformKey]);
    } catch {
      fallbackCookie = '';
    }
    return {
      accountId: null,
      label: null,
      cookie: fallbackCookie,
      hasConfiguredSlots: false,
    };
  }

  const now = new Date();
  const isCooldownExpired = (row: (typeof allRows)[number]) =>
    row.status === 'rate_limited' &&
    row.cooldownUntil != null &&
    row.cooldownUntil.getTime() <= now.getTime();

  const eligible = allRows
    .filter(
      (row) =>
        row.active &&
        (row.status === 'active' || isCooldownExpired(row)) &&
        row.sessionEnc.trim().length > 0 &&
        !(excludeIds && excludeIds.has(row.id))
    )
    .sort((a, b) => {
      // Prefer healthy active accounts before just-recovered cooldown accounts
      const aRecovered = isCooldownExpired(a) ? 1 : 0;
      const bRecovered = isCooldownExpired(b) ? 1 : 0;
      if (aRecovered !== bRecovered) return aRecovered - bRecovered;
      if (!a.lastUsedAt && !b.lastUsedAt) {
        return a.createdAt.getTime() - b.createdAt.getTime();
      }
      if (!a.lastUsedAt) return -1;
      if (!b.lastUsedAt) return 1;
      return a.lastUsedAt.getTime() - b.lastUsedAt.getTime();
    });

  for (const candidate of eligible) {
    let cookie = '';
    try {
      cookie = decryptSecret(candidate.sessionEnc);
    } catch {
      continue;
    }
    if (!cookie) continue;
    await prisma.socialScraperAccount
      .update({
        where: { id: candidate.id },
        data: {
          lastUsedAt: now,
          ...(isCooldownExpired(candidate)
            ? { status: 'active', cooldownUntil: null }
            : {}),
        },
      })
      .catch(() => undefined);
    return {
      accountId: candidate.id,
      label: candidate.label,
      cookie,
      hasConfiguredSlots: true,
    };
  }

  const needsLoginRow = allRows.find(
    (row) => row.active && row.status === 'needs_login'
  );
  if (needsLoginRow) {
    return {
      accountId: null,
      label: needsLoginRow.label,
      cookie: '',
      hasConfiguredSlots: true,
      fallbackStatus: 'session_expired',
      fallbackMessage:
        'Sesi akun perlu login ulang. Hubungkan ulang di Pengaturan > Sumber Data.',
    };
  }

  const rateLimitedRows = allRows.filter(
    (row) => row.active && row.status === 'rate_limited'
  );
  if (rateLimitedRows.length > 0) {
    const earliest = rateLimitedRows
      .filter((r) => r.cooldownUntil != null)
      .sort(
        (a, b) =>
          (a.cooldownUntil?.getTime() ?? Infinity) -
          (b.cooldownUntil?.getTime() ?? Infinity)
      )[0];
    const remainingMins =
      earliest?.cooldownUntil != null
        ? Math.max(
            1,
            Math.ceil((earliest.cooldownUntil.getTime() - now.getTime()) / 60_000)
          )
        : null;
    return {
      accountId: null,
      label: rateLimitedRows[0].label,
      cookie: '',
      hasConfiguredSlots: true,
      fallbackStatus: 'rate_limited',
      fallbackMessage: remainingMins
        ? `Semua akun aktif sedang jeda pemulihan (~${remainingMins} menit lagi). Tambah akun cadangan atau coba lagi setelah jeda.`
        : 'Semua akun aktif sedang dibatasi sementara oleh platform. Coba lagi nanti atau tambah akun lain.',
    };
  }

  return {
    accountId: null,
    label: null,
    cookie: '',
    hasConfiguredSlots: true,
    fallbackStatus: 'skipped_unauthenticated',
    fallbackMessage: 'Belum ada akun aktif terhubung di Pengaturan > Sumber Data.',
  };
}

export async function reportSocialAccountOutcome(params: {
  userId: string;
  accountId: string | null;
  platformKey: SocialPlatformKey;
  status: ChannelSyncStatus;
  message: string;
  originalCookie: string;
  capturedSetCookies: string[];
  updatedCookies?: StoredSocialCookie[];
  retryAfterMs?: number;
}): Promise<void> {
  const {
    userId,
    accountId,
    platformKey,
    status,
    message,
    originalCookie,
    capturedSetCookies,
    updatedCookies,
    retryAfterMs,
  } = params;

  const hasCapturedUpdates =
    capturedSetCookies.length > 0 ||
    (Array.isArray(updatedCookies) && updatedCookies.length > 0);
  const mergedCookie =
    status === 'success' && hasCapturedUpdates
      ? mergeStoredSocialSession(
          originalCookie,
          capturedSetCookies,
          updatedCookies
        )
      : originalCookie;
  const cookieRotated =
    Boolean(mergedCookie) && mergedCookie !== originalCookie;

  if (!accountId) {
    if (cookieRotated && userId) {
      const settings = await prisma.workspaceSetting.findUnique({
        where: { userId },
      });
      if (settings) {
        const current = (settings.sessionCookies || {}) as Record<
          string,
          string
        >;
        await prisma.workspaceSetting.update({
          where: { userId },
          data: {
            sessionCookies: {
              ...current,
              [platformKey]: encryptSecret(mergedCookie),
            },
          },
        });
      }
    }
    return;
  }

  if (status === 'session_expired') {
    await prisma.socialScraperAccount.updateMany({
      where: { id: accountId, userId },
      data: {
        status: 'needs_login',
        lastError: message,
        cooldownUntil: null,
      },
    });
    await syncWorkspaceSessionCookiesCache(userId);
    return;
  }

  if (status === 'rate_limited') {
    const existing = await prisma.socialScraperAccount.findFirst({
      where: { id: accountId, userId },
      select: { consecutiveFailures: true },
    });
    if (!existing) return;
    const nextFailures = (existing.consecutiveFailures ?? 0) + 1;
    const cooldownMs = computeRateLimitCooldownMs(nextFailures, retryAfterMs);
    const cooldownUntil = new Date(Date.now() + cooldownMs);
    await prisma.socialScraperAccount.updateMany({
      where: { id: accountId, userId },
      data: {
        status: 'rate_limited',
        lastError: message,
        consecutiveFailures: nextFailures,
        cooldownUntil,
      },
    });
    await syncWorkspaceSessionCookiesCache(userId);
    return;
  }

  if (status === 'success') {
    await prisma.socialScraperAccount.updateMany({
      where: { id: accountId, userId },
      data: {
        status: 'active',
        lastError: null,
        cooldownUntil: null,
        consecutiveFailures: 0,
        ...(cookieRotated ? { sessionEnc: encryptSecret(mergedCookie) } : {}),
      },
    });
    if (cookieRotated) {
      await syncWorkspaceSessionCookiesCache(userId);
    }
  }
}
