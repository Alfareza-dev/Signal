import { createHash } from 'node:crypto';
import {
  parseStoredSocialSession,
  SocialPlatformKey,
  SourcePlatform,
  StoredCookieSameSite,
} from '@signal/shared';
import type { Browser, BrowserContext, Page, Response } from 'playwright';
import {
  detectCaptchaGate,
  launchHeadlessBrowserWithMeta,
} from '../common/browser-launcher';
import {
  AdapterScrapeResult,
  AdapterTimeoutError,
  isAbortOrTimeoutError,
  parseCompactCount,
  PlaywrightSessionPoolLike,
  RawScrapedItem,
  sanitizeDesktopUserAgent,
  ScrapeAdapterContext,
} from './types';

const PLATFORM_DOMAINS: Record<SocialPlatformKey, string[]> = {
  twitter: ['.x.com', '.twitter.com'],
  instagram: ['.instagram.com'],
  tiktok: ['.tiktok.com'],
  threads: ['.threads.net', '.threads.com', '.instagram.com'],
  facebook: ['.facebook.com', '.fb.com'],
};

const PLATFORM_NAMES: Record<SocialPlatformKey, SourcePlatform> = {
  twitter: 'X / Twitter',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  threads: 'Threads',
  facebook: 'Facebook',
};

type PlaywrightCookieInput = Parameters<BrowserContext['addCookies']>[0][number];

const BLOCKED_RESOURCE_TYPES = new Set([
  'image',
  'media',
  'font',
  'texttrack',
  'beacon',
]);

const BLOCKED_TRACKER_URL_RE =
  /(?:google-analytics\.com|googletagmanager\.com|doubleclick\.net|googlesyndication\.com|sentry\.io|analytics\.tiktok\.com|mon(?:-va)?\.tiktokv\.com|logging_client_events|\/tr\/?\?|connect\.facebook\.net\/signals)/i;

const TRANSIENT_ANTI_BOT_COOKIES = new Set(['__cf_bm']);

export function buildMatchingDesktopUserAgent(
  browserVersion: string,
  platform: NodeJS.Platform = process.platform
): string {
  const majorMatch = (browserVersion || '').match(/(\d{2,3})/);
  const major = majorMatch ? majorMatch[1] : '136';
  const osToken =
    platform === 'darwin'
      ? 'Macintosh; Intel Mac OS X 10_15_7'
      : platform === 'win32'
        ? 'Windows NT 10.0; Win64; x64'
        : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${osToken}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

function parseCookieHeaderToPlaywright(
  cookieInput: string,
  domains: string[]
): PlaywrightCookieInput[] {
  const parsed = parseStoredSocialSession(cookieInput, domains);
  const out: PlaywrightCookieInput[] = [];
  const seen = new Set<string>();
  const defaultExpires = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;

  for (const ck of parsed.cookies) {
    if (TRANSIENT_ANTI_BOT_COOKIES.has(ck.name.toLowerCase())) continue;
    const key = `${ck.domain.toLowerCase()}:${ck.path}:${ck.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: ck.name,
      value: ck.value,
      domain: ck.domain,
      path: ck.path || '/',
      secure: ck.secure ?? true,
      httpOnly: ck.httpOnly ?? false,
      sameSite: ck.sameSite ?? 'Lax',
      expires: ck.expires ?? defaultExpires,
      ...(ck.partitionKey ? { partitionKey: ck.partitionKey } : {}),
    });
  }
  return out;
}

function parseRateLimitResetMs(res: Response): number | undefined {
  const headers = res.headers();
  const retryAfter = headers['retry-after'];
  if (retryAfter) {
    const secs = Number.parseInt(retryAfter, 10);
    if (Number.isFinite(secs) && secs > 0) {
      return secs * 1000;
    }
  }
  const resetEpoch = headers['x-rate-limit-reset'];
  if (resetEpoch) {
    const ts = Number.parseInt(resetEpoch, 10);
    if (Number.isFinite(ts) && ts > 1_000_000_000) {
      const delta = ts * 1000 - Date.now();
      if (delta > 0) return delta;
    }
  }
  return undefined;
}

async function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new AdapterTimeoutError();
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AdapterTimeoutError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function jitterWait(
  signal: AbortSignal | undefined,
  minMs = 1100,
  maxMs = 2200
): Promise<void> {
  const duration = Math.round(minMs + Math.random() * (maxMs - minMs));
  await waitWithAbort(duration, signal);
}

export function createItemCollector(limit: number, ctx: ScrapeAdapterContext) {
  const map = new Map<string, RawScrapedItem>();
  return {
    get size() {
      return map.size;
    },
    get items() {
      return Array.from(map.values()).slice(0, limit);
    },
    push(item: RawScrapedItem) {
      if (map.size >= limit) return false;
      const cleanQuote = item.quote.trim();
      if (!cleanQuote) return false;
      const key = item.externalId
        ? `${item.source}:ext:${item.externalId}`
        : item.referenceUrl
          ? `${item.source}:url:${item.referenceUrl}`
          : `${item.source}:${item.author}:${cleanQuote.slice(0, 80)}`;
      if (map.has(key)) return false;
      const normalized = { ...item, quote: cleanQuote };
      map.set(key, normalized);
      ctx.partialItems?.push(normalized);
      return true;
    },
  };
}

export function cleanThreadsLeadingPrefix(raw: string): string {
  let out = raw.replace(/\u00a0/g, ' ').trim();
  const TIME_PREFIX_RE =
    /^(?:\d+\s*(?:hari|jam|menit|detik|minggu|bulan|tahun|mnt|dtk|mgg|hr|bln|thn|min|mins|hrs?|days?|wks?|mos?|yrs?|[smhdjw])(?:\s+yang\s+lalu|\s+lalu|\s+ago)?)(?:[\s·•\-:|]+|$)/i;
  const LOCATION_TIME_PREFIX_RE =
    /^[A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ.,\s-]{1,28}\s+(?:\d+\s*(?:hari|jam|menit|detik|minggu|bulan|tahun|mnt|dtk|mgg|hr|min|mins|hrs?|days?|wks?|[smhdjw])(?:\s+yang\s+lalu|\s+lalu|\s+ago)?)(?:[\s·•\-:|]+|$)/;

  for (let i = 0; i < 4; i++) {
    const before = out;
    out = out.replace(TIME_PREFIX_RE, '').trim();
    out = out.replace(LOCATION_TIME_PREFIX_RE, '').trim();
    if (out === before) break;
  }
  return out.replace(/^(?:·|•|-|\||:)+\s*/, '').trim();
}

function parseThreadsCardText(rawText: string, author: string): string {
  const COUNT = /^(\/|\d+([.,]\d+)?( rb| jt| K| M)?|\d+\/\d+)$/;
  const DATE = /^(\d{1,2}\/\d{1,2}\/\d{2,4}|\d+\s?(dtk|mnt|jam|hari|hr|mgg|bln|[smhdjw]))$/i;
  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const dateIdx = lines.slice(0, 4).findIndex((l) => DATE.test(l));
  const body = lines.slice(
    dateIdx >= 0 ? dateIdx + 1 : lines[0] === author ? 1 : 0
  );
  while (body.length > 1 && COUNT.test(body[body.length - 1])) {
    body.pop();
  }
  return cleanThreadsLeadingPrefix(body.join('\n').trim());
}

export function parseMetaJsonPayload(rawText: string): unknown[] {
  const cleaned = rawText.replace(/^\s*for\s*\(\s*;\s*;\s*\)\s*;\s*/, '').trim();
  if (!cleaned) return [];
  try {
    return [JSON.parse(cleaned)];
  } catch {
    const out: unknown[] = [];
    for (const line of cleaned.split(/\r?\n/)) {
      const trimmed = line.replace(/^\s*for\s*\(\s*;\s*;\s*\)\s*;\s*/, '').trim();
      if (!trimmed || trimmed[0] !== '{') continue;
      try {
        out.push(JSON.parse(trimmed));
      } catch {
        // Ignore partial chunk line
      }
    }
    return out;
  }
}

function hashSnippet(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function normalizeFbHref(rawHref: string): string {
  if (!rawHref) return '';
  try {
    const u = new URL(
      rawHref.startsWith('http')
        ? rawHref
        : `https://www.facebook.com${rawHref.startsWith('/') ? '' : '/'}${rawHref}`
    );
    for (const p of Array.from(u.searchParams.keys())) {
      if (
        p.startsWith('__cft__') ||
        p === '__tn__' ||
        p === 'ref' ||
        p === 'mibextid'
      ) {
        u.searchParams.delete(p);
      }
    }
    return u.toString();
  } catch {
    return rawHref;
  }
}

export function collectTweetsFromJson(
  payload: unknown,
  collector: ReturnType<typeof createItemCollector>,
  limit: number
) {
  const stack: unknown[] = [payload];
  const seenObjs = new WeakSet<object>();
  let visited = 0;

  while (stack.length > 0 && collector.size < limit && visited < 40000) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;
    if (seenObjs.has(node)) continue;
    seenObjs.add(node);
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }

    const rawObj = node as Record<string, unknown>;
    let obj =
      rawObj.__typename === 'TweetWithVisibilityResults' &&
      rawObj.tweet &&
      typeof rawObj.tweet === 'object'
        ? (rawObj.tweet as Record<string, unknown>)
        : rawObj;

    // Unwrap retweeted_status_result so truncated "RT @user: ..." captures full original tweet text
    const retweeted = (
      (obj.legacy as Record<string, unknown> | undefined)?.retweeted_status_result as
        | { result?: Record<string, unknown> }
        | undefined
    )?.result;
    if (retweeted && typeof retweeted === 'object') {
      obj =
        retweeted.__typename === 'TweetWithVisibilityResults' &&
        retweeted.tweet &&
        typeof retweeted.tweet === 'object'
          ? (retweeted.tweet as Record<string, unknown>)
          : retweeted;
    }

    const legacy =
      obj.legacy && typeof obj.legacy === 'object'
        ? (obj.legacy as Record<string, unknown>)
        : obj;
    const details =
      obj.details && typeof obj.details === 'object'
        ? (obj.details as Record<string, unknown>)
        : null;
    const counts =
      obj.counts && typeof obj.counts === 'object'
        ? (obj.counts as Record<string, unknown>)
        : null;

    const noteTweetText = (
      obj.note_tweet as
        | { note_tweet_results?: { result?: { text?: string } } }
        | undefined
    )?.note_tweet_results?.result?.text;

    const fullText =
      (typeof noteTweetText === 'string' && noteTweetText.trim()
        ? noteTweetText
        : '') ||
      (typeof details?.full_text === 'string' && details.full_text.trim()
        ? details.full_text
        : '') ||
      (typeof legacy.full_text === 'string'
        ? legacy.full_text
        : typeof legacy.text === 'string' && typeof legacy.id_str === 'string'
          ? legacy.text
          : '');

    const tweetId =
      typeof legacy.id_str === 'string'
        ? legacy.id_str
        : typeof obj.rest_id === 'string'
          ? obj.rest_id
          : '';

    if (fullText && tweetId && /^\d+$/.test(tweetId)) {
      const userResult = (
        obj.core as
          | {
              user_results?: {
                result?: {
                  is_blue_verified?: boolean;
                  verification?: { is_blue_verified?: boolean; verified?: boolean };
                  core?: { screen_name?: string; verified?: boolean };
                  legacy?: { screen_name?: string; verified?: boolean };
                };
              };
            }
          | undefined
      )?.user_results?.result;
      const screenName =
        userResult?.legacy?.screen_name ||
        userResult?.core?.screen_name ||
        'x_member';
      const likes =
        Number(counts?.favorite_count ?? legacy.favorite_count ?? 0) || 0;
      const shares =
        (Number(counts?.retweet_count ?? legacy.retweet_count ?? 0) || 0) +
        (Number(counts?.quote_count ?? legacy.quote_count ?? 0) || 0);
      const comments =
        Number(counts?.reply_count ?? legacy.reply_count ?? 0) || 0;
      const extMedia = (
        legacy.extended_entities as { media?: unknown[] } | undefined
      )?.media;
      const entMedia = (
        legacy.entities as { media?: unknown[] } | undefined
      )?.media;
      const mediaEntities2 = Array.isArray(obj.media_entities2)
        ? obj.media_entities2
        : null;
      const createdAtMs =
        typeof details?.created_at_ms === 'number' &&
        Number.isFinite(details.created_at_ms) &&
        details.created_at_ms > 1_000_000_000_000
          ? details.created_at_ms
          : null;
      const publishedAt =
        createdAtMs != null
          ? new Date(createdAtMs).toISOString()
          : typeof legacy.created_at === 'string'
            ? legacy.created_at
            : undefined;
      collector.push({
        quote: fullText,
        author: `@${screenName.replace(/^@/, '')}`,
        source: 'X / Twitter',
        channel: 'twitter',
        externalId: `x-${tweetId}`,
        referenceUrl: `https://x.com/${screenName.replace(/^@/, '')}/status/${tweetId}`,
        likes,
        shares,
        comments,
        interactions: likes + shares + comments,
        hasMedia: Boolean(
          (mediaEntities2 && mediaEntities2.length > 0) ||
            (Array.isArray(extMedia) && extMedia.length > 0) ||
            (Array.isArray(entMedia) && entMedia.length > 0)
        ),
        isVerified: Boolean(
          userResult?.verification?.is_blue_verified ||
            userResult?.verification?.verified ||
            userResult?.is_blue_verified ||
            userResult?.legacy?.verified ||
            userResult?.core?.verified
        ),
        publishedAt,
      });
    }

    for (const val of Object.values(rawObj)) {
      if (val && typeof val === 'object') {
        stack.push(val);
      }
    }
  }
}

