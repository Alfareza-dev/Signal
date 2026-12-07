import {
  extractCleanTerm,
  fetchWithSessionCookie,
  RawScrapedItem,
  ScrapeAdapterContext,
  SourceAdapter,
} from './types';

export class ThreadsAdapter implements SourceAdapter {
  readonly key = 'threads' as const;
  readonly platform = 'Threads' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const clean = extractCleanTerm(ctx.query);
    const cookie = ctx.sessionCookies?.threads?.trim();
    if (cookie) {
      try {
        const res = await fetchWithSessionCookie(
          `https://www.threads.net/search?q=${encodeURIComponent(clean)}`,
          cookie,
          ctx.userAgent,
          ctx.proxyEndpoint
        );
        if (res.ok) {
          const html = await res.text();
          const captionMatch = html.match(/"text":"([^"]{20,280})"/);
          if (captionMatch && !html.includes('loginPage')) {
            return [
              {
                quote: captionMatch[1],
                author: '@threads_member',
                source: this.platform,
                referenceUrl: `https://www.threads.net/search?q=${encodeURIComponent(clean)}`,
                likes: 0,
                shares: 0,
                comments: 0,
                interactions: 0,
              },
            ];
          }
        }
      } catch (err) {
        console.warn(
          `[scraper:threads] Direct cookie request gagal:`,
          err instanceof Error ? err.message : ''
        );
      }
    } else {
      console.log(
        '[scraper:threads] Lewati Threads karena Session Cookie belum terhubung.'
      );
    }

    return [];
  }
}
