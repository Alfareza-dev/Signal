import {
  cleanThreadsLeadingPrefix,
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

function isOfficialPromoOrGiveawayPost(
  item: RawScrapedItem,
  targetHandles: string[]
): boolean {
  if (targetHandles.length === 0) return false;
  const cleanAuthor = (item.author || '').trim().replace(/^@+/, '').toLowerCase();
  const isByTarget = targetHandles.some(
    (h) => cleanAuthor === h.trim().replace(/^@+/, '').toLowerCase()
  );
  if (!isByTarget) return false;
  const q = item.quote.toLowerCase();
  return /\b(giveaway|bagi-bagi\s+hadiah|pemenang|repost|tag\s+\d*\s*teman|mention\s+\d*\s*teman|kode\s+promo|diskon\s*\d*%|cashback|voucher|undian|ikutan\s+sekarang|jangan\s+sampai\s+ketinggalan|periode\s+promo|syarat\s+(?:&|dan)\s+ketentuan)\b/i.test(
    q
  );
}

function sanitizeThreadsItems(
  items: RawScrapedItem[],
  targetHandles: string[]
): RawScrapedItem[] {
  const seen = new Set<string>();
  const cleaned: RawScrapedItem[] = [];
  for (const item of items) {
    const cleanedQuote = cleanThreadsLeadingPrefix(item.quote);
    if (!cleanedQuote || seen.has(cleanedQuote)) continue;
    const nextItem: RawScrapedItem = { ...item, quote: cleanedQuote };
    if (isOfficialPromoOrGiveawayPost(nextItem, targetHandles)) continue;
    seen.add(cleanedQuote);
    cleaned.push(nextItem);
  }
  return cleaned;
}

export class ThreadsAdapter implements SourceAdapter {
  readonly key = 'threads' as const;
  readonly platform = 'Threads' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]> {
    const res = await this.scrapeWithReport(ctx);
    return res.items;
  }

  async scrapeWithReport(
    ctx: ScrapeAdapterContext
  ): Promise<AdapterScrapeResult> {
    const cookie = ctx.sessionCookies?.threads?.trim();
    if (!cookie) {
      console.log(
        '[scraper:threads] Lewati Threads karena Session Cookie belum terhubung.'
      );
      return {
        items: [],
        status: 'skipped_unauthenticated',
        message: 'Akun belum terhubung di Sumber Data.',
      };
    }

    const scopeType = ctx.scopeType || 'global';
    const matchingPostUrls = filterPostUrlsForPlatform(ctx.postUrls, 'threads');
    const targetHandles =
      scopeType === 'global'
        ? []
        : extractTargetSocialHandles(ctx, this.platform);
    if (scopeType === 'post_urls') {
      if (matchingPostUrls.length === 0) {
        return {
          items: [],
          status: 'success',
          message: 'Tidak ada tautan postingan Threads pada cakupan ini.',
        };
      }
      const targeted = await runPlaywrightTargetedSocial('threads', cookie, ctx);
      const cleaned = sanitizeThreadsItems(targeted.items, targetHandles);
      return {
        ...targeted,
        items: cleaned,
        message:
          cleaned.length > 0
            ? `${cleaned.length} kiriman Threads ditemukan`
            : targeted.status === 'success'
            ? 'Tidak ada kiriman Threads baru yang cocok'
            : targeted.message,
      };
    }

    if (scopeType === 'account_content') {
      if (targetHandles.length === 0 && matchingPostUrls.length === 0) {
        return {
          items: [],
          status: 'success',
          message: 'Tidak ada akun target Threads pada cakupan ini.',
        };
      }
      const targeted = await runPlaywrightTargetedSocial('threads', cookie, ctx);
      const cleaned = sanitizeThreadsItems(targeted.items, targetHandles);
      return {
        ...targeted,
        items: cleaned,
        message:
          cleaned.length > 0
            ? `${cleaned.length} kiriman Threads ditemukan`
            : targeted.status === 'success'
            ? 'Tidak ada kiriman Threads baru yang cocok'
            : targeted.message,
      };
    }

    const kwFilter =
      scopeType === 'global' ? ctx.query : (ctx.keywordFilter ?? '').trim();
    if (scopeType === 'account_mentions' && targetHandles.length === 0) {
      return {
        items: [],
        status: 'success',
        message: 'Tidak ada akun target Threads pada cakupan ini.',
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
    const fb = await runPlaywrightSocialFallback('threads', cookie, searchTerms, {
      ...ctx,
      limit,
    });
    const cleaned = sanitizeThreadsItems(fb.items, targetHandles).slice(0, limit);
    if (cleaned.length === 0 && fb.status !== 'success') {
      return { ...fb, items: [] };
    }

    return {
      items: cleaned,
      status: 'success',
      message:
        cleaned.length > 0
          ? `${cleaned.length} kiriman Threads ditemukan`
          : 'Tidak ada kiriman Threads baru yang cocok',
    };
  }
}
