import { SocialPlatformKey, SourcePlatform } from '@signal/shared';
import type { Browser, BrowserContext, Page, Response } from 'playwright';
import {
  detectCaptchaGate,
  launchHeadlessBrowserWithMeta,
} from '../common/browser-launcher';
import {
  AdapterScrapeResult,
  AdapterTimeoutError,
  isAbortOrTimeoutError,
  RawScrapedItem,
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

function parseCookieHeaderToPlaywright(
  cookieHeader: string,
  domains: string[]
): PlaywrightCookieInput[] {
  const out: PlaywrightCookieInput[] = [];
  const seenPairs = new Set<string>();
  const expires = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;

  for (const rawPart of cookieHeader.split(';')) {
    const trimmed = rawPart.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (!name || !value || /[\s\r\n]/.test(name)) continue;

    for (const domain of domains) {
      const key = `${domain}:${name}`;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      out.push({
        name,
        value,
        domain,
        path: '/',
        secure: true,
        sameSite: 'Lax',
        expires,
      });
    }
  }
  return out;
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

function createItemCollector(limit: number, ctx: ScrapeAdapterContext) {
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

function collectTweetsFromJson(
  payload: unknown,
  collector: ReturnType<typeof createItemCollector>,
  limit: number
) {
  const stack: unknown[] = [payload];
  let visited = 0;

  while (stack.length > 0 && collector.size < limit && visited < 4000) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }

    const obj = node as Record<string, unknown>;
    const legacy =
      obj.legacy && typeof obj.legacy === 'object'
        ? (obj.legacy as Record<string, unknown>)
        : obj;

    const fullText =
      typeof legacy.full_text === 'string'
        ? legacy.full_text
        : typeof legacy.text === 'string' && typeof legacy.id_str === 'string'
        ? legacy.text
        : '';

    const tweetId =
      typeof legacy.id_str === 'string'
        ? legacy.id_str
        : typeof obj.rest_id === 'string'
        ? obj.rest_id
        : '';

    if (fullText && tweetId && /^\d+$/.test(tweetId)) {
      const userObj = (
        obj.core as { user_results?: { result?: { legacy?: { screen_name?: string; verified?: boolean } } } }
      )?.user_results?.result?.legacy;
      const screenName = userObj?.screen_name || 'x_member';
      const likes = Number(legacy.favorite_count ?? 0) || 0;
      const shares = Number(legacy.retweet_count ?? 0) || 0;
      const comments = Number(legacy.reply_count ?? 0) || 0;
      collector.push({
        quote: fullText,
        author: `@${screenName.replace(/^@/, '')}`,
        source: 'X / Twitter',
        referenceUrl: `https://x.com/${screenName}/status/${tweetId}`,
        likes,
        shares,
        comments,
        interactions: likes + shares + comments,
        isVerified: Boolean(userObj?.verified),
        publishedAt:
          typeof legacy.created_at === 'string' ? legacy.created_at : undefined,
      });
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        stack.push(val);
      }
    }
  }
}

