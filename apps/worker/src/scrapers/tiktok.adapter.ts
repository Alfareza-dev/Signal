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

        return items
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
          .filter((x): x is RawScrapedItem => x !== null)
          .slice(0, limit);
      } catch (err) {
        console.warn(
          `[scraper:tiktok] Apify actor gagal:`,
          err instanceof Error ? err.message : ''
        );
      }
    }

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
            data?: {
              item?: {
                desc?: string;
                author?: { uniqueId?: string };
                stats?: {
                  diggCount?: number;
                  shareCount?: number;
                  commentCount?: number;
                };
                id?: string;
              };
            }[];
          } | null;
          const entries = json?.data || [];
          return entries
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
            .filter((x): x is RawScrapedItem => x !== null)
            .slice(0, limit);
        }
      } catch (err) {
        console.warn(
          `[scraper:tiktok] Direct cookie request gagal:`,
          err instanceof Error ? err.message : ''
        );
      }
    } else if (ctx.scraperProvider === 'builtin') {
      console.log(
        `[scraper:tiktok] Lewati TikTok (Apify Token / Session Cookie belum diatur — 0 dummy).`
      );
    }

    return [];
  }
}
