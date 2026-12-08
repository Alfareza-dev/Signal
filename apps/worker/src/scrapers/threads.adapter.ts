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

    const terms = extractSubQueries(ctx.query, 3);
    const searchTerms = terms.length > 0 ? terms : [ctx.query];
    const limit = Math.max(1, ctx.limit);
    const collected: RawScrapedItem[] = [];
    const seenQuotes = new Set<string>();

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
          ctx.signal
        );
        const html = await res.text().catch(() => '');
        const sessionIssue = inspectSocialResponse(res, this.platform, html);
        if (sessionIssue) {
          return { items: [], ...sessionIssue };
        }
        if (!res.ok) {
          return {
            items: collected,
            status: collected.length > 0 ? 'success' : 'error',
            message:
              collected.length > 0
                ? `${collected.length} kiriman ditemukan`
                : `Gagal mengambil data Threads (HTTP ${res.status})`,
          };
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
        if (collected.length === 0) {
          return {
            items: [],
            status: 'error',
            message: `Gagal menghubungi Threads (${msg})`,
          };
        }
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
