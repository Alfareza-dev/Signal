import { ScrapeAdapterContext, ScrapedCandidate, SourceAdapter } from './types';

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
    const clean =
      ctx.query.replace(/["()]/g, '').split(/\s+(?:AND|OR)\s+/i)[0]?.trim() ||
      ctx.query;
    const perPage = Math.min(15, Math.max(1, ctx.limit));
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(
      clean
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
        const works = (data.results || []).filter((w) => Boolean(w.title?.trim()));
        return works.slice(0, perPage).map((w) => {
          const authorName =
            w.authorships?.[0]?.author?.display_name || 'OpenAlex Researcher';
          const year = w.publication_year || new Date().getFullYear();
          const cites = w.cited_by_count ?? 0;
          const abstractSnippet = reconstructAbstract(w.abstract_inverted_index);
          const quote = abstractSnippet
            ? `${w.title} (${year}) — ${abstractSnippet}`
            : `Studi (${year}): "${w.title}"`;
          return {
            quote,
            author: `${authorName} (${year})`,
            source: this.platform,
            referenceUrl: w.id || url,
            interactions: cites,
            likes: cites,
            shares: 0,
            comments: 0,
          };
        });
      } catch (err) {
        clearTimeout(timer);
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
        } else {
          console.warn(
            `[scraper:openalex] Gagal mengambil data nyata dari OpenAlex:`,
            err instanceof Error ? err.message : ''
          );
        }
      }
    }

    // Murni 0 data dummy jika tidak ada hasil / jaringan gagal
    return [];
  }
}
