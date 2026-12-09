import gplay from 'google-play-scraper';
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
  raceWithSignal,
  RawScrapedItem,
  ScrapeAdapterContext,
  SourceAdapter,
} from './types';

function mergeFallbackItems(
  primary: RawScrapedItem[],
  fallback: RawScrapedItem[],
  limit: number
): RawScrapedItem[] {
  const merged: RawScrapedItem[] = [];
  const seen = new Set<string>();
  for (const item of [...primary, ...fallback]) {
    if (merged.length >= limit) break;
    const key = item.referenceUrl || `${item.author}:${item.quote.slice(0, 80)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

export class XAdapter implements SourceAdapter {
  readonly key = 'x' as const;
  readonly platform = 'X / Twitter' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const res = await this.scrapeWithReport(ctx);
    return res.items;
  }

  async scrapeWithReport(
    ctx: ScrapeAdapterContext
  ): Promise<AdapterScrapeResult> {
    const cookie = ctx.sessionCookies?.twitter?.trim();
    if (!cookie) {
      console.log(
        '[scraper:x] Lewati X / Twitter karena Session Cookie belum terhubung.'
      );
      return {
        items: [],
        status: 'skipped_unauthenticated',
        message: 'Akun belum terhubung di Sumber Data.',
      };
    }

    const scopeType = ctx.scopeType || 'global';
    const matchingPostUrls = filterPostUrlsForPlatform(ctx.postUrls, 'twitter');
    if (scopeType === 'post_urls') {
      if (matchingPostUrls.length === 0) {
        return {
          items: [],
          status: 'success',
          message: 'Tidak ada tautan postingan X pada cakupan ini.',
        };
      }
      return runPlaywrightTargetedSocial('twitter', cookie, ctx);
    }

    const kwFilter =
      scopeType === 'global' ? ctx.query : (ctx.keywordFilter ?? '').trim();
    const targetHandles =
      scopeType === 'global'
        ? []
        : extractTargetSocialHandles(ctx, this.platform);

    if (scopeType !== 'global' && targetHandles.length === 0 && matchingPostUrls.length === 0) {
      return {
        items: [],
        status: 'success',
        message: 'Tidak ada akun target X / Twitter pada cakupan ini.',
      };
    }

    let searchTerms: string[];
    if (scopeType === 'account_content') {
      searchTerms = targetHandles.map((h) =>
        kwFilter ? `(from:${h} OR to:${h}) ${kwFilter}` : `from:${h} OR to:${h}`
      );
    } else if (scopeType === 'account_mentions') {
      searchTerms = targetHandles.map((h) => (kwFilter ? `@${h} ${kwFilter}` : `@${h}`));
    } else {
      const terms = extractSubQueries(ctx.query, 3);
      searchTerms = terms.length > 0 ? terms : [ctx.query];
    }

    const limit = Math.max(1, ctx.limit);
    const collected: RawScrapedItem[] = [];
    const seenUrls = new Set<string>();
    let needsPlaywrightFallback = false;

    if (scopeType === 'account_content' && matchingPostUrls.length > 0 && !ctx.signal?.aborted) {
      const urlRes = await runPlaywrightTargetedSocial('twitter', cookie, {
        ...ctx,
        scopeType: 'post_urls',
      });
      for (const item of urlRes.items) {
        if (collected.length >= limit) break;
        if (seenUrls.has(item.referenceUrl)) continue;
        seenUrls.add(item.referenceUrl);
        collected.push(item);
      }
    }

    for (const term of searchTerms) {
      if (ctx.signal?.aborted || collected.length >= limit) break;
      try {
        const res = await fetchWithSessionCookie(
          `https://x.com/i/api/2/search/adaptive.json?q=${encodeURIComponent(term)}&count=${limit}`,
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

        let data: {
          globalObjects?: {
            tweets?: Record<
              string,
              {
                full_text?: string;
                favorite_count?: number;
                retweet_count?: number;
                reply_count?: number;
                created_at?: string;
              }
            >;
          };
        } | null = null;
        try {
          data = JSON.parse(rawText);
        } catch {
          needsPlaywrightFallback = true;
          break;
        }

        const tweetsObj = data?.globalObjects?.tweets;
        if (tweetsObj) {
          for (const [tweetId, tw] of Object.entries(tweetsObj)) {
            if (collected.length >= limit) break;
            if (!tw.full_text) continue;
            const refUrl = `https://x.com/i/web/status/${tweetId}`;
            if (seenUrls.has(refUrl)) continue;
            seenUrls.add(refUrl);

            const likes = tw.favorite_count ?? 0;
            const shares = tw.retweet_count ?? 0;
            const comments = tw.reply_count ?? 0;
            const matchedHandle =
              targetHandles.find((h) =>
                tw.full_text!.toLowerCase().includes(`@${h.toLowerCase()}`)
              ) || targetHandles[0];
            const item: RawScrapedItem = {
              quote: tw.full_text,
              author: '@x_member',
              source: this.platform,
              referenceUrl: refUrl,
              likes,
              shares,
              comments,
              interactions: likes + shares + comments,
              isDirectTag: scopeType !== 'global',
              mentionedAccount: matchedHandle ? `@${matchedHandle}` : undefined,
              publishedAt: tw.created_at,
            };
            collected.push(item);
            ctx.partialItems?.push(item);
          }
        }
      } catch (err) {
        if (ctx.signal?.aborted || isAbortOrTimeoutError(err)) {
          throw err;
        }
        const msg = err instanceof Error ? err.message : 'kesalahan jaringan';
        console.warn(`[scraper:x] Direct cookie request gagal:`, msg);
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
        'twitter',
        cookie,
        searchTerms,
        { ...ctx, limit: remaining }
      );
      if (fb.items.length === 0 && collected.length === 0) {
        return fb;
      }
      const taggedFallback = fb.items.map((item) => ({
        ...item,
        isDirectTag: item.isDirectTag ?? scopeType !== 'global',
        mentionedAccount:
          item.mentionedAccount ||
          (targetHandles[0] ? `@${targetHandles[0]}` : undefined),
      }));
      const combined = mergeFallbackItems(collected, taggedFallback, limit);
      return {
        items: combined,
        status: 'success',
        message:
          combined.length > 0
            ? `${combined.length} postingan X ditemukan`
            : fb.message,
      };
    }

    return {
      items: collected.slice(0, limit),
      status: 'success',
      message:
        collected.length > 0
          ? `${collected.length} postingan X ditemukan`
          : 'Tidak ada postingan X baru yang cocok',
    };
  }
}

