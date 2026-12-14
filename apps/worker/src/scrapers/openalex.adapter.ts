import {
  KeywordScopeTargetAccount,
  parseOpenAlexSearchQueries,
} from '@signal/shared';
import {
  AdapterScrapeResult,
  isAbortOrTimeoutError,
  ScrapeAdapterContext,
  ScrapedCandidate,
  SourceAdapter,
} from './types';

interface OpenAlexWork {
  id?: string;
  title?: string;
  publication_year?: number;
  publication_date?: string;
  authorships?: { author?: { display_name?: string } }[];
  cited_by_count?: number;
  abstract_inverted_index?: Record<string, number[]>;
}

const GENERIC_PKG_SEGMENTS = new Set([
  'com',
  'id',
  'co',
  'org',
  'net',
  'app',
  'apps',
  'android',
  'mobile',
  'official',
  'store',
]);

function extractOpenAlexBrandTerms(
  targetAccounts?: KeywordScopeTargetAccount[]
): string[] {
  if (!Array.isArray(targetAccounts) || targetAccounts.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const terms: string[] = [];
  const push = (val: string) => {
    const clean = val.replace(/\s+/g, ' ').trim();
    if (clean.length < 2) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    terms.push(clean);
  };

  for (const acc of targetAccounts) {
    const disp = (acc.displayName || '').trim();
    if (disp) {
      const primarySeg = disp.split(/[-|:•,()]/)[0]?.trim() || disp;
      const stripped = primarySeg
        .replace(/\b(?:indonesia|official|id)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (stripped.length >= 2) push(stripped);
      if (primarySeg.length >= 2) push(primarySeg);
      if (disp.length >= 2 && disp.length <= 40) push(disp);
    }

    const rawId = (acc.identifier || '').trim().replace(/^@+/, '');
    if (!rawId) continue;
    if (acc.platform === 'Play Store' && rawId.includes('.')) {
      for (const seg of rawId.split('.')) {
        const lower = seg.trim().toLowerCase();
        if (lower.length >= 3 && !GENERIC_PKG_SEGMENTS.has(lower)) {
          push(seg.trim());
        }
      }
    } else {
      const strippedHandle = rawId
        .replace(/(?:indonesia|official|_id|\.id)$/i, '')
        .replace(/[._-]+/g, ' ')
        .trim();
      if (strippedHandle.length >= 3) push(strippedHandle);
      push(rawId.replace(/[._]+/g, ' '));
    }
  }

  return terms.slice(0, 6);
}

function reconstructAbstractFull(
  inverted?: Record<string, number[]>
): string | null {
  if (!inverted || typeof inverted !== 'object') return null;
  const words: string[] = [];
  for (const [word, positions] of Object.entries(inverted)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      words[pos] = word;
    }
  }
  const text = words.filter(Boolean).join(' ').trim();
  return text || null;
}

function truncateAbstract(text: string | null): string | null {
  if (!text) return null;
  return text.length > 320 ? `${text.slice(0, 317)}...` : text;
}

export class OpenAlexAdapter implements SourceAdapter {
  readonly key = 'openalex' as const;
  readonly platform = 'Jurnal (OpenAlex)' as const;

  async scrape(ctx: ScrapeAdapterContext): Promise<ScrapedCandidate[]> {
    const res = await this.scrapeWithReport(ctx);
    return res.items;
  }

  async scrapeWithReport(
    ctx: ScrapeAdapterContext
  ): Promise<AdapterScrapeResult> {
    const scopeType = ctx.scopeType || 'global';
    const rawKeywordQuery =
      scopeType === 'global' ? ctx.query : (ctx.keywordFilter ?? '').trim();
    const explicitBrandTerms = extractOpenAlexBrandTerms(ctx.targetAccounts);
    const fallbackBrandTerms =
      explicitBrandTerms.length === 0 && scopeType === 'global'
        ? (ctx.brandAnchors || []).filter((b) => b.trim().length >= 3).slice(0, 2)
        : [];
    const brandTerms =
      explicitBrandTerms.length > 0 ? explicitBrandTerms : fallbackBrandTerms;

    if (scopeType !== 'global' && !rawKeywordQuery && brandTerms.length === 0) {
      return {
        items: [],
        status: 'success',
        message: 'Mode akun/tautan tanpa kata kunci dilewati untuk Jurnal (OpenAlex).',
      };
    }

    const subQueries = rawKeywordQuery
      ? parseOpenAlexSearchQueries(rawKeywordQuery, 3)
      : [];
    const baseTerms =
      subQueries.length > 0
        ? subQueries
        : rawKeywordQuery
          ? [rawKeywordQuery]
          : [];
    const primaryBrand = brandTerms[0];
    const terms =
      primaryBrand && baseTerms.length > 0
        ? baseTerms.map((t) =>
            t.toLowerCase().includes(primaryBrand.toLowerCase())
              ? t
              : `"${primaryBrand}" ${t}`
          )
        : primaryBrand
          ? [`"${primaryBrand}"`]
          : baseTerms;

    const perPage = Math.min(
      50,
      Math.max(1, Math.ceil(ctx.limit / Math.max(1, terms.length)))
    );
    const fromPubDate =
      typeof ctx.dateRangeDays === 'number' && ctx.dateRangeDays > 0
        ? new Date(Date.now() - ctx.dateRangeDays * 86_400_000)
            .toISOString()
            .slice(0, 10)
        : null;

    const collected: ScrapedCandidate[] = [];
    const seenUrls = new Set<string>();
    let lastError = '';

    for (const term of terms) {
      if (ctx.signal?.aborted || collected.length >= ctx.limit) break;
      const filterParam = fromPubDate
        ? `&filter=from_publication_date:${fromPubDate}`
        : '';
      const url = `https://api.openalex.org/works?search=${encodeURIComponent(
        term
      )}&per-page=${perPage}${filterParam}`;

      for (let attempt = 0; attempt < 2; attempt++) {
        if (ctx.signal?.aborted) break;
        const controller = new AbortController();
        const onParentAbort = () => controller.abort();
        ctx.signal?.addEventListener('abort', onParentAbort, { once: true });
        const reqTimeout = Math.min(12000, ctx.timeoutMs ?? 12000);
        const timer = setTimeout(() => controller.abort(), reqTimeout);
        try {
          const res = await fetch(url, {
            headers: {
              'User-Agent': 'SignalUXR/2.1 (mailto:research@signal.app)',
              Accept: 'application/json',
            },
            signal: controller.signal,
          });
          clearTimeout(timer);
          ctx.signal?.removeEventListener('abort', onParentAbort);

          if (!res.ok) {
            throw new Error(`OpenAlex HTTP ${res.status}`);
          }

          const data = (await res.json()) as { results?: OpenAlexWork[] };
          const works = (data.results || []).filter((w) =>
            Boolean(w.title?.trim())
          );
          for (const w of works) {
            if (ctx.signal?.aborted || collected.length >= ctx.limit) break;
            const refUrl = w.id || url;
            if (seenUrls.has(refUrl)) continue;

            const fullAbstract = reconstructAbstractFull(
              w.abstract_inverted_index
            );
            if (brandTerms.length > 0) {
              const hay = `${w.title || ''} ${fullAbstract || ''}`.toLowerCase();
              const matchesBrand = brandTerms.some((bt) => {
                const needle = bt.toLowerCase();
                if (needle.length <= 4) {
                  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                  return new RegExp(`\\b${escaped}\\b`, 'i').test(hay);
                }
                return hay.includes(needle);
              });
              if (!matchesBrand) continue;
            }

            seenUrls.add(refUrl);

            const authorName =
              w.authorships?.[0]?.author?.display_name || 'OpenAlex Researcher';
            const year = w.publication_year || new Date().getFullYear();
            const cites = w.cited_by_count ?? 0;
            const abstractSnippet = truncateAbstract(fullAbstract);
            const quote = abstractSnippet
              ? `${w.title} (${year}): ${abstractSnippet}`
              : `Studi (${year}): "${w.title}"`;
            const item: ScrapedCandidate = {
              quote,
              author: `${authorName} (${year})`,
              source: this.platform,
              referenceUrl: refUrl,
              interactions: cites,
              likes: cites,
              shares: 0,
              comments: 0,
              publishedAt:
                w.publication_date ||
                (w.publication_year ? `${w.publication_year}-01-01` : undefined),
            };
            collected.push(item);
            ctx.partialItems?.push(item);
          }
          break;
        } catch (err) {
          clearTimeout(timer);
          ctx.signal?.removeEventListener('abort', onParentAbort);
          if (ctx.signal?.aborted || isAbortOrTimeoutError(err)) {
            throw err;
          }
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 400));
          } else {
            lastError = err instanceof Error ? err.message : 'Kesalahan jaringan';
            console.warn(
              `[scraper:openalex] Gagal mengambil data nyata dari OpenAlex:`,
              lastError
            );
          }
        }
      }
    }

    if (collected.length === 0 && lastError) {
      return {
        items: [],
        status: 'error',
        message: `Gagal menghubungi OpenAlex (${lastError})`,
      };
    }

    return {
      items: collected,
      status: 'success',
      message:
        collected.length > 0
          ? `${collected.length} studi jurnal ditemukan`
          : 'Tidak ada studi jurnal baru yang cocok',
    };
  }
}