export function collectInstagramMediaFromJson(
  payload: unknown,
  collector: ReturnType<typeof createItemCollector>,
  limit: number
) {
  const stack: unknown[] = [payload];
  const seenObjs = new WeakSet<object>();
  let visited = 0;

  while (stack.length > 0 && collector.size < limit && visited < 35000) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;
    if (seenObjs.has(node)) continue;
    seenObjs.add(node);
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }

    const obj = node as Record<string, unknown>;
    const shortcode =
      typeof obj.code === 'string'
        ? obj.code
        : typeof obj.shortcode === 'string'
        ? obj.shortcode
        : '';

    const captionObj =
      obj.caption && typeof obj.caption === 'object'
        ? (obj.caption as Record<string, unknown>)
        : null;
    const edgeCaption = (
      obj.edge_media_to_caption as {
        edges?: { node?: { text?: string } }[];
      }
    )?.edges?.[0]?.node?.text;

    const caption =
      (typeof captionObj?.text === 'string' ? captionObj.text : '') ||
      (typeof edgeCaption === 'string' ? edgeCaption : '');

    if (shortcode && caption.trim().length > 10) {
      const userObj =
        obj.user && typeof obj.user === 'object'
          ? (obj.user as Record<string, unknown>)
          : obj.owner && typeof obj.owner === 'object'
          ? (obj.owner as Record<string, unknown>)
          : null;
      const username =
        typeof userObj?.username === 'string' ? userObj.username : 'ig_member';
      const likes = Number(
        obj.like_count ??
          (obj.edge_liked_by as { count?: number } | undefined)?.count ??
          0
      ) || 0;
      const comments = Number(
        obj.comment_count ??
          (obj.edge_media_to_comment as { count?: number } | undefined)?.count ??
          0
      ) || 0;

      collector.push({
        quote: caption,
        author: `@${username.replace(/^@/, '')}`,
        source: 'Instagram',
        channel: 'instagram',
        externalId: `ig-${shortcode}`,
        referenceUrl: `https://www.instagram.com/p/${shortcode}/`,
        likes,
        shares: 0,
        comments,
        interactions: likes + comments,
        isVerified: Boolean(userObj?.is_verified),
        hasMedia: true,
        publishedAt:
          typeof obj.taken_at === 'number'
            ? obj.taken_at
            : typeof obj.taken_at_timestamp === 'number'
              ? obj.taken_at_timestamp
              : undefined,
      });
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        stack.push(val);
      }
    }
  }
}

export function collectTikTokItemsFromJson(
  payload: unknown,
  collector: ReturnType<typeof createItemCollector>,
  limit: number,
  fallbackTerm: string
) {
  const stack: unknown[] = [payload];
  const seenObjs = new WeakSet<object>();
  let visited = 0;

  while (stack.length > 0 && collector.size < limit && visited < 35000) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;
    if (seenObjs.has(node)) continue;
    seenObjs.add(node);
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }

    const rawObj = node as Record<string, unknown>;
    const obj =
      rawObj.aweme_info && typeof rawObj.aweme_info === 'object'
        ? (rawObj.aweme_info as Record<string, unknown>)
        : rawObj.itemStruct && typeof rawObj.itemStruct === 'object'
          ? (rawObj.itemStruct as Record<string, unknown>)
          : rawObj.item && typeof rawObj.item === 'object'
            ? (rawObj.item as Record<string, unknown>)
            : rawObj;

    const desc = typeof obj.desc === 'string' ? obj.desc.trim() : '';
    const videoId =
      typeof obj.id === 'string'
        ? obj.id
        : typeof obj.aweme_id === 'string'
          ? obj.aweme_id
          : '';
    const authorObj =
      obj.author && typeof obj.author === 'object'
        ? (obj.author as Record<string, unknown>)
        : null;

    if (desc.length > 5 && (authorObj || /^\d{10,}$/.test(videoId))) {
      const handle =
        typeof authorObj?.uniqueId === 'string'
          ? authorObj.uniqueId
          : typeof authorObj?.unique_id === 'string'
            ? authorObj.unique_id
            : 'tiktok_user';
      const stats =
        (obj.stats && typeof obj.stats === 'object'
          ? (obj.stats as Record<string, unknown>)
          : obj.statistics && typeof obj.statistics === 'object'
            ? (obj.statistics as Record<string, unknown>)
            : {}) || {};
      const likes = Number(stats.diggCount ?? stats.digg_count ?? 0) || 0;
      const shares = Number(stats.shareCount ?? stats.share_count ?? 0) || 0;
      const comments = Number(stats.commentCount ?? stats.comment_count ?? 0) || 0;
      const isVerified = Boolean(
        authorObj?.verified === true ||
          authorObj?.is_verified === true ||
          (typeof authorObj?.customVerify === 'string' &&
            authorObj.customVerify.trim().length > 0) ||
          (typeof authorObj?.enterpriseVerifyReason === 'string' &&
            authorObj.enterpriseVerifyReason.trim().length > 0)
      );

      collector.push({
        quote: desc,
        author: `@${handle.replace(/^@/, '')}`,
        source: 'TikTok',
        channel: 'tiktok',
        externalId: videoId ? `tt-${videoId}` : undefined,
        referenceUrl: videoId
          ? `https://www.tiktok.com/@${handle.replace(/^@/, '')}/video/${videoId}`
          : `https://www.tiktok.com/search?q=${encodeURIComponent(fallbackTerm)}`,
        likes,
        shares,
        comments,
        interactions: likes + shares + comments,
        isVerified,
        hasMedia: true,
        publishedAt:
          typeof obj.createTime === 'number'
            ? obj.createTime
            : typeof obj.createTime === 'string' && /^\d+$/.test(obj.createTime)
              ? Number(obj.createTime)
              : typeof obj.create_time === 'number'
                ? obj.create_time
                : undefined,
      });
    }

    for (const val of Object.values(rawObj)) {
      if (val && typeof val === 'object') {
        stack.push(val);
      }
    }
  }
}

export function collectThreadsFromJson(
  payload: unknown,
  collector: ReturnType<typeof createItemCollector>,
  limit: number
) {
  const stack: unknown[] = [payload];
  const seenObjs = new WeakSet<object>();
  let visited = 0;

  while (stack.length > 0 && collector.size < limit && visited < 40000) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;
    if (seenObjs.has(node)) continue;
    seenObjs.add(node);
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }

    const obj = node as Record<string, unknown>;
    const post =
      obj.post && typeof obj.post === 'object'
        ? (obj.post as Record<string, unknown>)
        : obj;
    const caption =
      post.caption && typeof post.caption === 'object'
        ? (post.caption as Record<string, unknown>)
        : null;
    const tpInfo =
      post.text_post_app_info && typeof post.text_post_app_info === 'object'
        ? (post.text_post_app_info as {
            direct_reply_count?: number;
            repost_count?: number;
            quote_count?: number;
            text_fragments?: { fragments?: Array<{ plaintext?: string }> };
          })
        : undefined;
    const fragmentText = Array.isArray(tpInfo?.text_fragments?.fragments)
      ? tpInfo!.text_fragments!.fragments
          .map((fr) => (typeof fr?.plaintext === 'string' ? fr.plaintext : ''))
          .join('')
          .trim()
      : '';
    const text =
      (typeof caption?.text === 'string' && caption.text.trim()) || fragmentText;
    const code = typeof post.code === 'string' ? post.code : '';
    const user =
      post.user && typeof post.user === 'object'
        ? (post.user as Record<string, unknown>)
        : null;
    const username =
      typeof user?.username === 'string' ? user.username : '';

    if (text.length > 8 && code && username) {
      const likes = Number(post.like_count ?? 0) || 0;
      const shares =
        (Number(tpInfo?.repost_count ?? 0) || 0) +
        (Number(tpInfo?.quote_count ?? 0) || 0);
      const comments = Number(tpInfo?.direct_reply_count ?? 0) || 0;
      const hasMedia = Boolean(
        post.image_versions2 ||
          (Array.isArray(post.video_versions) && post.video_versions.length > 0) ||
          (Array.isArray(post.carousel_media) && post.carousel_media.length > 0)
      );
      collector.push({
        quote: cleanThreadsLeadingPrefix(text),
        author: `@${username.replace(/^@/, '')}`,
        source: 'Threads',
        channel: 'threads',
        externalId: `th-${code}`,
        referenceUrl: `https://www.threads.com/@${username}/post/${code}`,
        likes,
        shares,
        comments,
        interactions: likes + shares + comments,
        hasMedia,
        isVerified: Boolean(user?.is_verified),
        publishedAt:
          typeof post.taken_at === 'number' ? post.taken_at : undefined,
      });
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        stack.push(val);
      }
    }
  }
}

export function collectFacebookFromJson(
  payload: unknown,
  collector: ReturnType<typeof createItemCollector>,
  limit: number,
  fallbackTerm: string
) {
  const stack: unknown[] = [payload];
  const seenObjs = new WeakSet<object>();
  let visited = 0;

  while (stack.length > 0 && collector.size < limit && visited < 50000) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;
    if (seenObjs.has(node)) continue;
    seenObjs.add(node);
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }

    const obj = node as Record<string, unknown>;
    const cometSections =
      obj.comet_sections && typeof obj.comet_sections === 'object'
        ? (obj.comet_sections as Record<string, unknown>)
        : null;
    const cometContentStory = (
      cometSections?.content as
        | { story?: Record<string, unknown> }
        | undefined
    )?.story;
    const story =
      cometContentStory ||
      (obj.story && typeof obj.story === 'object'
        ? (obj.story as Record<string, unknown>)
        : obj);

    const storyCometSections =
      story.comet_sections && typeof story.comet_sections === 'object'
        ? (story.comet_sections as Record<string, unknown>)
        : null;

    const msgObj =
      (story.message && typeof story.message === 'object'
        ? (story.message as Record<string, unknown>)
        : null) ||
      (
        storyCometSections?.message as
          | { story?: { message?: Record<string, unknown> } }
          | undefined
      )?.story?.message ||
      (
        storyCometSections?.message_container as
          | { story?: { message?: Record<string, unknown> } }
          | undefined
      )?.story?.message ||
      null;
    const body =
      typeof msgObj?.text === 'string'
        ? msgObj.text.replace(/\s+/g, ' ').trim()
        : '';

    const contextLayoutSections = (
      cometSections?.context_layout as
        | { story?: { comet_sections?: Record<string, unknown> } }
        | undefined
    )?.story?.comet_sections;
    const contextActors = (
      contextLayoutSections?.actor_photo as
        | { story?: { actors?: Array<Record<string, unknown>> } }
        | undefined
    )?.story?.actors;

    const actors = Array.isArray(story.actors)
      ? (story.actors as Array<Record<string, unknown>>)
      : Array.isArray(obj.actors)
        ? (obj.actors as Array<Record<string, unknown>>)
        : Array.isArray(contextActors)
          ? contextActors
          : [];
    const actorName =
      typeof actors[0]?.name === 'string'
        ? actors[0].name.replace(/\s+/g, ' ').trim()
        : '';

    if (
      body.length >= 18 &&
      actorName.length >= 2 &&
      !/^(?:including results for|search instead for|people also search for|menampilkan hasil untuk|telusuri sebagai gantinya|orang juga menelusuri)\b/i.test(
        body
      ) &&
      !/^(?:facebook_user|facebook_commenter|posts?|postingan|filters?|semua)$/i.test(
        actorName.replace(/^@+/, '').toLowerCase()
      )
    ) {
      // Extract Comet metadata array (modern location of creation_time & permalink URL)
      const metadataArr = Array.isArray(contextLayoutSections?.metadata)
        ? (contextLayoutSections?.metadata as Array<{
            story?: { creation_time?: number; url?: string };
          }>)
        : [];
      const metaStory = metadataArr.find(
        (m) => m?.story?.creation_time || m?.story?.url
      )?.story;
      const timestampStory = (
        cometSections?.timestamp as
          | { story?: { creation_time?: number; url?: string } }
          | undefined
      )?.story;

      const rawUrl =
        (typeof story.wwwURL === 'string' && story.wwwURL) ||
        (typeof story.url === 'string' && story.url) ||
        (typeof story.permalink_url === 'string' && story.permalink_url) ||
        (typeof obj.wwwURL === 'string' && obj.wwwURL) ||
        (typeof metaStory?.url === 'string' && metaStory.url) ||
        (typeof timestampStory?.url === 'string' && timestampStory.url) ||
        '';
      const normalizedHref = normalizeFbHref(rawUrl);

      // Extract Comet UFI feedback object (supports both top-level and deeply nested comet_sections.feedback)
      const cometUfiFeedback = (
        cometSections?.feedback as
          | {
              story?: {
                story_ufi_container?: {
                  story?: {
                    feedback_context?: {
                      feedback_target_with_context?: {
                        comet_ufi_summary_and_actions_renderer?: {
                          feedback?: Record<string, unknown>;
                        };
                      };
                    };
                  };
                };
                feedback_context?: {
                  feedback_target_with_context?: {
                    comet_ufi_summary_and_actions_renderer?: {
                      feedback?: Record<string, unknown>;
                    };
                  };
                };
              };
            }
          | undefined
      )?.story;
      const deepFeedback =
        cometUfiFeedback?.story_ufi_container?.story?.feedback_context
          ?.feedback_target_with_context
          ?.comet_ufi_summary_and_actions_renderer?.feedback ||
        cometUfiFeedback?.feedback_context?.feedback_target_with_context
          ?.comet_ufi_summary_and_actions_renderer?.feedback ||
        null;

      const feedback =
        deepFeedback ||
        (story.feedback && typeof story.feedback === 'object'
          ? (story.feedback as Record<string, unknown>)
          : obj.feedback && typeof obj.feedback === 'object'
            ? (obj.feedback as Record<string, unknown>)
            : null) ||
        null;

      const likes =
        Number(
          (feedback?.reaction_count as { count?: number } | undefined)?.count ??
            (feedback?.reactors as { count?: number } | undefined)?.count ??
            0
        ) || 0;
      const comments =
        Number(
          (
            feedback?.comment_rendering_instance as
              | { comments?: { total_count?: number } }
              | undefined
          )?.comments?.total_count ??
            (
              feedback?.comment_list_renderer as
                | { feedback?: { comment_rendering_instance?: { comments?: { total_count?: number } } } }
                | undefined
            )?.feedback?.comment_rendering_instance?.comments?.total_count ??
            feedback?.total_comment_count ??
            0
        ) || 0;
      const shares =
        Number(
          (feedback?.share_count as { count?: number } | undefined)?.count ?? 0
        ) || 0;
      const postId =
        (typeof story.post_id === 'string' && story.post_id) ||
        (typeof obj.post_id === 'string' && obj.post_id) ||
        (typeof story.id === 'string' && story.id) ||
        hashSnippet(`${normalizedHref || actorName}:${body.slice(0, 120)}`);

      const creationTime =
        typeof story.creation_time === 'number'
          ? story.creation_time
          : typeof obj.creation_time === 'number'
            ? obj.creation_time
            : typeof metaStory?.creation_time === 'number'
              ? metaStory.creation_time
              : typeof timestampStory?.creation_time === 'number'
                ? timestampStory.creation_time
                : undefined;

      collector.push({
        quote: body.slice(0, 900),
        author: actorName.startsWith('@') ? actorName : `@${actorName}`,
        source: 'Facebook',
        channel: 'facebook',
        externalId: `fb-${postId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)}`,
        referenceUrl:
          normalizedHref ||
          `https://www.facebook.com/search/posts/?q=${encodeURIComponent(fallbackTerm)}#fb-${hashSnippet(`${actorName}:${body.slice(0, 80)}`)}`,
        likes,
        shares,
        comments,
        interactions: likes + shares + comments,
        publishedAt: creationTime,
      });
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        stack.push(val);
      }
    }
  }
}

