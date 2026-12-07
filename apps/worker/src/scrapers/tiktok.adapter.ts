import {
  extractCleanTerm,
  fetchWithSessionCookie,
  RawScrapedItem,
  ScrapeAdapterContext,
  SourceAdapter,
} from './types';

export class TikTokAdapter implements SourceAdapter {
  readonly key = 'tiktok' as const;
  readonly platform = 'TikTok' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const clean = extractCleanTerm(ctx.query);
    const limit = Math.max(1, ctx.limit);
    const cookie = ctx.sessionCookies?.tiktok?.trim();
    if (cookie) {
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
    } else {
      console.log(
        '[scraper:tiktok] Lewati TikTok karena Session Cookie belum terhubung.'
      );
    }

    return [];
  }
}
