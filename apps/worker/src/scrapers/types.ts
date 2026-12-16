import {
  ChannelSyncStatus,
  extractCookieHeader,
  KeywordScopeTargetAccount,
  KeywordScopeType,
  parseSearchSubQueries,
  SourcePlatform,
  StoredSocialCookie,
} from '@signal/shared';
import { request as playwrightRequest } from 'playwright';
import { parseProxyConfig } from '../common/browser-launcher';

export interface PlaywrightSessionPoolLike {
  closeAll(): Promise<void>;
  release?(context: unknown, page?: unknown): Promise<void>;
}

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
  brandAnchors?: string[];
  projectTitle?: string;
  projectDescription?: string;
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
  capturedPlaywrightCookies?: StoredSocialCookie[];
  sessionPool?: PlaywrightSessionPoolLike;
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
  retryAfterMs?: number;
  extractionStrategy?: string;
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
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
];

export function sanitizeDesktopUserAgent(ua?: string): string {
  const cleaned = (ua || '').replace(/HeadlessChrome\/\S*/gi, 'Chrome/136.0.0.0').trim();
  if (!cleaned || /headless/i.test(cleaned)) {
    return USER_AGENTS[0];
  }
  return cleaned;
}

export function parseCompactCount(
  raw: string | number | null | undefined
): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
  }
  if (!raw) return 0;
  const cleaned = String(raw).trim().toLowerCase().replace(/\u00a0/g, ' ');
  const m = cleaned.match(
    /(\d+(?:[.,]\d+)?)\s*(k|m|b|rb|ribu|jt|juta|miliar)?\b/i
  );
  if (!m) return 0;
  let numStr = m[1];
  const suffix = (m[2] || '').toLowerCase();
  let multiplier = 1;
  if (suffix === 'k' || suffix === 'rb' || suffix === 'ribu') {
    multiplier = 1_000;
  } else if (suffix === 'm' || suffix === 'jt' || suffix === 'juta') {
    multiplier = 1_000_000;
  } else if (suffix === 'b' || suffix === 'miliar') {
    multiplier = 1_000_000_000;
  }

  if (multiplier > 1) {
    numStr = numStr.replace(',', '.');
  } else if (/^\d{1,3}(?:[.,]\d{3})+$/.test(numStr)) {
    numStr = numStr.replace(/[.,]/g, '');
  } else {
    numStr = numStr.replace(',', '.');
  }

  const parsed = Number.parseFloat(numStr);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.round(parsed * multiplier));
}

export function pickUserAgent(rotate: boolean, index = 0): string {
  if (!rotate) return USER_AGENTS[0];
  return USER_AGENTS[index % USER_AGENTS.length];
}

const GENERIC_PROJECT_TOKENS = new Set([
  'halo',
  'hello',
  'hai',
  'keluhan',
  'komplain',
  'kepuasan',
  'pengalaman',
  'persepsi',
  'perilaku',
  'kebutuhan',
  'pengguna',
  'pelanggan',
  'customer',
  'review',
  'ulasan',
  'feedback',
  'insight',
  'discovery',
  'saat',
  'tentang',
  'terhadap',
  'riset',
  'research',
  'project',
  'proyek',
  'uxr',
  'signal',
  'aplikasi',
  'app',
  'kendala',
  'masalah',
  'problem',
  'error',
  'bug',
  'login',
  'otp',
  'gagal',
  'susah',
  'testing',
  'test',
  'qa',
  'live',
  'audit',
  'demo',
  'sample',
  'analisis',
  'analisa',
  'evaluasi',
  'studi',
  'study',
  'versi',
  'data',
  'untuk',
  'yang',
  'dan',
  'atau',
  'dari',
  'pada',
  'tentang',
  'pengguna',
  'user',
  'fitur',
  'layanan',
  'mini',
  'web',
  'webapp',
  'website',
  'site',
  'mobile',
  'platform',
  'sistem',
  'system',
  'tool',
  'tools',
  'digital',
  'online',
  'software',
  'produk',
  'product',
  'dashboard',
  'portal',
  'gamifikasi',
  'gamification',
  'belajar',
  'pelajar',
  'siswa',
  'mahasiswa',
  'murid',
  'sekolah',
  'kuliah',
  'edukasi',
  'education',
  'learning',
  'fokus',
  'focus',
  'produktivitas',
  'productivity',
  'kebiasaan',
  'habit',
  'bagi',
  'buat',
  'bikin',
  'baru',
  'utama',
  'mandiri',
  'ringan',
  'sederhana',
  'simple',
  'smart',
  'pintar',
  'cerdas',
  'mudah',
  'cepat',
  'gratis',
  'free',
  'indonesia',
  'indo',
]);

