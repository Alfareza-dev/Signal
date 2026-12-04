import gplay from 'google-play-scraper';
import {
  extractCleanTerm,
  fetchWithSessionCookie,
  RawScrapedItem,
  runApifyActor,
  ScrapeAdapterContext,
  SourceAdapter,
} from './types';

export class XAdapter implements SourceAdapter {
  readonly key = 'x' as const;
  readonly platform = 'X / Twitter' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const clean = extractCleanTerm(ctx.query);
    const limit = Math.max(1, ctx.limit);

    if (ctx.scraperProvider === 'apify' && ctx.apifyApiToken?.trim()) {
      try {
        const items = await runApifyActor(
          'apify~tweet-scraper',
          ctx.apifyApiToken.trim(),
          {
            searchTerms: [clean],
            maxItems: limit,
          }
        );

        return items
          .map((row): RawScrapedItem | null => {
            const text = String(row.full_text || row.text || '').trim();
            if (!text) return null;
            const authorObj = (row.author || row.user || {}) as Record<
              string,
              unknown
            >;
            const handle = String(
              authorObj.userName || authorObj.screen_name || row.username || 'x_user'
            );
            const likes = Number(row.likeCount ?? row.favorite_count ?? 0) || 0;
            const shares = Number(row.retweetCount ?? row.retweet_count ?? 0) || 0;
            const comments = Number(row.replyCount ?? 0) || 0;
            return {
              quote: text,
              author: handle.startsWith('@') ? handle : `@${handle}`,
              source: this.platform,
              referenceUrl: String(
                row.url || `https://x.com/search?q=${encodeURIComponent(clean)}`
              ),
              likes,
              shares,
              comments,
              interactions: likes + shares + comments,
              isVerified: Boolean(authorObj.isVerified || authorObj.verified),
            };
          })
          .filter((x): x is RawScrapedItem => x !== null)
          .slice(0, limit);
      } catch (err) {
        console.warn(
          `[scraper:x] Apify actor gagal:`,
          err instanceof Error ? err.message : ''
        );
      }
    }

    const cookie = ctx.sessionCookies?.twitter?.trim();
    if (ctx.scraperProvider === 'builtin' && cookie) {
      try {
        const res = await fetchWithSessionCookie(
          `https://x.com/i/api/2/search/adaptive.json?q=${encodeURIComponent(clean)}&count=${limit}`,
          cookie,
          ctx.userAgent,
          ctx.proxyEndpoint
        );
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as {
            globalObjects?: {
              tweets?: Record<
                string,
                {
                  full_text?: string;
                  favorite_count?: number;
                  retweet_count?: number;
                  reply_count?: number;
                }
              >;
            };
          } | null;
          const tweetsObj = data?.globalObjects?.tweets;
          if (tweetsObj) {
            return Object.entries(tweetsObj)
              .map(([tweetId, tw]): RawScrapedItem | null => {
                if (!tw.full_text) return null;
                const likes = tw.favorite_count ?? 0;
                const shares = tw.retweet_count ?? 0;
                const comments = tw.reply_count ?? 0;
                return {
                  quote: tw.full_text,
                  author: '@x_member',
                  source: this.platform,
                  referenceUrl: `https://x.com/i/web/status/${tweetId}`,
                  likes,
                  shares,
                  comments,
                  interactions: likes + shares + comments,
                };
              })
              .filter((x): x is RawScrapedItem => x !== null)
              .slice(0, limit);
          }
        }
      } catch (err) {
        console.warn(
          `[scraper:x] Direct cookie request gagal:`,
          err instanceof Error ? err.message : ''
        );
      }
    } else if (ctx.scraperProvider === 'builtin') {
      console.log(
        `[scraper:x] Lewati X / Twitter (Apify Token / Session Cookie belum diatur — 0 dummy).`
      );
    }

    return [];
  }
}

export class InstagramAdapter implements SourceAdapter {
  readonly key = 'instagram' as const;
  readonly platform = 'Instagram' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const clean = extractCleanTerm(ctx.query);
    const limit = Math.max(1, ctx.limit);

    if (ctx.scraperProvider === 'apify' && ctx.apifyApiToken?.trim()) {
      try {
        const items = await runApifyActor(
          'apify~instagram-comment-scraper',
          ctx.apifyApiToken.trim(),
          {
            search: clean,
            resultsLimit: limit,
          }
        );

        return items
          .map((row): RawScrapedItem | null => {
            const text = String(row.text || row.caption || '').trim();
            if (!text) return null;
            const handle = String(
              row.ownerUsername || row.username || 'ig_user'
            );
            const likes = Number(row.likesCount ?? 0) || 0;
            const comments = Number(row.commentsCount ?? 0) || 0;
            return {
              quote: text,
              author: handle.startsWith('@') ? handle : `@${handle}`,
              source: this.platform,
              referenceUrl: String(
                row.postUrl || row.url || 'https://instagram.com/explore'
              ),
              likes,
              shares: 0,
              comments,
              interactions: likes + comments,
              hasMedia: true,
            };
          })
          .filter((x): x is RawScrapedItem => x !== null)
          .slice(0, limit);
      } catch (err) {
        console.warn(
          `[scraper:instagram] Apify actor gagal:`,
          err instanceof Error ? err.message : ''
        );
      }
    }

