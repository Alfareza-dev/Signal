export type StoredCookieSameSite = 'Strict' | 'Lax' | 'None';

export interface StoredSocialCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: StoredCookieSameSite;
  partitionKey?: string;
}

export interface ParsedSocialSession {
  isStructured: boolean;
  header: string;
  cookies: StoredSocialCookie[];
}

export const SIGNAL_COOKIES_V2_PREFIX = 'SIGNAL_COOKIES_V2:';

function normalizeSameSite(raw: unknown): StoredCookieSameSite {
  if (typeof raw !== 'string') return 'Lax';
  const lower = raw.trim().toLowerCase();
  if (lower === 'none' || lower === 'no_restriction') return 'None';
  if (lower === 'strict') return 'Strict';
  return 'Lax';
}

function sanitizeCookieRecord(
  input: unknown,
  defaultExpires: number
): StoredSocialCookie | null {
  if (!input || typeof input !== 'object') return null;
  const obj = input as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  const value = typeof obj.value === 'string' ? obj.value.trim() : '';
  const domain = typeof obj.domain === 'string' ? obj.domain.trim() : '';
  const path =
    typeof obj.path === 'string' && obj.path.trim().startsWith('/')
      ? obj.path.trim()
      : '/';
  if (!name || !value || /[\s\r\n]/.test(name) || !domain) return null;

  const rawExpires =
    typeof obj.expires === 'number'
      ? obj.expires
      : typeof obj.expirationDate === 'number'
        ? obj.expirationDate
        : undefined;
  const expires =
    typeof rawExpires === 'number' && Number.isFinite(rawExpires) && rawExpires > 0
      ? Math.floor(rawExpires)
      : defaultExpires;

  const sameSite = normalizeSameSite(obj.sameSite);
  const secure =
    sameSite === 'None' ? true : obj.secure !== false;
  const httpOnly = Boolean(obj.httpOnly);
  const partitionKey =
    typeof obj.partitionKey === 'string' && obj.partitionKey.trim()
      ? obj.partitionKey.trim()
      : undefined;

  return {
    name,
    value,
    domain,
    path,
    expires,
    httpOnly,
    secure,
    sameSite,
    ...(partitionKey ? { partitionKey } : {}),
  };
}

export function isStructuredSocialSession(raw: string | null | undefined): boolean {
  return typeof raw === 'string' && raw.trim().startsWith(SIGNAL_COOKIES_V2_PREFIX);
}

export function serializeStructuredCookies(
  cookies: StoredSocialCookie[]
): string {
  const defaultExpires = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
  const deduped = new Map<string, StoredSocialCookie>();
  for (const raw of cookies) {
    const clean = sanitizeCookieRecord(raw, defaultExpires);
    if (!clean) continue;
    deduped.set(`${clean.domain.toLowerCase()}:${clean.path}:${clean.name}`, clean);
  }
  return `${SIGNAL_COOKIES_V2_PREFIX}${JSON.stringify({
    v: 2,
    cookies: Array.from(deduped.values()),
  })}`;
}

