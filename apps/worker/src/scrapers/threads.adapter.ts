import {
  extractCleanTerm,
  fetchWithSessionCookie,
  RawScrapedItem,
  runApifyActor,
  ScrapeAdapterContext,
  SourceAdapter,
} from './types';

export class ThreadsAdapter implements SourceAdapter {
  readonly key = 'threads' as const;
  readonly platform = 'Threads' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const clean = extractCleanTerm(ctx.query);
    const limit = Math.max(1, ctx.limit);

    if (ctx.scraperProvider === 'apify' && ctx.apifyApiToken?.trim()) {
      try {
        const items = await runApifyActor(
          'apify~threads-scraper',
          ctx.apifyApiToken.trim(),
          {
            searchQueries: [clean],
            maxItems: limit,
          }
        );

        return items
          .map((row): RawScrapedItem | null => {
            const text = String(row.text || row.caption || '').trim();
            if (!text) return null;
            const handle = String(
              row.username || row.ownerUsername || 'threads_user'
            );
            const likes = Number(row.likeCount ?? row.likesCount ?? 0) || 0;
            const comments = Number(row.replyCount ?? row.commentsCount ?? 0) || 0;
            const shares = Number(row.repostCount ?? 0) || 0;
            return {
              quote: text,
              author: handle.startsWith('@') ? handle : `@${handle}`,
              source: this.platform,
              referenceUrl: String(
                row.url ||
                  `https://www.threads.net/search?q=${encodeURIComponent(clean)}`
              ),
              likes,
              shares,
              comments,
              interactions: likes + shares + comments,
            };
          })
          .filter((x): x is RawScrapedItem => x !== null)
          .slice(0, limit);
      } catch (err) {
        console.warn(
          `[scraper:threads] Apify actor gagal:`,
          err instanceof Error ? err.message : ''
        );
      }
    }

    const cookie = ctx.sessionCookies?.threads?.trim();
    if (ctx.scraperProvider === 'builtin' && cookie) {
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
    } else if (ctx.scraperProvider === 'builtin') {
      console.log(
        `[scraper:threads] Lewati Threads (Apify Token / Session Cookie belum diatur — 0 dummy).`
      );
    }

    return [];
  }
}
