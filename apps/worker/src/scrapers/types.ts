import {
  ChannelSyncStatus,
  parseSearchSubQueries,
  SourcePlatform,
} from '@signal/shared';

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
  sessionCookies?: SessionCookiesConfig;
  monitoredAppIds?: string[];
  monitoredInstagramHandles?: string[];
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
  platformLabel: string,
  bodyText = ''
): { status: ChannelSyncStatus; message: string } | null {
  if (res.status === 401 || res.status === 403) {
    return {
      status: 'session_expired',
      message: `Error — Sesi ${platformLabel} kedaluwarsa atau ditolak (HTTP ${res.status}). Silakan hubungkan ulang akun di Pengaturan.`,
    };
  }
  if (res.status === 429) {
    return {
      status: 'rate_limited',
      message: `Rate-limit — ${platformLabel} membatasi permintaan sementara (HTTP 429). Coba lagi beberapa saat.`,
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
      message: `Error — Sesi ${platformLabel} kedaluwarsa (dialihkan ke halaman login). Silakan hubungkan ulang di Pengaturan.`,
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
      message: `Error — Sesi ${platformLabel} kedaluwarsa atau tertahan verifikasi/CAPTCHA. Perbarui cookie sesi di Pengaturan.`,
    };
  }

  if (lowerBody.includes('rate limit exceeded') || lowerBody.includes('please wait a few minutes')) {
    return {
      status: 'rate_limited',
      message: `Rate-limit — ${platformLabel} membatasi permintaan sementara.`,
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
  extraHeaders?: Record<string, string>
): Promise<Response> {
  const controller = new AbortController();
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
    return await fetch(url, { headers, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