export function buildCookieHeaderFromRecords(
  cookies: Pick<StoredSocialCookie, 'name' | 'value'>[]
): string {
  const jar = new Map<string, string>();
  for (const ck of cookies) {
    const name = ck.name?.trim();
    const val = ck.value?.trim();
    if (!name || !val) continue;
    jar.set(name, val);
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

export function parseStoredSocialSession(
  rawInput: string | null | undefined,
  fallbackDomains: string[] = []
): ParsedSocialSession {
  const raw = (rawInput || '').trim();
  if (!raw) {
    return { isStructured: false, header: '', cookies: [] };
  }

  const defaultExpires = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;

  if (raw.startsWith(SIGNAL_COOKIES_V2_PREFIX)) {
    const jsonStr = raw.slice(SIGNAL_COOKIES_V2_PREFIX.length).trim();
    try {
      const parsed = JSON.parse(jsonStr) as {
        v?: number;
        cookies?: unknown[];
      };
      if (Array.isArray(parsed?.cookies)) {
        const cleanCookies: StoredSocialCookie[] = [];
        for (const entry of parsed.cookies) {
          const clean = sanitizeCookieRecord(entry, defaultExpires);
          if (clean) cleanCookies.push(clean);
        }
        return {
          isStructured: true,
          header: buildCookieHeaderFromRecords(cleanCookies),
          cookies: cleanCookies,
        };
      }
    } catch {
      return { isStructured: false, header: '', cookies: [] };
    }
  }

  const headerPairs: Array<{ name: string; value: string }> = [];
  const seenNames = new Set<string>();
  for (const rawPart of raw.split(';')) {
    const trimmed = rawPart.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (!name || !value || /[\s\r\n]/.test(name)) continue;
    if (seenNames.has(name)) continue;
    seenNames.add(name);
    headerPairs.push({ name, value });
  }

  const expandedCookies: StoredSocialCookie[] = [];
  for (const pair of headerPairs) {
    for (const domain of fallbackDomains) {
      expandedCookies.push({
        name: pair.name,
        value: pair.value,
        domain,
        path: '/',
        expires: defaultExpires,
        httpOnly: false,
        secure: true,
        sameSite: 'Lax',
      });
    }
  }

  return {
    isStructured: false,
    header: buildCookieHeaderFromRecords(headerPairs),
    cookies: expandedCookies,
  };
}

export function extractCookieHeader(rawInput: string | null | undefined): string {
  return parseStoredSocialSession(rawInput).header;
}

export function extractCookieValue(
  rawInput: string | null | undefined,
  cookieName: string
): string | null {
  const target = cookieName.trim().toLowerCase();
  if (!target) return null;
  const header = extractCookieHeader(rawInput);
  if (!header) return null;
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = trimmed.slice(0, eqIdx).trim().toLowerCase();
    if (name === target) {
      const val = trimmed.slice(eqIdx + 1).trim();
      return val || null;
    }
  }
  return null;
}

export function mergeStoredSocialSession(
  existingRaw: string,
  setCookieHeaders: string[],
  updatedCookies?: StoredSocialCookie[]
): string {
  const parsed = parseStoredSocialSession(existingRaw);

  if (parsed.isStructured || (updatedCookies && updatedCookies.length > 0)) {
    const defaultExpires = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
    const byKey = new Map<string, StoredSocialCookie>();
    for (const ck of parsed.cookies) {
      byKey.set(`${ck.domain.toLowerCase()}:${ck.path}:${ck.name}`, ck);
    }
    if (!parsed.isStructured && parsed.header && updatedCookies && updatedCookies.length > 0) {
      const primaryDomain =
        updatedCookies.find((c) => c.domain.startsWith('.'))?.domain ||
        updatedCookies[0]?.domain;
      if (primaryDomain) {
        for (const part of parsed.header.split(';')) {
          const trimmed = part.trim();
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx <= 0) continue;
          const name = trimmed.slice(0, eqIdx).trim();
          const val = trimmed.slice(eqIdx + 1).trim();
          if (!name || !val) continue;
          const k = `${primaryDomain.toLowerCase()}:/:${name}`;
          if (!byKey.has(k)) {
            byKey.set(k, {
              name,
              value: val,
              domain: primaryDomain,
              path: '/',
              expires: defaultExpires,
              httpOnly: false,
              secure: true,
              sameSite: 'Lax',
            });
          }
        }
      }
    }
    if (updatedCookies) {
      for (const rawCk of updatedCookies) {
        const clean = sanitizeCookieRecord(rawCk, defaultExpires);
        if (!clean) continue;
        byKey.set(`${clean.domain.toLowerCase()}:${clean.path}:${clean.name}`, clean);
      }
    }
    for (const header of setCookieHeaders) {
      const segments = header.split(';').map((s) => s.trim()).filter(Boolean);
      const first = segments[0];
      if (!first) continue;
      const eqIdx = first.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = first.slice(0, eqIdx).trim();
      const val = first.slice(eqIdx + 1).trim();
      const lower = header.toLowerCase();
      if (!name || !val || val === 'deleted' || lower.includes('max-age=0')) {
        continue;
      }
      const existingMatch = Array.from(byKey.values()).find((c) => c.name === name);
      if (existingMatch) {
        byKey.set(
          `${existingMatch.domain.toLowerCase()}:${existingMatch.path}:${existingMatch.name}`,
          { ...existingMatch, value: val }
        );
      }
    }
    const mergedList = Array.from(byKey.values());
    if (mergedList.length > 0) {
      return serializeStructuredCookies(mergedList);
    }
  }

  const jar = new Map<string, string>();
  for (const part of parsed.header.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (name && val) jar.set(name, val);
  }
  for (const header of setCookieHeaders) {
    const firstSegment = header.split(';')[0]?.trim();
    if (!firstSegment) continue;
    const eqIdx = firstSegment.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = firstSegment.slice(0, eqIdx).trim();
    const val = firstSegment.slice(eqIdx + 1).trim();
    const lowerHeader = header.toLowerCase();
    if (!val || val === 'deleted' || lowerHeader.includes('max-age=0')) {
      continue;
    }
    if (name) jar.set(name, val);
  }
  return Array.from(jar.entries())
    .map(([name, val]) => `${name}=${val}`)
    .join('; ');
}
