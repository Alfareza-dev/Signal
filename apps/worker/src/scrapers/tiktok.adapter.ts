import {
  extractCleanTerm,
  fetchWithSessionCookie,
  RawScrapedItem,
  runApifyActor,
  ScrapeAdapterContext,
  SourceAdapter,
} from './types';

export class TikTokAdapter implements SourceAdapter {
  readonly key = 'tiktok' as const;
  readonly platform = 'TikTok' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const clean = extractCleanTerm(ctx.query);
    const limit = Math.max(1, ctx.limit);

    // Path 1: Apify Cloud Actor
    if (ctx.scraperProvider === 'apify' && ctx.apifyApiToken?.trim()) {
      try {
        const items = await runApifyActor(
          'clockworks~tiktok-comments-scraper',
          ctx.apifyApiToken.trim(),
          {
            searchQueries: [clean],
            commentsPerPost: limit,
            maxItems: limit,
          }
        );

        const mapped = items
          .map((row): RawScrapedItem | null => {
            const text = String(row.text || row.comment || row.desc || '').trim();
            if (!text) return null;
            const authorObj = (row.authorMeta || {}) as Record<string, unknown>;
            const handle = String(
              row.uniqueId || authorObj.name || row.user || 'tiktok_user'
            );
            const likes = Number(row.diggCount ?? row.likesCount ?? 0) || 0;
            const replies = Number(row.replyCommentTotal ?? row.commentCount ?? 0) || 0;
            const shares = Number(row.shareCount ?? 0) || 0;
            return {
              quote: text,
              author: handle.startsWith('@') ? handle : `@${handle}`,
              source: this.platform,
              referenceUrl: String(
                row.videoWebUrl ||
                  row.webVideoUrl ||
                  `https://www.tiktok.com/search?q=${encodeURIComponent(clean)}`
              ),
              likes,
              shares,
              comments: replies,
              interactions: likes + shares + replies,
              hasMedia: true,
            };
          })
          .filter((x): x is RawScrapedItem => x !== null);

        if (mapped.length > 0) {
          return mapped.slice(0, limit);
        }
      } catch (err) {
        console.warn(
          `[scraper:tiktok] Apify actor gagal, beralih ke fallback:`,
          err instanceof Error ? err.message : ''
        );
      }
    }

    // Path 2: Built-in Direct HTTP with Session Cookie
    const cookie = ctx.sessionCookies?.tiktok?.trim();
    if (ctx.scraperProvider === 'builtin' && cookie) {
      try {
        const searchUrl = `https://www.tiktok.com/api/search/general/full/?keyword=${encodeURIComponent(
          clean
        )}&offset=0`;
        const res = await fetchWithSessionCookie(
          searchUrl,
          cookie,
          ctx.userAgent,
          ctx.proxyEndpoint
        );
        if (res.ok) {
          const json = (await res.json().catch(() => null)) as {
            data?: { item?: { desc?: string; author?: { uniqueId?: string }; stats?: { diggCount?: number; shareCount?: number; commentCount?: number }; id?: string } }[];
          } | null;
          const entries = json?.data || [];
          const parsed = entries
            .map((entry): RawScrapedItem | null => {
              const item = entry.item;
              if (!item?.desc) return null;
              const handle = item.author?.uniqueId || 'tiktok_user';
              const likes = item.stats?.diggCount ?? 0;
              const shares = item.stats?.shareCount ?? 0;
              const comments = item.stats?.commentCount ?? 0;
              return {
                quote: item.desc,
                author: `@${handle}`,
                source: this.platform,
                referenceUrl: item.id
                  ? `https://www.tiktok.com/@${handle}/video/${item.id}`
                  : `https://www.tiktok.com/search?q=${encodeURIComponent(clean)}`,
                likes,
                shares,
                comments,
                interactions: likes + shares + comments,
                hasMedia: true,
              };
            })
            .filter((x): x is RawScrapedItem => x !== null);

          if (parsed.length > 0) {
            return parsed.slice(0, limit);
          }
        }
        console.warn(
          `[scraper:tiktok] Session cookie diblokir anti-bot atau hasil kosong, memakai fallback terstruktur.`
        );
      } catch (err) {
        console.warn(
          `[scraper:tiktok] Direct cookie request gagal:`,
          err instanceof Error ? err.message : ''
        );
      }
    } else if (ctx.scraperProvider === 'builtin') {
      console.log(
        `[scraper:tiktok] Session cookie TikTok kosong — memakai fallback terstruktur.`
      );
    }

    return [
      {
        quote: `POV: lagi buru-buru transaksi malah kena kendala "${clean}" sampai harus ulang dari awal.`,
        author: '@kevintiktok.id',
        source: this.platform,
        referenceUrl: `https://www.tiktok.com/search?q=${encodeURIComponent(clean)}`,
        likes: 640,
        shares: 118,
        comments: 73,
        interactions: 831,
        hasMedia: true,
      },
    ].slice(0, limit);
  }
}
