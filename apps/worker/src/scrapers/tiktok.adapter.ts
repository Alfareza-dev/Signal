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
        message: 'Akun belum terhubung di Sumber Data.',
      };
    }

    const scopeType = ctx.scopeType || 'global';
    const matchingPostUrls = filterPostUrlsForPlatform(ctx.postUrls, 'tiktok');
    if (scopeType === 'post_urls') {
      if (matchingPostUrls.length === 0) {
        return {
          items: [],
          status: 'success',
          message: 'Tidak ada tautan video TikTok pada cakupan ini.',
        };
      }
      return runPlaywrightTargetedSocial('tiktok', cookie, ctx);
    }

    const targetHandles =
      scopeType === 'global'
        ? []
        : extractTargetSocialHandles(ctx, this.platform);
    if (scopeType === 'account_content') {
      if (targetHandles.length === 0 && matchingPostUrls.length === 0) {
        return {
          items: [],
          status: 'success',
          message: 'Tidak ada akun target TikTok pada cakupan ini.',
        };
      }
      return runPlaywrightTargetedSocial('tiktok', cookie, ctx);
    }

    const kwFilter =
      scopeType === 'global' ? ctx.query : (ctx.keywordFilter ?? '').trim();
    if (scopeType === 'account_mentions' && targetHandles.length === 0) {
      return {
        items: [],
        status: 'success',
        message: 'Tidak ada akun target TikTok pada cakupan ini.',
      };
    }

    const terms = extractSubQueries(kwFilter, 3);
    const baseGlobalTerms =
      terms.length > 0 ? terms : [kwFilter || ctx.query];
    const searchTerms =
      scopeType === 'account_mentions'
        ? targetHandles.map((h) => (kwFilter ? `@${h} ${kwFilter}` : `@${h}`))
        : expandTermsWithBrand(baseGlobalTerms, ctx.brandAnchors, 4);
    const limit = Math.max(1, ctx.limit);

    // Route TikTok directly via Resource-Blocked Playwright (__UNIVERSAL_DATA_FOR_REHYDRATION__ + /api/search/general/full interception)
    // to let TikTok's own web client generate valid msToken / X-Bogus signatures and avoid unsigned HTTP CAPTCHA taints.
    const fb = await runPlaywrightSocialFallback('tiktok', cookie, searchTerms, {
      ...ctx,
      limit,
    });
    if (fb.items.length === 0 && fb.status !== 'success') {
      return fb;
    }

    // Search results for "@handle keyword" often do not mention the handle at all (tutorials,
    // unrelated videos). Flag a direct tag only when the caption names the target account.
    const items = fb.items.slice(0, limit).map((item) => {
      const lowerQuote = (item.quote || '').toLowerCase();
      const matchedHandle = targetHandles.find((h) =>
        lowerQuote.includes(h.replace(/^@+/, '').toLowerCase())
      );
      return {
        ...item,
        isDirectTag:
          item.isDirectTag ?? (scopeType !== 'global' && Boolean(matchedHandle)),
        mentionedAccount:
          item.mentionedAccount || (matchedHandle ? `@${matchedHandle.replace(/^@+/, '')}` : undefined),
      };
    });

    return {
      items,
      status: 'success',
      extractionStrategy: fb.extractionStrategy || 'playwright_tiktok',
      message:
        items.length > 0
          ? `${items.length} video/kiriman ditemukan`
          : 'Tidak ada hasil publik TikTok baru yang cocok',
    };
  }
}