async function runSingleTermPlatform(
  platformKey: SocialPlatformKey,
  page: Page,
  term: string,
  limit: number,
  collector: ReturnType<typeof createItemCollector>,
  signal?: AbortSignal,
  dateRangeDays?: 7 | 30 | 90 | null
): Promise<{
  status?: AdapterScrapeResult['status'];
  message?: string;
  retryAfterMs?: number;
  extractionStrategy?: string;
}> {
  let tiktokCaptchaTriggered = false;
  let tiktokOrcasBlocked = false;
  let xhrIssue: {
    status: 'rate_limited' | 'session_expired';
    message: string;
    retryAfterMs?: number;
  } | null = null;
  const strategiesUsed = new Set<string>();

  const isXSearchApiUrl = (url: string): boolean => {
    const lower = url.toLowerCase();
    return (
      lower.includes('searchbyrawquery') ||
      lower.includes('searchtimeline') ||
      (lower.includes('/graphql/') && lower.includes('search')) ||
      lower.includes('adaptive.json')
    );
  };

  const isTikTokSearchFullUrl = (url: string): boolean =>
    /\/api\/search\/(?:general|item)\/full/i.test(url);

  const isTargetApiUrl = (url: string): boolean => {
    if (platformKey === 'twitter') {
      return isXSearchApiUrl(url);
    }
    if (platformKey === 'instagram') {
      return (
        url.includes('/api/graphql') ||
        url.includes('/graphql/query') ||
        url.includes('/api/v1/fbsearch') ||
        url.includes('/api/v1/tags') ||
        url.includes('/api/v1/web/search')
      );
    }
    if (platformKey === 'tiktok') {
      return (
        isTikTokSearchFullUrl(url) ||
        url.includes('/api/post/item_list')
      );
    }
    if (platformKey === 'threads') {
      return url.includes('graphql') || url.includes('/api/v1/');
    }
    return url.includes('graphql');
  };

  const onResponse = async (res: Response) => {
    if (collector.size >= limit || signal?.aborted) return;
    const url = res.url().toLowerCase();
    const status = res.status();
    const targetApi = isTargetApiUrl(url);

    // Detect silent 401/403/429 errors on XHR/GraphQL API responses (even when page shell is 200 OK)
    if (targetApi) {
      if (status === 429) {
        xhrIssue = {
          status: 'rate_limited',
          message: `Permintaan dibatasi sementara oleh ${PLATFORM_NAMES[platformKey]} (HTTP 429). Coba lagi setelah jeda atau pakai akun cadangan.`,
          retryAfterMs: parseRateLimitResetMs(res),
        };
        return;
      }
      if (status === 401 || status === 403) {
        xhrIssue = {
          status: 'session_expired',
          message:
            platformKey === 'twitter'
              ? 'Sesi X kedaluwarsa (HTTP 401/403), silakan Re-login di extension.'
              : 'Sesi login berakhir (HTTP 401/403). Hubungkan ulang akun di Pengaturan > Sumber Data.',
        };
        return;
      }
      if (
        platformKey === 'twitter' &&
        res.headers()['x-rate-limit-remaining'] === '0'
      ) {
        xhrIssue = {
          status: 'rate_limited',
          message:
            'Kuota pencarian X / Twitter habis sementara. Coba lagi setelah reset kuota atau pakai akun cadangan.',
          retryAfterMs: parseRateLimitResetMs(res),
        };
      }
    }

    const ct = (res.headers()['content-type'] || '').toLowerCase();
    const isMetaChunkPlatform =
      platformKey === 'facebook' ||
      platformKey === 'threads' ||
      platformKey === 'instagram';
    const maybePayload =
      ct.includes('json') ||
      (isMetaChunkPlatform &&
        (ct.includes('javascript') ||
          ct.includes('text/plain') ||
          url.includes('graphql')));
    if (!maybePayload) return;

    try {
      const before = collector.size;
      if (platformKey === 'facebook' && url.includes('graphql')) {
        const rawText = await res.text();
        for (const chunk of parseMetaJsonPayload(rawText)) {
          collectFacebookFromJson(chunk, collector, limit, term);
        }
        if (collector.size > before) strategiesUsed.add('graphql_intercept');
        return;
      }

      if (
        platformKey === 'threads' &&
        (url.includes('graphql') || url.includes('/api/v1/'))
      ) {
        const rawText = await res.text();
        for (const chunk of parseMetaJsonPayload(rawText)) {
          collectThreadsFromJson(chunk, collector, limit);
        }
        if (collector.size > before) strategiesUsed.add('graphql_intercept');
        return;
      }

      if (
        platformKey === 'instagram' &&
        (url.includes('/api/v1/') ||
          url.includes('/graphql/query') ||
          url.includes('/api/graphql'))
      ) {
        const rawText = await res.text();
        if (/checkpoint_required|challenge_required|"require_login":true/i.test(rawText)) {
          xhrIssue = {
            status: 'session_expired',
            message:
              'Sesi login Instagram perlu verifikasi ulang. Hubungkan ulang akun di Pengaturan > Sumber Data.',
          };
          return;
        }
        for (const chunk of parseMetaJsonPayload(rawText)) {
          collectInstagramMediaFromJson(chunk, collector, limit);
        }
        if (collector.size > before) strategiesUsed.add('graphql_intercept');
        return;
      }

      if (!ct.includes('json')) return;
      if (platformKey === 'tiktok' && targetApi) {
        const rawText = await res.text().catch(() => '');
        const headers = res.headers();
        if (
          !rawText.trim() &&
          (headers['tt_orcas_res'] === '1' || headers['content-length'] === '0')
        ) {
          tiktokOrcasBlocked = true;
          return;
        }
        if (!rawText.trim()) return;
        const json = JSON.parse(rawText) as Record<string, unknown>;
        const statusCode = Number(json?.status_code ?? json?.statusCode ?? 0);
        const statusMsg = String(json?.status_msg ?? json?.statusMsg ?? '');
        if (
          statusCode === 10000 ||
          Boolean(json?.verify_data) ||
          /captcha|verify/i.test(statusMsg)
        ) {
          tiktokCaptchaTriggered = true;
        }
        collectTikTokItemsFromJson(json, collector, limit, term);
        if (collector.size > before) strategiesUsed.add('api_intercept');
        return;
      }

      const json = (await res.json()) as Record<string, unknown>;
      if (platformKey === 'twitter' && targetApi) {
        collectTweetsFromJson(json, collector, limit);
        if (collector.size > before) strategiesUsed.add('graphql_intercept');
      }
    } catch {
      // Ignore non-JSON or closed-page responses
    }
  };

  page.on('response', onResponse);
  try {
    if (platformKey === 'twitter') {
      // 1. Warm-hydrate x.com/home first (cold-hitting /search directly triggers X edge ERR_HTTP_RESPONSE_CODE_FAILURE)
      if (!/^https:\/\/(?:x|twitter)\.com\//i.test(page.url()) || /\/login/i.test(page.url())) {
        await page.goto('https://x.com/home', {
          waitUntil: 'domcontentloaded',
          timeout: 15000,
        });
        await waitWithAbort(1500, signal);
      }

      if (/\/(i\/flow\/)?login/i.test(page.url())) {
        return {
          status: 'session_expired',
          message: 'Sesi X kedaluwarsa, silakan Re-login di extension',
        };
      }
      if (await detectCaptchaGate(page)) {
        return {
          status: 'rate_limited',
          message:
            'X / Twitter meminta verifikasi keamanan di browser. Coba akun lain atau hubungkan ulang.',
        };
      }

      // 2. Arm SearchByRawQuery / SearchTimeline waitForResponse BEFORE navigating inside the warm SPA
      const initialRespPromise = page
        .waitForResponse(
          (r) =>
            isXSearchApiUrl(r.url()) &&
            (r.status() === 200 || r.status() === 429 || r.status() === 401),
          { timeout: 10000 }
        )
        .catch(() => null);

      const targetSearchPath = `/search?q=${encodeURIComponent(term)}&src=typed_query&f=live`;
      let searchInput = page
        .locator('input[data-testid="SearchBox_Search_Input"], input[aria-label="Search query"]')
        .first();
      let hasSearchInput = await searchInput.isVisible().catch(() => false);
      if (!hasSearchInput) {
        const exploreLink = page
          .locator('a[data-testid="AppTabBar_Explore_Link"], a[href="/explore"]')
          .first();
        if (await exploreLink.isVisible().catch(() => false)) {
          await exploreLink.click().catch(() => undefined);
          await waitWithAbort(1000, signal);
          searchInput = page
            .locator('input[data-testid="SearchBox_Search_Input"], input[aria-label="Search query"]')
            .first();
          hasSearchInput = await searchInput.isVisible().catch(() => false);
        }
      }

      if (hasSearchInput) {
        await searchInput.click().catch(() => undefined);
        await searchInput.fill('').catch(() => undefined);
        await searchInput.fill(term).catch(() => undefined);
        await searchInput.press('Enter').catch(() => undefined);
        await page.waitForURL(/x\.com\/search/i, { timeout: 8000 }).catch(() => null);
      } else {
        await page
          .evaluate((nextPath) => {
            window.history.pushState({}, '', nextPath);
            window.dispatchEvent(new PopStateEvent('popstate'));
          }, targetSearchPath)
          .catch(() => undefined);
      }

      await initialRespPromise;
      await waitWithAbort(800, signal);

      // Prefer Latest tab if SearchBox defaulted to Top
      if (!/f=live/i.test(page.url())) {
        const latestTab = page
          .locator('[role="tab"]')
          .filter({ hasText: /^(?:Latest|Terbaru)$/i })
          .first();
        if (await latestTab.isVisible().catch(() => false)) {
          const latestResp = page
            .waitForResponse(
              (r) => isXSearchApiUrl(r.url()),
              { timeout: 6500 }
            )
            .catch(() => null);
          await latestTab.click().catch(() => undefined);
          await latestResp;
          await waitWithAbort(500, signal);
        }
      }

      if (/\/(i\/flow\/)?login/i.test(page.url())) {
        return {
          status: 'session_expired',
          message: 'Sesi X kedaluwarsa, silakan Re-login di extension',
        };
      }
      if (await detectCaptchaGate(page)) {
        return {
          status: 'rate_limited',
          message:
            'X / Twitter meminta verifikasi keamanan di browser. Coba akun lain atau hubungkan ulang.',
        };
      }
      if (xhrIssue && collector.size === 0) {
        return xhrIssue;
      }

      const bodyText = await page
        .locator('body')
        .innerText({ timeout: 1500 })
        .catch(() => '');
      if (/rate limit exceeded|something went wrong.*try again/i.test(bodyText)) {
        return {
          status: 'rate_limited',
          message:
            'Permintaan dibatasi sementara oleh X / Twitter. Coba lagi nanti atau pakai akun cadangan.',
        };
      }

      const scrapeXTimelineRounds = async () => {
        let scrollRound = 0;
        let stale = 0;
        while (
          collector.size < limit &&
          scrollRound < 4 &&
          stale < 2 &&
          !signal?.aborted
        ) {
          const before = collector.size;

          // Only invoke DOM fallback if GraphQL interception hasn't populated enough items yet
          if (collector.size < limit && scrollRound > 0 && !strategiesUsed.has('graphql_intercept')) {
            const domTweets = await page
              .evaluate(() =>
                Array.from(
                  document.querySelectorAll('article[data-testid="tweet"]')
                ).map((article) => {
                  const t = article.querySelector('time');
                  const href = t?.closest('a')?.getAttribute('href') || '';
                  const dt = t?.getAttribute('datetime') || undefined;
                  const text =
                    (
                      article.querySelector(
                        'div[data-testid="tweetText"]'
                      ) as HTMLElement | null
                    )?.innerText || '';
                  const readRawMetric = (testId: string) => {
                    const el = article.querySelector(`[data-testid="${testId}"]`);
                    return (
                      el?.getAttribute('aria-label') ||
                      (el as HTMLElement | null)?.innerText ||
                      ''
                    ).trim();
                  };
                  return {
                    href,
                    dt,
                    text,
                    likesRaw: readRawMetric('like'),
                    sharesRaw: readRawMetric('retweet'),
                    commentsRaw: readRawMetric('reply'),
                  };
                })
              )
              .catch(() => []);

            for (const t of domTweets) {
              if (collector.size >= limit) break;
              const m = t.href.match(/^\/([^/]+)\/status\/(\d+)/);
              if (!m || !t.text.trim()) continue;
              const likes = parseCompactCount(t.likesRaw);
              const shares = parseCompactCount(t.sharesRaw);
              const comments = parseCompactCount(t.commentsRaw);
              if (
                collector.push({
                  quote: t.text,
                  author: `@${m[1]}`,
                  source: 'X / Twitter',
                  channel: 'twitter',
                  externalId: `x-${m[2]}`,
                  referenceUrl: `https://x.com${m[0]}`,
                  likes,
                  shares,
                  comments,
                  interactions: likes + shares + comments,
                  publishedAt: t.dt,
                })
              ) {
                strategiesUsed.add('dom_fallback');
              }
            }
          }

          stale = collector.size === before && scrollRound > 0 ? stale + 1 : 0;
          scrollRound += 1;
          if (collector.size >= limit || scrollRound >= 4) break;

          // Deterministic pagination: arm waitForResponse BEFORE scrolling
          const nextCursorResp = page
            .waitForResponse(
              (r) =>
                isXSearchApiUrl(r.url()) &&
                (r.status() === 200 || r.status() === 429),
              { timeout: 6000 }
            )
            .catch(() => null);
          await page.mouse.wheel(0, 2800);
          await nextCursorResp;
          await jitterWait(signal, 900, 1700);
          if (/\/(i\/flow\/)?login/i.test(page.url())) {
            return {
              status: 'session_expired' as const,
              message: 'Sesi X kedaluwarsa, silakan Re-login di extension',
            };
          }
          if (xhrIssue && collector.size === 0) {
            return xhrIssue;
          }
        }
        return null;
      };

      const liveIssue = await scrapeXTimelineRounds();
      if (liveIssue) return liveIssue;

      // Fallback to Top tab if Latest returned fewer than 5 items
      if (collector.size < Math.min(limit, 5) && !signal?.aborted) {
        const topTab = page
          .locator('[role="tab"]')
          .filter({ hasText: /^(?:Top|Populer)$/i })
          .first();
        if (await topTab.isVisible().catch(() => false)) {
          const topResp = page
            .waitForResponse(
              (r) => isXSearchApiUrl(r.url()),
              { timeout: 6500 }
            )
            .catch(() => null);
          await topTab.click().catch(() => undefined);
          await topResp;
          await waitWithAbort(500, signal);
          const topIssue = await scrapeXTimelineRounds();
          if (topIssue) return topIssue;
        }
      }

      if (xhrIssue && collector.size === 0) return xhrIssue;
      return {
        extractionStrategy:
          Array.from(strategiesUsed).join('+') || 'graphql_intercept',
      };
    }

    if (platformKey === 'instagram') {
      const igRespPromise = page
        .waitForResponse(
          (r) => {
            const u = r.url().toLowerCase();
            return (
              u.includes('/api/graphql') ||
              u.includes('/graphql/query') ||
              u.includes('/api/v1/fbsearch')
            );
          },
          { timeout: 10000 }
        )
        .catch(() => null);

      await page.goto(
        `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(term)}`,
        { waitUntil: 'domcontentloaded', timeout: 15000 }
      );
      await igRespPromise;
      await waitWithAbort(800, signal);

      if (/\/(accounts\/login|challenge|checkpoint)/i.test(page.url())) {
        return {
          status: 'session_expired',
          message:
            'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
        };
      }
      if (await detectCaptchaGate(page)) {
        return {
          status: 'rate_limited',
          message:
            'Instagram meminta verifikasi keamanan di browser. Coba akun lain atau login ulang.',
        };
      }
      if (xhrIssue && collector.size === 0) return xhrIssue;

      const igBodyText = await page
        .locator('body')
        .innerText({ timeout: 1500 })
        .catch(() => '');
      if (/please wait a few minutes|try again later|rate limit/i.test(igBodyText)) {
        return {
          status: 'rate_limited',
          message:
            'Instagram membatasi permintaan sementara. Coba lagi beberapa menit atau pakai akun cadangan.',
        };
      }

      // Extract SSR JSON blocks embedded in Polaris page before scrolling
      const igSsrBlocks = await page
        .evaluate(() =>
          Array.from(document.querySelectorAll('script[type="application/json"]'))
            .map((s) => s.textContent || '')
            .filter(
              (t) =>
                t.includes('edge_media_to_caption') ||
                t.includes('xdt_api__v1__fbsearch') ||
                t.includes('"caption":')
            )
        )
        .catch(() => []);
      for (const raw of igSsrBlocks) {
        const before = collector.size;
        for (const chunk of parseMetaJsonPayload(raw)) {
          collectInstagramMediaFromJson(chunk, collector, limit);
        }
        if (collector.size > before) strategiesUsed.add('ssr_hydration');
      }

      const postLinks = new Set<string>();
      for (let i = 0; i < 4 && collector.size < limit && !signal?.aborted; i++) {
        const domPosts = await page
          .evaluate(() =>
            Array.from(
              document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]')
            ).map((a) => ({
              href: a.getAttribute('href') || '',
              alt: a.querySelector('img')?.getAttribute('alt') || '',
            }))
          )
          .catch(() => []);

        for (const p of domPosts) {
          if (!p.href) continue;
          const cleanHref = p.href.split('?')[0];
          const absUrl = new URL(cleanHref, 'https://www.instagram.com').href;
          postLinks.add(absUrl);

          const altTrim = p.alt.trim();
          const isAutoGeneratedAlt =
            /^(?:photo by|image may contain|may be an image|foto oleh|mungkin gambar)/i.test(
              altTrim
            );
          if (
            !strategiesUsed.has('graphql_intercept') &&
            altTrim.length >= 20 &&
            !isAutoGeneratedAlt &&
            collector.size < limit
          ) {
            if (
              collector.push({
                quote: altTrim,
                author: '@instagram_member',
                source: 'Instagram',
                channel: 'instagram',
                referenceUrl: absUrl,
                hasMedia: true,
              })
            ) {
              strategiesUsed.add('dom_fallback');
            }
          }
        }

        if (collector.size >= limit || i >= 3) break;
        const nextIgResp = page
          .waitForResponse(
            (r) => {
              const u = r.url().toLowerCase();
              return (
                u.includes('/api/graphql') ||
                u.includes('/graphql/query') ||
                u.includes('/api/v1/fbsearch')
              );
            },
            { timeout: 5500 }
          )
          .catch(() => null);
        await page.mouse.wheel(0, 2400);
        await nextIgResp;
        await jitterWait(signal, 1100, 2000);
      }

      // Emergency fallback ONLY if GraphQL + SSR returned fewer than 3 items: inspect at most 4 post URLs (avoids aggressive 12-page crawling)
      if (collector.size < Math.min(limit, 3) && !signal?.aborted) {
        const existingUrls = new Set(
          collector.items.map((item) => item.referenceUrl)
        );
        const detailUrls = Array.from(postLinks)
          .filter((u) => !existingUrls.has(u) && !u.includes('/explore/'))
          .slice(0, Math.min(Math.max(1, limit - collector.size), 4));

        for (const postUrl of detailUrls) {
          if (collector.size >= limit || signal?.aborted) break;
          try {
            await page.goto(postUrl, { waitUntil: 'domcontentloaded', timeout: 12000 });
            await jitterWait(signal, 1300, 2200);
            if (/\/accounts\/login/i.test(page.url())) {
              if (collector.size === 0) {
                return {
                  status: 'session_expired',
                  message:
                    'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
                };
              }
              break;
            }

            const meta = await page
              .evaluate(() => {
                const ogDesc =
                  document
                    .querySelector('meta[property="og:description"]')
                    ?.getAttribute('content') ?? '';
                const ogTitle =
                  document
                    .querySelector('meta[property="og:title"]')
                    ?.getAttribute('content') ?? '';
                const dt =
                  document.querySelector('time')?.getAttribute('datetime') ??
                  undefined;
                const h1Text =
                  (
                    document.querySelector('article h1') as HTMLElement | null
                  )?.innerText?.trim() ?? '';
                const handleHref =
                  document
                    .querySelector('article header a[href^="/"]')
                    ?.getAttribute('href') ?? '';
                return { ogDesc, ogTitle, dt, h1Text, handleHref };
              })
              .catch(() => null);

            if (!meta) continue;
            const ogCaptionMatch = meta.ogDesc.match(/:\s*[“"](.*)[”"]\.?\s*$/s);
            const body = (ogCaptionMatch?.[1] || meta.h1Text || '').trim();
            const authorFromHref = meta.handleHref
              .replace(/^\/+|\/+$/g, '')
              .split('/')[0];
            const authorFromTitle = (meta.ogTitle.split(' on Instagram')[0] || '')
              .replace(/^.*?\(@([^)]+)\).*$/, '$1')
              .trim();
            const cleanAuthor = (authorFromHref || authorFromTitle || 'instagram_member')
              .replace(/^@+/, '')
              .replace(/\s+/g, '_');

            if (body.length >= 10) {
              if (
                collector.push({
                  quote: body,
                  author: `@${cleanAuthor}`,
                  source: 'Instagram',
                  channel: 'instagram',
                  referenceUrl: postUrl,
                  hasMedia: true,
                  publishedAt: meta.dt,
                })
              ) {
                strategiesUsed.add('detail_meta_fallback');
              }
            }
          } catch {
            // Ignore single-post fetch failures cleanly
          }
        }
      }
      if (xhrIssue && collector.size === 0) return xhrIssue;
      return {
        extractionStrategy:
          Array.from(strategiesUsed).join('+') || 'graphql_intercept',
      };
    }

    if (platformKey === 'tiktok') {
      const ttSearchResp = page
        .waitForResponse(
          (r) =>
            isTikTokSearchFullUrl(r.url()) &&
            (r.status() === 200 || r.status() === 429 || r.status() === 401),
          { timeout: 10000 }
        )
        .catch(() => null);

      await page.goto(
        `https://www.tiktok.com/search?q=${encodeURIComponent(term)}`,
        { waitUntil: 'domcontentloaded', timeout: 15000 }
      );
      await ttSearchResp;
      await waitWithAbort(900, signal);

      if (tiktokCaptchaTriggered || (await detectCaptchaGate(page))) {
        return {
          status: 'rate_limited',
          message:
            'TikTok menampilkan verifikasi puzzle/CAPTCHA pada pencarian otomatis. Coba lagi nanti atau gunakan akun cadangan.',
        };
      }
      const hasLoginWall = await page
        .locator('[data-e2e="login-modal"], #loginContainer, form[action*="login"]')
        .first()
        .isVisible()
        .catch(() => false);
      if (/\/login/i.test(page.url()) || hasLoginWall) {
        return {
          status: 'session_expired',
          message:
            'Sesi login TikTok berakhir atau terhadang dinding login. Hubungkan ulang akun di Pengaturan > Sumber Data.',
        };
      }
      if (xhrIssue && collector.size === 0) return xhrIssue;

      // Extract inline hydration state (__UNIVERSAL_DATA_FOR_REHYDRATION__ / SIGI_STATE) before DOM fallback
      const ssrPayloads = await page
        .evaluate(() => {
          const scripts = Array.from(
            document.querySelectorAll('script#__UNIVERSAL_DATA_FOR_REHYDRATION__, script#SIGI_STATE')
          );
          return scripts.map((s) => s.textContent || '').filter(Boolean);
        })
        .catch(() => []);
      for (const raw of ssrPayloads) {
        try {
          const before = collector.size;
          collectTikTokItemsFromJson(JSON.parse(raw), collector, limit, term);
          if (collector.size > before) strategiesUsed.add('ssr_hydration');
        } catch {
          // Ignore malformed inline script
        }
      }

      if (collector.size === 0) {
        const ttBodyText = await page
          .locator('body')
          .innerText({ timeout: 1500 })
          .catch(() => '');
        const hasServerErrorBanner =
          /ada masalah\s+maaf,\s+ada yang salah dengan server kami|something went wrong.*try again/i.test(
            ttBodyText
          );
        if (tiktokOrcasBlocked || hasServerErrorBanner) {
          return {
            status: 'rate_limited',
            message:
              'TikTok membatasi pencarian sementara (respons kosong / Orcas anti-bot). Akun masuk jeda pemulihan otomatis; coba lagi setelah jeda atau tambah akun cadangan.',
          };
        }
      }

      let stale = 0;
      for (let round = 0; round < 4 && collector.size < limit && stale < 2 && !signal?.aborted; round++) {
        const before = collector.size;

        // Only fall back to DOM card scraping when API/SSR JSON yielded nothing yet
        if (!strategiesUsed.has('api_intercept') && !strategiesUsed.has('ssr_hydration')) {
          const domCards = await page
            .evaluate(() =>
              Array.from(
                document.querySelectorAll(
                  '[data-e2e="search_top-item"], [data-e2e="search_video-item"]'
                )
              ).map((card) => {
                const link =
                  (
                    card.querySelector('a[href*="/video/"]') as HTMLAnchorElement | null
                  )?.getAttribute('href') || '';
                const desc =
                  (
                    card.querySelector(
                      '[data-e2e="search-card-desc"]'
                    ) as HTMLElement | null
                  )?.innerText || '';
                const author =
                  (
                    card.querySelector(
                      '[data-e2e="search-card-user-unique-id"]'
                    ) as HTMLElement | null
                  )?.innerText || '';
                return { link, desc, author };
              })
            )
            .catch(() => []);

          for (const card of domCards) {
            if (collector.size >= limit) break;
            if (!card.desc.trim()) continue;
            const handleMatch = card.link.match(/\/@([^/]+)\/video\/(\d+)/);
            const author = card.author.trim() || handleMatch?.[1] || 'tiktok_user';
            const refUrl = card.link
              ? card.link.startsWith('http')
                ? card.link
                : `https://www.tiktok.com${card.link}`
              : `https://www.tiktok.com/search?q=${encodeURIComponent(term)}`;
            if (
              collector.push({
                quote: card.desc.trim(),
                author: `@${author.replace(/^@/, '')}`,
                source: 'TikTok',
                channel: 'tiktok',
                externalId: handleMatch?.[2] ? `tt-${handleMatch[2]}` : undefined,
                referenceUrl: refUrl,
                hasMedia: true,
              })
            ) {
              strategiesUsed.add('dom_fallback');
            }
          }
        }

        stale = collector.size === before && round > 0 ? stale + 1 : 0;
        if (collector.size >= limit || round >= 3) break;
        // Stop scrolling early if initial search returned zero results and no cards exist on screen
        if (round === 0 && collector.size === 0) {
          const cardCount = await page
            .locator('[data-e2e="search_top-item"], [data-e2e="search_video-item"]')
            .count()
            .catch(() => 0);
          if (cardCount === 0) break;
        }

        const nextBatchResp = page
          .waitForResponse(
            (r) => isTikTokSearchFullUrl(r.url()),
            { timeout: 5000 }
          )
          .catch(() => null);
        await page.mouse.wheel(0, 2800);
        await nextBatchResp;
        await jitterWait(signal, 900, 1700);
        if (tiktokCaptchaTriggered || (await detectCaptchaGate(page))) {
          if (collector.size === 0) {
            return {
              status: 'rate_limited',
              message:
                'TikTok menampilkan verifikasi puzzle/CAPTCHA pada pencarian otomatis.',
            };
          }
          break;
        }
      }
      if (xhrIssue && collector.size === 0) return xhrIssue;
      return {
        extractionStrategy:
          Array.from(strategiesUsed).join('+') || 'api_intercept',
      };
    }

    // Threads (threads.com): Relay __bbox SSR + /api/graphql interception + filter=recent when dateRangeDays set
    if (platformKey === 'threads') {
      const threadsSearchUrl =
        dateRangeDays != null
          ? `https://www.threads.com/search?q=${encodeURIComponent(term)}&serp_type=default&filter=recent`
          : `https://www.threads.com/search?q=${encodeURIComponent(term)}&serp_type=default`;

      const threadsResp = page
        .waitForResponse(
          (r) => {
            const u = r.url().toLowerCase();
            return u.includes('graphql') || u.includes('/api/v1/');
          },
          { timeout: 10000 }
        )
        .catch(() => null);

      await page.goto(threadsSearchUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 15000,
      });
      await threadsResp;
      await waitWithAbort(800, signal);

      if (/\/login/i.test(page.url())) {
        return {
          status: 'session_expired',
          message:
            'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
        };
      }
      if (await detectCaptchaGate(page)) {
        return {
          status: 'rate_limited',
          message:
            'Threads meminta verifikasi keamanan di browser. Coba akun lain atau hubungkan ulang.',
        };
      }
      if (xhrIssue && collector.size === 0) return xhrIssue;

      // Extract SSR inline JSON script blocks (Relay __bbox) before scrolling DOM
      const threadsSsrBlocks = await page
        .evaluate(() =>
          Array.from(document.querySelectorAll('script[type="application/json"]'))
            .map((s) => s.textContent || '')
            .filter((t) => t.includes('thread_items') || t.includes('text_post_app_info'))
        )
        .catch(() => []);
      for (const raw of threadsSsrBlocks) {
        const before = collector.size;
        for (const chunk of parseMetaJsonPayload(raw)) {
          collectThreadsFromJson(chunk, collector, limit);
        }
        if (collector.size > before) strategiesUsed.add('ssr_hydration');
      }

      let stale = 0;
      for (let round = 0; round < 4 && collector.size < limit && stale < 2 && !signal?.aborted; round++) {
        const before = collector.size;

        // Only run DOM fallback if SSR + GraphQL produced zero items
        if (!strategiesUsed.has('graphql_intercept') && !strategiesUsed.has('ssr_hydration')) {
          const cards = await page
            .evaluate(() =>
              Array.from(
                document.querySelectorAll<HTMLAnchorElement>('a[href*="/post/"]:has(time)')
              ).map((a) => {
                let n: HTMLElement | null = a;
                for (let i = 0; i < 12 && n && n.innerText.length < 60; i++) {
                  n = n.parentElement;
                }
                return {
                  href: a.getAttribute('href') || '',
                  dt: a.querySelector('time')?.getAttribute('datetime') || undefined,
                  text: n?.innerText || '',
                };
              })
            )
            .catch(() => []);

          for (const c of cards) {
            if (collector.size >= limit) break;
            const authorMatch = c.href.match(/\/@([^/]+)\/post\/([A-Za-z0-9_-]+)/);
            const author = authorMatch?.[1] || '';
            const code = authorMatch?.[2] || '';
            const body = parseThreadsCardText(c.text, author);
            if (!author || !body) continue;
            if (
              collector.push({
                quote: body,
                author: `@${author}`,
                source: 'Threads',
                channel: 'threads',
                externalId: code ? `th-${code}` : undefined,
                referenceUrl: new URL(c.href, 'https://www.threads.com').href,
                publishedAt: c.dt,
              })
            ) {
              strategiesUsed.add('dom_fallback');
            }
          }
        }

        stale = collector.size === before && round > 0 ? stale + 1 : 0;
        if (collector.size >= limit || round >= 3) break;

        const nextThreadsResp = page
          .waitForResponse(
            (r) => r.url().toLowerCase().includes('graphql'),
            { timeout: 6000 }
          )
          .catch(() => null);
        await page.mouse.wheel(0, 2800);
        await nextThreadsResp;
        await jitterWait(signal, 900, 1700);
      }
      if (xhrIssue && collector.size === 0) return xhrIssue;
      return {
        extractionStrategy:
          Array.from(strategiesUsed).join('+') || 'ssr_hydration',
      };
    }

    // Facebook: Relay multi-chunk GraphQL interception + ScheduledServerJS SSR + hardened DOM fallback
    const fbRecentFilter =
      dateRangeDays != null
        ? '&filters=eyJyZWNlbnRfcG9zdHM6MCI6IntcIm5hbWVcIjpcInJlY2VudF9wb3N0c1wiLFwiYXJnc1wiOlwiXCJ9In0%3D'
        : '';
    const fbInitResp = page
      .waitForResponse(
        (r) => r.url().toLowerCase().includes('graphql'),
        { timeout: 10000 }
      )
      .catch(() => null);

    await page.goto(
      `https://www.facebook.com/search/posts/?q=${encodeURIComponent(term)}${fbRecentFilter}`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    );
    await fbInitResp;
    await waitWithAbort(800, signal);

    if (/\/(login|checkpoint)/i.test(page.url())) {
      return {
        status: 'session_expired',
        message:
          'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
      };
    }
    if (await detectCaptchaGate(page)) {
      return {
        status: 'rate_limited',
        message:
          'Facebook meminta verifikasi keamanan di browser. Coba akun lain atau hubungkan ulang.',
      };
    }
    if (xhrIssue && collector.size === 0) return xhrIssue;

    const fbSsrBlocks = await page
      .evaluate(() =>
        Array.from(document.querySelectorAll('script[type="application/json"]'))
          .map((s) => s.textContent || '')
          .filter(
            (t) =>
              t.includes('comet_sections') ||
              t.includes('creation_story') ||
              t.includes('CometSearchResults')
          )
      )
      .catch(() => []);
    for (const raw of fbSsrBlocks) {
      const before = collector.size;
      for (const chunk of parseMetaJsonPayload(raw)) {
        collectFacebookFromJson(chunk, collector, limit, term);
      }
      if (collector.size > before) strategiesUsed.add('ssr_hydration');
    }

    let fbStale = 0;
    const maxScrollRounds = 4;
    for (
      let round = 0;
      round < maxScrollRounds && collector.size < limit && fbStale < 2 && !signal?.aborted;
      round++
    ) {
      const before = collector.size;

      // Only expand & scrape DOM articles if Relay GraphQL + SSR did not satisfy target
      if (collector.size < limit && !strategiesUsed.has('graphql_intercept')) {
        await page
          .evaluate(() => {
            const btns = Array.from(
              document.querySelectorAll<HTMLElement>('[role="article"] div[role="button"]')
            );
            for (const btn of btns.slice(0, 15)) {
              if (btn.closest('a')) continue;
              const label = (btn.innerText || '').trim().toLowerCase();
              if (
                label === 'see more' ||
                label === 'lihat selengkapnya' ||
                label === 'selengkapnya'
              ) {
                btn.click();
              }
            }
          })
          .catch(() => undefined);
        await waitWithAbort(350, signal);

        const cards = await page
          .evaluate(() => {
            const uiNoise = new Set([
              'suka',
              'komentari',
              'bagikan',
              'kirim',
              'like',
              'comment',
              'share',
              'send',
              'ikuti',
              'follow',
              'lihat selengkapnya',
              'see more',
              'disponsori',
              'sponsored',
            ]);
            const extractCleanBlocks = (root: Element, excludeNestedArticles: boolean) => {
              const nodes = Array.from(
                root.querySelectorAll<HTMLElement>('div[dir="auto"], span[dir="auto"]')
              );
              const parts: string[] = [];
              const seen = new Set<string>();
              for (const el of nodes) {
                if (excludeNestedArticles && el.closest('[role="article"]') !== root) {
                  continue;
                }
                const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
                if (!t || t.length < 4 || uiNoise.has(t.toLowerCase())) continue;
                if (!seen.has(t)) {
                  seen.add(t);
                  parts.push(t);
                }
              }
              return parts;
            };

            const articles = Array.from(document.querySelectorAll('[role="article"]')).filter(
              (art) => !art.parentElement?.closest('[role="article"]')
            );

            return articles.map((art) => {
              const authorEl = art.querySelector('h2 a, h3 a, h4 a, strong a, a[role="link"] strong span');
              const rawAuthor = ((authorEl as HTMLElement | null)?.innerText || '')
                .replace(/\s*[·•]\s*(Ikuti|Follow)\s*$/i, '')
                .replace(/\s+/g, ' ')
                .trim();
              const postLinkEl = art.querySelector(
                'a[href*="/posts/"], a[href*="permalink.php"], a[href*="/reel/"], a[href*="/videos/"], a[href*="story_fbid"], a[href*="/groups/"][href*="/permalink/"]'
              ) as HTMLAnchorElement | null;

              const msgContainers = Array.from(
                art.querySelectorAll<HTMLElement>('[data-ad-preview="message"]')
              )
                .map((el) => el.innerText?.replace(/\s+/g, ' ').trim() || '')
                .filter(Boolean);

              const bodyParts =
                msgContainers.length > 0
                  ? msgContainers
                  : extractCleanBlocks(art, true).filter((p) => p !== rawAuthor);

              const nestedComments = Array.from(
                art.querySelectorAll('[role="article"]')
              )
                .filter((nested) => nested !== art)
                .map((nested) => {
                  const cAuthorEl = nested.querySelector('a[role="link"] span[dir="auto"], strong a');
                  const cAuthor = ((cAuthorEl as HTMLElement | null)?.innerText || '')
                    .replace(/\s+/g, ' ')
                    .trim();
                  const cParts = extractCleanBlocks(nested, false).filter(
                    (p) => p !== cAuthor && p.length >= 6
                  );
                  return {
                    author: cAuthor,
                    text: cParts.join(' ').trim(),
                  };
                })
                .filter((c) => c.text.length >= 12)
                .slice(0, 6);

              const fallbackText = ((art as HTMLElement).innerText || '')
                .replace(/\s+/g, ' ')
                .trim();

              return {
                text: bodyParts.join(' ').trim() || fallbackText,
                author: rawAuthor,
                href: postLinkEl?.getAttribute('href') || '',
                comments: nestedComments,
              };
            });
          })
          .catch(() => []);

        for (const c of cards) {
          if (collector.size >= limit) break;
          const body = c.text.replace(/\s+/g, ' ').trim();
          if (!body || body.length < 18) continue;
          if (
            /^(?:including results for|search instead for|people also search for|menampilkan hasil untuk|telusuri sebagai gantinya|orang juga menelusuri|hasil untuk)\b/i.test(
              body
            ) ||
            /(?:people also search for|search instead for|including results for)/i.test(
              body.slice(0, 140)
            )
          ) {
            continue;
          }
          const rawAuthor = c.author.replace(/\s+/g, ' ').trim();
          const lowerAuthor = rawAuthor.replace(/^@+/, '').toLowerCase();
          if (
            !lowerAuthor ||
            lowerAuthor === 'facebook_user' ||
            lowerAuthor === 'facebook_commenter' ||
            lowerAuthor === 'facebook_page' ||
            /^(?:posts?|postingan|filters?|semua|people also search for|search instead for|including results for)$/i.test(
              lowerAuthor
            )
          ) {
            continue;
          }
          const cleanAuthor = rawAuthor;
          const baseNormalizedHref = normalizeFbHref(c.href);
          const refUrl = baseNormalizedHref
            ? baseNormalizedHref
            : `https://www.facebook.com/search/posts/?q=${encodeURIComponent(term)}#fb-${hashSnippet(`${cleanAuthor}:${body.slice(0, 80)}`)}`;

          if (
            collector.push({
              quote: body.slice(0, 900),
              author: cleanAuthor.startsWith('@') ? cleanAuthor : `@${cleanAuthor}`,
              source: 'Facebook',
              channel: 'facebook',
              externalId: `fb-${hashSnippet(`${baseNormalizedHref || cleanAuthor}:${body.slice(0, 120)}`)}`,
              referenceUrl: refUrl,
            })
          ) {
            strategiesUsed.add('dom_fallback');
          }

          for (const cm of c.comments || []) {
            if (collector.size >= limit) break;
            const cmBody = cm.text.replace(/\s+/g, ' ').trim();
            if (
              cmBody.length < 15 ||
              /^(?:including results for|search instead for|people also search for)/i.test(
                cmBody
              )
            ) {
              continue;
            }
            const cmAuthor = (cm.author || '').replace(/\s+/g, ' ').trim();
            if (
              !cmAuthor ||
              cmAuthor.toLowerCase() === 'facebook_user' ||
              cmAuthor.toLowerCase() === 'facebook_commenter'
            ) {
              continue;
            }
            const cmHash = hashSnippet(`${cmAuthor}:${cmBody.slice(0, 80)}`);
            collector.push({
              quote: cmBody.slice(0, 650),
              author: cmAuthor.startsWith('@') ? cmAuthor : `@${cmAuthor}`,
              source: 'Facebook',
              channel: 'facebook',
              externalId: `fb-c-${cmHash}`,
              referenceUrl: `${refUrl}#c-${cmHash}`,
            });
          }
        }
      }

      fbStale = collector.size === before && round >= 1 ? fbStale + 1 : 0;
      if (collector.size >= limit || round + 1 >= maxScrollRounds) break;

      const nextFbResp = page
        .waitForResponse(
          (r) => r.url().toLowerCase().includes('graphql'),
          { timeout: 6500 }
        )
        .catch(() => null);
      await page
        .evaluate(() => {
          window.scrollBy({ top: 2200, behavior: 'auto' });
        })
        .catch(() => undefined);
      await page.mouse.wheel(0, 2200);
      await nextFbResp;
      await jitterWait(signal, 1300, 2200);
    }
    if (xhrIssue && collector.size === 0) return xhrIssue;
    return {
      extractionStrategy:
        Array.from(strategiesUsed).join('+') || 'graphql_intercept',
    };
  } finally {
    page.off('response', onResponse);
  }
}