export class InstagramAdapter implements SourceAdapter {
  readonly key = 'instagram' as const;
  readonly platform = 'Instagram' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const res = await this.scrapeWithReport(ctx);
    return res.items;
  }

  async scrapeWithReport(
    ctx: ScrapeAdapterContext
  ): Promise<AdapterScrapeResult> {
    const cookie = ctx.sessionCookies?.instagram?.trim();
    if (!cookie) {
      console.log(
        '[scraper:instagram] Lewati Instagram karena Session Cookie belum terhubung.'
      );
      return {
        items: [],
        status: 'skipped_unauthenticated',
        message: 'Akun belum terhubung di Sumber Data.',
      };
    }

    const scopeType = ctx.scopeType || 'global';
    const matchingPostUrls = filterPostUrlsForPlatform(ctx.postUrls, 'instagram');
    if (scopeType === 'post_urls') {
      if (matchingPostUrls.length === 0) {
        return {
          items: [],
          status: 'success',
          message: 'Tidak ada tautan postingan Instagram pada cakupan ini.',
        };
      }
      return runPlaywrightTargetedSocial('instagram', cookie, ctx);
    }

    const kwFilter =
      scopeType === 'global' ? ctx.query : (ctx.keywordFilter ?? '').trim();
    const scopedHandles =
      scopeType === 'global'
        ? []
        : extractTargetSocialHandles(ctx, this.platform);

    if (scopeType !== 'global' && scopedHandles.length === 0 && matchingPostUrls.length === 0) {
      return {
        items: [],
        status: 'success',
        message: 'Tidak ada akun target Instagram pada cakupan ini.',
      };
    }

    const subTerms = extractSubQueries(kwFilter, 3);
    const searchTerms =
      scopeType === 'account_mentions'
        ? scopedHandles.map((h) => (kwFilter ? `@${h} ${kwFilter}` : `@${h}`))
        : subTerms.length > 0
          ? subTerms
          : kwFilter
            ? [kwFilter]
            : [];
    const limit = Math.max(1, ctx.limit);

    const igHeaders = {
      'X-IG-App-ID': '936619743392459',
      Referer: 'https://www.instagram.com/',
    };
    const collected: RawScrapedItem[] = [];
    const seenUrls = new Set<string>();
    const targetHandles = (
      scopeType === 'account_content'
        ? scopedHandles
        : scopeType === 'global'
          ? ctx.monitoredInstagramHandles || []
          : []
    )
      .map((h) => h.trim().replace(/^@+/, ''))
      .filter(Boolean)
      .slice(0, 3);

    let detectedSessionIssue: {
      status: AdapterScrapeResult['status'];
      message: string;
    } | null = null;
    let lastError = '';

    // 1. Tarik kiriman terbaru dari akun Instagram yang didaftarkan di Akun Pantauan
    for (const handle of targetHandles) {
      if (ctx.signal?.aborted || collected.length >= limit) break;
      try {
        const profileRes = await fetchWithSessionCookie(
          `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(handle)}`,
          cookie,
          ctx.userAgent,
          ctx.proxyEndpoint,
          Math.min(10000, ctx.timeoutMs ?? 10000),
          igHeaders,
          ctx.signal,
          ctx.capturedSetCookies
        );
        const rawText = await profileRes.text().catch(() => '');
        const issue = inspectSocialResponse(profileRes, this.platform, rawText);
        if (issue) {
          detectedSessionIssue = issue;
          break;
        }
        if (!profileRes.ok) continue;

        let profileJson: {
          data?: {
            user?: {
              is_verified?: boolean;
              edge_owner_to_timeline_media?: {
                edges?: {
                  node?: {
                    id?: string;
                    shortcode?: string;
                    taken_at_timestamp?: number;
                    is_video?: boolean;
                    display_url?: string;
                    edge_liked_by?: { count?: number };
                    edge_media_to_comment?: { count?: number };
                    edge_media_to_caption?: {
                      edges?: { node?: { text?: string } }[];
                    };
                  };
                }[];
              };
            };
          };
        } | null = null;
        try {
          profileJson = JSON.parse(rawText);
        } catch {
          detectedSessionIssue = {
            status: 'session_expired',
            message:
              'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
          };
          break;
        }

        const user = profileJson?.data?.user;
        const edges = user?.edge_owner_to_timeline_media?.edges || [];
        const lowerTerms = searchTerms.map((t) => t.toLowerCase());
        const mappedPosts = edges
          .map((edge): (RawScrapedItem & { matchesQuery: boolean }) | null => {
            const node = edge.node;
            const caption =
              node?.edge_media_to_caption?.edges?.[0]?.node?.text?.trim();
            if (!caption) return null;
            const likes = node?.edge_liked_by?.count ?? 0;
            const comments = node?.edge_media_to_comment?.count ?? 0;
            const refUrl = node?.shortcode
              ? `https://www.instagram.com/p/${node.shortcode}/`
              : `https://www.instagram.com/${encodeURIComponent(handle)}/`;
            return {
              quote: caption,
              author: `@${handle}`,
              source: this.platform,
              referenceUrl: refUrl,
              likes,
              shares: 0,
              comments,
              interactions: likes + comments,
              isVerified: Boolean(user?.is_verified),
              hasMedia: Boolean(node?.is_video || node?.display_url),
              isDirectTag: true,
              mentionedAccount: `@${handle}`,
              publishedAt: node?.taken_at_timestamp,
              matchesQuery:
                lowerTerms.length === 0 ||
                lowerTerms.some((t) => caption.toLowerCase().includes(t)),
            };
          })
          .filter(
            (item): item is RawScrapedItem & { matchesQuery: boolean } =>
              item !== null
          )
          .sort((a, b) => Number(b.matchesQuery) - Number(a.matchesQuery));

        for (const post of mappedPosts) {
          if (ctx.signal?.aborted || collected.length >= limit) break;
          if (seenUrls.has(post.referenceUrl)) continue;
          seenUrls.add(post.referenceUrl);
          const { matchesQuery: _, ...rawItem } = post;
          collected.push(rawItem);
          ctx.partialItems?.push(rawItem);
        }

        if (scopeType === 'account_content') {
          for (const edge of edges.slice(0, 2)) {
            if (ctx.signal?.aborted || collected.length >= limit) break;
            const mediaId = edge.node?.id;
            const shortcode = edge.node?.shortcode;
            if (!mediaId || !shortcode) continue;
            try {
              const commRes = await fetchWithSessionCookie(
                `https://www.instagram.com/api/v1/media/${encodeURIComponent(mediaId)}/comments/?can_support_threading=true&permalink_enabled=false`,
                cookie,
                ctx.userAgent,
                ctx.proxyEndpoint,
                Math.min(8000, ctx.timeoutMs ?? 8000),
                igHeaders,
                ctx.signal,
                ctx.capturedSetCookies
              );
              if (!commRes.ok) continue;
              const commJson = (await commRes.json().catch(() => null)) as {
                comments?: {
                  pk?: string | number;
                  text?: string;
                  created_at?: number;
                  comment_like_count?: number;
                  user?: { username?: string; is_verified?: boolean };
                }[];
              } | null;
              for (const c of commJson?.comments || []) {
                if (ctx.signal?.aborted || collected.length >= limit) break;
                const text = c.text?.trim();
                const username = c.user?.username?.trim();
                if (!text || !username) continue;
                const refUrl = `https://www.instagram.com/p/${shortcode}/#comment-${c.pk ?? collected.length}`;
                if (seenUrls.has(refUrl)) continue;
                seenUrls.add(refUrl);
                const likes = c.comment_like_count ?? 0;
                const item: RawScrapedItem = {
                  quote: text,
                  author: `@${username.replace(/^@/, '')}`,
                  source: this.platform,
                  referenceUrl: refUrl,
                  likes,
                  shares: 0,
                  comments: 0,
                  interactions: likes,
                  isVerified: Boolean(c.user?.is_verified),
                  isDirectTag: true,
                  mentionedAccount: `@${handle}`,
                  publishedAt: c.created_at,
                };
                collected.push(item);
                ctx.partialItems?.push(item);
              }
            } catch {
              // Ignore per-post comment fetch failure
            }
          }
        }
      } catch (err) {
        if (ctx.signal?.aborted || isAbortOrTimeoutError(err)) {
          throw err;
        }
        lastError = err instanceof Error ? err.message : 'kesalahan jaringan';
        console.warn(`[scraper:instagram] Gagal menarik profil @${handle}:`, lastError);
      }
    }

    if (detectedSessionIssue && collected.length === 0) {
      return { items: [], ...detectedSessionIssue };
    }

    // 2. Lengkapi dengan pencarian hashtag/kata kunci publik kecuali mode account_content
    if (scopeType !== 'account_content') {
      for (const term of searchTerms) {
      if (ctx.signal?.aborted || collected.length >= limit || detectedSessionIssue) break;
      try {
        const res = await fetchWithSessionCookie(
          `https://www.instagram.com/api/v1/web/search/topsearch/?query=${encodeURIComponent(term)}`,
          cookie,
          ctx.userAgent,
          ctx.proxyEndpoint,
          Math.min(10000, ctx.timeoutMs ?? 10000),
          igHeaders,
          ctx.signal,
          ctx.capturedSetCookies
        );
        const rawText = await res.text().catch(() => '');
        const issue = inspectSocialResponse(res, this.platform, rawText);
        if (issue) {
          detectedSessionIssue = issue;
          break;
        }
        if (res.ok) {
          let data: {
            hashtags?: { hashtag?: { name?: string; media_count?: number } }[];
          } | null = null;
          try {
            data = JSON.parse(rawText);
          } catch {
            detectedSessionIssue = {
              status: 'session_expired',
              message:
                'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
            };
            break;
          }
          const topTag = data?.hashtags?.[0]?.hashtag;
          if (topTag?.name && (topTag.media_count ?? 0) > 0) {
            const refUrl = `https://www.instagram.com/explore/tags/${encodeURIComponent(topTag.name)}/`;
            if (!seenUrls.has(refUrl)) {
              seenUrls.add(refUrl);
              const item: RawScrapedItem = {
                quote: `Topik publik #${topTag.name} aktif dengan ${(topTag.media_count ?? 0).toLocaleString('id-ID')} kiriman di Instagram.`,
                author: `#${topTag.name}`,
                source: this.platform,
                referenceUrl: refUrl,
                likes: topTag.media_count ?? 0,
                shares: 0,
                comments: 0,
                interactions: topTag.media_count ?? 0,
                hasMedia: true,
              };
              collected.push(item);
              ctx.partialItems?.push(item);
            }
          }
        }
      } catch (err) {
        if (ctx.signal?.aborted || isAbortOrTimeoutError(err)) {
          throw err;
        }
        lastError = err instanceof Error ? err.message : 'kesalahan jaringan';
        console.warn(`[scraper:instagram] Direct cookie request gagal:`, lastError);
      }
      }
    }

    if (detectedSessionIssue && collected.length === 0) {
      return { items: [], ...detectedSessionIssue };
    }

    if (!ctx.signal?.aborted && (collected.length === 0 || (scopeType === 'account_content' && matchingPostUrls.length > 0))) {
      const fb =
        scopeType === 'account_content'
          ? await runPlaywrightTargetedSocial('instagram', cookie, {
              ...ctx,
              limit: Math.max(1, limit - collected.length),
            })
          : await runPlaywrightSocialFallback(
              'instagram',
              cookie,
              searchTerms,
              { ...ctx, limit }
            );
      if (collected.length === 0 && (fb.items.length > 0 || fb.status !== 'success')) {
        return fb;
      }
      if (fb.items.length > 0) {
        const merged = mergeFallbackItems(collected, fb.items, limit);
        collected.splice(0, collected.length, ...merged);
      }
    }

    if (collected.length === 0 && lastError) {
      return {
        items: [],
        status: 'error',
        message: `Gagal menghubungi Instagram (${lastError})`,
      };
    }

    return {
      items: collected.slice(0, limit),
      status: 'success',
      message:
        collected.length > 0
          ? `${collected.length} kiriman/topik Instagram ditemukan`
          : 'Tidak ada hasil publik Instagram baru yang cocok',
    };
  }
}