function collectInstagramMediaFromJson(
  payload: unknown,
  collector: ReturnType<typeof createItemCollector>,
  limit: number
) {
  const stack: unknown[] = [payload];
  let visited = 0;

  while (stack.length > 0 && collector.size < limit && visited < 4000) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;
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

function collectTikTokItemsFromJson(
  payload: unknown,
  collector: ReturnType<typeof createItemCollector>,
  limit: number,
  fallbackTerm: string
) {
  const stack: unknown[] = [payload];
  let visited = 0;

  while (stack.length > 0 && collector.size < limit && visited < 4000) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }

    const obj = node as Record<string, unknown>;
    const desc = typeof obj.desc === 'string' ? obj.desc.trim() : '';
    const videoId = typeof obj.id === 'string' ? obj.id : typeof obj.aweme_id === 'string' ? obj.aweme_id : '';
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

      collector.push({
        quote: desc,
        author: `@${handle.replace(/^@/, '')}`,
        source: 'TikTok',
        referenceUrl: videoId
          ? `https://www.tiktok.com/@${handle}/video/${videoId}`
          : `https://www.tiktok.com/search?q=${encodeURIComponent(fallbackTerm)}`,
        likes,
        shares,
        comments,
        interactions: likes + shares + comments,
        hasMedia: true,
        publishedAt:
          typeof obj.createTime === 'number'
            ? obj.createTime
            : typeof obj.create_time === 'number'
              ? obj.create_time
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

function collectThreadsFromJson(
  payload: unknown,
  collector: ReturnType<typeof createItemCollector>,
  limit: number
) {
  const stack: unknown[] = [payload];
  let visited = 0;

  while (stack.length > 0 && collector.size < limit && visited < 4000) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;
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
    const text = typeof caption?.text === 'string' ? caption.text.trim() : '';
    const code = typeof post.code === 'string' ? post.code : '';
    const user =
      post.user && typeof post.user === 'object'
        ? (post.user as Record<string, unknown>)
        : null;
    const username =
      typeof user?.username === 'string' ? user.username : '';

    if (text.length > 8 && code && username) {
      const likes = Number(post.like_count ?? 0) || 0;
      const comments = Number(
        (post.text_post_app_info as { direct_reply_count?: number } | undefined)
          ?.direct_reply_count ?? 0
      ) || 0;
      collector.push({
        quote: text,
        author: `@${username.replace(/^@/, '')}`,
        source: 'Threads',
        referenceUrl: `https://www.threads.com/@${username}/post/${code}`,
        likes,
        shares: 0,
        comments,
        interactions: likes + comments,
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

async function runSingleTermPlatform(
  platformKey: SocialPlatformKey,
  page: Page,
  term: string,
  limit: number,
  collector: ReturnType<typeof createItemCollector>,
  signal?: AbortSignal
): Promise<{
  status?: AdapterScrapeResult['status'];
  message?: string;
}> {
  const onResponse = async (res: Response) => {
    if (collector.size >= limit || signal?.aborted) return;
    const url = res.url().toLowerCase();
    const ct = (res.headers()['content-type'] || '').toLowerCase();
    if (!ct.includes('json')) return;

    try {
      const json = await res.json();
      if (
        platformKey === 'twitter' &&
        (url.includes('searchtimeline') || url.includes('adaptive.json'))
      ) {
        collectTweetsFromJson(json, collector, limit);
      } else if (
        platformKey === 'instagram' &&
        (url.includes('/api/v1/') || url.includes('/graphql/query'))
      ) {
        collectInstagramMediaFromJson(json, collector, limit);
      } else if (
        platformKey === 'tiktok' &&
        url.includes('/api/search/')
      ) {
        collectTikTokItemsFromJson(json, collector, limit, term);
      } else if (
        platformKey === 'threads' &&
        (url.includes('graphql') || url.includes('/api/v1/'))
      ) {
        collectThreadsFromJson(json, collector, limit);
      }
    } catch {
      // Ignore non-JSON or closed-page responses
    }
  };

  page.on('response', onResponse);
  try {
    if (platformKey === 'twitter') {
      const searchTabs = [
        { mode: 'live', suffix: '&f=live' },
        { mode: 'top', suffix: '&f=top' },
      ];
      for (const tab of searchTabs) {
        if (collector.size >= limit || signal?.aborted) break;
        if (tab.mode === 'top' && collector.size >= Math.min(limit, 5)) break;

        await page.goto(
          `https://x.com/search?q=${encodeURIComponent(term)}&src=typed_query${tab.suffix}`,
          { waitUntil: 'domcontentloaded', timeout: 15000 }
        );
        await page
          .waitForSelector('article[data-testid="tweet"] div[data-testid="tweetText"]', {
            timeout: 6500,
          })
          .catch(() => null);
        await waitWithAbort(1200, signal);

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

        let scrollRound = 0;
        let stale = 0;
        while (
          collector.size < limit &&
          scrollRound < 3 &&
          stale < 2 &&
          !signal?.aborted
        ) {
          const before = collector.size;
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
              publishedAt: t.dt,
            });
          }

          stale = collector.size === before ? stale + 1 : 0;
          scrollRound += 1;
          if (collector.size >= limit || scrollRound >= 3) break;
          await page.mouse.wheel(0, 2600);
          await jitterWait(signal);
          if (/\/(i\/flow\/)?login/i.test(page.url())) {
            return {
              status: 'session_expired',
              message: 'Sesi X kedaluwarsa, silakan Re-login di extension',
            };
          }
        }
      }
      return {};
    }

    if (platformKey === 'instagram') {
      await page.goto(
        `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(term)}`,
        { waitUntil: 'domcontentloaded', timeout: 15000 }
      );
      await waitWithAbort(3500, signal);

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

      const postLinks = new Set<string>();
      for (let i = 0; i < 5 && postLinks.size < limit * 2 && !signal?.aborted; i++) {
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
          if (altTrim.length >= 20 && !isAutoGeneratedAlt && collector.size < limit) {
            collector.push({
              quote: altTrim,
              author: '@instagram_member',
              source: 'Instagram',
              referenceUrl: absUrl,
              hasMedia: true,
            });
          }
        }

        if (postLinks.size >= limit && collector.size >= limit) break;
        await page.mouse.wheel(0, 2400);
        await jitterWait(signal, 1200, 2200);
      }

      // Like keyword-tracker: open discovered /p/ and /reel/ pages to read real og:description captions, @author & datetime
      const existingUrls = new Set(
        collector.items.map((item) => item.referenceUrl)
      );
      const detailUrls = Array.from(postLinks)
        .filter((u) => !existingUrls.has(u) && !u.includes('/explore/'))
        .slice(0, Math.min(Math.max(1, limit - collector.size) + 2, 12));

      for (const postUrl of detailUrls) {
        if (collector.size >= limit || signal?.aborted) break;
        try {
          await page.goto(postUrl, { waitUntil: 'domcontentloaded', timeout: 12000 });
          await jitterWait(signal, 1300, 2500);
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
            collector.push({
              quote: body,
              author: `@${cleanAuthor}`,
              source: 'Instagram',
              referenceUrl: postUrl,
              hasMedia: true,
              publishedAt: meta.dt,
            });
          }
        } catch {
          // Ignore single-post fetch failures cleanly
        }
      }
      return {};
    }

    if (platformKey === 'tiktok') {
      await page.goto(
        `https://www.tiktok.com/search?q=${encodeURIComponent(term)}`,
        { waitUntil: 'domcontentloaded', timeout: 15000 }
      );
      await waitWithAbort(3500, signal);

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
            'TikTok menampilkan verifikasi puzzle/CAPTCHA pada pencarian otomatis. Coba lagi nanti atau gunakan akun cadangan.',
        };
      }

      let stale = 0;
      while (collector.size < limit && stale < 3 && !signal?.aborted) {
        const before = collector.size;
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
          const handleMatch = card.link.match(/\/@([^/]+)\/video\/\d+/);
          const author = card.author.trim() || handleMatch?.[1] || 'tiktok_user';
          const refUrl = card.link
            ? card.link.startsWith('http')
              ? card.link
              : `https://www.tiktok.com${card.link}`
            : `https://www.tiktok.com/search?q=${encodeURIComponent(term)}`;
          collector.push({
            quote: card.desc.trim(),
            author: `@${author.replace(/^@/, '')}`,
            source: 'TikTok',
            referenceUrl: refUrl,
            hasMedia: true,
          });
        }

        stale = collector.size === before ? stale + 1 : 0;
        if (collector.size >= limit) break;
        await page.mouse.wheel(0, 2600);
        await jitterWait(signal);
      }
      return {};
    }

    // Threads (threads.com)
    await page.goto(
      `https://www.threads.com/search?q=${encodeURIComponent(term)}&serp_type=default`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    );
    await waitWithAbort(3800, signal);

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

    let stale = 0;
    while (collector.size < limit && stale < 3 && !signal?.aborted) {
      const before = collector.size;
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
        const authorMatch = c.href.match(/\/@([^/]+)\/post\//);
        const author = authorMatch?.[1] || '';
        const body = parseThreadsCardText(c.text, author);
        if (!author || !body) continue;
        collector.push({
          quote: body,
          author: `@${author}`,
          source: 'Threads',
          referenceUrl: new URL(c.href, 'https://www.threads.com').href,
          publishedAt: c.dt,
        });
      }

      stale = collector.size === before ? stale + 1 : 0;
      if (collector.size >= limit) break;
      await page.mouse.wheel(0, 2600);
      await jitterWait(signal);
    }
    if (platformKey === 'threads') {
      return {};
    }

    // Facebook: staged progressive scrolling (min 2-3 scroll rounds) + full article & nested comment extraction
    await page.goto(
      `https://www.facebook.com/search/posts/?q=${encodeURIComponent(term)}`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    );
    await waitWithAbort(3200, signal);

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

    const hashSnippet = (input: string) => {
      let h = 2166136261;
      for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0).toString(36);
    };

    const normalizeFbHref = (rawHref: string): string => {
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
    };

    let fbStale = 0;
    const maxScrollRounds = 4;
    for (
      let round = 0;
      round < maxScrollRounds && collector.size < limit && fbStale < 3 && !signal?.aborted;
      round++
    ) {
      const before = collector.size;

      // Expand truncated "See more" / "Lihat selengkapnya" buttons inside articles without navigating
      await page
        .evaluate(() => {
          const btns = Array.from(
            document.querySelectorAll<HTMLElement>('[role="article"] [role="button"]')
          );
          for (const btn of btns.slice(0, 25)) {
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
      await waitWithAbort(450, signal);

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

        collector.push({
          quote: body.slice(0, 900),
          author: cleanAuthor.startsWith('@') ? cleanAuthor : `@${cleanAuthor}`,
          source: 'Facebook',
          channel: 'facebook',
          externalId: `fb-${hashSnippet(`${baseNormalizedHref || cleanAuthor}:${body.slice(0, 120)}`)}`,
          referenceUrl: refUrl,
        });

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

      fbStale = collector.size === before && round >= 2 ? fbStale + 1 : 0;
      if (collector.size >= limit || round + 1 >= maxScrollRounds) break;
      await page
        .evaluate(() => {
          window.scrollBy({ top: 2000, behavior: 'auto' });
        })
        .catch(() => undefined);
      await page.mouse.wheel(0, 2200);
      await jitterWait(signal, 1600, 2500);
    }
    return {};
  } finally {
    page.off('response', onResponse);
  }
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
  } | null>
): Promise<AdapterScrapeResult> {
  if (ctx.signal?.aborted) {
    throw new AdapterTimeoutError();
  }

  const limit = Math.max(1, ctx.limit);
  const collector = createItemCollector(limit, ctx);
  const domains = PLATFORM_DOMAINS[platformKey];
  const platformName = PLATFORM_NAMES[platformKey];

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let page: Page | null = null;

  const onAbort = () => {
    void context?.close().catch(() => undefined);
    void browser?.close().catch(() => undefined);
  };
  ctx.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const launched = await launchHeadlessBrowserWithMeta(ctx.proxyEndpoint);
    browser = launched.browser;
    context = await browser.newContext({
      ...(launched.isNativeChrome ? {} : { userAgent: ctx.userAgent }),
      locale: ctx.language === 'en' ? 'en-US' : 'id-ID',
      viewport: { width: 1280, height: 860 },
    });
    await context
      .addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      })
      .catch(() => undefined);

    const pwCookies = parseCookieHeaderToPlaywright(cookieHeader, domains);
    if (pwCookies.length > 0) {
      await context.addCookies(pwCookies);
    }

    page = await context.newPage();
    const terminalIssue = await runner(page, collector, limit);

    if (!ctx.signal?.aborted && ctx.capturedSetCookies) {
      const updatedCookies = await context.cookies().catch(() => []);
      for (const ck of updatedCookies) {
        if (!ck.name || !ck.value) continue;
        const host = ck.domain.replace(/^\./, '');
        if (domains.some((d) => host.endsWith(d.replace(/^\./, '')))) {
          ctx.capturedSetCookies.push(`${ck.name}=${ck.value}`);
        }
      }
    }

    if (terminalIssue?.status && terminalIssue.message && collector.size === 0) {
      return {
        items: [],
        status: terminalIssue.status,
        message: terminalIssue.message,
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
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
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
      for (const term of searchTerms.slice(0, maxTerms)) {
        if (ctx.signal?.aborted || collector.size >= limit) break;
        const outcome = await runSingleTermPlatform(
          platformKey,
          page,
          term,
          limit,
          collector,
          ctx.signal
        );
        if (outcome.status && outcome.message) {
          return outcome;
        }
      }
      return null;
    }
  );
}

