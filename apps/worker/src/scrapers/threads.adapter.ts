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

export class ThreadsAdapter implements SourceAdapter {
  readonly key = 'threads' as const;
  readonly platform = 'Threads' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const res = await this.scrapeWithReport(ctx);
    return res.items;
  }

  async scrapeWithReport(
    ctx: ScrapeAdapterContext
  ): Promise<AdapterScrapeResult> {
    const cookie = ctx.sessionCookies?.threads?.trim();
    if (!cookie) {
      console.log(
        '[scraper:threads] Lewati Threads karena Session Cookie belum terhubung.'
      );
      return {
        items: [],
        status: 'skipped_unauthenticated',
        message: 'Akun belum terhubung di Sumber Data.',
      };
    }

    const scopeType = ctx.scopeType || 'global';
    const matchingPostUrls = filterPostUrlsForPlatform(ctx.postUrls, 'threads');
    if (scopeType === 'post_urls') {
      if (matchingPostUrls.length === 0) {
        return {
          items: [],
          status: 'success',
          message: 'Tidak ada tautan postingan Threads pada cakupan ini.',
        };
      }
      return runPlaywrightTargetedSocial('threads', cookie, ctx);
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
          message: 'Tidak ada akun target Threads pada cakupan ini.',
        };
      }
      return runPlaywrightTargetedSocial('threads', cookie, ctx);
    }

    const kwFilter =
      scopeType === 'global' ? ctx.query : (ctx.keywordFilter ?? '').trim();
    if (scopeType === 'account_mentions' && targetHandles.length === 0) {
      return {
        items: [],
        status: 'success',
        message: 'Tidak ada akun target Threads pada cakupan ini.',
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
    const seenQuotes = new Set<string>();
    let needsPlaywrightFallback = false;

    for (const term of searchTerms) {
      if (ctx.signal?.aborted || collected.length >= limit) break;
      try {
        const res = await fetchWithSessionCookie(
          `https://www.threads.net/search?q=${encodeURIComponent(term)}`,
          cookie,
          ctx.userAgent,
          ctx.proxyEndpoint,
          Math.min(10000, ctx.timeoutMs ?? 10000),
          undefined,
          ctx.signal,
          ctx.capturedSetCookies
        );
        const html = await res.text().catch(() => '');
        const sessionIssue = inspectSocialResponse(res, this.platform, html);
        if (sessionIssue) {
          return { items: [], ...sessionIssue };
        }
        if (!res.ok) {
          needsPlaywrightFallback = true;
          break;
        }

        const captionMatches = Array.from(
          html.matchAll(/"text":"([^"]{20,280})"/g)
        );
        for (const match of captionMatches) {
          if (ctx.signal?.aborted || collected.length >= limit) break;
          const text = match[1]?.trim();
          if (!text || seenQuotes.has(text)) continue;
          seenQuotes.add(text);
          const item: RawScrapedItem = {
            quote: text,
            author: '@threads_member',
            source: this.platform,
            referenceUrl: `https://www.threads.net/search?q=${encodeURIComponent(term)}`,
            likes: 0,
            shares: 0,
            comments: 0,
            interactions: 0,
            isDirectTag: scopeType !== 'global',
            mentionedAccount:
              targetHandles[0] ? `@${targetHandles[0]}` : undefined,
          };
          collected.push(item);
          ctx.partialItems?.push(item);
        }
      } catch (err) {
        if (ctx.signal?.aborted || isAbortOrTimeoutError(err)) {
          throw err;
        }
        const msg = err instanceof Error ? err.message : 'kesalahan jaringan';
        console.warn(`[scraper:threads] Direct cookie request gagal:`, msg);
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
        'threads',
        cookie,
        searchTerms,
        { ...ctx, limit: remaining }
      );
      if (fb.items.length === 0 && collected.length === 0) {
        return fb;
      }
      for (const item of fb.items) {
        if (collected.length >= limit) break;
        if (seenQuotes.has(item.quote)) continue;
        seenQuotes.add(item.quote);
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
          ? `${collected.length} kiriman Threads ditemukan`
          : 'Tidak ada kiriman Threads baru yang cocok',
    };
  }
}
