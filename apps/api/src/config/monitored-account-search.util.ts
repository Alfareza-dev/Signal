import gplay from 'google-play-scraper';
import {
  MonitoredAccountSearchCandidate,
  SocialPlatformKey,
  SourcePlatform,
} from '@signal/shared';

export type SearchablePlatformKey = 'playstore' | SocialPlatformKey;

const PLATFORM_DISPLAY_NAMES: Record<SearchablePlatformKey, SourcePlatform> = {
  playstore: 'Play Store',
  tiktok: 'TikTok',
  twitter: 'X / Twitter',
  instagram: 'Instagram',
  threads: 'Threads',
};

const RESERVED_SOCIAL_SEGMENTS = new Set([
  'p',
  'reel',
  'reels',
  'stories',
  'story',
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
  'music',
  'login',
  'signup',
  'setting',
  'settings',
  'notifications',
  'messages',
  'web',
]);

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const METADATA_CRAWLER_USER_AGENT =
  'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
const TIKTOK_SSR_USER_AGENT = 'facebookexternalhit/1.1';

const GENERIC_AVATAR_PATTERNS = [
  'static.cdninstagram.com/rsrc.php',
  'tiktok-logo/logo.png',
  'lf16-tiktok-common',
  'abs.twimg.com/x-web/assets/og/default-og',
];

const ALLOWED_AVATAR_CDN_DOMAINS = [
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokv.com',
  'cdninstagram.com',
  'fbcdn.net',
  'twimg.com',
  'googleusercontent.com',
];

const INLINE_CDN_HOSTS = [
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokv.com',
  'cdninstagram.com',
  'fbcdn.net',
];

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

function shouldInlineCdnAvatar(rawUrl: string | undefined): boolean {
  if (!isAllowedAvatarCdnUrl(rawUrl) || !rawUrl) return false;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return INLINE_CDN_HOSTS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    );
  } catch {
    return false;
  }
}

export async function fetchAvatarBuffer(
  rawUrl: string,
  timeoutMs = 2000,
  maxBytes = 250 * 1024
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!isAllowedAvatarCdnUrl(rawUrl)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(rawUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
    });
    if (!res.ok) return null;

    const rawCt = (res.headers.get('content-type') || '').toLowerCase();
    const contentType = rawCt.split(';')[0].trim();
    if (!contentType.startsWith('image/')) return null;

    const contentLength = Number(res.headers.get('content-length') || '0');
    if (contentLength > maxBytes) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > maxBytes) return null;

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
  if (!shouldInlineCdnAvatar(rawUrl)) {
    return rawUrl;
  }

  // Inline CDN thumbnails up to 150 KB as permanent data URIs so hotlinking / URL expiration never break UI
  const fetched = await fetchAvatarBuffer(rawUrl, 2000, 150 * 1024);
  if (fetched) {
    return `data:${fetched.contentType};base64,${fetched.buffer.toString('base64')}`;
  }

  if (isAllowedAvatarCdnUrl(rawUrl)) {
    return `/config/avatar-proxy?url=${encodeURIComponent(rawUrl)}`;
  }

  return rawUrl;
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
  return null;
}

export function getPlatformDisplayName(
  platform: SearchablePlatformKey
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
    /^(?:www\.|m\.)?(?:instagram\.com|tiktok\.com|x\.com|twitter\.com|threads\.net|threads\.com)\//i.test(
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

function cleanProfileOgTitle(
  rawTitle: string | undefined,
  handle: string,
  platformName: string
): string | null {
  if (!rawTitle) return null;
  const trimmed = decodeHtmlEntities(rawTitle).trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower === platformName.toLowerCase() ||
    lower === 'x' ||
    lower === 'twitter' ||
    lower === 'instagram' ||
    lower === 'threads' ||
    lower === 'tiktok' ||
    lower.includes('log in') ||
    lower.includes('login') ||
    lower.includes('masuk') ||
    lower.includes('make your day') ||
    lower.includes('visit tiktok') ||
    lower.includes('page not found')
  ) {
    return null;
  }

  const stripped = trimmed
    .replace(/\s*[•·|]\s*.*$/u, '')
    .replace(new RegExp(`\\(@?${handle}\\)`, 'i'), '')
    .replace(/\(@[^)]+\)/g, '')
    .replace(/\s+(?:on|di)\s+(?:Instagram|Threads|TikTok|X|Twitter)\b.*$/i, '')
    .trim();

  if (!stripped || stripped.toLowerCase() === platformName.toLowerCase()) {
    return null;
  }
  return stripped;
}