function collectSocialCommentsFromJson(
  platformKey: SocialPlatformKey,
  payload: unknown,
  collector: ReturnType<typeof createItemCollector>,
  limit: number,
  fallbackUrl: string,
  targetHandle?: string
) {
  const source = PLATFORM_NAMES[platformKey];
  const stack: unknown[] = [payload];
  let visited = 0;

  while (stack.length > 0 && collector.size < limit && visited < 4000) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;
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
  const onResponse = async (res: Response) => {
    if (collector.size >= limit || signal?.aborted) return;
    const url = res.url().toLowerCase();
    const ct = (res.headers()['content-type'] || '').toLowerCase();
    if (!ct.includes('json')) return;
    try {
      const json = await res.json();
      if (platformKey === 'twitter' && (url.includes('tweetdetail') || url.includes('graphql'))) {
        collectTweetsFromJson(json, collector, limit);
      } else if (platformKey === 'tiktok') {
        if (url.includes('/api/comment/')) {
          collectSocialCommentsFromJson('tiktok', json, collector, limit, targetUrl, targetHandle);
        } else if (url.includes('/api/post/') || url.includes('/api/item/')) {
          collectTikTokItemsFromJson(json, collector, limit, targetUrl);
        }
      } else if (platformKey === 'instagram') {
        if (url.includes('/comments') || url.includes('graphql')) {
          collectSocialCommentsFromJson('instagram', json, collector, limit, targetUrl, targetHandle);
        }
        collectInstagramMediaFromJson(json, collector, limit);
      } else if (platformKey === 'threads' && (url.includes('graphql') || url.includes('/api/v1/'))) {
        collectThreadsFromJson(json, collector, limit);
      }
    } catch {
      // Ignore parse failures
    }
  };

  page.on('response', onResponse);
  try {
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await waitWithAbort(3200, signal);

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

    for (let step = 0; step < 2 && collector.size < limit && !signal?.aborted; step++) {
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
            if (!ct.includes('json')) return;
            const url = res.url().toLowerCase();
            try {
              const json = await res.json();
              if (platformKey === 'tiktok' && url.includes('/api/post/')) {
                collectTikTokItemsFromJson(json, collector, limit, handle);
              } else if (platformKey === 'instagram' && (url.includes('/api/v1/') || url.includes('graphql'))) {
                collectInstagramMediaFromJson(json, collector, limit);
              } else if (platformKey === 'threads' && (url.includes('graphql') || url.includes('/api/v1/'))) {
                collectThreadsFromJson(json, collector, limit);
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
