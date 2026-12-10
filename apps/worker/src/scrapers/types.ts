import {
  ChannelSyncStatus,
  KeywordScopeTargetAccount,
  KeywordScopeType,
  parseSearchSubQueries,
  SourcePlatform,
} from '@signal/shared';

export interface SessionCookiesConfig {
  twitter?: string;
  instagram?: string;
  tiktok?: string;
  threads?: string;
  facebook?: string;
}

export interface ScrapeAdapterContext {
  query: string;
  limit: number;
  userAgent: string;
  language: 'id' | 'en';
  proxyEndpoint?: string;
  sessionCookies?: SessionCookiesConfig;
  monitoredAppIds?: string[];
  monitoredInstagramHandles?: string[];
  scopeType?: KeywordScopeType;
  targetAccounts?: KeywordScopeTargetAccount[];
  postUrls?: string[];
  maxRating?: number | null;
  dateRangeDays?: 7 | 30 | 90 | null;
  excludeKeywords?: string[];
  keywordFilter?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  partialItems?: RawScrapedItem[];
  capturedSetCookies?: string[];
}

export class AdapterTimeoutError extends Error {
  constructor(message = 'Batas waktu penarikan data tercapai') {
    super(message);
    this.name = 'TimeoutError';
  }
}

export function isAbortOrTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'AbortError' || name === 'TimeoutError';
}

export function raceWithSignal<T>(
  promise: Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new AdapterTimeoutError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new AdapterTimeoutError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export interface RawScrapedItem {
  quote: string;
  author: string;
  source: SourcePlatform;
  channel?: string;
  externalId?: string;
  referenceUrl: string;
  likes?: number;
  shares?: number;
  comments?: number;
  interactions?: number;
  isVerified?: boolean;
  hasMedia?: boolean;
  isDirectTag?: boolean;
  mentionedAccount?: string;
  publishedAt?: string | number | Date;
  rating?: number;
}

export type ScrapedCandidate = RawScrapedItem;

export interface AdapterScrapeResult {
  items: RawScrapedItem[];
  status: ChannelSyncStatus;
  message: string;
}

export interface SourceAdapter {
  readonly key:
    | 'openalex'
    | 'x'
    | 'instagram'
    | 'tiktok'
    | 'threads'
    | 'facebook'
    | 'playstore';
  readonly platform: SourcePlatform;
  scrape(ctx: ScrapeAdapterContext): Promise<RawScrapedItem[]>;
  scrapeWithReport?(ctx: ScrapeAdapterContext): Promise<AdapterScrapeResult>;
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
  const subs = parseSearchSubQueries(query, undefined, 1);
  return subs[0] || query.trim();
}

export function extractSubQueries(query: string, maxTerms = 3): string[] {
  return parseSearchSubQueries(query, undefined, maxTerms);
}

export function inspectSocialResponse(
  res: Response,
  _platformLabel: string,
  bodyText = ''
): { status: ChannelSyncStatus; message: string } | null {
  if (res.status === 401 || res.status === 403) {
    return {
      status: 'session_expired',
      message:
        'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
    };
  }
  if (res.status === 429) {
    return {
      status: 'rate_limited',
      message:
        'Permintaan dibatasi sementara oleh platform. Coba lagi beberapa saat lagi.',
    };
  }

  const finalUrl = (res.url || '').toLowerCase();
  if (
    finalUrl.includes('/accounts/login') ||
    finalUrl.includes('/i/flow/login') ||
    finalUrl.includes('/login') ||
    finalUrl.includes('/challenge') ||
    finalUrl.includes('/checkpoint')
  ) {
    return {
      status: 'session_expired',
      message:
        'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
    };
  }

  const lowerBody = bodyText.toLowerCase();
  if (
    lowerBody.includes('"require_login":true') ||
    lowerBody.includes('checkpoint_required') ||
    lowerBody.includes('challenge_required') ||
    lowerBody.includes('loginpage') ||
    lowerBody.includes('verify you are human') ||
    lowerBody.includes('challenges.cloudflare.com') ||
    lowerBody.includes('arkoselabs')
  ) {
    return {
      status: 'session_expired',
      message:
        'Sesi login berakhir. Hubungkan ulang akun di Pengaturan > Sumber Data.',
    };
  }

  if (lowerBody.includes('rate limit exceeded') || lowerBody.includes('please wait a few minutes')) {
    return {
      status: 'rate_limited',
      message:
        'Permintaan dibatasi sementara oleh platform. Coba lagi beberapa saat lagi.',
    };
  }

  return null;
}

export async function fetchWithSessionCookie(
  url: string,
  cookie: string,
  userAgent: string,
  proxyEndpoint?: string,
  timeoutMs = 10000,
  extraHeaders?: Record<string, string>,
  parentSignal?: AbortSignal,
  capturedSetCookies?: string[]
): Promise<Response> {
  if (parentSignal?.aborted) {
    throw new AdapterTimeoutError();
  }
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      'User-Agent': userAgent,
      Accept: 'application/json, text/html;q=0.9, */*;q=0.8',
      Cookie: cookie,
      ...extraHeaders,
    };
    if (proxyEndpoint) {
      headers['X-Forwarded-Host-Proxy'] = proxyEndpoint;
    }
    const res = await fetch(url, { headers, signal: controller.signal });
    if (capturedSetCookies && typeof res.headers?.getSetCookie === 'function') {
      const incoming = res.headers.getSetCookie();
      if (incoming.length > 0) {
        capturedSetCookies.push(...incoming);
      }
    }
    return res;
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

export function mergeFallbackItems(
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
