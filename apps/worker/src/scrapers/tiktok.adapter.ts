import {
  extractTargetSocialHandles,
  filterPostUrlsForPlatform,
  runPlaywrightSocialFallback,
  runPlaywrightTargetedSocial,
} from './playwright-fallback';
import {
  AdapterScrapeResult,
  extractSubQueries,
  fetchWithSessionCookie,
  inspectSocialResponse,
  isAbortOrTimeoutError,
  RawScrapedItem,
  ScrapeAdapterContext,
  SourceAdapter,
} from './types';

async function isTikTokSessionStillValid(
  cookie: string,
  userAgent: string
): Promise<boolean | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch('https://www.tiktok.com/setting', {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        Cookie: cookie,
        'User-Agent': userAgent,
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    const loc = (res.headers.get('location') || '').toLowerCase();
    if (
      res.status === 401 ||
      res.status === 403 ||
      ((res.status === 301 ||
        res.status === 302 ||
        res.status === 307 ||
        res.status === 308) &&
        (loc.includes('/login') || loc.includes('/challenge')))
    ) {
      return false;
    }
    if (res.status >= 200 && res.status < 400) {
      return true;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export class TikTokAdapter implements SourceAdapter {
  readonly key = 'tiktok' as const;
  readonly platform = 'TikTok' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const res = await this.scrapeWithReport(ctx);
    return res.items;
  }

  async scrapeWithReport(
    ctx: ScrapeAdapterContext
  ): Promise<AdapterScrapeResult> {
    const cookie = ctx.sessionCookies?.tiktok?.trim();
    if (!cookie) {
      console.log(
        '[scraper:tiktok] Lewati TikTok karena Session Cookie belum terhubung.'
      );
      return {
        items: [],
        status: 'skipped_unauthenticated',
        message: 'Akun belum terhubung di Sumber Data.',
      };
    }

    const scopeType = ctx.scopeType || 'global';
    const matchingPostUrls = filterPostUrlsForPlatform(ctx.postUrls, 'tiktok');
    if (scopeType === 'post_urls') {
      if (matchingPostUrls.length === 0) {
        return {
          items: [],
          status: 'success',
          message: 'Tidak ada tautan video TikTok pada cakupan ini.',
        };
      }
      return runPlaywrightTargetedSocial('tiktok', cookie, ctx);
    }

    const targetHandles =
      scopeType === 'global'
        ? []
        : extractTargetSocialHandles(ctx, this.platform);
    if (scopeType === 'account_content') {
      if (targetHandles.length === 0 && matchingPostUrls.length === 0) {
        return {
          items: [],
          status: 'success',
          message: 'Tidak ada akun target TikTok pada cakupan ini.',
        };
      }
      return runPlaywrightTargetedSocial('tiktok', cookie, ctx);
    }

    const kwFilter =
      scopeType === 'global' ? ctx.query : (ctx.keywordFilter ?? '').trim();
    if (scopeType === 'account_mentions' && targetHandles.length === 0) {
      return {
        items: [],
        status: 'success',
        message: 'Tidak ada akun target TikTok pada cakupan ini.',
      };
    }

    const terms = extractSubQueries(kwFilter, 3);
    const searchTerms =
      scopeType === 'account_mentions'
        ? targetHandles.map((h) => (kwFilter ? `@${h} ${kwFilter}` : `@${h}`))
        : terms.length > 0
          ? terms
          : [kwFilter || ctx.query];
    const limit = Math.max(1, ctx.limit);
    const collected: RawScrapedItem[] = [];
    const seenUrls = new Set<string>();
    let needsPlaywrightFallback = false;

    for (const term of searchTerms) {
      if (ctx.signal?.aborted || collected.length >= limit) break;
      try {
        const searchUrl = `https://www.tiktok.com/api/search/general/full/?keyword=${encodeURIComponent(
          term
        )}&offset=0`;
        const res = await fetchWithSessionCookie(
          searchUrl,
          cookie,
          ctx.userAgent,
          ctx.proxyEndpoint,
          Math.min(10000, ctx.timeoutMs ?? 10000),
          undefined,
          ctx.signal,
          ctx.capturedSetCookies
        );
        const rawText = await res.text().catch(() => '');
        const sessionIssue = inspectSocialResponse(res, this.platform, rawText);
        if (sessionIssue) {
          return { items: [], ...sessionIssue };
        }
        if (!res.ok) {
          needsPlaywrightFallback = true;
          break;
        }

        let json: {
          status_code?: number;
          data?: {
            item?: {
              desc?: string;
              createTime?: number;
              author?: { uniqueId?: string };
              stats?: {
                diggCount?: number;
                shareCount?: number;
                commentCount?: number;
              };
              id?: string;
            };
          }[];
        } | null = null;
        try {
          json = JSON.parse(rawText);
        } catch {
          const sessionStillValid = await isTikTokSessionStillValid(
            cookie,
            ctx.userAgent
          );
          if (sessionStillValid === false) {
            return {
              items: [],
              status: 'session_expired',
              message:
                'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
            };
          }
          needsPlaywrightFallback = true;
          break;
        }

        for (const entry of json?.data || []) {
          if (ctx.signal?.aborted || collected.length >= limit) break;
          const item = entry.item;
          if (!item?.desc) continue;
          const handle = item.author?.uniqueId || 'tiktok_user';
          const refUrl = item.id
            ? `https://www.tiktok.com/@${handle}/video/${item.id}`
            : `https://www.tiktok.com/search?q=${encodeURIComponent(term)}`;
          if (seenUrls.has(refUrl)) continue;
          seenUrls.add(refUrl);

          const likes = item.stats?.diggCount ?? 0;
          const shares = item.stats?.shareCount ?? 0;
          const comments = item.stats?.commentCount ?? 0;
          const scrapedItem: RawScrapedItem = {
            quote: item.desc,
            author: `@${handle}`,
            source: this.platform,
            referenceUrl: refUrl,
            likes,
            shares,
            comments,
            interactions: likes + shares + comments,
            hasMedia: true,
            isDirectTag: scopeType !== 'global',
            mentionedAccount:
              targetHandles[0] ? `@${targetHandles[0]}` : undefined,
            publishedAt: item.createTime,
          };
          collected.push(scrapedItem);
          ctx.partialItems?.push(scrapedItem);
        }
      } catch (err) {
        if (ctx.signal?.aborted || isAbortOrTimeoutError(err)) {
          throw err;
        }
        const msg = err instanceof Error ? err.message : 'kesalahan jaringan';
        console.warn(`[scraper:tiktok] Direct cookie request gagal:`, msg);
        needsPlaywrightFallback = true;
        break;
      }
    }

    if (
      !ctx.signal?.aborted &&
      (needsPlaywrightFallback || collected.length === 0)
    ) {
      const remaining = Math.max(1, limit - collected.length);
      const fb = await runPlaywrightSocialFallback(
        'tiktok',
        cookie,
        searchTerms,
        { ...ctx, limit: remaining }
      );
      if (fb.items.length === 0 && collected.length === 0) {
        return fb;
      }
      const seenFallback = new Set(seenUrls);
      for (const item of fb.items) {
        if (collected.length >= limit) break;
        const key = item.referenceUrl || `${item.author}:${item.quote.slice(0, 80)}`;
        if (seenFallback.has(key)) continue;
        seenFallback.add(key);
        collected.push({
          ...item,
          isDirectTag: item.isDirectTag ?? scopeType !== 'global',
          mentionedAccount:
            item.mentionedAccount ||
            (targetHandles[0] ? `@${targetHandles[0]}` : undefined),
        });
      }
    }

    return {
      items: collected.slice(0, limit),
      status: 'success',
      message:
        collected.length > 0
          ? `${collected.length} video/kiriman ditemukan`
          : 'Tidak ada hasil publik TikTok baru yang cocok',
    };
  }
}