function parseTikTokProfileFromHtml(
  html: string,
  safeHandle: string
): { displayName?: string; avatarUrl?: string; verified?: boolean } {
  if (!html) return {};

  // 1. Parse <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" ...> JSON cleanly
  const univMatch = html.match(
    /<script[^>]*id=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i
  );
  if (univMatch?.[1]) {
    try {
      const parsed = JSON.parse(univMatch[1]) as {
        __DEFAULT_SCOPE__?: {
          'webapp.user-detail'?: {
            userInfo?: {
              user?: {
                nickname?: string;
                avatarMedium?: string;
                avatarLarger?: string;
                avatarThumb?: string;
                verified?: boolean;
              };
            };
          };
        };
      };
      const user =
        parsed?.__DEFAULT_SCOPE__?.['webapp.user-detail']?.userInfo?.user;
      if (user) {
        const displayName = user.nickname?.trim() || undefined;
        const avatarUrl = sanitizeAvatarUrl(
          user.avatarMedium || user.avatarLarger || user.avatarThumb
        );
        if (displayName || avatarUrl) {
          return {
            displayName,
            avatarUrl,
            verified: Boolean(user.verified),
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
              avatarMedium?: string;
              avatarLarger?: string;
              avatarThumb?: string;
              verified?: boolean;
            }
          >;
        };
      };
      const usersMap = parsed?.UserModule?.users;
      const userObj =
        usersMap?.[safeHandle] ||
        usersMap?.[safeHandle.toLowerCase()] ||
        (usersMap ? Object.values(usersMap)[0] : undefined);
      if (userObj) {
        const displayName = userObj.nickname?.trim() || undefined;
        const avatarUrl = sanitizeAvatarUrl(
          userObj.avatarMedium || userObj.avatarLarger || userObj.avatarThumb
        );
        if (displayName || avatarUrl) {
          return {
            displayName,
            avatarUrl,
            verified: Boolean(userObj.verified),
          };
        }
      }
    } catch {
      // Fall through to OG meta tags
    }
  }

  // 3. Fallback: OG meta tags
  const ogTitle = extractMetaContent(html, 'og:title');
  const ogImage = extractMetaContent(html, 'og:image');
  const displayName =
    cleanProfileOgTitle(ogTitle, safeHandle, 'TikTok') || undefined;
  const avatarUrl = sanitizeAvatarUrl(ogImage);
  return { displayName, avatarUrl };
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

  // Run desktop browser fetch + SSR crawler fetch + TikTok oEmbed in parallel within shared 4000ms timeout
  const [browserRes, ssrRes, oembedRes] = await Promise.allSettled([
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
    verified = Boolean(parsed.verified);
  }

  if (ssrRes.status === 'fulfilled' && ssrRes.value) {
    const parsedSsr = parseTikTokProfileFromHtml(ssrRes.value, safeHandle);
    displayName = displayName || parsedSsr.displayName;
    avatarUrl = avatarUrl || parsedSsr.avatarUrl;
    verified = verified || Boolean(parsedSsr.verified);
  }

  if (oembedRes.status === 'fulfilled' && oembedRes.value) {
    const oembedName = oembedRes.value.author_name?.trim();
    if (
      oembedName &&
      oembedName.toLowerCase() !== 'tiktok' &&
      (!displayName ||
        displayName.toLowerCase() === `@${safeHandle}`.toLowerCase())
    ) {
      displayName = oembedName;
    }
    if (!avatarUrl && oembedRes.value.thumbnail_url) {
      avatarUrl = sanitizeAvatarUrl(oembedRes.value.thumbnail_url);
    }
  }

  if (!displayName && !avatarUrl) {
    return null;
  }

  return {
    identifier: `@${safeHandle}`,
    displayName: displayName || `@${safeHandle}`,
    subtitle: 'TikTok',
    avatarUrl,
    verified,
    resolved: true,
  };
}

export async function lookupPublicSocialProfileMeta(
  platform: SocialPlatformKey,
  cleanHandle: string,
  rawCookie?: string
): Promise<MonitoredAccountSearchCandidate | null> {
  const safeHandle = cleanSocialHandle(cleanHandle);
  if (!safeHandle) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);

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
      const res = await fetch(profileUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          ...(rawCookie ? { Cookie: rawCookie } : {}),
          'User-Agent': METADATA_CRAWLER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
        },
      });
      if (!res.ok) return null;
      const html = await res.text().catch(() => '');
      if (!html || html.toLowerCase().includes('"require_login":true')) {
        return null;
      }

      const ogTitle = extractMetaContent(html, 'og:title');
      const avatarUrl = sanitizeAvatarUrl(extractMetaContent(html, 'og:image'));
      const displayName = cleanProfileOgTitle(
        ogTitle,
        safeHandle,
        'Instagram'
      );

      if (!displayName && !avatarUrl) return null;

      return {
        identifier: `@${safeHandle}`,
        displayName: displayName || `@${safeHandle}`,
        subtitle: 'Instagram',
        avatarUrl,
        verified: false,
        resolved: true,
      };
    }

    if (platform === 'threads') {
      const res = await fetch(
        `https://www.threads.net/@${encodeURIComponent(safeHandle)}`,
        {
          method: 'GET',
          signal: controller.signal,
          headers: {
            ...(rawCookie ? { Cookie: rawCookie } : {}),
            'User-Agent': METADATA_CRAWLER_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
          },
        }
      );
      if (!res.ok) return null;
      const html = await res.text().catch(() => '');
      if (!html || html.toLowerCase().includes('"require_login":true')) {
        return null;
      }

      const ogTitle = extractMetaContent(html, 'og:title');
      const avatarUrl = sanitizeAvatarUrl(extractMetaContent(html, 'og:image'));
      const displayName = cleanProfileOgTitle(ogTitle, safeHandle, 'Threads');

      if (!displayName && !avatarUrl) return null;

      return {
        identifier: `@${safeHandle}`,
        displayName: displayName || `@${safeHandle}`,
        subtitle: 'Threads',
        avatarUrl,
        verified: false,
        resolved: true,
      };
    }

    if (platform === 'twitter') {
      const res = await fetch(
        `https://x.com/${encodeURIComponent(safeHandle)}`,
        {
          method: 'GET',
          signal: controller.signal,
          headers: {
            ...(rawCookie ? { Cookie: rawCookie } : {}),
            'User-Agent': METADATA_CRAWLER_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
          },
        }
      );
      if (!res.ok) return null;
      const html = await res.text().catch(() => '');
      if (!html) return null;

      const ogTitle = extractMetaContent(html, 'og:title');
      const avatarUrl = sanitizeAvatarUrl(extractMetaContent(html, 'og:image'));
      const displayName = cleanProfileOgTitle(
        ogTitle,
        safeHandle,
        'X / Twitter'
      );

      if (!displayName && !avatarUrl) return null;

      return {
        identifier: `@${safeHandle}`,
        displayName: displayName || `@${safeHandle}`,
        subtitle: 'X / Twitter',
        avatarUrl,
        verified: false,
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
  const timer = setTimeout(() => controller.abort(), 3500);
  const candidates: MonitoredAccountSearchCandidate[] = [];
  const seen = new Set<string>();

  const push = (item: MonitoredAccountSearchCandidate) => {
    const key = item.identifier.toLowerCase();
    if (!item.identifier || seen.has(key)) return;
    seen.add(key);
    candidates.push(item);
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

      const [topSearchRes, exactProfileRes] = await Promise.allSettled([
        fetch(
          `https://www.instagram.com/api/v1/web/search/topsearch/?context=user&query=${encodeURIComponent(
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
              profile_pic_url?: string;
              profile_pic_url_hd?: string;
              is_verified?: boolean;
            };
          };
        } | null;
        const u = pJson?.data?.user;
        const handle = cleanSocialHandle(u?.username);
        if (handle) {
          push({
            identifier: `@${handle}`,
            displayName: u?.full_name?.trim() || `@${handle}`,
            subtitle: 'Instagram',
            avatarUrl: sanitizeAvatarUrl(
              u?.profile_pic_url_hd || u?.profile_pic_url
            ),
            verified: Boolean(u?.is_verified),
            resolved: true,
          });
        }
      }

      if (topSearchRes.status === 'fulfilled' && topSearchRes.value.ok) {
        const json = (await topSearchRes.value.json().catch(() => null)) as {
          users?: Array<{
            user?: {
              username?: string;
              full_name?: string;
              profile_pic_url?: string;
              is_verified?: boolean;
            };
          }>;
        } | null;
        for (const entry of json?.users || []) {
          if (candidates.length >= 6) break;
          const handle = cleanSocialHandle(entry?.user?.username);
          if (!handle) continue;
          push({
            identifier: `@${handle}`,
            displayName: entry.user?.full_name?.trim() || `@${handle}`,
            subtitle: 'Instagram',
            avatarUrl: sanitizeAvatarUrl(entry.user?.profile_pic_url),
            verified: Boolean(entry.user?.is_verified),
            resolved: true,
          });
        }
      }
      return candidates;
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
            ext_is_blue_verified?: boolean;
          }>;
        } | null;
        for (const u of json?.users || []) {
          if (candidates.length >= 6) break;
          const handle = cleanSocialHandle(u.screen_name);
          if (!handle) continue;
          push({
            identifier: `@${handle}`,
            displayName: u.name?.trim() || `@${handle}`,
            subtitle: 'X / Twitter',
            avatarUrl: sanitizeAvatarUrl(u.profile_image_url_https),
            verified: Boolean(u.verified || u.ext_is_blue_verified),
            resolved: true,
          });
        }
      }
      return candidates;
    }

    if (platform === 'tiktok') {
      const res = await fetch(
        `https://www.tiktok.com/api/search/user/full/?keyword=${encodeURIComponent(
          searchTerm
        )}&count=6`,
        {
          method: 'GET',
          signal: controller.signal,
          headers: {
            Cookie: rawCookie,
            Referer: 'https://www.tiktok.com/',
            'User-Agent': DEFAULT_USER_AGENT,
            Accept: 'application/json',
          },
        }
      );
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          user_list?: Array<{
            user_info?: {
              unique_id?: string;
              nickname?: string;
              verification_type?: number;
              avatar_thumb?: { url_list?: string[] };
            };
          }>;
        } | null;
        for (const entry of json?.user_list || []) {
          if (candidates.length >= 6) break;
          const info = entry?.user_info;
          const handle = cleanSocialHandle(info?.unique_id);
          if (!handle) continue;
          push({
            identifier: `@${handle}`,
            displayName: info?.nickname?.trim() || `@${handle}`,
            subtitle: 'TikTok',
            avatarUrl: sanitizeAvatarUrl(info?.avatar_thumb?.url_list?.[0]),
            verified: Number(info?.verification_type || 0) > 0,
            resolved: true,
          });
        }
      }
      return candidates;
    }

    if (platform === 'threads' && cleanHandle.length >= 2) {
      const res = await fetch(
        `https://www.threads.net/@${encodeURIComponent(cleanHandle)}`,
        {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            Cookie: rawCookie,
            'User-Agent': METADATA_CRAWLER_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
          },
        }
      );
      if (res.status >= 200 && res.status < 300) {
        const html = await res.text().catch(() => '');
        if (
          html &&
          !html.toLowerCase().includes('"require_login":true') &&
          html.toLowerCase().includes(cleanHandle.toLowerCase())
        ) {
          const ogTitle = extractMetaContent(html, 'og:title');
          const avatarUrl = sanitizeAvatarUrl(
            extractMetaContent(html, 'og:image')
          );
          const displayName = cleanProfileOgTitle(
            ogTitle,
            cleanHandle,
            'Threads'
          );
          if (displayName || avatarUrl) {
            push({
              identifier: `@${cleanHandle}`,
              displayName: displayName || `@${cleanHandle}`,
              subtitle: 'Threads',
              avatarUrl,
              verified: true,
              resolved: true,
            });
          }
        }
      }
      return candidates;
    }
  } catch {
    // Aborted on 3.5s timeout or blocked by platform
  } finally {
    clearTimeout(timer);
  }

  return candidates;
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
