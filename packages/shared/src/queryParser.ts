import { SourcePlatform, WorkspaceSettings } from './types';

/**
 * Splits boolean search queries (especially OR-separated multi-term queries
 * such as `"biaya admin" OR "potongan saldo"`) into clean sub-queries suitable
 * for Play Store and social media search endpoints that reject boolean syntax.
 */
export function parseSearchSubQueries(
  rawQuery: string,
  operator?: 'AND' | 'OR',
  maxTerms = 4
): string[] {
  const trimmed = (rawQuery || '').trim();
  if (!trimmed) return [];

  // Split by explicit OR outside or inside parentheses
  const orSegments = trimmed
    .split(/\s+OR\s+/i)
    .map((segment) =>
      segment
        .replace(/[()"]/g, ' ')
        .replace(/\s+AND\s+/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const term of orSegments) {
    const key = term.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(term);
    }
    if (unique.length >= maxTerms) break;
  }

  if (unique.length > 0) return unique;

  const fallback = trimmed
    .replace(/[()"]/g, ' ')
    .replace(/\s+(?:AND|OR)\s+/gi, operator === 'AND' ? ' ' : ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return fallback ? [fallback] : [];
}

export interface ChannelReadinessInfo {
  ready: boolean;
  reason: 'free_ready' | 'session_active' | 'unauthenticated' | 'disabled';
  badgeLabel: string;
}

export function getChannelReadiness(
  source: SourcePlatform,
  settings?: Partial<WorkspaceSettings> & { apifyApiToken?: string }
): ChannelReadinessInfo {
  const enabled = settings?.enabledSources;
  if (source === 'Play Store') {
    if (enabled && enabled.playStore === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return { ready: true, reason: 'free_ready', badgeLabel: 'Gratis · Siap' };
  }
  if (source === 'Jurnal (OpenAlex)') {
    if (enabled && enabled.openAlex === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return { ready: true, reason: 'free_ready', badgeLabel: 'Gratis · Siap' };
  }

  const cookies = settings?.sessionCookies || {};
  const hasApify = Boolean(settings?.apifyApiToken?.trim());

  if (source === 'X / Twitter') {
    if (enabled && enabled.twitter === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return cookies.twitter?.trim() || hasApify
      ? { ready: true, reason: 'session_active', badgeLabel: 'Sesi Aktif' }
      : { ready: false, reason: 'unauthenticated', badgeLabel: 'Belum Terhubung' };
  }
  if (source === 'Instagram') {
    if (enabled && enabled.instagram === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return cookies.instagram?.trim() || hasApify
      ? { ready: true, reason: 'session_active', badgeLabel: 'Sesi Aktif' }
      : { ready: false, reason: 'unauthenticated', badgeLabel: 'Belum Terhubung' };
  }
  if (source === 'TikTok') {
    if (enabled && enabled.tiktok === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return cookies.tiktok?.trim() || hasApify
      ? { ready: true, reason: 'session_active', badgeLabel: 'Sesi Aktif' }
      : { ready: false, reason: 'unauthenticated', badgeLabel: 'Belum Terhubung' };
  }
  if (source === 'Threads') {
    if (enabled && enabled.threads === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return cookies.threads?.trim() || hasApify
      ? { ready: true, reason: 'session_active', badgeLabel: 'Sesi Aktif' }
      : { ready: false, reason: 'unauthenticated', badgeLabel: 'Belum Terhubung' };
  }

  return { ready: true, reason: 'free_ready', badgeLabel: 'Siap' };
}