export const MAX_CONCURRENT_PLAYWRIGHT_SESSIONS = Math.min(
  2,
  Math.max(
    1,
    Number.parseInt(process.env.PLAYWRIGHT_MAX_CONCURRENCY || '1', 10) || 1
  )
);

let activePlaywrightSessions = 0;
const playwrightWaiters: Array<() => void> = [];

export function getActivePlaywrightSessionCount(): number {
  return activePlaywrightSessions;
}

export async function acquirePlaywrightSlot(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new AdapterTimeoutError();
  }
  while (activePlaywrightSessions >= MAX_CONCURRENT_PLAYWRIGHT_SESSIONS) {
    await new Promise<void>((resolve, reject) => {
      const wake = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      const onAbort = () => {
        const idx = playwrightWaiters.indexOf(wake);
        if (idx >= 0) playwrightWaiters.splice(idx, 1);
        reject(new AdapterTimeoutError());
      };
      playwrightWaiters.push(wake);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    if (signal?.aborted) {
      throw new AdapterTimeoutError();
    }
  }
  activePlaywrightSessions += 1;
}

export function releasePlaywrightSlot(): void {
  activePlaywrightSessions = Math.max(0, activePlaywrightSessions - 1);
  const next = playwrightWaiters.shift();
  if (next) next();
}

interface PooledBrowserEntry {
  browser: Browser;
  isNativeChrome: boolean;
}

export interface PlaywrightSessionPool extends PlaywrightSessionPoolLike {
  acquire(
    platformKey: SocialPlatformKey,
    cookieHeader: string,
    ctx: ScrapeAdapterContext
  ): Promise<{ context: BrowserContext; page: Page; isReused: boolean }>;
  release(context: BrowserContext, page?: Page): Promise<void>;
  closeAll(): Promise<void>;
}

async function createConfiguredPlaywrightContext(
  browser: Browser,
  isNativeChrome: boolean,
  platformKey: SocialPlatformKey,
  cookieHeader: string,
  ctx: ScrapeAdapterContext
): Promise<{ context: BrowserContext; page: Page }> {
  const domains = PLATFORM_DOMAINS[platformKey];
  const locale = ctx.language === 'en' ? 'en-US' : 'id-ID';
  const timezoneId = ctx.language === 'en' ? 'America/New_York' : 'Asia/Jakarta';
  const context = await browser.newContext({
    // Match the real binary's Chrome major version & OS without leaking "HeadlessChrome"
    userAgent: isNativeChrome
      ? buildMatchingDesktopUserAgent(browser.version())
      : sanitizeDesktopUserAgent(ctx.userAgent),
    locale,
    timezoneId,
    viewport: { width: 1366, height: 768 },
    colorScheme: 'light',
  });

  await context
    .route('**/*', (route) => {
      const req = route.request();
      if (
        BLOCKED_RESOURCE_TYPES.has(req.resourceType()) ||
        BLOCKED_TRACKER_URL_RE.test(req.url())
      ) {
        return route.abort();
      }
      return route.continue();
    })
    .catch(() => undefined);

  await context
    .addInitScript((lang) => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      Object.defineProperty(navigator, 'languages', {
        get: () => (lang === 'en' ? ['en-US', 'en'] : ['id-ID', 'id', 'en-US']),
      });
    }, ctx.language)
    .catch(() => undefined);

  const pwCookies = parseCookieHeaderToPlaywright(cookieHeader, domains);
  if (pwCookies.length > 0) {
    await context.addCookies(pwCookies);
  }
  const page = await context.newPage();
  return { context, page };
}

