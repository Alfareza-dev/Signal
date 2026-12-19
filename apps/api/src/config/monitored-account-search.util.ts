import gplay from 'google-play-scraper';
import {
  MonitoredAccountSearchCandidate,
  SocialPlatformKey,
  SourcePlatform,
} from '@signal/shared';

export type SingleSearchablePlatformKey = 'playstore' | SocialPlatformKey;
export type SearchablePlatformKey = 'all_social' | SingleSearchablePlatformKey;

const PLATFORM_DISPLAY_NAMES: Record<SingleSearchablePlatformKey, SourcePlatform> = {
  playstore: 'Play Store',
  tiktok: 'TikTok',
  twitter: 'X / Twitter',
  instagram: 'Instagram',
  threads: 'Threads',
  facebook: 'Facebook',
};

const RESERVED_SOCIAL_SEGMENTS = new Set([
  'p',
  'reel',
  'reels',
  'stories',
  'story',
  'story.php',
  'explore',
  'accounts',
  'direct',
  'search',
  'home',
  'i',
  'intent',
  'hashtag',
  'tag',
  'tags',
  'discover',
  'share',
  'video',
  'videos',
  'posts',
  'photos',
  'photo',
  'events',
  'groups',
  'pages',
  'public',
  'permalink.php',
  'profile.php',
  'music',
  'login',
  'signup',
  'setting',
  'settings',
  'notifications',
  'messages',
  'web',
  'watch',
]);

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const METADATA_CRAWLER_USER_AGENT =
  'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
const TIKTOK_SSR_USER_AGENT = 'facebookexternalhit/1.1';
const TIKTOK_MOBILE_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const GENERIC_AVATAR_PATTERNS = [
  'static.cdninstagram.com/rsrc.php',
  '/rsrc.php',
  'tiktok-logo/logo.png',
  'lf16-tiktok-common',
  'abs.twimg.com/x-web/assets/og/default-og',
  'default_avatar',
  'musically-maliva-obj/1594805258216454',
  'default_profile',
  'anon_user',
  'default-og',
];

const ALLOWED_AVATAR_CDN_DOMAINS = [
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokv.com',
  'ibyteimg.com',
  'muscdn.com',
  'cdninstagram.com',
  'fbcdn.net',
  'fbsbx.com',
  'lookaside.fbsbx.com',
  'twimg.com',
  'threads.net',
  'googleusercontent.com',
];

interface CachedAvatarEntry {
  buffer: Buffer;
  contentType: string;
  expiresAt: number;
}

const AVATAR_MEMORY_CACHE = new Map<string, CachedAvatarEntry>();
const AVATAR_CACHE_TTL_MS = 60 * 60 * 1000;
const AVATAR_CACHE_MAX_ENTRIES = 300;

export function isAllowedAvatarCdnUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_AVATAR_CDN_DOMAINS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    );
  } catch {
    return false;
  }
}

function getCdnRefererForHost(hostname: string): string | undefined {
  const lower = hostname.toLowerCase();
  if (
    lower.includes('tiktokcdn') ||
    lower.includes('tiktokv') ||
    lower.includes('ibyteimg') ||
    lower.includes('muscdn')
  ) {
    return 'https://www.tiktok.com/';
  }
  if (lower.includes('fbsbx')) {
    return 'https://www.facebook.com/';
  }
  if (lower.includes('cdninstagram') || lower.includes('fbcdn')) {
    return 'https://www.facebook.com/';
  }
  if (lower.includes('twimg')) {
    return 'https://x.com/';
  }
  if (lower.includes('threads.net')) {
    return 'https://www.threads.net/';
  }
  return undefined;
}

export async function fetchAvatarBuffer(
  rawUrl: string,
  timeoutMs = 3000,
  maxBytes = 350 * 1024
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!isAllowedAvatarCdnUrl(rawUrl)) return null;

  const cached = AVATAR_MEMORY_CACHE.get(rawUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return { buffer: cached.buffer, contentType: cached.contentType };
  }
  if (cached) {
    AVATAR_MEMORY_CACHE.delete(rawUrl);
  }

  let referer: string | undefined;
  try {
    referer = getCdnRefererForHost(new URL(rawUrl).hostname);
  } catch {
    referer = undefined;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Follow redirects by hand so every hop stays on the CDN allowlist: a
    // redirector on an allowed host must not steer this public endpoint
    // to internal addresses (SSRF).
    let currentUrl = rawUrl;
    let res: Response | null = null;
    for (let hop = 0; hop <= 3; hop++) {
      res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          ...(referer ? { Referer: referer } : {}),
        },
      });
      if (res.status < 300 || res.status >= 400) break;
      const location = res.headers.get('location');
      if (!location) return null;
      const nextUrl = new URL(location, currentUrl).toString();
      if (!isAllowedAvatarCdnUrl(nextUrl)) return null;
      currentUrl = nextUrl;
      res = null;
    }
    if (!res || !res.ok) return null;

    const rawCt = (res.headers.get('content-type') || '').toLowerCase();
    const contentType = rawCt.split(';')[0].trim();
    if (!contentType.startsWith('image/')) return null;

    const contentLength = Number(res.headers.get('content-length') || '0');
    if (contentLength > maxBytes) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > maxBytes) return null;

    if (AVATAR_MEMORY_CACHE.size >= AVATAR_CACHE_MAX_ENTRIES) {
      const oldestKey = AVATAR_MEMORY_CACHE.keys().next().value;
      if (oldestKey) AVATAR_MEMORY_CACHE.delete(oldestKey);
    }
    AVATAR_MEMORY_CACHE.set(rawUrl, {
      buffer: buf,
      contentType,
      expiresAt: Date.now() + AVATAR_CACHE_TTL_MS,
    });

    return { buffer: buf, contentType };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveStableAvatarUrl(
  rawUrl: string | undefined
): Promise<string | undefined> {
  if (!rawUrl) return undefined;
  if (rawUrl.startsWith('data:image/')) return rawUrl;
  if (
    rawUrl.startsWith('/api/v1/config/avatar-proxy') ||
    rawUrl.startsWith('/config/avatar-proxy')
  ) {
    return rawUrl;
  }
  if (isAllowedAvatarCdnUrl(rawUrl)) {
    return `/api/v1/config/avatar-proxy?url=${encodeURIComponent(rawUrl)}`;
  }
  return rawUrl;
}

export function formatFollowerCountId(count: number | undefined | null): string | null {
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) {
    return null;
  }
  if (count >= 1_000_000) {
    const val = (count / 1_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',');
    return `${val} Jt pengikut`;
  }
  if (count >= 1_000) {
    const val = (count / 1_000).toFixed(1).replace(/\.0$/, '').replace('.', ',');
    return `${val} Rb pengikut`;
  }
  return `${Math.round(count)} pengikut`;
}

export function buildSocialSubtitle(opts: {
  platformName: string;
  followersCount?: number | null;
  bio?: string | null;
  verified?: boolean;
}): string {
  const parts: string[] = [];
  const fText = formatFollowerCountId(opts.followersCount);
  if (fText) parts.push(fText);

  const cleanBio = (opts.bio || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleanBio) {
    parts.push(cleanBio.length > 52 ? `${cleanBio.slice(0, 49)}...` : cleanBio);
  } else if (opts.verified && fText) {
    parts.push('Akun resmi');
  } else if (opts.verified) {
    parts.push(`Akun resmi ${opts.platformName}`);
  }

  return parts.length > 0 ? parts.join(' · ') : opts.platformName;
}

function upgradeTwitterAvatarResolution(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  return rawUrl.replace(/_normal(\.[a-z0-9]+)(\?.*)?$/i, '_200x200$1$2');
}

function parseFollowerFromOgDescription(desc: string | undefined): number | null {
  if (!desc) return null;
  const m = desc.match(
    /([\d.,]+)\s*([KMB]|Rb|Jt)?\s*(?:Followers|Pengikut|Likes|Suka|orang menyukai)/i
  );
  if (!m) return null;
  const num = Number.parseFloat(m[1].replace(/,/g, '.'));
  if (!Number.isFinite(num)) return null;
  const suffix = (m[2] || '').toUpperCase();
  if (suffix === 'M' || suffix === 'JT') return Math.round(num * 1_000_000);
  if (suffix === 'K' || suffix === 'RB') return Math.round(num * 1_000);
  if (suffix === 'B') return Math.round(num * 1_000_000_000);
  return Math.round(num);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .trim();
}

function getHeadSection(html: string): string {
  const headEnd = html.indexOf('</head>');
  if (headEnd !== -1) {
    return html.slice(0, headEnd + 7);
  }
  return html.slice(0, 350000);
}

