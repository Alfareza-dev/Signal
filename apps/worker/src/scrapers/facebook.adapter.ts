import { createHash } from 'node:crypto';
import {
  extractCoreQueryTerms,
  matchesExpandedContext,
  SocialPlatformKey,
  SourcePlatform,
} from '@signal/shared';

function buildFacebookExternalId(
  referenceUrl: string | undefined,
  author: string,
  quote: string
): string {
  const rawUrl = (referenceUrl || '').trim();
  const commentFragMatch = rawUrl.match(/#(c-[a-z0-9_-]+)$/i);
  const commentSuffix = commentFragMatch ? `:${commentFragMatch[1]}` : '';
  const idMatch =
    rawUrl.match(/[?&](?:story_fbid|fbid|v)=([a-zA-Z0-9_-]{5,})/i) ||
    rawUrl.match(/\/(?:posts|permalink|reel|videos)\/([a-zA-Z0-9._-]{5,})/i) ||
    rawUrl.match(/#(fb-[a-z0-9]+)/i);
  if (idMatch?.[1]) {
    return `fb-${idMatch[1]}${commentSuffix}`;
  }
  const normalized = `${author.trim().toLowerCase()}::${quote.replace(/\s+/g, ' ').trim().toLowerCase()}`;
  const digest = createHash('sha1').update(normalized).digest('hex').slice(0, 16);
  return `fb-${digest}`;
}

function isFacebookSystemUiText(text: string): boolean {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return true;
  return (
    /^(?:including results for|search instead for|people also search for|menampilkan hasil untuk|telusuri sebagai gantinya|orang juga menelusuri|hasil untuk|filter hasil|lihat semua hasil)\b/i.test(
      clean
    ) ||
    /^(?:including results for|search instead for|people also search for)\b/i.test(
      clean
    )
  );
}

function isInvalidFacebookAuthor(author: string): boolean {
  const clean = author.trim().replace(/^@+/, '').toLowerCase();
  if (!clean || clean === 'facebook_user' || clean === 'facebook_commenter' || clean === 'facebook_page') {
    return true;
  }
  return /^(?:posts?|postingan|filters?|semua|people also search for|search instead for|including results for)$/i.test(
    clean
  );
}

function finalizeFacebookItem(item: RawScrapedItem): RawScrapedItem {
  return {
    ...item,
    source: 'Facebook',
    channel: 'facebook',
    externalId:
      item.externalId ||
      buildFacebookExternalId(item.referenceUrl, item.author, item.quote),
  };
}
import {
  AdapterScrapeResult,
  AdapterTimeoutError,
  expandTermsWithBrand,
  extractSubQueries,
  isAbortOrTimeoutError,
  RawScrapedItem,
  ScrapeAdapterContext,
  SourceAdapter,
} from './types';
import {
  extractTargetSocialHandles,
  filterPostUrlsForPlatform,
  runPlaywrightSocialFallback,
  runPlaywrightTargetedSocial,
} from './playwright-fallback';

const FACEBOOK_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaTag(html: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const p1 = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const p2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`,
    'i'
  );
  const m = html.match(p1) || html.match(p2);
  return m?.[1] ? decodeHtmlEntities(m[1]) : '';
}

async function fetchPublicFacebookMetaItem(
  url: string,
  handleHint: string | undefined,
  signal?: AbortSignal
): Promise<RawScrapedItem | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': FACEBOOK_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
      },
    });
    if (!res.ok) return null;
    if (/\/(login|checkpoint)/i.test(res.url)) return null;

    const html = await res.text();
    const ogTitle = extractMetaTag(html, 'og:title');
    const ogDesc =
      extractMetaTag(html, 'og:description') ||
      extractMetaTag(html, 'description');
    const ogUrl = extractMetaTag(html, 'og:url') || res.url || url;

    if (
      !ogDesc ||
      ogDesc.length < 20 ||
      /^(log in|masuk ke facebook|facebook helps you connect|create an account)/i.test(
        ogDesc
      )
    ) {
      return null;
    }

    const authorBase =
      handleHint ||
      ogTitle.replace(/\s*[|–-]\s*Facebook$/i, '').trim() ||
      'facebook_page';

    return finalizeFacebookItem({
      quote: ogDesc.slice(0, 650),
      author: authorBase.startsWith('@') ? authorBase : `@${authorBase}`,
      source: 'Facebook',
      channel: 'facebook',
      referenceUrl: ogUrl,
      isDirectTag: Boolean(handleHint),
      mentionedAccount: handleHint
        ? `@${handleHint.replace(/^@+/, '')}`
        : undefined,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export class FacebookAdapter implements SourceAdapter {
  readonly key = 'facebook' as const;
  readonly platform: SourcePlatform = 'Facebook';

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const res = await this.scrapeWithReport(ctx);
    return res.items;
  }

  async scrapeWithReport(
    ctx: ScrapeAdapterContext
  ): Promise<AdapterScrapeResult> {
    if (ctx.signal?.aborted) {
      throw new AdapterTimeoutError();
    }

    const cookie = ctx.sessionCookies?.facebook?.trim() || '';
    const scopeType = ctx.scopeType || 'global';
    const matchingUrls = filterPostUrlsForPlatform(ctx.postUrls, 'facebook');
    const targetHandles = extractTargetSocialHandles(ctx, 'Facebook');

    if (scopeType === 'post_urls' && matchingUrls.length === 0) {
      return {
        items: [],
        status: 'success',
        message: 'Tidak ada tautan postingan Facebook pada cakupan ini.',
      };
    }

    // Unauthenticated path: allow best-effort public metadata lookup on targeted URLs/pages,
    // otherwise signal skipped_unauthenticated cleanly.
    if (!cookie) {
      const publicItems: RawScrapedItem[] = [];
      if (scopeType === 'post_urls' && matchingUrls.length > 0) {
        for (const u of matchingUrls.slice(0, 4)) {
          if (ctx.signal?.aborted) break;
          const item = await fetchPublicFacebookMetaItem(u, undefined, ctx.signal);
          if (item) publicItems.push(item);
        }
      } else if (scopeType === 'account_content' && targetHandles.length > 0) {
        for (const h of targetHandles.slice(0, 3)) {
          if (ctx.signal?.aborted) break;
          const item = await fetchPublicFacebookMetaItem(
            `https://www.facebook.com/${encodeURIComponent(h)}`,
            h,
            ctx.signal
          );
          if (item) publicItems.push(item);
        }
      }

      if (publicItems.length > 0) {
        return {
          items: publicItems,
          status: 'success',
          message: `Mengambil ${publicItems.length} ringkasan publik Facebook tanpa sesi login.`,
        };
      }

      return {
        items: [],
        status: 'skipped_unauthenticated',
        message: 'Akun Facebook belum terhubung di Sumber Data.',
      };
    }

    const items: RawScrapedItem[] = [];
    const seenKeys = new Set<string>();
    const pushUnique = (list: RawScrapedItem[]) => {
      for (const rawItem of list) {
        if (
          isFacebookSystemUiText(rawItem.quote) ||
          (scopeType !== 'account_content' &&
            scopeType !== 'post_urls' &&
            isInvalidFacebookAuthor(rawItem.author))
        ) {
          continue;
        }
        const item = finalizeFacebookItem(rawItem);
        const key = `${item.externalId}:${item.quote.slice(0, 80).toLowerCase()}`;
        if (!item.quote.trim() || seenKeys.has(key)) continue;
        seenKeys.add(key);
        items.push(item);
      }
    };

    try {
      // 1. Targeted URLs / profile content via Playwright Facebook session
      if (
        scopeType === 'post_urls' ||
        scopeType === 'account_content' ||
        matchingUrls.length > 0
      ) {
        const targeted = await runPlaywrightTargetedSocial(
          'facebook' as SocialPlatformKey,
          cookie,
          ctx
        );
        pushUnique(targeted.items);
        if (
          targeted.status === 'session_expired' ||
          targeted.status === 'rate_limited' ||
          scopeType === 'post_urls' ||
          (scopeType === 'account_content' && items.length > 0)
        ) {
          return {
            items,
            status: targeted.status,
            message: targeted.message,
          };
        }
      }

      // 2. Global or account_mentions search via Playwright Facebook posts search
      const subQueries = extractSubQueries(ctx.query, 3);
      const baseTerms = subQueries.length > 0 ? subQueries : [ctx.query];
      const kwFilter = (ctx.keywordFilter ?? '').trim();
      const fbOnlyTargets = (ctx.targetAccounts || []).filter(
        (acc) => acc.platform === 'Facebook'
      );
      const fallbackOtherTargets =
        fbOnlyTargets.length > 0
          ? fbOnlyTargets
          : (ctx.targetAccounts || []);
      const brandDisplayNames = Array.from(
        new Set(
          fallbackOtherTargets
            .map((acc) => {
              const disp = (acc.displayName || '').trim();
              if (disp.length >= 2) {
                return disp
                  .replace(/^@+/, '')
                  .replace(/\s*\(.*?\)\s*$/, '')
                  .trim();
              }
              const id = (acc.identifier || '').trim().replace(/^@+/, '');
              // Avoid raw reverse-DNS Play Store package IDs (com.gojek.app) when falling back across platforms
              if (/^[a-z0-9_]+(\.[a-z0-9_]+)+$/i.test(id) && acc.platform === 'Play Store') {
                return '';
              }
              return id;
            })
            .filter((name) => name.length >= 2)
        )
      );
      const explicitFbHandles = fbOnlyTargets
        .map((acc) => (acc.identifier || '').trim().replace(/^@+/, ''))
        .filter(Boolean);
      const searchAnchors = Array.from(
        new Set([
          ...brandDisplayNames,
          ...(fbOnlyTargets.length > 0 ? explicitFbHandles : []),
        ])
      ).slice(0, 3);
      const coreFilterTerms = extractCoreQueryTerms(
        scopeType === 'global' ? ctx.query : kwFilter
      );
      const mentionTerms =
        scopeType === 'account_mentions' && searchAnchors.length > 0
          ? searchAnchors.flatMap((anchor) => {
              if (kwFilter) {
                const tokenPair =
                  coreFilterTerms.length >= 2
                    ? `${anchor} ${coreFilterTerms[0]}`
                    : '';
                return [
                  `${anchor} ${kwFilter}`,
                  ...(tokenPair && tokenPair !== `${anchor} ${kwFilter}`
                    ? [tokenPair]
                    : []),
                  anchor,
                ];
              }
              return [anchor];
            })
          : [];
      const effectiveTerms =
        mentionTerms.length > 0
          ? Array.from(new Set(mentionTerms)).slice(0, 4)
          : expandTermsWithBrand(baseTerms, ctx.brandAnchors, 4);

      const fbSearchResult = await runPlaywrightSocialFallback(
        'facebook',
        cookie,
        effectiveTerms,
        ctx
      );
      const relevanceBrands = Array.from(
        new Set([
          ...searchAnchors,
          ...(fbOnlyTargets.length > 0 ? targetHandles : []),
        ])
      );
      pushUnique(
        fbSearchResult.items
          .filter((item) => {
            if (coreFilterTerms.length === 0) return true;
            return matchesExpandedContext(
              item.quote,
              coreFilterTerms,
              relevanceBrands
            );
          })
          .map((item) => {
            const lowerQuote = item.quote.toLowerCase();
            const matchedAnchor = relevanceBrands.find((b) =>
              lowerQuote.includes(b.replace(/^@+/, '').toLowerCase())
            );
            const fallbackMention = matchedAnchor || relevanceBrands[0] || targetHandles[0] || '';
            return scopeType === 'account_mentions' && fallbackMention
              ? {
                  ...item,
                  isDirectTag: true,
                  mentionedAccount:
                    item.mentionedAccount ||
                    `@${fallbackMention.replace(/^@+/, '')}`,
                }
              : item;
          })
      );

      return {
        items,
        status: fbSearchResult.status,
        message: fbSearchResult.message,
      };
    } catch (err) {
      if (isAbortOrTimeoutError(err)) {
        if (ctx.signal?.aborted) {
          throw err;
        }
        return {
          items,
          status: 'timeout',
          message: 'Penarikan Facebook melewati batas waktu.',
        };
      }
      console.warn('[FacebookAdapter] Gagal menarik data Facebook:', err);
      return {
        items,
        status: 'error',
        message: 'Kendala sementara saat menarik data Facebook.',
      };
    }
  }
}