export function createPlaywrightSessionPool(): PlaywrightSessionPool {
  const browsersByProxy = new Map<string, PooledBrowserEntry>();
  const activeContexts = new Set<BrowserContext>();

  const getOrLaunchBrowser = async (
    proxyEndpoint?: string
  ): Promise<PooledBrowserEntry> => {
    const proxyKey = (proxyEndpoint || '').trim();
    const existing = browsersByProxy.get(proxyKey);
    if (existing && existing.browser.isConnected()) {
      return existing;
    }
    if (existing) {
      await existing.browser.close().catch(() => undefined);
      browsersByProxy.delete(proxyKey);
    }
    const launched = await launchHeadlessBrowserWithMeta(proxyEndpoint);
    const entry: PooledBrowserEntry = {
      browser: launched.browser,
      isNativeChrome: launched.isNativeChrome,
    };
    browsersByProxy.set(proxyKey, entry);
    return entry;
  };

  return {
    async acquire(platformKey, cookieHeader, ctx) {
      const launched = await getOrLaunchBrowser(ctx.proxyEndpoint);
      const { context, page } = await createConfiguredPlaywrightContext(
        launched.browser,
        launched.isNativeChrome,
        platformKey,
        cookieHeader,
        ctx
      );
      activeContexts.add(context);
      return { context, page, isReused: false };
    },
    async release(context, page) {
      activeContexts.delete(context);
      if (page && !page.isClosed()) {
        await page.close().catch(() => undefined);
      }
      await context.close().catch(() => undefined);
    },
    async closeAll() {
      const allContexts = Array.from(activeContexts);
      const allBrowsers = Array.from(browsersByProxy.values());
      activeContexts.clear();
      browsersByProxy.clear();
      await Promise.allSettled(
        allContexts.map((context) => context.close().catch(() => undefined))
      );
      await Promise.allSettled(
        allBrowsers.map((entry) => entry.browser.close().catch(() => undefined))
      );
    },
  };
}