function extractMetaContent(html: string, key: string): string | undefined {
  const scope = getHeadSection(html);
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m1 = scope.match(
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
      'i'
    )
  );
  if (m1?.[1]) return decodeHtmlEntities(m1[1]);
  const m2 = scope.match(
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`,
      'i'
    )
  );
  return m2?.[1] ? decodeHtmlEntities(m2[1]) : undefined;
}

function sanitizeAvatarUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = decodeHtmlEntities(rawUrl.replace(/\\u002F/g, '/')).trim();
  if (!trimmed.startsWith('http')) return undefined;
  const lower = trimmed.toLowerCase();
  if (GENERIC_AVATAR_PATTERNS.some((p) => lower.includes(p))) {
    return undefined;
  }
  return trimmed;
}

export function normalizeSearchablePlatform(
  rawPlatform: string | undefined
): SearchablePlatformKey | null {
  const clean = (rawPlatform || '').trim().toLowerCase();
  if (
    clean === 'all_social' ||
    clean === 'all-social' ||
    clean === 'semua medsos' ||
    clean === 'semua_medsos'
  ) {
    return 'all_social';
  }
  if (
    clean === 'playstore' ||
    clean === 'play store' ||
    clean === 'google play' ||
    clean === 'google play store'
  ) {
    return 'playstore';
  }
  if (clean === 'tiktok') return 'tiktok';
  if (clean === 'twitter' || clean === 'x' || clean === 'x / twitter') {
    return 'twitter';
  }
  if (clean === 'instagram') return 'instagram';
  if (clean === 'threads') return 'threads';
  if (clean === 'facebook' || clean === 'fb' || clean === 'meta facebook') {
    return 'facebook';
  }
  return null;
}

export function getPlatformDisplayName(
  platform: SingleSearchablePlatformKey
): SourcePlatform {
  return PLATFORM_DISPLAY_NAMES[platform];
}

export function extractPlayStorePackageId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (
    /play\.google\.com/i.test(trimmed) ||
    /[?&]id=/i.test(trimmed) ||
    /^https?:\/\//i.test(trimmed)
  ) {
    try {
      const url = new URL(
        /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
      );
      const idParam = url.searchParams.get('id')?.trim();
      if (idParam && /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/.test(idParam)) {
        return idParam;
      }
    } catch {
      const match = trimmed.match(
        /[?&]id=([a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+)/
      );
      if (match?.[1]) return match[1];
    }
  }

  return null;
}

function isLikelyPackageId(value: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/.test(value.trim());
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function searchPlayStoreCandidates(
  rawQuery: string
): Promise<MonitoredAccountSearchCandidate[]> {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];

  const extractedId = extractPlayStorePackageId(trimmed);
  const query = extractedId || trimmed;
  if (query.length < 2) return [];

  const results: MonitoredAccountSearchCandidate[] = [];
  const seen = new Set<string>();
  const pushCandidate = (candidate: MonitoredAccountSearchCandidate) => {
    const key = candidate.identifier.toLowerCase();
    if (!candidate.identifier || seen.has(key)) return;
    seen.add(key);
    results.push(candidate);
  };

  const lookLikePkg = Boolean(extractedId) || isLikelyPackageId(query);

  const [exactAppRes, searchListRes] = await Promise.allSettled([
    lookLikePkg
      ? withTimeout(gplay.app({ appId: query, lang: 'id', country: 'id' }), 3500)
      : Promise.resolve(null),
    withTimeout(
      gplay.search({ term: query, num: 6, lang: 'id', country: 'id' }),
      3500
    ),
  ]);

  if (exactAppRes.status === 'fulfilled' && exactAppRes.value?.appId) {
    const app = exactAppRes.value;
    pushCandidate({
      identifier: app.appId,
      displayName: app.title || app.appId,
      subtitle: app.developer || 'Google Play Store',
      platform: 'Play Store',
      avatarUrl: app.icon || undefined,
      verified: true,
      resolved: true,
    });
  }

  if (
    searchListRes.status === 'fulfilled' &&
    Array.isArray(searchListRes.value)
  ) {
    for (const app of searchListRes.value) {
      if (results.length >= 6) break;
      if (!app?.appId) continue;
      pushCandidate({
        identifier: app.appId,
        displayName: app.title || app.appId,
        subtitle: app.developer || 'Google Play Store',
        platform: 'Play Store',
        avatarUrl: app.icon || undefined,
        verified: true,
        resolved: true,
      });
    }
  }

  if (extractedId && results.length === 0) {
    pushCandidate({
      identifier: extractedId,
      displayName: extractedId,
      subtitle: 'Google Play Store',
      platform: 'Play Store',
      verified: false,
      resolved: false,
    });
  }

  return results.slice(0, 6);
}

export function normalizeSocialQuery(rawInput: string): {
  searchTerm: string;
  cleanHandle: string;
} {
  const collapsed = rawInput.trim().replace(/\s+/g, ' ');
  if (!collapsed) return { searchTerm: '', cleanHandle: '' };

  const looksLikeUrl =
    /^https?:\/\//i.test(collapsed) ||
    /^(?:www\.|m\.|mbasic\.|web\.)?(?:instagram\.com|tiktok\.com|x\.com|twitter\.com|threads\.net|threads\.com|facebook\.com|fb\.com)\//i.test(
      collapsed
    );

  if (looksLikeUrl) {
    try {
      const parsed = new URL(
        /^https?:\/\//i.test(collapsed) ? collapsed : `https://${collapsed}`
      );
      const segments = parsed.pathname
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const seg of segments) {
        const cleanSeg = seg.replace(/^@+/, '').replace(/[^a-zA-Z0-9._-]/g, '');
        if (!cleanSeg) continue;
        if (RESERVED_SOCIAL_SEGMENTS.has(cleanSeg.toLowerCase())) continue;
        return {
          searchTerm: cleanSeg,
          cleanHandle: cleanSeg,
        };
      }
    } catch {
      // fall back to text parsing
    }
  }

  const noAt = collapsed.replace(/^@+/, '').trim();
  const cleanHandle = noAt.replace(/\s+/g, '').replace(/[^a-zA-Z0-9._-]/g, '');
  return {
    searchTerm: noAt,
    cleanHandle,
  };
}

export function cleanSocialHandle(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '');
  if (cleaned.length < 2 || cleaned.length > 40) return null;
  if (RESERVED_SOCIAL_SEGMENTS.has(cleaned.toLowerCase())) return null;
  return cleaned;
}

function isGenericPlatformTitle(
  rawTitle: string,
  platformName: string,
  handle = ''
): boolean {
  const lower = rawTitle.trim().toLowerCase();
  if (!lower) return true;
  // Allow literal handle brand names (e.g. "TikTok" for @tiktok, "Instagram" for @instagram)
  const cleanHandleLower = handle.replace(/^@+/, '').trim().toLowerCase();
  if (cleanHandleLower && lower === cleanHandleLower) {
    return false;
  }
  if (
    lower === platformName.toLowerCase() ||
    lower === 'x' ||
    lower === 'twitter' ||
    lower === 'instagram' ||
    lower === 'threads' ||
    lower === 'tiktok' ||
    lower === 'facebook' ||
    lower === 'tiktok - make your day' ||
    lower === 'login • instagram' ||
    lower === 'log into facebook' ||
    lower === 'log in to facebook' ||
    lower === 'masuk facebook'
  ) {
    return true;
  }
  const blockedFragments = [
    'log in',
    'login',
    'masuk',
    'make your day',
    'visit tiktok',
    'kunjungi tiktok',
    'page not found',
    'halaman tidak ditemukan',
    'x (formerly twitter)',
    'sign up for x',
    'sign in to x',
    'join threads',
    'konten tidak tersedia',
    'welcome back',
    'create an account',
  ];
  return blockedFragments.some((frag) => lower.includes(frag));
}

function cleanProfileOgTitle(
  rawTitle: string | undefined,
  handle: string,
  platformName: string
): string | null {
  if (!rawTitle) return null;
  const trimmed = decodeHtmlEntities(rawTitle).trim();
  if (!trimmed || isGenericPlatformTitle(trimmed, platformName, handle)) {
    return null;
  }

  const stripped = trimmed
    .replace(/\s*[•·|]\s*.*$/u, '')
    .replace(new RegExp(`\\(@?${handle}\\)`, 'i'), '')
    .replace(/\(@[^)]+\)/g, '')
    .replace(/\s+(?:on|di)\s+(?:Instagram|Threads|TikTok|X|Twitter)\b.*$/i, '')
    .trim();

  if (!stripped || isGenericPlatformTitle(stripped, platformName, handle)) {
    return null;
  }
  return stripped;
}

function isTikTokUserVerified(u: Record<string, unknown> | undefined | null): boolean {
  if (!u || typeof u !== 'object') return false;
  return Boolean(
    u.verified === true ||
      u.is_verified === true ||
      Number(u.verificationType ?? u.verification_type ?? 0) > 0 ||
      (typeof u.customVerify === 'string' && u.customVerify.trim().length > 0) ||
      (typeof u.custom_verify === 'string' && u.custom_verify.trim().length > 0) ||
      (typeof u.enterpriseVerifyReason === 'string' &&
        u.enterpriseVerifyReason.trim().length > 0) ||
      (typeof u.enterprise_verify_reason === 'string' &&
        u.enterprise_verify_reason.trim().length > 0)
  );
}

function extractVerifiedForUsernameFromHtml(
  html: string,
  safeHandle: string
): boolean {
  if (!html) return false;
  const escaped = safeHandle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const userRe = new RegExp(`"username"\\s*:\\s*"${escaped}"`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = userRe.exec(html)) !== null) {
    const start = Math.max(0, match.index - 600);
    const end = Math.min(html.length, match.index + 2200);
    const beforeSlice = html.slice(start, match.index);
    const afterSlice = html.slice(match.index + match[0].length, end);

    // Ensure we don't cross into a different user object's username
    const nextUserIdx = afterSlice.search(/"username"\s*:\s*"/i);
    const boundedAfter =
      nextUserIdx >= 0 ? afterSlice.slice(0, nextUserIdx) : afterSlice;
    const prevUserIdx = beforeSlice.search(/"username"\s*:\s*"[^"]+"\s*$/i);
    const boundedBefore =
      prevUserIdx >= 0 ? beforeSlice.slice(prevUserIdx) : beforeSlice;

    if (
      /"is_verified"\s*:\s*true/i.test(boundedAfter) ||
      /"is_verified"\s*:\s*true/i.test(boundedBefore)
    ) {
      return true;
    }
  }
  return false;
}

