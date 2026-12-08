import { parseOpenAlexSearchQueries } from '@signal/shared';
import {
  AdapterScrapeResult,
  ScrapeAdapterContext,
  ScrapedCandidate,
  SourceAdapter,
} from './types';

interface OpenAlexWork {
  id?: string;
  title?: string;
  publication_year?: number;
  authorships?: { author?: { display_name?: string } }[];
  cited_by_count?: number;
  abstract_inverted_index?: Record<string, number[]>;
}

function reconstructAbstract(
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
    const subQueries = parseOpenAlexSearchQueries(ctx.query, 3);
    const terms = subQueries.length > 0 ? subQueries : [ctx.query];
    const perPage = Math.min(
      15,
      Math.max(1, Math.ceil(ctx.limit / Math.max(1, terms.length)))
    );

    const collected: ScrapedCandidate[] = [];
    const seenUrls = new Set<string>();
    let lastError = '';

    for (const term of terms) {
      if (collected.length >= ctx.limit) break;
      const url = `https://api.openalex.org/works?search=${encodeURIComponent(
        term
      )}&per-page=${perPage}`;

      for (let attempt = 0; attempt < 2; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
          const res = await fetch(url, {
            headers: {
              'User-Agent': 'SignalUXR/2.1 (mailto:research@signal.app)',
              Accept: 'application/json',
            },
            signal: controller.signal,
          });
          clearTimeout(timer);

          if (!res.ok) {
            throw new Error(`OpenAlex HTTP ${res.status}`);
          }

          const data = (await res.json()) as { results?: OpenAlexWork[] };
          const works = (data.results || []).filter((w) =>
            Boolean(w.title?.trim())
          );
          for (const w of works) {
            if (collected.length >= ctx.limit) break;
            const refUrl = w.id || url;
            if (seenUrls.has(refUrl)) continue;
            seenUrls.add(refUrl);

            const authorName =
              w.authorships?.[0]?.author?.display_name || 'OpenAlex Researcher';
            const year = w.publication_year || new Date().getFullYear();
            const cites = w.cited_by_count ?? 0;
            const abstractSnippet = reconstructAbstract(
              w.abstract_inverted_index
            );
            const quote = abstractSnippet
              ? `${w.title} (${year}): ${abstractSnippet}`
              : `Studi (${year}): "${w.title}"`;
            collected.push({
              quote,
              author: `${authorName} (${year})`,
              source: this.platform,
              referenceUrl: refUrl,
              interactions: cites,
              likes: cites,
              shares: 0,
              comments: 0,
            });
          }
          break;
        } catch (err) {
          clearTimeout(timer);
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