/**
 * Runs a bounded headless Playwright session for reuse across global and targeted scrapers.
 */
async function withPlaywrightSocialSession(
  platformKey: SocialPlatformKey,
  cookieHeader: string,
  ctx: ScrapeAdapterContext,
  runner: (
    page: Page,
    collector: ReturnType<typeof createItemCollector>,
    limit: number
  ) => Promise<{
    status?: AdapterScrapeResult['status'];
    message?: string;
    retryAfterMs?: number;
    extractionStrategy?: string;
  } | null>
): Promise<AdapterScrapeResult> {
  if (ctx.signal?.aborted) {
    throw new AdapterTimeoutError();
  }

  const limit = Math.max(1, ctx.limit);
  const collector = createItemCollector(limit, ctx);
  const domains = PLATFORM_DOMAINS[platformKey];
  const platformName = PLATFORM_NAMES[platformKey];
  const pool =
    ctx.sessionPool &&
    typeof (ctx.sessionPool as Partial<PlaywrightSessionPool>).acquire === 'function'
      ? (ctx.sessionPool as PlaywrightSessionPool)
      : null;

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let page: Page | null = null;
  let slotAcquired = false;

  const onAbort = () => {
    if (page && !page.isClosed()) {
      void page.close().catch(() => undefined);
    }
    if (pool && context) {
      void pool.release(context, page ?? undefined).catch(() => undefined);
    } else {
      void context?.close().catch(() => undefined);
      void browser?.close().catch(() => undefined);
    }
  };
  ctx.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await acquirePlaywrightSlot(ctx.signal);
    slotAcquired = true;

    if (pool) {
      const leased = await pool.acquire(platformKey, cookieHeader, ctx);
      context = leased.context;
      page = leased.page;
    } else {
      const launched = await launchHeadlessBrowserWithMeta(ctx.proxyEndpoint);
      browser = launched.browser;
      const created = await createConfiguredPlaywrightContext(
        browser,
        launched.isNativeChrome,
        platformKey,
        cookieHeader,
        ctx
      );
      context = created.context;
      page = created.page;
    }

    const terminalIssue = await runner(page, collector, limit);

    if (
      !ctx.signal?.aborted &&
      (ctx.capturedSetCookies || ctx.capturedPlaywrightCookies) &&
      context
    ) {
      const updatedCookies = await context.cookies().catch(() => []);
      for (const ck of updatedCookies) {
        if (!ck.name || !ck.value) continue;
        if (TRANSIENT_ANTI_BOT_COOKIES.has(ck.name.toLowerCase())) continue;
        const host = ck.domain.replace(/^\./, '');
        if (domains.some((d) => host.endsWith(d.replace(/^\./, '')))) {
          ctx.capturedSetCookies?.push(`${ck.name}=${ck.value}`);
          ctx.capturedPlaywrightCookies?.push({
            name: ck.name,
            value: ck.value,
            domain: ck.domain,
            path: ck.path || '/',
            expires: ck.expires > 0 ? Math.floor(ck.expires) : undefined,
            httpOnly: ck.httpOnly,
            secure: ck.secure,
            sameSite: (ck.sameSite as StoredCookieSameSite) || 'Lax',
          });
        }
      }
    }

    if (terminalIssue?.status && terminalIssue.message && collector.size === 0) {
      return {
        items: [],
        status: terminalIssue.status,
        message: terminalIssue.message,
        retryAfterMs: terminalIssue.retryAfterMs,
        extractionStrategy: terminalIssue.extractionStrategy,
      };
    }

    const items = collector.items;
    return {
      items,
      status: 'success',
      message:
        items.length > 0
          ? `${items.length} kutipan ${platformName} ditemukan.`
          : `Tidak ada kutipan ${platformName} baru yang cocok.`,
      extractionStrategy: terminalIssue?.extractionStrategy,
    };
  } catch (err) {
    if (ctx.signal?.aborted || isAbortOrTimeoutError(err)) {
      throw new AdapterTimeoutError();
    }
    const msg = err instanceof Error ? err.message.split('\n')[0] : 'kesalahan browser';
    console.warn(`[scraper:${platformKey}:pw] Gagal:`, msg);
    const partial = collector.items;
    if (partial.length > 0) {
      return {
        items: partial,
        status: 'success',
        message: `${partial.length} kutipan ${platformName} ditemukan.`,
      };
    }
    return {
      items: [],
      status: 'error',
      message: `Gagal menarik data ${platformName} (${msg.slice(0, 90)})`,
    };
  } finally {
    ctx.signal?.removeEventListener('abort', onAbort);
    try {
      if (page && !page.isClosed()) {
        await page.close().catch(() => undefined);
      }
      if (pool && context) {
        await pool.release(context, page ?? undefined).catch(() => undefined);
      } else {
        await context?.close().catch(() => undefined);
        await browser?.close().catch(() => undefined);
      }
    } finally {
      if (slotAcquired) {
        releasePlaywrightSlot();
      }
    }
  }
}

export async function runPlaywrightSocialFallback(
  platformKey: SocialPlatformKey,
  cookieHeader: string,
  searchTerms: string[],
  ctx: ScrapeAdapterContext
): Promise<AdapterScrapeResult> {
  return withPlaywrightSocialSession(
    platformKey,
    cookieHeader,
    ctx,
    async (page, collector, limit) => {
      const maxTerms =
        platformKey === 'facebook' || platformKey === 'twitter' ? 3 : 2;
      const selectedTerms = searchTerms.slice(0, maxTerms);
      let lastStrategy: string | undefined;
      for (let i = 0; i < selectedTerms.length; i++) {
        const term = selectedTerms[i];
        if (ctx.signal?.aborted || collector.size >= limit) break;
        if (i > 0) {
          await jitterWait(ctx.signal, 1500, 3000);
        }
        const outcome = await runSingleTermPlatform(
          platformKey,
          page,
          term,
          limit,
          collector,
          ctx.signal,
          ctx.dateRangeDays
        );
        if (outcome.status && outcome.message) {
          return outcome;
        }
        if (outcome.extractionStrategy && !lastStrategy) {
          lastStrategy = outcome.extractionStrategy;
        }
      }
      return lastStrategy ? { extractionStrategy: lastStrategy } : null;
    }
  );
}

