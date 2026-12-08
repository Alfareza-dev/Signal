import {
  AdapterScrapeResult,
  extractSubQueries,
  fetchWithSessionCookie,
  inspectSocialResponse,
  RawScrapedItem,
  ScrapeAdapterContext,
  SourceAdapter,
} from './types';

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
        message: 'Dilewati — akun belum terhubung di Koneksi Kanal.',
      };
    }

    const terms = extractSubQueries(ctx.query, 3);
    const searchTerms = terms.length > 0 ? terms : [ctx.query];
    const limit = Math.max(1, ctx.limit);
    const collected: RawScrapedItem[] = [];
    const seenUrls = new Set<string>();

    for (const term of searchTerms) {
      if (collected.length >= limit) break;
      try {
        const searchUrl = `https://www.tiktok.com/api/search/general/full/?keyword=${encodeURIComponent(
          term
        )}&offset=0`;
        const res = await fetchWithSessionCookie(
          searchUrl,
          cookie,
          ctx.userAgent,
          ctx.proxyEndpoint
        );
        const rawText = await res.text().catch(() => '');
        const sessionIssue = inspectSocialResponse(res, this.platform, rawText);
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
                : `Gagal mengambil data TikTok (HTTP ${res.status})`,
          };
        }

        let json: {
          status_code?: number;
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
        } | null = null;
        try {
          json = JSON.parse(rawText);
        } catch {
          return {
            items: [],
            status: 'session_expired',
            message:
              'Sesi login berakhir — silakan hubungkan ulang akun di Koneksi Kanal.',
          };
        }

        for (const entry of json?.data || []) {
          if (collected.length >= limit) break;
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
          collected.push({
            quote: item.desc,
            author: `@${handle}`,
            source: this.platform,
            referenceUrl: refUrl,
            likes,
            shares,
            comments,
            interactions: likes + shares + comments,
            hasMedia: true,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'kesalahan jaringan';
        console.warn(`[scraper:tiktok] Direct cookie request gagal:`, msg);
        if (collected.length === 0) {
          return {
            items: [],
            status: 'error',
            message: `Gagal menghubungi TikTok (${msg})`,
          };
        }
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