export function normalizeBrandHandleToAnchor(raw: string): string {
  const clean = raw
    .replace(/^@+/, '')
    .replace(/\s*\(.*?\)\s*$/, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (clean.length < 2 || clean.length > 36) return '';
  if (/^[a-z0-9_]+(\.[a-z0-9_]+)+$/i.test(clean)) return '';
  let firstWord = clean.split(/\s+/)[0] || clean;
  // Strip common Indonesian/brand social handle suffixes: gojekindonesia -> gojek, bankbcaofficial -> bankbca
  const stripped = firstWord
    .replace(/(?:indonesia|official|support|helpdesk|care|app|id)$/i, '')
    .trim();
  if (stripped.length >= 3 && firstWord.length >= 6) {
    firstWord = stripped;
  }
  if (firstWord.length < 2 || GENERIC_PROJECT_TOKENS.has(firstWord.toLowerCase())) {
    return '';
  }
  return firstWord;
}

export function extractSmartBrandAnchors(input: {
  targetAccounts?: KeywordScopeTargetAccount[];
  monitoredHandles?: string[];
  projectTitle?: string;
  /** Explicit "Produk / brand target" aliases from the project; always first. */
  brandKeywords?: string[];
  /**
   * Project text (title, description, keyword). Workspace-wide monitored handles are only used
   * when their brand appears here, so @gojekindonesia never steers a DANA project.
   */
  relevanceText?: string;
}): string[] {
  const anchors: string[] = [];
  const seen = new Set<string>();
  const pushAnchor = (raw: string) => {
    const firstWord = normalizeBrandHandleToAnchor(raw);
    if (!firstWord) return;
    const key = firstWord.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      anchors.push(firstWord);
    }
  };

  for (const brand of input.brandKeywords || []) {
    const clean = brand.replace(/^@+/, '').trim();
    if (clean.length < 2) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      anchors.push(clean);
    }
  }
  for (const acc of input.targetAccounts || []) {
    if (acc.displayName) pushAnchor(acc.displayName);
    if (acc.identifier) pushAnchor(acc.identifier);
  }
  // Prefer clean human brand names from projectTitle before noisy social handles
  if (input.projectTitle) {
    const tokens = input.projectTitle
      .replace(/[^a-zA-Z0-9À-ÖØ-öø-ÿ\s-]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !GENERIC_PROJECT_TOKENS.has(t.toLowerCase()));
    for (const tok of tokens.slice(0, 2)) {
      pushAnchor(tok);
    }
  }
  const relevanceText =
    input.relevanceText !== undefined
      ? input.relevanceText.toLowerCase().replace(/[^a-z0-9\s]/g, ' ')
      : null;
  for (const h of input.monitoredHandles || []) {
    if (relevanceText !== null) {
      const anchor = normalizeBrandHandleToAnchor(h).toLowerCase();
      if (!anchor || !new RegExp(`(?:^|\\s)${anchor.replace(/[^a-z0-9]/g, '')}`).test(relevanceText)) {
        continue;
      }
    }
    pushAnchor(h);
  }

  return anchors.slice(0, 3);
}

export function expandTermsWithBrand(
  terms: string[],
  brandAnchors?: string[],
  maxTerms = 4
): string[] {
  const cleanTerms = Array.from(
    new Set(terms.map((t) => t.trim()).filter(Boolean))
  );
  if (!brandAnchors || brandAnchors.length === 0) {
    return cleanTerms.slice(0, maxTerms);
  }

  const out: string[] = [];
  const seen = new Set<string>();
  const pushTerm = (t: string) => {
    const norm = t.replace(/\s+/g, ' ').trim();
    const key = norm.toLowerCase();
    if (!norm || seen.has(key)) return;
    seen.add(key);
    out.push(norm);
  };

  const primaryBrand = brandAnchors[0];
  for (const term of cleanTerms) {
    const lower = term.toLowerCase();
    const alreadyHasBrand = brandAnchors.some((b) => {
      const bn = b.toLowerCase();
      return lower.includes(bn) || (bn.length >= 4 && lower.includes(bn.slice(0, 4)));
    });
    if (!alreadyHasBrand && primaryBrand) {
      pushTerm(`${primaryBrand} ${term}`);
    }
    pushTerm(term);
  }
  return out.slice(0, maxTerms);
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
    const cookieHeader = extractCookieHeader(cookie);
    const headers: Record<string, string> = {
      'User-Agent': userAgent,
      Accept: 'application/json, text/html;q=0.9, */*;q=0.8',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...extraHeaders,
    };

    const parsedProxy = parseProxyConfig(proxyEndpoint);
    if (parsedProxy) {
      const apiCtx = await playwrightRequest.newContext({
        proxy: parsedProxy,
        timeout: timeoutMs,
        extraHTTPHeaders: headers,
      });
      try {
        const pwRes = await raceWithSignal(
          apiCtx.get(url, { timeout: timeoutMs }),
          controller.signal
        );
        const bodyBuf = await pwRes.body();
        const resHeaders = new Headers();
        for (const h of pwRes.headersArray()) {
          resHeaders.append(h.name, h.value);
          if (capturedSetCookies && h.name.toLowerCase() === 'set-cookie') {
            capturedSetCookies.push(h.value);
          }
        }
        const wrapped = new Response(new Uint8Array(bodyBuf), {
          status: pwRes.status(),
          statusText: pwRes.statusText(),
          headers: resHeaders,
        });
        Object.defineProperty(wrapped, 'url', {
          value: pwRes.url(),
          configurable: true,
        });
        return wrapped;
      } finally {
        await apiCtx.dispose().catch(() => undefined);
      }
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