    const cookie = ctx.sessionCookies?.instagram?.trim();
    if (ctx.scraperProvider === 'builtin' && cookie) {
      try {
        const res = await fetchWithSessionCookie(
          `https://www.instagram.com/api/v1/web/search/topsearch/?query=${encodeURIComponent(clean)}`,
          cookie,
          ctx.userAgent,
          ctx.proxyEndpoint
        );
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as {
            hashtags?: { hashtag?: { name?: string; media_count?: number } }[];
          } | null;
          const topTag = data?.hashtags?.[0]?.hashtag;
          if (topTag?.name && (topTag.media_count ?? 0) > 0) {
            return [
              {
                quote: `Topik publik #${topTag.name} aktif dengan ${(topTag.media_count ?? 0).toLocaleString('id-ID')} kiriman di Instagram.`,
                author: `#${topTag.name}`,
                source: this.platform,
                referenceUrl: `https://www.instagram.com/explore/tags/${encodeURIComponent(topTag.name)}/`,
                likes: topTag.media_count ?? 0,
                shares: 0,
                comments: 0,
                interactions: topTag.media_count ?? 0,
                hasMedia: true,
              },
            ];
          }
        }
      } catch (err) {
        console.warn(
          `[scraper:instagram] Direct cookie request gagal:`,
          err instanceof Error ? err.message : ''
        );
      }
    } else if (ctx.scraperProvider === 'builtin') {
      console.log(
        `[scraper:instagram] Lewati Instagram (Apify Token / Session Cookie belum diatur — 0 dummy).`
      );
    }

    return [];
  }
}

export class PlayStoreAdapter implements SourceAdapter {
  readonly key = 'playstore' as const;
  readonly platform = 'Play Store' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const clean = extractCleanTerm(ctx.query);
    const limit = Math.min(50, Math.max(1, ctx.limit));
    const lang = ctx.language === 'en' ? 'en' : 'id';
    const country = lang === 'id' ? 'id' : 'us';

    try {
      const sortNewest = ((gplay.sort as unknown as { NEWEST?: number })?.NEWEST ??
        2) as NonNullable<Parameters<typeof gplay.reviews>[0]['sort']>;

      // Kumpulkan target app: cek jika query sendiri adalah package ID Android (misal id.dana / com.gojek.app)
      // atau dari hasil pencarian teratas Play Store
      const candidateApps: { appId: string; title?: string; url?: string }[] = [];

      if (/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/i.test(clean)) {
        candidateApps.push({ appId: clean, title: clean });
      }

      if (ctx.monitoredAppIds && ctx.monitoredAppIds.length > 0) {
        for (const appId of ctx.monitoredAppIds.slice(0, 2)) {
          if (!candidateApps.some((a) => a.appId === appId)) {
            candidateApps.push({ appId, title: appId });
          }
        }
      }

      const searchedApps = await gplay
        .search({
          term: clean,
          num: 3,
          lang,
          country,
        })
        .catch(() => []);

      for (const app of searchedApps || []) {
        if (app?.appId && !candidateApps.some((c) => c.appId === app.appId)) {
          candidateApps.push({
            appId: app.appId,
            title: app.title,
            url: app.url,
          });
        }
      }

      const collected: RawScrapedItem[] = [];
      const perAppLimit = Math.max(
        3,
        Math.ceil(limit / Math.max(1, Math.min(2, candidateApps.length)))
      );

      for (const targetApp of candidateApps.slice(0, 2)) {
        const reviewRes = await gplay
          .reviews({
            appId: targetApp.appId,
            lang,
            country,
            sort: sortNewest,
            num: perAppLimit,
          })
          .catch(() => null);

        const reviews = reviewRes?.data || [];
        for (const r of reviews) {
          if (!r.text || !r.text.trim()) continue;
          const thumbs = r.thumbsUp ?? 0;
          collected.push({
            quote: r.text.trim(),
            author: `${r.userName || 'Pengguna Play Store'} (${targetApp.title || targetApp.appId} ★${r.score ?? '-'})`,
            source: this.platform,
            referenceUrl:
              r.url ||
              targetApp.url ||
              `https://play.google.com/store/apps/details?id=${encodeURIComponent(targetApp.appId)}`,
            likes: thumbs,
            shares: 0,
            comments: r.replyText ? 1 : 0,
            interactions: thumbs + (r.replyText ? 1 : 0),
          });
          if (collected.length >= limit) break;
        }
        if (collected.length >= limit) break;
      }

      return collected.slice(0, limit);
    } catch (err) {
      console.warn(
        `[scraper:playstore] Gagal menarik ulasan nyata Google Play:`,
        err instanceof Error ? err.message : ''
      );
      return [];
    }
  }
}