export class PlayStoreAdapter implements SourceAdapter {
  readonly key = 'playstore' as const;
  readonly platform = 'Play Store' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const res = await this.scrapeWithReport(ctx);
    return res.items;
  }

  async scrapeWithReport(
    ctx: ScrapeAdapterContext
  ): Promise<AdapterScrapeResult> {
    const scopeType = ctx.scopeType || 'global';
    if (scopeType === 'account_mentions') {
      return {
        items: [],
        status: 'success',
        message: 'Mode mention akun media sosial dilewati untuk Play Store.',
      };
    }

    const kwFilter =
      scopeType === 'global' ? ctx.query : (ctx.keywordFilter ?? '').trim();
    const subQueries = extractSubQueries(kwFilter, 3);
    const terms =
      subQueries.length > 0 ? subQueries : kwFilter ? [kwFilter] : [];
    const limit = Math.min(500, Math.max(1, ctx.limit));
    const lang = ctx.language === 'en' ? 'en' : 'id';
    const country = lang === 'id' ? 'id' : 'us';

    try {
      const sortNewest = ((gplay.sort as unknown as { NEWEST?: number })?.NEWEST ??
        2) as NonNullable<Parameters<typeof gplay.reviews>[0]['sort']>;

      const candidateApps: { appId: string; title?: string; url?: string }[] = [];
      const pkgRegex = /^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$/;

      // Extract explicit Play Store URLs (?id=...) if provided
      for (const rawUrl of ctx.postUrls || []) {
        try {
          const parsed = new URL(rawUrl.trim());
          if (parsed.hostname.includes('play.google.com')) {
            const appId = parsed.searchParams.get('id')?.trim();
            if (appId && pkgRegex.test(appId) && !candidateApps.some((a) => a.appId === appId)) {
              candidateApps.push({ appId, title: appId, url: rawUrl.trim() });
            }
          }
        } catch {
          // Ignore malformed URL
        }
      }

      if (scopeType === 'account_content') {
        for (const acc of ctx.targetAccounts || []) {
          const id = acc.identifier.trim().replace(/^@+/, '');
          if (
            (acc.platform === 'Play Store' || pkgRegex.test(id)) &&
            pkgRegex.test(id) &&
            !candidateApps.some((a) => a.appId === id)
          ) {
            candidateApps.push({ appId: id, title: acc.displayName || id });
          }
        }
      }

      for (const term of terms) {
        if (pkgRegex.test(term)) {
          if (!candidateApps.some((a) => a.appId === term)) {
            candidateApps.push({ appId: term, title: term });
          }
        }
      }

      if (scopeType === 'global') {
        if (ctx.monitoredAppIds && ctx.monitoredAppIds.length > 0) {
          for (const appId of ctx.monitoredAppIds.slice(0, 2)) {
            if (!candidateApps.some((a) => a.appId === appId)) {
              candidateApps.push({ appId, title: appId });
            }
          }
        }

        // Search Play Store cleanly for each OR sub-query only in global mode
        for (const term of terms) {
          if (ctx.signal?.aborted) break;
          const searchedApps = await raceWithSignal(
            gplay
              .search({
                term,
                num: 2,
                lang,
                country,
              })
              .catch(() => []),
            ctx.signal
          );

          for (const app of searchedApps || []) {
            if (app?.appId && !candidateApps.some((c) => c.appId === app.appId)) {
              candidateApps.push({
                appId: app.appId,
                title: app.title,
                url: app.url,
              });
            }
          }
        }
      } else if (candidateApps.length === 0) {
        return {
          items: [],
          status: 'success',
          message: 'Tidak ada aplikasi Play Store target pada cakupan ini.',
        };
      }

      const maxApps = Math.min(4, candidateApps.length);
      const collected: RawScrapedItem[] = [];
      const seenQuotes = new Set<string>();
      const perAppLimit = Math.max(
        3,
        Math.ceil(limit / Math.max(1, maxApps))
      );
      const fetchNum =
        ctx.maxRating != null ? Math.min(180, perAppLimit * 3) : perAppLimit;

      for (const targetApp of candidateApps.slice(0, maxApps)) {
        if (ctx.signal?.aborted || collected.length >= limit) break;
        const reviewRes = await raceWithSignal(
          gplay
            .reviews({
              appId: targetApp.appId,
              lang,
              country,
              sort: sortNewest,
              num: fetchNum,
            })
            .catch(() => null),
          ctx.signal
        );

        const reviews = reviewRes?.data || [];
        for (const r of reviews) {
          if (ctx.signal?.aborted || collected.length >= limit) break;
          if (!r.text || !r.text.trim()) continue;
          if (
            ctx.maxRating != null &&
            typeof r.score === 'number' &&
            r.score > ctx.maxRating
          ) {
            continue;
          }
          const cleanQuote = r.text.trim();
          const dedupKey = cleanQuote.toLowerCase();
          if (seenQuotes.has(dedupKey)) continue;
          seenQuotes.add(dedupKey);

          const thumbs = r.thumbsUp ?? 0;
          const item: RawScrapedItem = {
            quote: cleanQuote,
            author: `${r.userName || 'Pengguna Play Store'} (${targetApp.title || targetApp.appId}, Rating ${r.score ?? '-'}/5)`,
            source: this.platform,
            referenceUrl:
              r.url ||
              `https://play.google.com/store/apps/details?id=${encodeURIComponent(targetApp.appId)}#review=${encodeURIComponent(r.id || `${r.userName || 'user'}-${collected.length + 1}`)}`,
            likes: thumbs,
            shares: 0,
            comments: r.replyText ? 1 : 0,
            interactions: thumbs + (r.replyText ? 1 : 0),
            rating: typeof r.score === 'number' ? r.score : undefined,
            publishedAt: r.date,
          };
          collected.push(item);
          ctx.partialItems?.push(item);
        }
      }

      return {
        items: collected.slice(0, limit),
        status: 'success',
        message:
          collected.length > 0
            ? `Penarikan data selesai: ${collected.length} ulasan Play Store ditemukan.`
            : 'Penarikan data selesai: tidak ada ulasan baru yang cocok di Play Store.',
      };
    } catch (err) {
      if (ctx.signal?.aborted || isAbortOrTimeoutError(err)) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : 'kesalahan jaringan';
      console.warn(
        `[scraper:playstore] Gagal menarik ulasan nyata Google Play:`,
        msg
      );
      return {
        items: [],
        status: 'error',
        message: `Gagal menarik ulasan Play Store (${msg})`,
      };
    }
  }
}
