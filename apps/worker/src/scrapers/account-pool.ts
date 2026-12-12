import {
  ChannelSyncStatus,
  SocialPlatformKey,
  SourcePlatform,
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

export async function syncWorkspaceSessionCookiesCache(): Promise<void> {
  const [settings, accounts] = await Promise.all([
    prisma.workspaceSetting.findUnique({ where: { id: 'default' } }),
    prisma.socialScraperAccount.findMany({
      orderBy: [{ createdAt: 'asc' }],
    }),
  ]);
  if (!settings) return;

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
      (row) => row.active && row.status === 'active' && row.sessionEnc.trim().length > 0
    );
    nextCookies[key] = activeRow ? activeRow.sessionEnc.trim() : '';
  }

  await prisma.workspaceSetting.update({
    where: { id: 'default' },
    data: { sessionCookies: nextCookies },
  });
}

/**
 * Selects the least-recently-used active account for a social platform (round-robin).
 * Falls back to WorkspaceSetting.sessionCookies only when no SocialScraperAccount slots exist.
 */
export async function pickSocialAccountForScrape(
  platformKey: SocialPlatformKey,
  fallbackCookies: SessionCookiesConfig,
  excludeIds?: Set<string>
): Promise<PickedSocialAccount> {
  const allRows = await prisma.socialScraperAccount.findMany({
    where: { platform: platformKey },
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

  const eligible = allRows
    .filter(
      (row) =>
        row.active &&
        row.status === 'active' &&
        row.sessionEnc.trim().length > 0 &&
        !(excludeIds && excludeIds.has(row.id))
    )
    .sort((a, b) => {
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
        data: { lastUsedAt: new Date() },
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

  const rateLimitedRow = allRows.find(
    (row) => row.active && row.status === 'rate_limited'
  );
  if (rateLimitedRow) {
    return {
      accountId: null,
      label: rateLimitedRow.label,
      cookie: '',
      hasConfiguredSlots: true,
      fallbackStatus: 'rate_limited',
      fallbackMessage:
        'Semua akun aktif sedang dibatasi sementara oleh platform. Coba lagi nanti atau tambah akun lain.',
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
  accountId: string | null;
  platformKey: SocialPlatformKey;
  status: ChannelSyncStatus;
  message: string;
  originalCookie: string;
  capturedSetCookies: string[];
}): Promise<void> {
  const {
    accountId,
    platformKey,
    status,
    message,
    originalCookie,
    capturedSetCookies,
  } = params;

  const mergedCookie =
    status === 'success' && capturedSetCookies.length > 0
      ? mergeCookieHeader(originalCookie, capturedSetCookies)
      : originalCookie;
  const cookieRotated =
    Boolean(mergedCookie) && mergedCookie !== originalCookie;

  if (!accountId) {
    if (cookieRotated) {
      const settings = await prisma.workspaceSetting.findUnique({
        where: { id: 'default' },
      });
      if (settings) {
        const current = (settings.sessionCookies || {}) as Record<
          string,
          string
        >;
        await prisma.workspaceSetting.update({
          where: { id: 'default' },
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
    await prisma.socialScraperAccount.update({
      where: { id: accountId },
      data: {
        status: 'needs_login',
        lastError: message,
      },
    });
    await syncWorkspaceSessionCookiesCache();
    return;
  }

  if (status === 'rate_limited') {
    await prisma.socialScraperAccount.update({
      where: { id: accountId },
      data: {
        status: 'rate_limited',
        lastError: message,
      },
    });
    await syncWorkspaceSessionCookiesCache();
    return;
  }

  if (status === 'success') {
    await prisma.socialScraperAccount.update({
      where: { id: accountId },
      data: {
        status: 'active',
        lastError: null,
        ...(cookieRotated ? { sessionEnc: encryptSecret(mergedCookie) } : {}),
      },
    });
    if (cookieRotated) {
      await syncWorkspaceSessionCookiesCache();
    }
  }
}
