import { extractCoreQueryTerms } from '@signal/shared';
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
  mergeFallbackItems,
  RawScrapedItem,
  ScrapeAdapterContext,
  SourceAdapter,
} from './types';

function buildShortXFallbackQueries(
  rawQuery: string,
  targetAccounts: ScrapeAdapterContext['targetAccounts'],
  contextBrandAnchors?: string[]
): string[] {
  const coreTerms = extractCoreQueryTerms(rawQuery);
  const brandAnchors = Array.from(
    new Set([
      ...(contextBrandAnchors || []).map((b) => b.trim()).filter((b) => b.length >= 2),
      ...(targetAccounts || [])
        .map((acc) => {
          const disp = (acc.displayName || '').trim();
          const cleanId = (acc.identifier || '').trim().replace(/^@+/, '');
          if (disp && !/^[a-z0-9_]+(\.[a-z0-9_]+)+$/i.test(disp)) {
            return disp.split(/\s+/)[0] || '';
          }
          if (cleanId && !/^[a-z0-9_]+(\.[a-z0-9_]+)+$/i.test(cleanId)) {
            return cleanId;
          }
          return '';
        })
        .filter((b) => b.length >= 2),
    ])
  ).slice(0, 2);

  const nonBrandTerms = coreTerms.filter(
    (t) => !brandAnchors.some((b) => b.toLowerCase() === t.toLowerCase())
  );
  const effectiveTerms = nonBrandTerms.length > 0 ? nonBrandTerms : coreTerms;

  const candidates: string[] = [];
  for (const brand of brandAnchors) {
    if (effectiveTerms.length > 0) {
      candidates.push(`${brand} ${effectiveTerms.slice(0, 2).join(' ')}`);
      if (effectiveTerms.length > 1) {
        candidates.push(`${brand} ${effectiveTerms[effectiveTerms.length - 1]}`);
        candidates.push(`${brand} ${effectiveTerms[0]}`);
      }
    } else {
      candidates.push(brand);
    }
  }
  // Only emit unbranded generic fallbacks when the project has NO brand anchors
  if (brandAnchors.length === 0) {
    if (coreTerms.length >= 2) {
      candidates.push(coreTerms.slice(0, 2).join(' '));
    }
    if (coreTerms.length >= 1) {
      candidates.push(coreTerms[0]);
    }
  }
  return Array.from(
    new Set(candidates.map((q) => q.trim()).filter((q) => q.length >= 3))
  ).slice(0, 3);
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

    if (
      scopeType !== 'global' &&
      targetHandles.length === 0 &&
      matchingPostUrls.length === 0
    ) {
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
      searchTerms = targetHandles.map((h) =>
        kwFilter ? `@${h} ${kwFilter}` : `@${h}`
      );
    } else {
      const terms = extractSubQueries(ctx.query, 3);
      const baseTerms = terms.length > 0 ? terms : [ctx.query];
      searchTerms = expandTermsWithBrand(baseTerms, ctx.brandAnchors, 4);
    }

    const limit = Math.max(1, ctx.limit);
    const collected: RawScrapedItem[] = [];
    const seenUrls = new Set<string>();

    if (
      scopeType === 'account_content' &&
      matchingPostUrls.length > 0 &&
      !ctx.signal?.aborted
    ) {
      const urlRes = await runPlaywrightTargetedSocial('twitter', cookie, {
        ...ctx,
        scopeType: 'post_urls',
      });
      if (urlRes.status === 'session_expired') {
        return urlRes;
      }
      for (const item of urlRes.items) {
        if (collected.length >= limit) break;
        if (seenUrls.has(item.referenceUrl)) continue;
        seenUrls.add(item.referenceUrl);
        collected.push(item);
      }
    }

    // Route X directly through Playwright (like keyword-tracker) to avoid legacy adaptive.json 404/timeout delays
    if (!ctx.signal?.aborted && collected.length < limit) {
      const remaining = Math.max(1, limit - collected.length);
      const shortFallbacks = buildShortXFallbackQueries(
        kwFilter || ctx.query,
        ctx.targetAccounts,
        ctx.brandAnchors
      );
      const mergedTerms = Array.from(
        new Set([...searchTerms, ...shortFallbacks])
      );
      const fb = await runPlaywrightSocialFallback(
        'twitter',
        cookie,
        mergedTerms,
        { ...ctx, limit: remaining }
      );
      if (fb.items.length === 0 && collected.length === 0) {
        return fb;
      }
      const combined = mergeFallbackItems(collected, fb.items, limit);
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
