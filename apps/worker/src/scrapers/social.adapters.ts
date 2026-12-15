import {
  detectCrossDomainNoise,
  extractCookieValue,
  extractCoreQueryTerms,
  extractProjectDomainAnchors,
  isWithinDateRange,
  matchesExpandedContext,
  passesDomainAnchorGate,
} from '@signal/shared';
import gplay from 'google-play-scraper';
import {
  extractTargetSocialHandles,
  filterPostUrlsForPlatform,
  runPlaywrightSocialFallback,
  runPlaywrightTargetedSocial,
} from './playwright-fallback';
import {
  AdapterScrapeResult,
  expandTermsWithBrand,
  extractSubQueries,
  fetchWithSessionCookie,
  inspectSocialResponse,
  isAbortOrTimeoutError,
  mergeFallbackItems,
  raceWithSignal,
  RawScrapedItem,
  ScrapeAdapterContext,
  SourceAdapter,
} from './types';

export { XAdapter } from './x.adapter';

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
    const baseGlobalTerms =
      subTerms.length > 0 ? subTerms : kwFilter ? [kwFilter] : [];
    const searchTerms =
      scopeType === 'account_mentions'
        ? scopedHandles.map((h) => (kwFilter ? `@${h} ${kwFilter}` : `@${h}`))
        : expandTermsWithBrand(baseGlobalTerms, ctx.brandAnchors, 4);
    const limit = Math.max(1, ctx.limit);

    const csrfToken = extractCookieValue(cookie, 'csrftoken');
    const igHeaders: Record<string, string> = {
      'X-IG-App-ID': '936619743392459',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: 'https://www.instagram.com/',
      ...(csrfToken ? { 'X-CSRFToken': csrfToken } : {}),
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

    if (
      !ctx.signal?.aborted &&
      (collected.length < limit ||
        (scopeType === 'account_content' && matchingPostUrls.length > 0))
    ) {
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

export interface PlayStoreCandidateApp {
  appId: string;
  title?: string;
  summary?: string;
  developer?: string;
  genre?: string;
  genreId?: string;
  categories?: Array<{ name?: string; id?: string }>;
  url?: string;
}

const UNRELATED_UTILITY_APP_RE =
  /\b(?:browser|opera\s*mini|uc\s*browser|minichat|ometv|ome\s+tv|video\s+chat\s+acak|dating|kencan|wallpaper|cleaner|launcher|vpn\s+gratis)\b/i;

const EDUCATION_APP_SIGNAL_RE =
  /\b(?:belajar|pelajar|siswa|mahasiswa|murid|sekolah|kuliah|edukasi|education|educational|pendidikan|learning|study|ujian|utbk|snbt|soal|quiz|kuis|bahasa|language|matematika|english|jepang|mandarin|duolingo|ruangguru|pahamify|zenius|brainly|quizlet|anki|forest|pomodoro|flashcard|habit|fokus|akademik)\b/i;

export function isRelevantPlayStoreApp(
  app: PlayStoreCandidateApp,
  context: {
    projectTitle?: string | null;
    projectDescription?: string | null;
    brandAnchors?: string[];
    explicitAppIds?: Set<string>;
  }
): boolean {
  if (!app?.appId) return false;
  if (context.explicitAppIds?.has(app.appId)) return true;

  const combinedAppMeta = [
    app.title || '',
    app.summary || '',
    app.developer || '',
    app.genre || '',
    app.genreId || '',
    app.appId,
  ]
    .join(' ')
    .trim();

  if (
    detectCrossDomainNoise(combinedAppMeta, {
      projectTitle: context.projectTitle,
      projectDescription: context.projectDescription,
      author: app.developer || app.title,
    })
  ) {
    return false;
  }

  const projectMeta = `${context.projectTitle || ''} ${context.projectDescription || ''}`.trim();
  if (
    UNRELATED_UTILITY_APP_RE.test(combinedAppMeta) &&
    !/\b(?:browser|opera|chrome|chat|ometv|minichat|dating|vpn)\b/i.test(projectMeta)
  ) {
    return false;
  }

  const brandAnchors = (context.brandAnchors || [])
    .map((b) => b.trim().toLowerCase())
    .filter((b) => b.length >= 2);

  if (brandAnchors.length > 0) {
    const titleAndId = `${app.title || ''} ${app.appId} ${app.developer || ''}`.toLowerCase();
    if (brandAnchors.some((b) => titleAndId.includes(b))) {
      return true;
    }
  }

  const domainInfo = extractProjectDomainAnchors({
    projectTitle: context.projectTitle,
    projectDescription: context.projectDescription,
    targetBrands: context.brandAnchors,
  });

  if (domainInfo.detectedDomains.includes('education')) {
    const genreText = [
      app.genre || '',
      app.genreId || '',
      ...(app.categories || []).map((c) => `${c.name || ''} ${c.id || ''}`),
    ]
      .join(' ')
      .toLowerCase();
    if (/\b(?:education|pendidikan|educational)\b/.test(genreText)) {
      return true;
    }
    return EDUCATION_APP_SIGNAL_RE.test(combinedAppMeta);
  }

  if (brandAnchors.length > 0) {
    return false;
  }

  if (domainInfo.primaryAnchors.length > 0) {
    return passesDomainAnchorGate(combinedAppMeta, {
      projectTitle: context.projectTitle,
      projectDescription: context.projectDescription,
      targetBrands: context.brandAnchors,
    });
  }

  return true;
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
      const sortEnum = gplay.sort as unknown as {
        NEWEST?: number;
        HELPFULNESS?: number;
        RATING?: number;
      };
      const sentimentEnum = (
        gplay as unknown as {
          sentiment?: { CRITICAL?: number; POSITIVE?: number };
        }
      ).sentiment;
      const sortNewest = (sortEnum?.NEWEST ?? 2) as NonNullable<
        Parameters<typeof gplay.reviews>[0]['sort']
      >;
      const sortHelpfulness = (sortEnum?.HELPFULNESS ?? 3) as NonNullable<
        Parameters<typeof gplay.reviews>[0]['sort']
      >;

      const candidateApps: PlayStoreCandidateApp[] = [];
      const explicitAppIds = new Set<string>();
      const pkgRegex = /^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$/;
      const filterAndPushCandidate = (app: PlayStoreCandidateApp) => {
        if (!app?.appId || candidateApps.some((c) => c.appId === app.appId)) {
          return;
        }
        if (
          !isRelevantPlayStoreApp(app, {
            projectTitle: ctx.projectTitle,
            projectDescription: ctx.projectDescription,
            brandAnchors: ctx.brandAnchors,
            explicitAppIds,
          })
        ) {
          return;
        }
        candidateApps.push({
          appId: app.appId,
          title: app.title,
          summary: app.summary,
          developer: app.developer,
          genre: app.genre,
          genreId: app.genreId,
          categories: app.categories,
          url: app.url,
        });
      };

      // Extract explicit Play Store URLs (?id=...) if provided
      for (const rawUrl of ctx.postUrls || []) {
        try {
          const parsed = new URL(rawUrl.trim());
          if (parsed.hostname.includes('play.google.com')) {
            const appId = parsed.searchParams.get('id')?.trim();
            if (appId && pkgRegex.test(appId)) {
              explicitAppIds.add(appId);
              filterAndPushCandidate({ appId, title: appId, url: rawUrl.trim() });
            }
          }
        } catch {
          // Ignore malformed URL
        }
      }

      if (scopeType === 'account_content') {
        for (const acc of ctx.targetAccounts || []) {
          const id = acc.identifier.trim().replace(/^@+/, '');
          if ((acc.platform === 'Play Store' || pkgRegex.test(id)) && pkgRegex.test(id)) {
            explicitAppIds.add(id);
            filterAndPushCandidate({ appId: id, title: acc.displayName || id });
          }
        }
      }

      for (const term of terms) {
        if (pkgRegex.test(term)) {
          explicitAppIds.add(term);
          filterAndPushCandidate({ appId: term, title: term });
        }
      }

      let sawRateLimit = false;
      const isThrottleError = (err: unknown): boolean => {
        const msg = err instanceof Error ? err.message : String(err || '');
        return /\b(429|503|too many requests|throttl|quota)\b/i.test(msg);
      };

      if (scopeType === 'global') {
        if (ctx.monitoredAppIds && ctx.monitoredAppIds.length > 0) {
          for (const appId of ctx.monitoredAppIds.slice(0, 2)) {
            explicitAppIds.add(appId);
            filterAndPushCandidate({ appId, title: appId });
          }
        }

        // Prioritize project brand anchors (e.g. "Gojek") so generic queries like "gagal login"
        // or "aplikasi lemot" fetch the target brand's app instead of unrelated apps (e.g. SimpleLogin).
        const brandSearchTerms = (ctx.brandAnchors || [])
          .map((b) => b.trim())
          .filter((b) => b.length >= 2)
          .slice(0, 2);

        for (const brandTerm of brandSearchTerms) {
          if (ctx.signal?.aborted || candidateApps.length >= 2) break;
          const searchedApps = await raceWithSignal(
            gplay
              .search({
                term: brandTerm,
                num: 6,
                lang,
                country,
                throttle: 4,
              })
              .catch((err) => {
                if (isThrottleError(err)) sawRateLimit = true;
                return [];
              }),
            ctx.signal
          );
          for (const app of (searchedApps || []) as PlayStoreCandidateApp[]) {
            filterAndPushCandidate(app);
          }
        }

        const domainAnchors = extractProjectDomainAnchors({
          projectTitle: ctx.projectTitle,
          projectDescription: ctx.projectDescription,
          targetBrands: ctx.brandAnchors,
        });

        // Only fall back to searching Play Store by keyword terms if no brand app was found,
        // validating every candidate app against domain relevance so Opera Mini / Minichat never slip in.
        if (candidateApps.length === 0) {
          for (const term of terms) {
            if (ctx.signal?.aborted || candidateApps.length >= 3) break;
            const searchQuery =
              domainAnchors.detectedDomains.includes('education') &&
              !/\b(?:belajar|study|edukasi|duolingo|ujian|quiz|soal|pelajar|sekolah|kuliah)\b/i.test(
                term
              )
                ? `aplikasi belajar ${term}`
                : term;
            const searchedApps = await raceWithSignal(
              gplay
                .search({
                  term: searchQuery,
                  num: 6,
                  lang,
                  country,
                  throttle: 4,
                })
                .catch((err) => {
                  if (isThrottleError(err)) sawRateLimit = true;
                  return [];
                }),
              ctx.signal
            );

            for (const app of (searchedApps || []) as PlayStoreCandidateApp[]) {
              filterAndPushCandidate(app);
            }
          }
        }

        // Domain fallback search when keyword terms returned only unrelated utility/chat apps
        if (candidateApps.length === 0 && domainAnchors.primaryAnchors.length > 0) {
          const domainFallbackQueries = domainAnchors.detectedDomains.includes(
            'education'
          )
            ? ['aplikasi belajar pelajar', 'gamifikasi belajar']
            : [domainAnchors.primaryAnchors.slice(0, 2).join(' ')];

          for (const domTerm of domainFallbackQueries) {
            if (ctx.signal?.aborted || candidateApps.length >= 3 || !domTerm.trim()) {
              break;
            }
            const searchedApps = await raceWithSignal(
              gplay
                .search({
                  term: domTerm,
                  num: 6,
                  lang,
                  country,
                  throttle: 4,
                })
                .catch((err) => {
                  if (isThrottleError(err)) sawRateLimit = true;
                  return [];
                }),
              ctx.signal
            );
            for (const app of (searchedApps || []) as PlayStoreCandidateApp[]) {
              filterAndPushCandidate(app);
            }
          }
        }
      }

      if (candidateApps.length === 0) {
        return {
          items: [],
          status: 'success',
          message:
            scopeType === 'global'
              ? 'Tidak ada aplikasi Play Store yang relevan dengan konteks riset ini.'
              : 'Tidak ada aplikasi Play Store target pada cakupan ini.',
        };
      }

      const maxApps = Math.min(4, candidateApps.length);
      const collected: RawScrapedItem[] = [];
      const seenKeys = new Set<string>();
      const coreTerms = kwFilter ? extractCoreQueryTerms(kwFilter) : [];
      const brandAnchors = ctx.brandAnchors || [];

      // Server-side star / sentiment filter supported natively by google-play-scraper v10.1.4
      const ratingFilterOpts: Record<string, unknown> = {};
      if (ctx.maxRating === 1) {
        ratingFilterOpts.stars = 1;
      } else if (
        ctx.maxRating != null &&
        ctx.maxRating <= 3 &&
        sentimentEnum?.CRITICAL != null
      ) {
        ratingFilterOpts.sentiment = sentimentEnum.CRITICAL;
      }

      const fetchAppReviewPages = async (
        targetApp: { appId: string; title?: string; url?: string },
        opts: {
          sort: NonNullable<Parameters<typeof gplay.reviews>[0]['sort']>;
          reviewLang: string;
          reviewCountry: string;
          maxPages: number;
          appTarget: number;
        }
      ) => {
        let nextToken: string | undefined = undefined;
        let appAdded = 0;

        for (let pageIdx = 0; pageIdx < opts.maxPages; pageIdx++) {
          if (
            ctx.signal?.aborted ||
            collected.length >= limit ||
            appAdded >= opts.appTarget
          ) {
            break;
          }

          type PlayStoreReviewsPage = {
            data?: Array<{
              id?: string;
              userName?: string;
              text?: string;
              score?: number;
              thumbsUp?: number;
              replyText?: string | null;
              version?: string | null;
              date?: string;
              url?: string;
            }>;
            nextPaginationToken?: string | null;
          };
          let reviewRes: PlayStoreReviewsPage | null = null;

          try {
            reviewRes = (await raceWithSignal(
              gplay.reviews({
                appId: targetApp.appId,
                lang: opts.reviewLang,
                country: opts.reviewCountry,
                sort: opts.sort,
                paginate: true,
                ...(nextToken ? { nextPaginationToken: nextToken } : {}),
                throttle: 4,
                ...ratingFilterOpts,
              } as Parameters<typeof gplay.reviews>[0]),
              ctx.signal
            )) as unknown as PlayStoreReviewsPage;
          } catch (err) {
            if (ctx.signal?.aborted || isAbortOrTimeoutError(err)) throw err;
            if (isThrottleError(err)) {
              sawRateLimit = true;
              break;
            }
            console.warn(
              `[scraper:playstore] Gagal halaman ${pageIdx + 1} untuk ${targetApp.appId}:`,
              err instanceof Error ? err.message : String(err)
            );
            break;
          }

          const reviews = reviewRes?.data || [];
          if (reviews.length === 0) break;

          let allOutOfDateRange = ctx.dateRangeDays != null && opts.sort === sortNewest;
          for (const r of reviews) {
            if (
              ctx.signal?.aborted ||
              collected.length >= limit ||
              appAdded >= opts.appTarget
            ) {
              break;
            }
            if (!r.text || !r.text.trim()) continue;
            if (
              ctx.dateRangeDays != null &&
              isWithinDateRange(r.date, ctx.dateRangeDays)
            ) {
              allOutOfDateRange = false;
            }
            if (
              ctx.dateRangeDays != null &&
              !isWithinDateRange(r.date, ctx.dateRangeDays)
            ) {
              continue;
            }
            if (
              ctx.maxRating != null &&
              typeof r.score === 'number' &&
              r.score > ctx.maxRating
            ) {
              continue;
            }

            const cleanQuote = r.text.trim();
            // When paginating deeply with a keyword filter, only count keyword-relevant reviews against per-app cap
            if (
              coreTerms.length > 0 &&
              !matchesExpandedContext(cleanQuote, coreTerms, brandAnchors)
            ) {
              continue;
            }

            const dedupKey = r.id
              ? `id:${r.id}`
              : `q:${targetApp.appId}:${cleanQuote.toLowerCase()}`;
            if (seenKeys.has(dedupKey)) continue;
            seenKeys.add(dedupKey);

            const thumbs = r.thumbsUp ?? 0;
            const versionBadge =
              r.version && r.version.trim() ? ` v${r.version.trim()}` : '';
            const item: RawScrapedItem = {
              quote: cleanQuote,
              author: `${r.userName || 'Pengguna Play Store'} (${targetApp.title || targetApp.appId}${versionBadge}, Rating ${r.score ?? '-'}/5)`,
              source: this.platform,
              channel: 'playstore',
              externalId: r.id ? `gp-${r.id}` : undefined,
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
            appAdded += 1;
          }

          if (allOutOfDateRange) break;
          nextToken = reviewRes?.nextPaginationToken || undefined;
          if (!nextToken) break;
        }
      };

      const perAppTarget = Math.max(
        5,
        Math.ceil(limit / Math.max(1, maxApps))
      );
      const maxPagesPerApp = coreTerms.length > 0 ? 4 : 2;

      for (const targetApp of candidateApps.slice(0, maxApps)) {
        if (ctx.signal?.aborted || collected.length >= limit) break;
        // 1. Primary pass: NEWEST (chronological depth + early-stop on dateRangeDays)
        await fetchAppReviewPages(targetApp, {
          sort: sortNewest,
          reviewLang: lang,
          reviewCountry: country,
          maxPages: maxPagesPerApp,
          appTarget: perAppTarget,
        });

        // 2. Blend HELPFULNESS pass if quota still open (surfaces detailed UX bug reports)
        if (!ctx.signal?.aborted && !sawRateLimit && collected.length < limit) {
          await fetchAppReviewPages(targetApp, {
            sort: sortHelpfulness,
            reviewLang: lang,
            reviewCountry: country,
            maxPages: 1,
            appTarget: Math.max(3, limit - collected.length),
          });
        }

        // 3. Secondary EN-in-ID pass for Indonesian apps whose users run English Android OS
        if (
          !ctx.signal?.aborted &&
          !sawRateLimit &&
          lang === 'id' &&
          collected.length < limit
        ) {
          await fetchAppReviewPages(targetApp, {
            sort: sortNewest,
            reviewLang: 'en',
            reviewCountry: 'id',
            maxPages: 1,
            appTarget: Math.max(3, limit - collected.length),
          });
        }
      }

      if (collected.length === 0 && sawRateLimit) {
        return {
          items: [],
          status: 'rate_limited',
          extractionStrategy: 'gplay_batchexecute_paginated',
          message:
            'Google Play membatasi permintaan sementara (HTTP 429/503). Coba lagi beberapa saat lagi.',
        };
      }

      return {
        items: collected.slice(0, limit),
        status: 'success',
        extractionStrategy: 'gplay_batchexecute_paginated',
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