export function collectSocialCommentsFromJson(
  platformKey: SocialPlatformKey,
  payload: unknown,
  collector: ReturnType<typeof createItemCollector>,
  limit: number,
  fallbackUrl: string,
  targetHandle?: string
) {
  const source = PLATFORM_NAMES[platformKey];
  const stack: unknown[] = [payload];
  const seenObjs = new WeakSet<object>();
  let visited = 0;

  while (stack.length > 0 && collector.size < limit && visited < 30000) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;
    if (seenObjs.has(node)) continue;
    seenObjs.add(node);
    if (Array.isArray(node)) {
      for (const entry of node) stack.push(entry);
      continue;
    }
    const obj = node as Record<string, unknown>;

    if (platformKey === 'tiktok') {
      const commentText = typeof obj.text === 'string' ? obj.text.trim() : '';
      const userObj =
        obj.user && typeof obj.user === 'object'
          ? (obj.user as Record<string, unknown>)
          : null;
      const uniqueId =
        typeof userObj?.unique_id === 'string'
          ? userObj.unique_id
          : typeof userObj?.uniqueId === 'string'
            ? userObj.uniqueId
            : typeof userObj?.nickname === 'string'
              ? userObj.nickname
              : '';
      const cid =
        typeof obj.cid === 'string'
          ? obj.cid
          : typeof obj.id === 'string'
            ? obj.id
            : '';
      if (commentText.length > 5 && uniqueId) {
        const likes = Number(obj.digg_count ?? obj.diggCount ?? 0) || 0;
        collector.push({
          quote: commentText,
          author: `@${uniqueId.replace(/^@/, '')}`,
          source,
          channel: 'tiktok',
          externalId: cid ? `tt-c-${cid}` : undefined,
          referenceUrl: cid ? `${fallbackUrl}#comment-${cid}` : fallbackUrl,
          likes,
          shares: 0,
          comments: 0,
          interactions: likes,
          isDirectTag: Boolean(targetHandle),
          mentionedAccount: targetHandle ? `@${targetHandle.replace(/^@/, '')}` : undefined,
          publishedAt:
            typeof obj.create_time === 'number'
              ? obj.create_time
              : typeof obj.createTime === 'number'
                ? obj.createTime
                : undefined,
        });
      }
    } else if (platformKey === 'instagram') {
      const text = typeof obj.text === 'string' ? obj.text.trim() : '';
      const userObj =
        obj.user && typeof obj.user === 'object'
          ? (obj.user as Record<string, unknown>)
          : null;
      const username = typeof userObj?.username === 'string' ? userObj.username : '';
      const pk = typeof obj.pk === 'string' || typeof obj.pk === 'number' ? String(obj.pk) : '';
      if (text.length > 5 && username && pk) {
        const likes = Number(obj.comment_like_count ?? 0) || 0;
        collector.push({
          quote: text,
          author: `@${username.replace(/^@/, '')}`,
          source,
          channel: 'instagram',
          externalId: `ig-c-${pk}`,
          referenceUrl: `${fallbackUrl}#comment-${pk}`,
          likes,
          shares: 0,
          comments: 0,
          interactions: likes,
          isDirectTag: Boolean(targetHandle),
          mentionedAccount: targetHandle ? `@${targetHandle.replace(/^@/, '')}` : undefined,
          publishedAt:
            typeof obj.created_at_utc === 'number'
              ? obj.created_at_utc
              : typeof obj.created_at === 'number'
                ? obj.created_at
                : undefined,
        });
      }
    } else if (platformKey === 'facebook') {
      const bodyObj =
        obj.body && typeof obj.body === 'object'
          ? (obj.body as Record<string, unknown>)
          : null;
      const authorObj =
        obj.author && typeof obj.author === 'object'
          ? (obj.author as Record<string, unknown>)
          : null;
      const commentText =
        typeof bodyObj?.text === 'string'
          ? bodyObj.text.replace(/\s+/g, ' ').trim()
          : '';
      const authorName =
        typeof authorObj?.name === 'string'
          ? authorObj.name.replace(/\s+/g, ' ').trim()
          : '';
      const commentId =
        typeof obj.legacy_fbid === 'string'
          ? obj.legacy_fbid
          : typeof obj.id === 'string'
            ? obj.id
            : '';
      if (commentText.length >= 8 && authorName.length >= 2) {
        const likes =
          Number(
            (
              obj.feedback as
                | { react_count?: number; reaction_count?: { count?: number } }
                | undefined
            )?.reaction_count?.count ??
              (obj.feedback as { react_count?: number } | undefined)?.react_count ??
              0
          ) || 0;
        const cleanCid =
          commentId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) ||
          hashSnippet(`${authorName}:${commentText.slice(0, 80)}`);
        collector.push({
          quote: commentText.slice(0, 650),
          author: authorName.startsWith('@') ? authorName : `@${authorName}`,
          source,
          channel: 'facebook',
          externalId: `fb-c-${cleanCid}`,
          referenceUrl: `${fallbackUrl}#c-${cleanCid}`,
          likes,
          shares: 0,
          comments: 0,
          interactions: likes,
          isDirectTag: Boolean(targetHandle),
          mentionedAccount: targetHandle ? `@${targetHandle.replace(/^@/, '')}` : undefined,
          publishedAt:
            typeof obj.created_time === 'number' ? obj.created_time : undefined,
        });
      }
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        stack.push(val);
      }
    }
  }
}

export function extractTargetSocialHandles(
  ctx: ScrapeAdapterContext,
  platform: SourcePlatform
): string[] {
  const fromPlatform = (ctx.targetAccounts || [])
    .filter((acc) => acc.platform === platform)
    .map((acc) => acc.identifier.trim().replace(/^@+/, ''))
    .filter(Boolean);
  if (fromPlatform.length > 0) {
    return Array.from(new Set(fromPlatform)).slice(0, 4);
  }
  const genericSocial = (ctx.targetAccounts || [])
    .filter(
      (acc) =>
        acc.platform !== 'Play Store' &&
        acc.platform !== 'Jurnal (OpenAlex)' &&
        acc.identifier.trim().length > 0
    )
    .map((acc) => acc.identifier.trim().replace(/^@+/, ''))
    .filter(Boolean);
  return Array.from(new Set(genericSocial)).slice(0, 4);
}

export function filterPostUrlsForPlatform(
  urls: string[] | undefined,
  platformKey: SocialPlatformKey
): string[] {
  const list = (urls || []).map((u) => u.trim()).filter(Boolean);
  return list
    .filter((raw) => {
      const lower = raw.toLowerCase();
      if (platformKey === 'twitter') {
        return lower.includes('x.com/') || lower.includes('twitter.com/');
      }
      if (platformKey === 'instagram') {
        return lower.includes('instagram.com/');
      }
      if (platformKey === 'tiktok') {
        return lower.includes('tiktok.com/');
      }
      if (platformKey === 'facebook') {
        return (
          lower.includes('facebook.com/') ||
          lower.includes('fb.watch/') ||
          lower.includes('fb.com/')
        );
      }
      return lower.includes('threads.net/') || lower.includes('threads.com/');
    })
    .slice(0, 5);
}