function extractInstagramJsonProfileFromHtml(
  html: string,
  safeHandle: string
): {
  displayName?: string;
  avatarUrl?: string;
  verified: boolean;
  followersCount?: number;
  bio?: string;
} | null {
  if (!html) return null;
  const escaped = safeHandle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const userRe = new RegExp(`"username"\\s*:\\s*"${escaped}"`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = userRe.exec(html)) !== null) {
    const start = Math.max(0, match.index - 600);
    const end = Math.min(html.length, match.index + 1600);
    const windowStr = html.slice(start, end);
    const hasMeta =
      /"is_verified"\s*:\s*(true|false)/i.test(windowStr) ||
      /"follower_count"\s*:\s*\d+/i.test(windowStr);
    if (!hasMeta) continue;

    const fullNameMatch = windowStr.match(/"full_name"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const bioMatch = windowStr.match(/"biography"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const followerMatch = windowStr.match(/"follower_count"\s*:\s*(\d+)/);
    const picMatch = windowStr.match(
      /"(?:hd_profile_pic_url_info"[^}]*"url"|profile_pic_url(?:_hd)?)\s*"\s*:\s*"((?:[^"\\]|\\.)*)"/
    );
    const decodeJsonString = (val?: string): string | undefined => {
      if (!val) return undefined;
      try {
        return JSON.parse(`"${val}"`) as string;
      } catch {
        return val.replace(/\\\//g, '/');
      }
    };

    const fullName = decodeJsonString(fullNameMatch?.[1])?.trim();
    const bio = decodeJsonString(bioMatch?.[1])?.trim();
    const rawPic = decodeJsonString(picMatch?.[1]);
    const followersCount = followerMatch?.[1]
      ? Number(followerMatch[1])
      : undefined;
    const verified = /"is_verified"\s*:\s*true/i.test(windowStr);

    return {
      displayName: fullName || undefined,
      avatarUrl: sanitizeAvatarUrl(rawPic),
      verified,
      followersCount: Number.isFinite(followersCount) ? followersCount : undefined,
      bio,
    };
  }
  return null;
}

function extractTwitterVerifiedFromHtml(
  html: string,
  safeHandle: string
): boolean {
  if (!html) return false;
  const escaped = safeHandle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const fwdRe = new RegExp(
    `"(?:screen_name|username)"\\s*:\\s*"${escaped}"[\\s\\S]{0,600}"(?:is_blue_verified|ext_is_blue_verified|verified)"\\s*:\\s*true`,
    'i'
  );
  const revRe = new RegExp(
    `"(?:is_blue_verified|ext_is_blue_verified|verified)"\\s*:\\s*true[\\s\\S]{0,600}"(?:screen_name|username)"\\s*:\\s*"${escaped}"`,
    'i'
  );
  return fwdRe.test(html) || revRe.test(html);
}

function extractTikTokVerifiedFromHtmlFallback(
  html: string,
  safeHandle: string
): boolean {
  if (!html) return false;
  const escaped = safeHandle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const uniqueFwdRe = new RegExp(
    `"(?:uniqueId|unique_id)"\\s*:\\s*"${escaped}"[\\s\\S]{0,600}"(?:verified|is_verified)"\\s*:\\s*true`,
    'i'
  );
  const uniqueRevRe = new RegExp(
    `"(?:verified|is_verified)"\\s*:\\s*true[\\s\\S]{0,600}"(?:uniqueId|unique_id)"\\s*:\\s*"${escaped}"`,
    'i'
  );
  const ssrBadgeRe = /data-e2e=["']verify-badge["']/i;
  return (
    uniqueFwdRe.test(html) ||
    uniqueRevRe.test(html) ||
    ssrBadgeRe.test(html)
  );
}

export function mergeSocialCandidate(
  existing: MonitoredAccountSearchCandidate,
  incoming: MonitoredAccountSearchCandidate,
  fallbackSubtitles: string[] = []
): MonitoredAccountSearchCandidate {
  const mergedFollowerCount = Math.max(
    existing.followerCount ?? -1,
    incoming.followerCount ?? -1
  );
  const existingHasWeakSubtitle = fallbackSubtitles.some(
    (prefix) =>
      existing.subtitle === prefix ||
      (prefix.length > 0 && Boolean(existing.subtitle?.startsWith(prefix)))
  );
  const incomingHasStrongSubtitle =
    Boolean(incoming.subtitle) &&
    !fallbackSubtitles.some(
      (prefix) =>
        incoming.subtitle === prefix ||
        (prefix.length > 0 && Boolean(incoming.subtitle?.startsWith(prefix)))
    );

  return {
    ...existing,
    platform: existing.platform || incoming.platform,
    displayName:
      existing.displayName === existing.identifier &&
      incoming.displayName !== incoming.identifier
        ? incoming.displayName
        : existing.displayName,
    subtitle:
      (existingHasWeakSubtitle && incomingHasStrongSubtitle) ||
      ((incoming.followerCount ?? -1) > (existing.followerCount ?? -1) &&
        Boolean(incoming.subtitle))
        ? incoming.subtitle
        : existing.subtitle,
    avatarUrl: existing.avatarUrl || incoming.avatarUrl,
    verified: Boolean(existing.verified || incoming.verified),
    followerCount:
      mergedFollowerCount >= 0 ? mergedFollowerCount : undefined,
    resolved: Boolean(existing.resolved || incoming.resolved),
  };
}

function parseTikTokProfileFromHtml(
  html: string,
  safeHandle: string
): {
  displayName?: string;
  avatarUrl?: string;
  verified?: boolean;
  followersCount?: number;
  bio?: string;
} {
  if (!html) return {};

  // 1. Parse <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" ...> JSON cleanly
  const univMatch = html.match(
    /<script[^>]*id=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i
  );
  if (univMatch?.[1]) {
    try {
      const parsed = JSON.parse(univMatch[1]) as {
        __DEFAULT_SCOPE__?: Record<
          string,
          | {
              userInfo?: {
                user?: {
                  nickname?: string;
                  signature?: string;
                  avatarMedium?: string;
                  avatarLarger?: string;
                  avatarThumb?: string;
                  verified?: boolean;
                  is_verified?: boolean;
                  verificationType?: number;
                  customVerify?: string;
                  enterpriseVerifyReason?: string;
                };
                stats?: {
                  followerCount?: number;
                };
              };
            }
          | undefined
        >;
      };
      const userInfo =
        parsed?.__DEFAULT_SCOPE__?.['webapp.user-detail']?.userInfo ||
        parsed?.__DEFAULT_SCOPE__?.['mobile.user-detail']?.userInfo;
      const user = userInfo?.user;
      if (user) {
        const displayName = user.nickname?.trim() || undefined;
        const avatarUrl = sanitizeAvatarUrl(
          user.avatarMedium || user.avatarLarger || user.avatarThumb
        );
        const verified = isTikTokUserVerified(
          user as unknown as Record<string, unknown>
        );
        if (displayName || avatarUrl) {
          return {
            displayName,
            avatarUrl,
            verified,
            followersCount: userInfo?.stats?.followerCount,
            bio: user.signature,
          };
        }
      }
    } catch {
      // Fall through to SIGI_STATE / OG meta tags
    }
  }

  // 2. Fallback: <script id="SIGI_STATE">
  const sigiMatch = html.match(
    /<script[^>]*id=["']SIGI_STATE["'][^>]*>([\s\S]*?)<\/script>/i
  );
  if (sigiMatch?.[1]) {
    try {
      const parsed = JSON.parse(sigiMatch[1]) as {
        UserModule?: {
          users?: Record<
            string,
            {
              nickname?: string;
              signature?: string;
              avatarMedium?: string;
              avatarLarger?: string;
              avatarThumb?: string;
              verified?: boolean;
              is_verified?: boolean;
              verificationType?: number;
              customVerify?: string;
              enterpriseVerifyReason?: string;
            }
          >;
          stats?: Record<string, { followerCount?: number }>;
        };
      };
      const usersMap = parsed?.UserModule?.users;
      const userObj =
        usersMap?.[safeHandle] ||
        usersMap?.[safeHandle.toLowerCase()] ||
        (usersMap ? Object.values(usersMap)[0] : undefined);
      const statsMap = parsed?.UserModule?.stats;
      const statsObj =
        statsMap?.[safeHandle] ||
        statsMap?.[safeHandle.toLowerCase()] ||
        (statsMap ? Object.values(statsMap)[0] : undefined);
      if (userObj) {
        const displayName = userObj.nickname?.trim() || undefined;
        const avatarUrl = sanitizeAvatarUrl(
          userObj.avatarMedium || userObj.avatarLarger || userObj.avatarThumb
        );
        const verified = isTikTokUserVerified(
          userObj as unknown as Record<string, unknown>
        );
        if (displayName || avatarUrl) {
          return {
            displayName,
            avatarUrl,
            verified,
            followersCount: statsObj?.followerCount,
            bio: userObj.signature,
          };
        }
      }
    } catch {
      // Fall through to OG meta tags
    }
  }

  // 3. Fallback: OG meta tags + raw JSON / SSR verify badge detection
  const ogTitle = extractMetaContent(html, 'og:title');
  const ogImage = extractMetaContent(html, 'og:image');
  const ogDesc = extractMetaContent(html, 'og:description');
  const displayName =
    cleanProfileOgTitle(ogTitle, safeHandle, 'TikTok') || undefined;
  const avatarUrl = sanitizeAvatarUrl(ogImage);
  const followersCount = parseFollowerFromOgDescription(ogDesc) ?? undefined;
  const verified = extractTikTokVerifiedFromHtmlFallback(html, safeHandle);
  return { displayName, avatarUrl, verified, followersCount };
}

async function lookupTikTokProfileLayered(
  safeHandle: string,
  rawCookie: string | undefined,
  signal: AbortSignal
): Promise<MonitoredAccountSearchCandidate | null> {
  const profileUrl = `https://www.tiktok.com/@${encodeURIComponent(safeHandle)}`;

  let displayName: string | undefined;
  let avatarUrl: string | undefined;
  let verified = false;
  let followersCount: number | undefined;
  let bio: string | undefined;

  const [browserRes, mobileRes, ssrRes, oembedRes] = await Promise.allSettled([
    fetch(profileUrl, {
      method: 'GET',
      signal,
      headers: {
        ...(rawCookie ? { Cookie: rawCookie } : {}),
        'User-Agent': DEFAULT_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
      },
    }).then(async (r) => (r.ok ? r.text() : '')),
    fetch(profileUrl, {
      method: 'GET',
      signal,
      headers: {
        'User-Agent': TIKTOK_MOBILE_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
      },
    }).then(async (r) => (r.ok ? r.text() : '')),
    fetch(profileUrl, {
      method: 'GET',
      signal,
      headers: {
        'User-Agent': TIKTOK_SSR_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
      },
    }).then(async (r) => (r.ok ? r.text() : '')),
    fetch(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(profileUrl)}`,
      {
        method: 'GET',
        signal,
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Accept: 'application/json',
        },
      }
    ).then(async (r) =>
      r.ok
        ? ((await r.json().catch(() => null)) as {
            author_name?: string;
            thumbnail_url?: string;
          } | null)
        : null
    ),
  ]);

  if (browserRes.status === 'fulfilled' && browserRes.value) {
    const parsed = parseTikTokProfileFromHtml(browserRes.value, safeHandle);
    displayName = parsed.displayName || displayName;
    avatarUrl = parsed.avatarUrl || avatarUrl;
    verified = verified || Boolean(parsed.verified);
    followersCount = parsed.followersCount ?? followersCount;
    bio = parsed.bio || bio;
  }

  if (mobileRes.status === 'fulfilled' && mobileRes.value) {
    const parsedMobile = parseTikTokProfileFromHtml(
      mobileRes.value,
      safeHandle
    );
    displayName = displayName || parsedMobile.displayName;
    avatarUrl = avatarUrl || parsedMobile.avatarUrl;
    verified = verified || Boolean(parsedMobile.verified);
    followersCount = followersCount ?? parsedMobile.followersCount;
    bio = bio || parsedMobile.bio;
  }

  if (ssrRes.status === 'fulfilled' && ssrRes.value) {
    const parsedSsr = parseTikTokProfileFromHtml(ssrRes.value, safeHandle);
    displayName = displayName || parsedSsr.displayName;
    avatarUrl = avatarUrl || parsedSsr.avatarUrl;
    verified = verified || Boolean(parsedSsr.verified);
    followersCount = followersCount ?? parsedSsr.followersCount;
    bio = bio || parsedSsr.bio;
  }

  if (oembedRes.status === 'fulfilled' && oembedRes.value) {
    const oembedName = oembedRes.value.author_name?.trim();
    if (
      oembedName &&
      (oembedName.toLowerCase() !== 'tiktok' ||
        safeHandle.toLowerCase() === 'tiktok') &&
      (!displayName ||
        displayName.toLowerCase() === `@${safeHandle}`.toLowerCase())
    ) {
      displayName = oembedName;
    }
    if (!avatarUrl && oembedRes.value.thumbnail_url) {
      avatarUrl = sanitizeAvatarUrl(oembedRes.value.thumbnail_url);
    }
  }

  const resolvedDisplay = displayName?.trim() || `@${safeHandle}`;
  if (resolvedDisplay === `@${safeHandle}` && !avatarUrl) {
    return null;
  }

  return {
    identifier: `@${safeHandle}`,
    displayName: resolvedDisplay,
    subtitle: buildSocialSubtitle({
      platformName: 'TikTok',
      followersCount,
      bio,
      verified,
    }),
    avatarUrl,
    verified,
    followerCount: typeof followersCount === 'number' ? followersCount : undefined,
    resolved: true,
  };
}

export async function lookupPublicSocialProfileMeta(
  platform: SocialPlatformKey,
  cleanHandle: string,
  rawCookie?: string,
  timeoutMs = 4000
): Promise<MonitoredAccountSearchCandidate | null> {
  const safeHandle = cleanSocialHandle(cleanHandle);
  if (!safeHandle) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (platform === 'tiktok') {
      return await lookupTikTokProfileLayered(
        safeHandle,
        rawCookie,
        controller.signal
      );
    }

    if (platform === 'instagram') {
      const profileUrl = `https://www.instagram.com/${encodeURIComponent(
        safeHandle
      )}/`;
      const [webInfoRes, htmlRes, mobileHtmlRes] = await Promise.allSettled([
        fetch(
          `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(
            safeHandle
          )}`,
          {
            method: 'GET',
            signal: controller.signal,
            headers: {
              ...(rawCookie ? { Cookie: rawCookie } : {}),
              'X-IG-App-ID': '936619743392459',
              'X-Requested-With': 'XMLHttpRequest',
              Referer: profileUrl,
              'User-Agent': DEFAULT_USER_AGENT,
              Accept: 'application/json',
            },
          }
        ).then(async (r) =>
          r.ok
            ? ((await r.json().catch(() => null)) as {
                data?: {
                  user?: {
                    username?: string;
                    full_name?: string;
                    biography?: string;
                    profile_pic_url?: string;
                    profile_pic_url_hd?: string;
                    is_verified?: boolean;
                    edge_followed_by?: { count?: number };
                  };
                };
              } | null)
            : null
        ),
        fetch(profileUrl, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            ...(rawCookie ? { Cookie: rawCookie } : {}),
            'User-Agent': METADATA_CRAWLER_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
          },
        }).then(async (r) => (r.ok ? r.text() : '')),
        fetch(profileUrl, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            'User-Agent': TIKTOK_MOBILE_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
          },
        }).then(async (r) => (r.ok ? r.text() : '')),
      ]);

      const u =
        webInfoRes.status === 'fulfilled'
          ? webInfoRes.value?.data?.user
          : undefined;
      if (u && (u.full_name || u.profile_pic_url_hd || u.profile_pic_url)) {
        const verified = u.is_verified === true;
        const fCount = u.edge_followed_by?.count;
        return {
          identifier: `@${safeHandle}`,
          displayName: u.full_name?.trim() || `@${safeHandle}`,
          subtitle: buildSocialSubtitle({
            platformName: 'Instagram',
            followersCount: fCount,
            bio: u.biography,
            verified,
          }),
          avatarUrl: sanitizeAvatarUrl(
            u.profile_pic_url_hd || u.profile_pic_url
          ),
          verified,
          followerCount: typeof fCount === 'number' ? fCount : undefined,
          resolved: true,
        };
      }

      const crawlerHtml = htmlRes.status === 'fulfilled' ? htmlRes.value : '';
      const mobileHtml =
        mobileHtmlRes.status === 'fulfilled' ? mobileHtmlRes.value : '';
      const combinedValidHtml =
        (mobileHtml && !mobileHtml.toLowerCase().includes('"require_login":true')
          ? mobileHtml
          : '') ||
        (crawlerHtml &&
        !crawlerHtml.toLowerCase().includes('"require_login":true')
          ? crawlerHtml
          : '');
      if (!combinedValidHtml) {
        return null;
      }

      const jsonProfile =
        extractInstagramJsonProfileFromHtml(mobileHtml, safeHandle) ||
        extractInstagramJsonProfileFromHtml(crawlerHtml, safeHandle);
      const ogSource = crawlerHtml || mobileHtml;
      const ogTitle = extractMetaContent(ogSource, 'og:title');
      const ogDesc = extractMetaContent(ogSource, 'og:description');
      const ogAvatar = sanitizeAvatarUrl(
        extractMetaContent(ogSource, 'og:image')
      );
      const ogDisplay = cleanProfileOgTitle(ogTitle, safeHandle, 'Instagram');
      const ogFollowers = parseFollowerFromOgDescription(ogDesc);

      const displayName = jsonProfile?.displayName || ogDisplay;
      const avatarUrl = jsonProfile?.avatarUrl || ogAvatar;
      const followersCount = jsonProfile?.followersCount ?? ogFollowers;
      const verified =
        Boolean(jsonProfile?.verified) ||
        extractVerifiedForUsernameFromHtml(mobileHtml, safeHandle) ||
        extractVerifiedForUsernameFromHtml(crawlerHtml, safeHandle);

      if (!displayName && !avatarUrl) return null;

      return {
        identifier: `@${safeHandle}`,
        displayName: displayName || `@${safeHandle}`,
        subtitle: buildSocialSubtitle({
          platformName: 'Instagram',
          followersCount,
          bio: jsonProfile?.bio,
          verified,
        }),
        avatarUrl,
        verified,
        followerCount:
          typeof followersCount === 'number' ? followersCount : undefined,
        resolved: true,
      };
    }

    if (platform === 'threads') {
      const threadsUrl = `https://www.threads.net/@${encodeURIComponent(
        safeHandle
      )}`;
      const [crawlerRes, mobileRes] = await Promise.allSettled([
        fetch(threadsUrl, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            ...(rawCookie ? { Cookie: rawCookie } : {}),
            'User-Agent': METADATA_CRAWLER_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
          },
        }).then(async (r) => (r.ok ? r.text() : '')),
        fetch(threadsUrl, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            'User-Agent': TIKTOK_MOBILE_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
          },
        }).then(async (r) => (r.ok ? r.text() : '')),
      ]);

      const crawlerHtml =
        crawlerRes.status === 'fulfilled' ? crawlerRes.value : '';
      const mobileHtml =
        mobileRes.status === 'fulfilled' ? mobileRes.value : '';
      const ogSource =
        (crawlerHtml &&
        !crawlerHtml.toLowerCase().includes('"require_login":true')
          ? crawlerHtml
          : '') ||
        (mobileHtml && !mobileHtml.toLowerCase().includes('"require_login":true')
          ? mobileHtml
          : '');
      if (!ogSource) return null;

      const ogTitle = extractMetaContent(ogSource, 'og:title');
      const ogDesc = extractMetaContent(ogSource, 'og:description');
      const avatarUrl = sanitizeAvatarUrl(
        extractMetaContent(ogSource, 'og:image')
      );
      const displayName = cleanProfileOgTitle(ogTitle, safeHandle, 'Threads');
      const followersCount = parseFollowerFromOgDescription(ogDesc);
      const verified =
        extractVerifiedForUsernameFromHtml(mobileHtml, safeHandle) ||
        extractVerifiedForUsernameFromHtml(crawlerHtml, safeHandle);

      if (!displayName && !avatarUrl) return null;

      return {
        identifier: `@${safeHandle}`,
        displayName: displayName || `@${safeHandle}`,
        subtitle: buildSocialSubtitle({
          platformName: 'Threads',
          followersCount,
          verified,
        }),
        avatarUrl,
        verified,
        followerCount:
          typeof followersCount === 'number' ? followersCount : undefined,
        resolved: true,
      };
    }

    if (platform === 'twitter') {
      const [htmlRes, syndicationRes] = await Promise.allSettled([
        fetch(`https://x.com/${encodeURIComponent(safeHandle)}`, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            ...(rawCookie ? { Cookie: rawCookie } : {}),
            'User-Agent': METADATA_CRAWLER_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
          },
        }).then(async (r) => (r.ok ? r.text() : '')),
        fetch(
          `https://syndication.twitter.com/srv/timeline-profile/screen-name/${encodeURIComponent(
            safeHandle
          )}`,
          {
            method: 'GET',
            signal: controller.signal,
            headers: {
              'User-Agent': DEFAULT_USER_AGENT,
              Accept: 'text/html,application/xhtml+xml',
            },
          }
        ).then(async (r) => (r.ok ? r.text() : '')),
      ]);

      if (syndicationRes.status === 'fulfilled' && syndicationRes.value) {
        const nextDataMatch = syndicationRes.value.match(
          /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i
        );
        if (nextDataMatch?.[1]) {
          try {
            const parsed = JSON.parse(nextDataMatch[1]) as {
              props?: {
                pageProps?: {
                  timeline?: {
                    entries?: Array<{
                      content?: {
                        tweet?: {
                          user?: {
                            name?: string;
                            screen_name?: string;
                            profile_image_url_https?: string;
                            verified?: boolean;
                            is_blue_verified?: boolean;
                            followers_count?: number;
                            description?: string;
                          };
                        };
                      };
                    }>;
                  };
                };
              };
            };
            const firstUser =
              parsed?.props?.pageProps?.timeline?.entries?.find(
                (e) =>
                  e?.content?.tweet?.user?.screen_name?.toLowerCase() ===
                  safeHandle.toLowerCase()
              )?.content?.tweet?.user ||
              parsed?.props?.pageProps?.timeline?.entries?.[0]?.content?.tweet
                ?.user;
            if (firstUser && firstUser.screen_name) {
              const verified =
                firstUser.verified === true ||
                firstUser.is_blue_verified === true;
              const fCount = firstUser.followers_count;
              return {
                identifier: `@${firstUser.screen_name}`,
                displayName:
                  firstUser.name?.trim() || `@${firstUser.screen_name}`,
                subtitle: buildSocialSubtitle({
                  platformName: 'X / Twitter',
                  followersCount: fCount,
                  bio: firstUser.description,
                  verified,
                }),
                avatarUrl: upgradeTwitterAvatarResolution(
                  sanitizeAvatarUrl(firstUser.profile_image_url_https)
                ),
                verified,
                followerCount: typeof fCount === 'number' ? fCount : undefined,
                resolved: true,
              };
            }
          } catch {
            // Fall through to OG tags
          }
        }
      }

      const html = htmlRes.status === 'fulfilled' ? htmlRes.value : '';
      if (!html) return null;

      const ogTitle = extractMetaContent(html, 'og:title');
      const ogDesc = extractMetaContent(html, 'og:description');
      const avatarUrl = upgradeTwitterAvatarResolution(
        sanitizeAvatarUrl(extractMetaContent(html, 'og:image'))
      );
      const displayName = cleanProfileOgTitle(
        ogTitle,
        safeHandle,
        'X / Twitter'
      );
      const fCount = parseFollowerFromOgDescription(ogDesc);
      const verified = extractTwitterVerifiedFromHtml(html, safeHandle);

      if (!displayName && !avatarUrl) return null;

      return {
        identifier: `@${safeHandle}`,
        displayName: displayName || `@${safeHandle}`,
        subtitle: buildSocialSubtitle({
          platformName: 'X / Twitter',
          followersCount: fCount,
          verified,
        }),
        avatarUrl,
        verified,
        followerCount: typeof fCount === 'number' ? fCount : undefined,
        resolved: true,
      };
    }

    if (platform === 'facebook') {
      const fbUrl = `https://www.facebook.com/${encodeURIComponent(safeHandle)}`;
      const [crawlerRes, mobileRes] = await Promise.allSettled([
        fetch(fbUrl, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            ...(rawCookie ? { Cookie: rawCookie } : {}),
            'User-Agent': METADATA_CRAWLER_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
          },
        }).then(async (r) => (r.ok ? r.text() : '')),
        fetch(fbUrl, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            ...(rawCookie ? { Cookie: rawCookie } : {}),
            'User-Agent': TIKTOK_MOBILE_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
          },
        }).then(async (r) => (r.ok ? r.text() : '')),
      ]);

      const crawlerHtml =
        crawlerRes.status === 'fulfilled' ? crawlerRes.value : '';
      const mobileHtml =
        mobileRes.status === 'fulfilled' ? mobileRes.value : '';
      const ogSource = crawlerHtml || mobileHtml;
      if (!ogSource) return null;

      const ogTitle = extractMetaContent(ogSource, 'og:title');
      const ogDesc = extractMetaContent(ogSource, 'og:description');
      const avatarUrl = sanitizeAvatarUrl(
        extractMetaContent(ogSource, 'og:image')
      );
      const displayName = cleanProfileOgTitle(ogTitle, safeHandle, 'Facebook');
      const followersCount = parseFollowerFromOgDescription(ogDesc);
      const combinedHtml = `${crawlerHtml}\n${mobileHtml}`;
      const verified =
        /"is_verified"\s*:\s*true/i.test(combinedHtml) ||
        /"verified_badge_type"\s*:\s*"[^"]*verified/i.test(combinedHtml) ||
        /lencana terverifikasi|verified account|halaman terverifikasi/i.test(
          combinedHtml
        );

      if (!displayName && !avatarUrl) return null;

      return {
        identifier: `@${safeHandle}`,
        displayName: displayName || `@${safeHandle}`,
        subtitle: buildSocialSubtitle({
          platformName: 'Facebook',
          followersCount,
          verified,
        }),
        avatarUrl,
        verified,
        followerCount:
          typeof followersCount === 'number' ? followersCount : undefined,
        resolved: true,
      };
    }
  } catch {
    // Strict 4.0s timeout / blocked fallback
  } finally {
    clearTimeout(timer);
  }

  return null;
}

