import { SourcePlatform } from '@signal/shared';

export interface SessionCookiesConfig {
  twitter?: string;
  instagram?: string;
  tiktok?: string;
  threads?: string;
}

export interface ScrapeAdapterContext {
  query: string;
  limit: number;
  userAgent: string;
  language: 'id' | 'en';
  proxyEndpoint?: string;
  scraperProvider: 'builtin' | 'apify';
  apifyApiToken?: string;
  sessionCookies?: SessionCookiesConfig;
  monitoredAppIds?: string[];
}

export interface RawScrapedItem {
  quote: string;
  author: string;
  source: SourcePlatform;
  referenceUrl: string;
  likes?: number;
  shares?: number;
  comments?: number;
  interactions?: number;
  isVerified?: boolean;
  hasMedia?: boolean;
  isDirectTag?: boolean;
  mentionedAccount?: string;
}

export type ScrapedCandidate = RawScrapedItem;

export interface SourceAdapter {
  readonly key:
    | 'openalex'
    | 'x'
    | 'instagram'
    | 'tiktok'
    | 'threads'
    | 'playstore';
  readonly platform: SourcePlatform;
  scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]>;
}

const USER_AGENTS = [
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
];

export function pickUserAgent(rotate: boolean, index = 0): string {
  if (!rotate) return USER_AGENTS[0];
  return USER_AGENTS[index % USER_AGENTS.length];
}

export function extractCleanTerm(query: string): string {
  return (
    query.replace(/["()]/g, '').split(/\s+(?:AND|OR)\s+/i)[0]?.trim() || query
  );
}

export async function runApifyActor(
  actorId: string,
  token: string,
  input: Record<string, unknown>,
  timeoutMs = 25000
): Promise<Record<string, unknown>[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://api.apify.com/v2/acts/${encodeURIComponent(
      actorId
    )}/run-sync-get-dataset-items?token=${encodeURIComponent(token)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      throw new Error(`Apify HTTP ${res.status}`);
    }
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchWithSessionCookie(
  url: string,
  cookie: string,
  userAgent: string,
  proxyEndpoint?: string,
  timeoutMs = 10000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      'User-Agent': userAgent,
      Accept: 'application/json, text/html;q=0.9, */*;q=0.8',
      Cookie: cookie,
    };
    if (proxyEndpoint) {
      headers['X-Forwarded-Host-Proxy'] = proxyEndpoint;
    }
    return await fetch(url, { headers, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