async function scrapeTargetedPostUrl(
  platformKey: SocialPlatformKey,
  page: Page,
  targetUrl: string,
  limit: number,
  collector: ReturnType<typeof createItemCollector>,
  signal?: AbortSignal,
  targetHandle?: string
): Promise<{
  status?: AdapterScrapeResult['status'];
  message?: string;
} | null> {
  let targetedXhrIssue: {
    status: 'rate_limited' | 'session_expired';
    message: string;
    retryAfterMs?: number;
  } | null = null;
  let capturedTargetedJson = false;

  const onResponse = async (res: Response) => {
    if (collector.size >= limit || signal?.aborted) return;
    const url = res.url().toLowerCase();
    const status = res.status();
    const ct = (res.headers()['content-type'] || '').toLowerCase();

    if (
      (url.includes('graphql') || url.includes('/api/')) &&
      (status === 429 || status === 401 || status === 403)
    ) {
      if (status === 429) {
        targetedXhrIssue = {
          status: 'rate_limited',
          message: `Permintaan dibatasi sementara oleh ${PLATFORM_NAMES[platformKey]} (HTTP 429).`,
          retryAfterMs: parseRateLimitResetMs(res),
        };
      } else {
        targetedXhrIssue = {
          status: 'session_expired',
          message: 'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
        };
      }
      return;
    }

    const isMetaChunk =
      platformKey === 'facebook' ||
      platformKey === 'threads' ||
      platformKey === 'instagram';
    const maybePayload =
      ct.includes('json') ||
      (isMetaChunk &&
        (ct.includes('javascript') ||
          ct.includes('text/plain') ||
          url.includes('graphql')));
    if (!maybePayload) return;

    try {
      const before = collector.size;
      if (platformKey === 'facebook' && url.includes('graphql')) {
        const rawText = await res.text();
        for (const chunk of parseMetaJsonPayload(rawText)) {
          collectSocialCommentsFromJson('facebook', chunk, collector, limit, targetUrl, targetHandle);
          collectFacebookFromJson(chunk, collector, limit, targetHandle || targetUrl);
        }
        if (collector.size > before) capturedTargetedJson = true;
        return;
      }
      if (platformKey === 'threads' && (url.includes('graphql') || url.includes('/api/v1/'))) {
        const rawText = await res.text();
        for (const chunk of parseMetaJsonPayload(rawText)) {
          collectThreadsFromJson(chunk, collector, limit);
        }
        if (collector.size > before) capturedTargetedJson = true;
        return;
      }
      if (platformKey === 'instagram' && (url.includes('/comments') || url.includes('graphql') || url.includes('/api/v1/'))) {
        const rawText = await res.text();
        for (const chunk of parseMetaJsonPayload(rawText)) {
          collectSocialCommentsFromJson('instagram', chunk, collector, limit, targetUrl, targetHandle);
          collectInstagramMediaFromJson(chunk, collector, limit);
        }
        if (collector.size > before) capturedTargetedJson = true;
        return;
      }
      if (!ct.includes('json')) return;
      const json = await res.json();
      if (platformKey === 'twitter' && (url.includes('tweetdetail') || url.includes('graphql'))) {
        collectTweetsFromJson(json, collector, limit);
        if (collector.size > before) capturedTargetedJson = true;
      } else if (platformKey === 'tiktok') {
        if (url.includes('/api/comment/')) {
          collectSocialCommentsFromJson('tiktok', json, collector, limit, targetUrl, targetHandle);
        } else if (url.includes('/api/post/') || url.includes('/api/item/')) {
          collectTikTokItemsFromJson(json, collector, limit, targetUrl);
        }
        if (collector.size > before) capturedTargetedJson = true;
      }
    } catch {
      // Ignore parse failures
    }
  };

  page.on('response', onResponse);
  try {
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await waitWithAbort(2200, signal);

    if (/\/(i\/flow\/login|accounts\/login|login|challenge|checkpoint)/i.test(page.url())) {
      return {
        status: 'session_expired',
        message: 'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
      };
    }
    if (await detectCaptchaGate(page)) {
      return {
        status: 'rate_limited',
        message: `${PLATFORM_NAMES[platformKey]} meminta verifikasi keamanan di browser.`,
      };
    }
    if (targetedXhrIssue && collector.size === 0) return targetedXhrIssue;

    // Extract SSR hydration JSON on targeted URL pages before DOM fallback
    if (platformKey === 'tiktok') {
      const ssr = await page
        .evaluate(() =>
          Array.from(
            document.querySelectorAll('script#__UNIVERSAL_DATA_FOR_REHYDRATION__, script#SIGI_STATE')
          )
            .map((s) => s.textContent || '')
            .filter(Boolean)
        )
        .catch(() => []);
      for (const raw of ssr) {
        try {
          collectTikTokItemsFromJson(JSON.parse(raw), collector, limit, targetUrl);
        } catch {
          // ignore
        }
      }
    } else if (platformKey === 'facebook' || platformKey === 'threads') {
      const ssr = await page
        .evaluate(() =>
          Array.from(document.querySelectorAll('script[type="application/json"]'))
            .map((s) => s.textContent || '')
            .filter(
              (t) =>
                t.includes('comet_sections') ||
                t.includes('thread_items') ||
                t.includes('text_post_app_info')
            )
        )
        .catch(() => []);
      for (const raw of ssr) {
        for (const chunk of parseMetaJsonPayload(raw)) {
          if (platformKey === 'facebook') {
            collectSocialCommentsFromJson('facebook', chunk, collector, limit, targetUrl, targetHandle);
            collectFacebookFromJson(chunk, collector, limit, targetHandle || targetUrl);
          } else {
            collectThreadsFromJson(chunk, collector, limit);
          }
        }
      }
    }

    for (let step = 0; step < 2 && collector.size < limit && !signal?.aborted; step++) {
      if (capturedTargetedJson && collector.size >= limit) break;
      if (platformKey === 'tiktok') {
        const comments = await page
          .evaluate(() =>
            Array.from(
              document.querySelectorAll(
                '[data-e2e="comment-item"], [data-e2e="comment-level-1"]'
              )
            ).map((el) => {
              const container = el.closest('[data-e2e="comment-item"]') || el;
              const authorEl = container.querySelector('[data-e2e="comment-username-1"], a[href^="/@"]');
              const textEl = container.querySelector('[data-e2e="comment-level-1"], p');
              return {
                author: (authorEl as HTMLElement | null)?.innerText?.trim() || '',
                text: (textEl as HTMLElement | null)?.innerText?.trim() || '',
              };
            })
          )
          .catch(() => []);
        for (const c of comments) {
          if (collector.size >= limit) break;
          if (!c.text || c.text.length < 4) continue;
          const handle = (c.author || 'tiktok_commenter').replace(/^@+/, '');
          collector.push({
            quote: c.text,
            author: `@${handle}`,
            source: 'TikTok',
            referenceUrl: `${targetUrl}#c-${collector.size + 1}`,
            isDirectTag: Boolean(targetHandle),
            mentionedAccount: targetHandle ? `@${targetHandle}` : undefined,
          });
        }
      } else if (platformKey === 'twitter') {
        const domTweets = await page
          .evaluate(() =>
            Array.from(document.querySelectorAll('article[data-testid="tweet"]')).map((article) => {
              const t = article.querySelector('time');
              const href = t?.closest('a')?.getAttribute('href') || '';
              const dt = t?.getAttribute('datetime') || undefined;
              const text =
                (article.querySelector('[data-testid="tweetText"]') as HTMLElement | null)
                  ?.innerText || '';
              return { href, dt, text };
            })
          )
          .catch(() => []);
        for (const t of domTweets) {
          if (collector.size >= limit) break;
          const m = t.href.match(/^\/([^/]+)\/status\/(\d+)/);
          if (!m || !t.text.trim()) continue;
          collector.push({
            quote: t.text,
            author: `@${m[1]}`,
            source: 'X / Twitter',
            referenceUrl: `https://x.com${m[0]}`,
            isDirectTag: Boolean(targetHandle),
            mentionedAccount: targetHandle ? `@${targetHandle}` : undefined,
            publishedAt: t.dt,
          });
        }
      } else if (platformKey === 'threads') {
        const cards = await page
          .evaluate(() =>
            Array.from(
              document.querySelectorAll<HTMLAnchorElement>('a[href*="/post/"]:has(time)')
            ).map((a) => {
              let n: HTMLElement | null = a;
              for (let i = 0; i < 12 && n && n.innerText.length < 50; i++) {
                n = n.parentElement;
              }
              return {
                href: a.getAttribute('href') || '',
                dt: a.querySelector('time')?.getAttribute('datetime') || undefined,
                text: n?.innerText || '',
              };
            })
          )
          .catch(() => []);
        for (const c of cards) {
          if (collector.size >= limit) break;
          const authorMatch = c.href.match(/\/@([^/]+)\/post\//);
          const author = authorMatch?.[1] || '';
          const body = parseThreadsCardText(c.text, author);
          if (!author || !body) continue;
          collector.push({
            quote: body,
            author: `@${author}`,
            source: 'Threads',
            referenceUrl: new URL(c.href, 'https://www.threads.com').href,
            isDirectTag: Boolean(targetHandle),
            mentionedAccount: targetHandle ? `@${targetHandle}` : undefined,
            publishedAt: c.dt,
          });
        }
      } else if (platformKey === 'instagram') {
        const commentRows = await page
          .evaluate(() =>
            Array.from(document.querySelectorAll('ul li, div[role="button"] span'))
              .map((el) => (el as HTMLElement).innerText?.trim() || '')
              .filter((t) => t.length >= 12 && t.length <= 500)
          )
          .catch(() => []);
        for (const raw of commentRows.slice(0, 15)) {
          if (collector.size >= limit) break;
          if (/^(lihat semua|balas|suka|kirim|ikuti|komentar)/i.test(raw)) continue;
          collector.push({
            quote: raw,
            author: targetHandle ? `@${targetHandle}` : '@instagram_commenter',
            source: 'Instagram',
            referenceUrl: `${targetUrl}#c-${collector.size + 1}`,
            isDirectTag: Boolean(targetHandle),
            mentionedAccount: targetHandle ? `@${targetHandle}` : undefined,
          });
        }
      } else if (platformKey === 'facebook') {
        const fbItems = await page
          .evaluate(() =>
            Array.from(document.querySelectorAll('[role="article"]')).map((art) => {
              const authorEl = art.querySelector('h2 a, h3 a, h4 a, a[role="link"] span[dir="auto"]');
              const textEl = art.querySelector('[data-ad-preview="message"], div[dir="auto"]');
              return {
                author: (authorEl as HTMLElement | null)?.innerText?.trim() || '',
                text: (textEl as HTMLElement | null)?.innerText?.trim() || (art as HTMLElement).innerText?.trim() || '',
              };
            })
          )
          .catch(() => []);
        for (const c of fbItems.slice(0, 20)) {
          if (collector.size >= limit) break;
          const body = c.text.replace(/\s+/g, ' ').trim();
          if (!body || body.length < 10) continue;
          const handle = (c.author || targetHandle || 'facebook_commenter').replace(/^@+/, '');
          collector.push({
            quote: body.slice(0, 650),
            author: `@${handle}`,
            source: 'Facebook',
            channel: 'facebook',
            referenceUrl: `${targetUrl}#c-${collector.size + 1}`,
            isDirectTag: Boolean(targetHandle),
            mentionedAccount: targetHandle ? `@${targetHandle}` : undefined,
          });
        }
      }

      if (collector.size >= limit) break;
      await page.mouse.wheel(0, 1800);
      await jitterWait(signal, 900, 1500);
    }
    return null;
  } finally {
    page.off('response', onResponse);
  }
}

/**
 * Playwright helper for scoped social scraping:
 * - `postUrls`: directly opens pasted post/video URLs to pull comments/replies
 * - `account_content`: opens target profile(s) + top post URLs to pull posts & audience comments
 */
export async function runPlaywrightTargetedSocial(
  platformKey: SocialPlatformKey,
  cookieHeader: string,
  ctx: ScrapeAdapterContext
): Promise<AdapterScrapeResult> {
  const scopeType = ctx.scopeType || 'global';
  const matchingUrls = filterPostUrlsForPlatform(ctx.postUrls, platformKey);
  const handles = extractTargetSocialHandles(ctx, PLATFORM_NAMES[platformKey]);

  return withPlaywrightSocialSession(
    platformKey,
    cookieHeader,
    ctx,
    async (page, collector, limit) => {
      if (scopeType === 'post_urls' || matchingUrls.length > 0) {
        for (const u of matchingUrls) {
          if (ctx.signal?.aborted || collector.size >= limit) break;
          const issue = await scrapeTargetedPostUrl(
            platformKey,
            page,
            u,
            limit,
            collector,
            ctx.signal
          );
          if (issue?.status && issue.message) return issue;
        }
        if (scopeType === 'post_urls') return null;
      }

      if (scopeType === 'account_content') {
        for (const handle of handles.slice(0, 3)) {
          if (ctx.signal?.aborted || collector.size >= limit) break;
          const profileUrl =
            platformKey === 'tiktok'
              ? `https://www.tiktok.com/@${handle}`
              : platformKey === 'instagram'
                ? `https://www.instagram.com/${handle}/`
                : platformKey === 'threads'
                  ? `https://www.threads.com/@${handle}`
                  : platformKey === 'facebook'
                    ? `https://www.facebook.com/${handle}`
                    : `https://x.com/${handle}`;

          const collectedLinks: string[] = [];
          const onProfileResp = async (res: Response) => {
            if (collector.size >= limit || ctx.signal?.aborted) return;
            const ct = (res.headers()['content-type'] || '').toLowerCase();
            const url = res.url().toLowerCase();
            const isMetaChunk =
              platformKey === 'facebook' ||
              platformKey === 'threads' ||
              platformKey === 'instagram';
            const maybePayload =
              ct.includes('json') ||
              (isMetaChunk &&
                (ct.includes('javascript') ||
                  ct.includes('text/plain') ||
                  url.includes('graphql')));
            if (!maybePayload) return;
            try {
              if (platformKey === 'facebook' && url.includes('graphql')) {
                const rawText = await res.text();
                for (const chunk of parseMetaJsonPayload(rawText)) {
                  collectFacebookFromJson(chunk, collector, limit, handle);
                }
                return;
              }
              if (platformKey === 'threads' && (url.includes('graphql') || url.includes('/api/v1/'))) {
                const rawText = await res.text();
                for (const chunk of parseMetaJsonPayload(rawText)) {
                  collectThreadsFromJson(chunk, collector, limit);
                }
                return;
              }
              if (platformKey === 'instagram' && (url.includes('/api/v1/') || url.includes('graphql'))) {
                const rawText = await res.text();
                for (const chunk of parseMetaJsonPayload(rawText)) {
                  collectInstagramMediaFromJson(chunk, collector, limit);
                }
                return;
              }
              if (!ct.includes('json')) return;
              const json = await res.json();
              if (platformKey === 'tiktok' && url.includes('/api/post/')) {
                collectTikTokItemsFromJson(json, collector, limit, handle);
              } else if (platformKey === 'twitter' && url.includes('graphql')) {
                collectTweetsFromJson(json, collector, limit);
              }
            } catch {
              // Ignore
            }
          };

          page.on('response', onProfileResp);
          try {
            await page.goto(profileUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
            await waitWithAbort(3200, ctx.signal);
            if (/\/(i\/flow\/login|accounts\/login|login|challenge|checkpoint)/i.test(page.url())) {
              return {
                status: 'session_expired',
                message:
                  platformKey === 'twitter'
                    ? 'Sesi X kedaluwarsa, silakan Re-login di extension'
                    : 'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
              };
            }
            if (await detectCaptchaGate(page)) {
              return {
                status: 'rate_limited',
                message: `${PLATFORM_NAMES[platformKey]} meminta verifikasi keamanan di browser.`,
              };
            }

            await page.mouse.wheel(0, 1800);
            await jitterWait(ctx.signal, 900, 1500);

            if (platformKey === 'tiktok') {
              const vids = await page
                .evaluate(() =>
                  Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/video/"]'))
                    .map((a) => a.href)
                    .filter(Boolean)
                )
                .catch(() => []);
              for (const v of vids) {
                if (!collectedLinks.includes(v)) collectedLinks.push(v);
              }
            } else if (platformKey === 'instagram') {
              const posts = await page
                .evaluate(() =>
                  Array.from(
                    document.querySelectorAll<HTMLAnchorElement>('a[href*="/p/"], a[href*="/reel/"]')
                  )
                    .map((a) => a.href)
                    .filter(Boolean)
                )
                .catch(() => []);
              for (const p of posts) {
                if (!collectedLinks.includes(p)) collectedLinks.push(p);
              }
            } else if (platformKey === 'threads') {
              const threads = await page
                .evaluate(() =>
                  Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/post/"]'))
                    .map((a) => a.href)
                    .filter(Boolean)
                )
                .catch(() => []);
              for (const t of threads) {
                if (!collectedLinks.includes(t)) collectedLinks.push(t);
              }
            } else if (platformKey === 'facebook') {
              const fbPosts = await page
                .evaluate(() =>
                  Array.from(document.querySelectorAll('[role="article"]')).map((art) => {
                    const linkEl = art.querySelector(
                      'a[href*="/posts/"], a[href*="permalink.php"], a[href*="/reel/"]'
                    ) as HTMLAnchorElement | null;
                    const msgEl = art.querySelector('[data-ad-preview="message"], div[dir="auto"]');
                    return {
                      href: linkEl?.href || '',
                      text: (msgEl as HTMLElement | null)?.innerText?.trim() || '',
                    };
                  })
                )
                .catch(() => []);
              for (const post of fbPosts) {
                if (post.href && !collectedLinks.includes(post.href)) {
                  collectedLinks.push(post.href);
                }
                if (collector.size >= limit || !post.text || post.text.length < 18) {
                  continue;
                }
                collector.push({
                  quote: post.text.replace(/\s+/g, ' ').trim().slice(0, 650),
                  author: `@${handle}`,
                  source: 'Facebook',
                  channel: 'facebook',
                  referenceUrl: post.href || `https://www.facebook.com/${handle}`,
                  isDirectTag: true,
                  mentionedAccount: `@${handle}`,
                });
              }
            } else if (platformKey === 'twitter') {
              const tweets = await page
                .evaluate(() =>
                  Array.from(document.querySelectorAll('article[data-testid="tweet"]')).map((art) => {
                    const t = art.querySelector('time');
                    return {
                      href: t?.closest('a')?.getAttribute('href') || '',
                      dt: t?.getAttribute('datetime') || undefined,
                      text: (art.querySelector('[data-testid="tweetText"]') as HTMLElement | null)?.innerText || '',
                    };
                  })
                )
                .catch(() => []);
              for (const tw of tweets) {
                if (collector.size >= limit) break;
                const m = tw.href.match(/^\/([^/]+)\/status\/(\d+)/);
                if (!m || !tw.text.trim()) continue;
                collector.push({
                  quote: tw.text,
                  author: `@${m[1]}`,
                  source: 'X / Twitter',
                  referenceUrl: `https://x.com${m[0]}`,
                  isDirectTag: true,
                  mentionedAccount: `@${handle}`,
                  publishedAt: tw.dt,
                });
              }
            }
          } finally {
            page.off('response', onProfileResp);
          }

          for (const postUrl of collectedLinks.slice(0, 2)) {
            if (ctx.signal?.aborted || collector.size >= limit) break;
            await scrapeTargetedPostUrl(
              platformKey,
              page,
              postUrl,
              limit,
              collector,
              ctx.signal,
              handle
            );
          }
        }
      }
      return null;
    }
  );
}