export async function searchSocialSessionCandidates(
  platform: SocialPlatformKey,
  searchTerm: string,
  cleanHandle: string,
  rawCookie: string
): Promise<MonitoredAccountSearchCandidate[]> {
  if (!rawCookie.trim()) return [];
  const query = cleanHandle || searchTerm;
  if (query.length < 2) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  const byKey = new Map<string, MonitoredAccountSearchCandidate>();
  const platformName = getPlatformDisplayName(platform);

  const push = (item: MonitoredAccountSearchCandidate) => {
    if (!item.identifier) return;
    const key = item.identifier.toLowerCase();
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
      return;
    }
    byKey.set(key, mergeSocialCandidate(existing, item, [platformName]));
  };

  try {
    if (platform === 'instagram') {
      const igHeaders = {
        Cookie: rawCookie,
        'X-IG-App-ID': '936619743392459',
        Referer: 'https://www.instagram.com/',
        'User-Agent': DEFAULT_USER_AGENT,
        Accept: 'application/json',
      };

      const [blendedRes, userSearchRes, exactProfileRes] =
        await Promise.allSettled([
          fetch(
            `https://www.instagram.com/web/search/topsearch/?context=blended&query=${encodeURIComponent(
              searchTerm
            )}`,
            { method: 'GET', signal: controller.signal, headers: igHeaders }
          ),
          fetch(
            `https://www.instagram.com/api/v1/users/search/?q=${encodeURIComponent(
              searchTerm
            )}`,
            { method: 'GET', signal: controller.signal, headers: igHeaders }
          ),
          cleanHandle.length >= 2
            ? fetch(
                `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(
                  cleanHandle
                )}`,
                { method: 'GET', signal: controller.signal, headers: igHeaders }
              )
            : Promise.resolve(null),
        ]);

      if (
        exactProfileRes.status === 'fulfilled' &&
        exactProfileRes.value &&
        exactProfileRes.value.ok
      ) {
        const pJson = (await exactProfileRes.value
          .json()
          .catch(() => null)) as {
          data?: {
            user?: {
              username?: string;
              full_name?: string;
              biography?: string;
              profile_pic_url?: string;
              profile_pic_url_hd?: string;
              is_verified?: boolean;
              edge_followed_by?: { count?: number };
            };
          };
        } | null;
        const u = pJson?.data?.user;
        const handle = cleanSocialHandle(u?.username);
        if (handle) {
          const verified = u?.is_verified === true;
          const fCount = u?.edge_followed_by?.count;
          push({
            identifier: `@${handle}`,
            displayName: u?.full_name?.trim() || `@${handle}`,
            subtitle: buildSocialSubtitle({
              platformName: 'Instagram',
              followersCount: fCount,
              bio: u?.biography,
              verified,
            }),
            avatarUrl: sanitizeAvatarUrl(
              u?.profile_pic_url_hd || u?.profile_pic_url
            ),
            verified,
            followerCount: typeof fCount === 'number' ? fCount : undefined,
            resolved: true,
          });
        }
      }

      if (blendedRes.status === 'fulfilled' && blendedRes.value.ok) {
        const json = (await blendedRes.value.json().catch(() => null)) as {
          users?: Array<{
            user?: {
              username?: string;
              full_name?: string;
              profile_pic_url?: string;
              is_verified?: boolean;
              follower_count?: number;
              byline?: string;
            };
          }>;
        } | null;
        for (const entry of json?.users || []) {
          if (byKey.size >= 8) break;
          const handle = cleanSocialHandle(entry?.user?.username);
          if (!handle) continue;
          const verified = entry.user?.is_verified === true;
          const fCount = entry.user?.follower_count;
          push({
            identifier: `@${handle}`,
            displayName: entry.user?.full_name?.trim() || `@${handle}`,
            subtitle: buildSocialSubtitle({
              platformName: 'Instagram',
              followersCount: fCount,
              bio: entry.user?.byline,
              verified,
            }),
            avatarUrl: sanitizeAvatarUrl(entry.user?.profile_pic_url),
            verified,
            followerCount: typeof fCount === 'number' ? fCount : undefined,
            resolved: true,
          });
        }
      }

      if (
        byKey.size < 8 &&
        userSearchRes.status === 'fulfilled' &&
        userSearchRes.value.ok
      ) {
        const json = (await userSearchRes.value.json().catch(() => null)) as {
          users?: Array<{
            username?: string;
            full_name?: string;
            profile_pic_url?: string;
            is_verified?: boolean;
            follower_count?: number;
            biography?: string;
          }>;
        } | null;
        for (const u of json?.users || []) {
          if (byKey.size >= 8) break;
          const handle = cleanSocialHandle(u.username);
          if (!handle) continue;
          const verified = u.is_verified === true;
          const fCount = u.follower_count;
          push({
            identifier: `@${handle}`,
            displayName: u.full_name?.trim() || `@${handle}`,
            subtitle: buildSocialSubtitle({
              platformName: 'Instagram',
              followersCount: fCount,
              bio: u.biography,
              verified,
            }),
            avatarUrl: sanitizeAvatarUrl(u.profile_pic_url),
            verified,
            followerCount: typeof fCount === 'number' ? fCount : undefined,
            resolved: true,
          });
        }
      }
      return Array.from(byKey.values());
    }

    if (platform === 'twitter') {
      const ct0Match = rawCookie.match(/(?:^|;\s*)ct0=([^;\s]+)/i);
      const headers: Record<string, string> = {
        Cookie: rawCookie,
        Authorization:
          'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA',
        'x-twitter-auth-type': 'OAuth2Session',
        'x-twitter-active-user': 'yes',
        'User-Agent': DEFAULT_USER_AGENT,
        Accept: 'application/json',
      };
      if (ct0Match?.[1]) {
        headers['x-csrf-token'] = ct0Match[1];
      }
      const res = await fetch(
        `https://x.com/i/api/1.1/search/typeahead.json?q=${encodeURIComponent(
          searchTerm
        )}&src=search_box&result_type=users`,
        {
          method: 'GET',
          signal: controller.signal,
          headers,
        }
      );
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          users?: Array<{
            screen_name?: string;
            name?: string;
            profile_image_url_https?: string;
            verified?: boolean;
            is_blue_verified?: boolean;
            ext_is_blue_verified?: boolean;
            followers_count?: number;
            social_context?: { text?: string };
          }>;
        } | null;
        for (const u of json?.users || []) {
          if (byKey.size >= 8) break;
          const handle = cleanSocialHandle(u.screen_name);
          if (!handle) continue;
          const verified =
            u.verified === true ||
            u.is_blue_verified === true ||
            u.ext_is_blue_verified === true;
          const fCount = u.followers_count;
          push({
            identifier: `@${handle}`,
            displayName: u.name?.trim() || `@${handle}`,
            subtitle: buildSocialSubtitle({
              platformName: 'X / Twitter',
              followersCount: fCount,
              bio: u.social_context?.text,
              verified,
            }),
            avatarUrl: upgradeTwitterAvatarResolution(
              sanitizeAvatarUrl(u.profile_image_url_https)
            ),
            verified,
            followerCount: typeof fCount === 'number' ? fCount : undefined,
            resolved: true,
          });
        }
      }
      return Array.from(byKey.values());
    }

    if (platform === 'tiktok') {
      const [apiRes, ssrSearchRes] = await Promise.allSettled([
        fetch(
          `https://www.tiktok.com/api/search/user/full/?keyword=${encodeURIComponent(
            searchTerm
          )}&cursor=0&search_source=normal_search`,
          {
            method: 'GET',
            signal: controller.signal,
            headers: {
              Cookie: rawCookie,
              Referer: `https://www.tiktok.com/search/user?q=${encodeURIComponent(
                searchTerm
              )}`,
              'User-Agent': DEFAULT_USER_AGENT,
              Accept: 'application/json',
            },
          }
        ),
        fetch(
          `https://www.tiktok.com/search/user?q=${encodeURIComponent(
            searchTerm
          )}`,
          {
            method: 'GET',
            signal: controller.signal,
            headers: {
              Cookie: rawCookie,
              Referer: 'https://www.tiktok.com/',
              'User-Agent': DEFAULT_USER_AGENT,
              Accept:
                'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
            },
          }
        ),
      ]);

      if (apiRes.status === 'fulfilled' && apiRes.value.ok) {
        const json = (await apiRes.value.json().catch(() => null)) as {
          user_list?: Array<{
            user_info?: {
              unique_id?: string;
              nickname?: string;
              signature?: string;
              follower_count?: number;
              verified?: boolean;
              is_verified?: boolean;
              verification_type?: number;
              custom_verify?: string;
              enterprise_verify_reason?: string;
              avatar_thumb?: { url_list?: string[] };
              avatar_medium?: { url_list?: string[] };
            };
          }>;
        } | null;
        for (const entry of json?.user_list || []) {
          if (byKey.size >= 8) break;
          const info = entry?.user_info;
          const handle = cleanSocialHandle(info?.unique_id);
          if (!handle) continue;
          const verified = isTikTokUserVerified(
            info as unknown as Record<string, unknown>
          );
          const fCount = info?.follower_count;
          push({
            identifier: `@${handle}`,
            displayName: info?.nickname?.trim() || `@${handle}`,
            subtitle: buildSocialSubtitle({
              platformName: 'TikTok',
              followersCount: fCount,
              bio: info?.signature,
              verified,
            }),
            avatarUrl: sanitizeAvatarUrl(
              info?.avatar_medium?.url_list?.[0] ||
                info?.avatar_thumb?.url_list?.[0]
            ),
            verified,
            followerCount: typeof fCount === 'number' ? fCount : undefined,
            resolved: true,
          });
        }
      }

      if (
        byKey.size < 8 &&
        ssrSearchRes.status === 'fulfilled' &&
        ssrSearchRes.value.ok
      ) {
        const html = await ssrSearchRes.value.text().catch(() => '');
        const univMatch = html.match(
          /<script[^>]*id=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i
        );
        if (univMatch?.[1]) {
          try {
            const parsed = JSON.parse(univMatch[1]) as Record<string, unknown>;
            const stack: unknown[] = [parsed];
            let visited = 0;
            while (
              stack.length > 0 &&
              byKey.size < 8 &&
              visited < 3000
            ) {
              const node = stack.pop();
              visited++;
              if (!node || typeof node !== 'object') continue;
              if (Array.isArray(node)) {
                for (const item of node) stack.push(item);
                continue;
              }
              const obj = node as Record<string, unknown>;
              const infoObj =
                obj.user_info && typeof obj.user_info === 'object'
                  ? (obj.user_info as Record<string, unknown>)
                  : obj.userInfo && typeof obj.userInfo === 'object'
                    ? (obj.userInfo as Record<string, unknown>)
                    : obj;
              const rawUniqueId =
                typeof infoObj.uniqueId === 'string'
                  ? infoObj.uniqueId
                  : typeof infoObj.unique_id === 'string'
                    ? infoObj.unique_id
                    : '';
              const rawNick =
                typeof infoObj.nickname === 'string' ? infoObj.nickname : '';
              if (rawUniqueId && rawNick) {
                const handle = cleanSocialHandle(rawUniqueId);
                if (handle) {
                  const thumbObj =
                    infoObj.avatar_thumb &&
                    typeof infoObj.avatar_thumb === 'object'
                      ? (infoObj.avatar_thumb as { url_list?: string[] })
                      : null;
                  const medObj =
                    infoObj.avatar_medium &&
                    typeof infoObj.avatar_medium === 'object'
                      ? (infoObj.avatar_medium as { url_list?: string[] })
                      : null;
                  const rawAvatar =
                    (typeof infoObj.avatarMedium === 'string'
                      ? infoObj.avatarMedium
                      : undefined) ||
                    (typeof infoObj.avatarThumb === 'string'
                      ? infoObj.avatarThumb
                      : undefined) ||
                    medObj?.url_list?.[0] ||
                    thumbObj?.url_list?.[0];
                  const followers =
                    typeof infoObj.followerCount === 'number'
                      ? infoObj.followerCount
                      : typeof infoObj.follower_count === 'number'
                        ? infoObj.follower_count
                        : typeof (obj.stats as { followerCount?: number } | undefined)
                              ?.followerCount === 'number'
                          ? (obj.stats as { followerCount?: number })
                              .followerCount
                          : undefined;
                  const verified = isTikTokUserVerified(infoObj);
                  const bio =
                    typeof infoObj.signature === 'string'
                      ? infoObj.signature
                      : undefined;
                  push({
                    identifier: `@${handle}`,
                    displayName: rawNick.trim() || `@${handle}`,
                    subtitle: buildSocialSubtitle({
                      platformName: 'TikTok',
                      followersCount: followers,
                      bio,
                      verified,
                    }),
                    avatarUrl: sanitizeAvatarUrl(rawAvatar),
                    verified,
                    followerCount:
                      typeof followers === 'number' ? followers : undefined,
                    resolved: true,
                  });
                }
              }
              for (const val of Object.values(obj)) {
                if (val && typeof val === 'object') {
                  stack.push(val);
                }
              }
            }
          } catch {
            // Ignore malformed SSR JSON
          }
        }
      }
      return Array.from(byKey.values());
    }

    if (platform === 'threads') {
      const [searchRes, profileRes] = await Promise.allSettled([
        fetch(
          `https://www.threads.net/api/v1/users/search/?q=${encodeURIComponent(
            searchTerm
          )}`,
          {
            method: 'GET',
            signal: controller.signal,
            headers: {
              Cookie: rawCookie,
              'X-IG-App-ID': '238260118697367',
              Referer: 'https://www.threads.net/',
              'User-Agent': DEFAULT_USER_AGENT,
              Accept: 'application/json',
            },
          }
        ),
        cleanHandle.length >= 2
          ? fetch(`https://www.threads.net/@${encodeURIComponent(cleanHandle)}`, {
              method: 'GET',
              redirect: 'manual',
              signal: controller.signal,
              headers: {
                Cookie: rawCookie,
                'User-Agent': METADATA_CRAWLER_USER_AGENT,
                Accept: 'text/html,application/xhtml+xml',
              },
            })
          : Promise.resolve(null),
      ]);

      if (searchRes.status === 'fulfilled' && searchRes.value.ok) {
        const json = (await searchRes.value.json().catch(() => null)) as {
          users?: Array<{
            username?: string;
            full_name?: string;
            profile_pic_url?: string;
            is_verified?: boolean;
            follower_count?: number;
            biography?: string;
          }>;
        } | null;
        for (const u of json?.users || []) {
          if (byKey.size >= 8) break;
          const handle = cleanSocialHandle(u.username);
          if (!handle) continue;
          const verified = u.is_verified === true;
          const fCount = u.follower_count;
          push({
            identifier: `@${handle}`,
            displayName: u.full_name?.trim() || `@${handle}`,
            subtitle: buildSocialSubtitle({
              platformName: 'Threads',
              followersCount: fCount,
              bio: u.biography,
              verified,
            }),
            avatarUrl: sanitizeAvatarUrl(u.profile_pic_url),
            verified,
            followerCount: typeof fCount === 'number' ? fCount : undefined,
            resolved: true,
          });
        }
      }

      if (
        profileRes.status === 'fulfilled' &&
        profileRes.value &&
        profileRes.value.status >= 200 &&
        profileRes.value.status < 300
      ) {
        const html = await profileRes.value.text().catch(() => '');
        if (
          html &&
          !html.toLowerCase().includes('"require_login":true') &&
          html.toLowerCase().includes(cleanHandle.toLowerCase())
        ) {
          const ogTitle = extractMetaContent(html, 'og:title');
          const ogDesc = extractMetaContent(html, 'og:description');
          const avatarUrl = sanitizeAvatarUrl(
            extractMetaContent(html, 'og:image')
          );
          const displayName = cleanProfileOgTitle(
            ogTitle,
            cleanHandle,
            'Threads'
          );
          const verified = extractVerifiedForUsernameFromHtml(
            html,
            cleanHandle
          );
          const fCount = parseFollowerFromOgDescription(ogDesc);
          if (displayName || avatarUrl) {
            push({
              identifier: `@${cleanHandle}`,
              displayName: displayName || `@${cleanHandle}`,
              subtitle: buildSocialSubtitle({
                platformName: 'Threads',
                followersCount: fCount,
                verified,
              }),
              avatarUrl,
              verified,
              followerCount: typeof fCount === 'number' ? fCount : undefined,
              resolved: true,
            });
          }
        }
      }
      return Array.from(byKey.values());
    }

    if (platform === 'facebook') {
      const [desktopSearchRes, mobileSearchRes] = await Promise.allSettled([
        fetch(
          `https://www.facebook.com/search/pages/?q=${encodeURIComponent(
            searchTerm
          )}`,
          {
            method: 'GET',
            signal: controller.signal,
            headers: {
              Cookie: rawCookie,
              'User-Agent': DEFAULT_USER_AGENT,
              Accept: 'text/html,application/xhtml+xml',
              'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
            },
          }
        ),
        fetch(
          `https://m.facebook.com/search/top/?q=${encodeURIComponent(
            searchTerm
          )}`,
          {
            method: 'GET',
            signal: controller.signal,
            headers: {
              Cookie: rawCookie,
              'User-Agent': TIKTOK_MOBILE_USER_AGENT,
              Accept: 'text/html,application/xhtml+xml',
              'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
            },
          }
        ),
      ]);

      const htmlSources: string[] = [];
      if (desktopSearchRes.status === 'fulfilled' && desktopSearchRes.value.ok) {
        const html = await desktopSearchRes.value.text().catch(() => '');
        if (html) htmlSources.push(html);
      }
      if (mobileSearchRes.status === 'fulfilled' && mobileSearchRes.value.ok) {
        const html = await mobileSearchRes.value.text().catch(() => '');
        if (html) htmlSources.push(html);
      }

      for (const html of htmlSources) {
        const pageMatches = Array.from(
          html.matchAll(
            /"url"\s*:\s*"https:\\\/\\\/www\.facebook\.com\\\/([a-zA-Z0-9._-]{2,40})\\\/?"[\s\S]{0,600}?"name"\s*:\s*"((?:[^"\\]|\\.)*)"/gi
          )
        );
        for (const m of pageMatches) {
          if (byKey.size >= 8) break;
          const handle = cleanSocialHandle(m[1]);
          if (!handle) continue;
          let parsedName = m[2];
          try {
            parsedName = JSON.parse(`"${m[2]}"`) as string;
          } catch {
            // keep raw
          }
          const windowSlice = html.slice(
            Math.max(0, (m.index ?? 0) - 200),
            Math.min(html.length, (m.index ?? 0) + 900)
          );
          const verified = /"is_verified"\s*:\s*true/i.test(windowSlice);
          const picMatch = windowSlice.match(
            /"uri"\s*:\s*"(https:[^"]+(?:fbcdn|fbsbx)[^"]+)"/i
          );
          const avatarUrl = sanitizeAvatarUrl(
            picMatch?.[1]?.replace(/\\\//g, '/')
          );
          push({
            identifier: `@${handle}`,
            displayName: parsedName?.trim() || `@${handle}`,
            subtitle: buildSocialSubtitle({
              platformName: 'Facebook',
              verified,
            }),
            avatarUrl,
            verified,
            resolved: true,
          });
        }
      }
      return Array.from(byKey.values());
    }
  } catch {
    // Aborted on 4.0s timeout or blocked by platform
  } finally {
    clearTimeout(timer);
  }

  return Array.from(byKey.values());
}

const DISCOVERY_NON_PROFILE_PATH_RE =
  /\/(p|reel|reels|stories|story|story\.php|explore|status|search|tag|tags|video|videos|posts|photos|photo|events|groups\/feed|hashtag|post|i|intent|accounts|direct|discover|share|music|login|signup|watch|directory|channel|legal|privacy|about|help|support|permalink\.php)\b/i;

function decodeDuckDuckGoHref(rawHref: string): string {
  const cleanHref = decodeHtmlEntities(rawHref).trim();
  if (!cleanHref) return '';
  try {
    const resolved = cleanHref.startsWith('//')
      ? `https:${cleanHref}`
      : cleanHref.startsWith('/')
        ? `https://duckduckgo.com${cleanHref}`
        : cleanHref;
    const u = new URL(resolved);
    const uddg = u.searchParams.get('uddg');
    if (uddg) return uddg;
    return resolved;
  } catch {
    return cleanHref;
  }
}

/**
 * Discovers real public social handles via lightweight web search index (Step B),
 * ensuring 5-6 relevant results even when no platform session cookie is connected.
 */
export async function searchPublicWebSocialHandles(
  platform: SocialPlatformKey,
  searchTerm: string,
  timeoutMs = 2500
): Promise<MonitoredAccountSearchCandidate[]> {
  const cleanQuery = searchTerm.replace(/["<>]/g, '').trim();
  if (cleanQuery.length < 2) return [];

  const platformName = getPlatformDisplayName(platform);
  const siteQuery =
    platform === 'tiktok'
      ? `site:tiktok.com/@ "${cleanQuery}"`
      : platform === 'instagram'
        ? `site:instagram.com "${cleanQuery}"`
        : platform === 'twitter'
          ? `site:x.com "${cleanQuery}"`
          : platform === 'facebook'
            ? `site:facebook.com "${cleanQuery}"`
            : `site:threads.net/@ "${cleanQuery}"`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const candidates: MonitoredAccountSearchCandidate[] = [];
  const seen = new Set<string>();

  try {
    const res = await fetch(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(siteQuery)}`,
      {
        method: 'GET',
        signal: controller.signal,
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
        },
      }
    );
    if (!res.ok) return [];
    const html = await res.text().catch(() => '');
    if (!html) return [];

    const linkRegex =
      /<a[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const fallbackRegex =
      /<a[^>]*href=["']([^"']*uddg=[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

    const matches = Array.from(html.matchAll(linkRegex));
    const entries =
      matches.length > 0 ? matches : Array.from(html.matchAll(fallbackRegex));

    for (const m of entries) {
      if (candidates.length >= 6) break;
      const resolvedUrlStr = decodeDuckDuckGoHref(m[1] || '');
      if (!resolvedUrlStr.startsWith('http')) continue;

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(resolvedUrlStr);
      } catch {
        continue;
      }

      const host = parsedUrl.hostname.toLowerCase();
      const hostMatches =
        platform === 'tiktok'
          ? host.endsWith('tiktok.com')
          : platform === 'instagram'
            ? host.endsWith('instagram.com')
            : platform === 'twitter'
              ? host.endsWith('x.com') || host.endsWith('twitter.com')
              : platform === 'facebook'
                ? host.endsWith('facebook.com') || host.endsWith('fb.com')
                : host.endsWith('threads.net') || host.endsWith('threads.com');
      if (!hostMatches) continue;

      if (DISCOVERY_NON_PROFILE_PATH_RE.test(parsedUrl.pathname)) {
        continue;
      }

      const segments = parsedUrl.pathname
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
      if (segments.length === 0) continue;

      const firstSeg = segments[0];
      if (
        (platform === 'tiktok' || platform === 'threads') &&
        !firstSeg.startsWith('@')
      ) {
        continue;
      }
      if (segments.length > 1) {
        // Ignore sub-paths under profiles (posts, followers, etc.)
        continue;
      }

      const handle = cleanSocialHandle(firstSeg);
      if (!handle) continue;
      const key = handle.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      const rawTitle = decodeHtmlEntities(
        (m[2] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      );
      const cleanedTitle = cleanProfileOgTitle(
        rawTitle,
        handle,
        platformName
      );

      candidates.push({
        identifier: `@${handle}`,
        displayName: cleanedTitle || `@${handle}`,
        subtitle: platformName,
        verified: false,
        resolved: true,
      });
    }
  } catch {
    // Bounded 2500ms timeout / network issue
  } finally {
    clearTimeout(timer);
  }

  return candidates;
}

/**
 * Generates clean, plausible handle variants from a brand/topic query
 * (e.g. "dana" -> "dana", "dana.id", "dana.indonesia", "dana_id", "danaofficial")
 * so direct profile metadata lookup can discover real accounts even when
 * web search indexes are rate-limited or social login cookies are absent.
 */
export function buildPublicHandleVariants(
  searchTerm: string,
  cleanHandle: string,
  platform: SocialPlatformKey
): string[] {
  const tokens = searchTerm
    .toLowerCase()
    .replace(/^@+/, '')
    .split(/[\s]+/)
    .map((t) => t.replace(/[^a-z0-9._-]/g, ''))
    .filter(Boolean);

  const allowDots = platform !== 'twitter';
  const variants: string[] = [];
  const seen = new Set<string>();
  const push = (val: string) => {
    const clean = val.replace(/^@+/, '');
    if (clean.length < 2 || clean.length > 35) return;
    if (!allowDots && clean.includes('.')) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    variants.push(clean);
  };

  if (cleanHandle.length >= 2) {
    push(cleanHandle);
  }

  if (tokens.length >= 2) {
    const joined = tokens.join('');
    push(joined);
    if (allowDots) push(tokens.join('.'));
    push(tokens.join('_'));
    if (tokens[0].length >= 2) {
      push(`${tokens[0]}.id`);
      push(`${tokens[0]}id`);
      push(`${tokens[0]}_id`);
    }
  } else if (tokens.length === 1 && tokens[0].length >= 2) {
    const base = tokens[0].replace(/\./g, '');
    push(base);
    if (base.length >= 3 && base.length <= 20) {
      push(`${base}indonesia`);
      push(`${base}_id`);
      if (allowDots) {
        push(`${base}.id`);
        push(`${base}.indonesia`);
      }
      push(`${base}official`);
      push(`${base}id`);
    }
  }

  return variants.slice(0, 7);
}

export function extractSocialHandlesFromFindings(
  rows: Array<{
    author: string;
    mentionedAccount: string | null;
    quote: string;
    isVerified: boolean;
  }>,
  searchTerm: string,
  cleanHandle: string
): MonitoredAccountSearchCandidate[] {
  const termLower = searchTerm.toLowerCase();
  const handleLower = cleanHandle.toLowerCase();
  const candidates: MonitoredAccountSearchCandidate[] = [];
  const seen = new Set<string>();

  const matchesQuery = (candidate: string, display: string): boolean => {
    const c = candidate.toLowerCase();
    const d = display.toLowerCase();
    if (handleLower && c.includes(handleLower)) return true;
    if (termLower && (c.includes(termLower) || d.includes(termLower))) return true;
    return false;
  };

  const pushHandle = (
    rawHandle: string | null | undefined,
    displayName: string | undefined,
    verified: boolean
  ) => {
    const clean = cleanSocialHandle(rawHandle);
    if (!clean) return;
    const resolvedDisplay = (displayName || '').trim() || `@${clean}`;
    if (!matchesQuery(clean, resolvedDisplay)) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({
      identifier: `@${clean}`,
      displayName: resolvedDisplay,
      subtitle: 'Ditemukan di hasil riset',
      verified,
      resolved: false,
    });
  };

  for (const row of rows) {
    if (candidates.length >= 8) break;

    if (row.mentionedAccount) {
      pushHandle(row.mentionedAccount, row.mentionedAccount, row.isVerified);
    }

    const author = (row.author || '').trim();
    if (author) {
      const explicitAt = author.match(/@([a-zA-Z0-9_.]{2,35})/);
      if (explicitAt?.[1]) {
        const cleanName = author
          .replace(/\(@[a-zA-Z0-9_.]{2,35}\)/, '')
          .trim();
        pushHandle(
          explicitAt[1],
          cleanName || `@${explicitAt[1]}`,
          row.isVerified
        );
      } else if (/^[a-zA-Z0-9_.]{2,35}$/.test(author)) {
        pushHandle(author, `@${author}`, row.isVerified);
      }
    }

    const quoteMatches = row.quote.matchAll(/@([a-zA-Z0-9_.]{2,35})/g);
    for (const m of quoteMatches) {
      if (candidates.length >= 8) break;
      if (m[1]) {
        pushHandle(m[1], `@${m[1]}`, false);
      }
    }
  }

  return candidates;
}
