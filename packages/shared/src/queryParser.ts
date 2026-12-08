import { SourcePlatform, WorkspaceSettings } from './types';

/**
 * Splits boolean search queries (especially OR-separated multi-term queries
 * such as `"biaya admin" OR "potongan saldo"`) into clean sub-queries suitable
 * for Play Store and social media search endpoints that reject boolean syntax.
 */
export function parseSearchSubQueries(
  rawQuery: string,
  operator?: 'AND' | 'OR',
  maxTerms = 4
): string[] {
  const { cleanedQuery } = validateKeywordQuery(rawQuery);
  const trimmed = (cleanedQuery || rawQuery || '').trim();
  if (!trimmed) return [];

  // Split by explicit OR outside or inside parentheses
  const orSegments = trimmed
    .split(/\s+OR\s+/i)
    .map((segment) =>
      segment
        .replace(/[()"]/g, ' ')
        .replace(/\s+AND\s+/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const term of orSegments) {
    const key = term.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(term);
    }
    if (unique.length >= maxTerms) break;
  }

  if (unique.length > 0) return unique;

  const fallback = trimmed
    .replace(/[()"]/g, ' ')
    .replace(/\s+(?:AND|OR)\s+/gi, operator === 'AND' ? ' ' : ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return fallback ? [fallback] : [];
}

/**
 * Extracts sub-queries for OpenAlex `/works?search=...` while preserving double quotes
 * (e.g. `"biaya admin"`) so OpenAlex performs exact-phrase matching instead of broad single-word matching.
 */
export function parseOpenAlexSearchQueries(
  rawQuery: string,
  maxTerms = 3
): string[] {
  const { cleanedQuery } = validateKeywordQuery(rawQuery);
  const source = cleanedQuery || (rawQuery || '').trim();
  if (!source) return [];

  const orSegments = source
    .split(/\s+OR\s+/i)
    .map((segment) =>
      segment
        .replace(/[()]/g, ' ')
        .replace(/\s+AND\s+/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const term of orSegments) {
    const key = term.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(term);
    }
    if (unique.length >= maxTerms) break;
  }

  return unique;
}

export interface KeywordValidationResult {
  isValid: boolean;
  errorMessage?: string;
  strayTokens: string[];
  cleanedQuery: string;
}

const SINGLE_LETTER_REGEX = /^[a-zA-Z\u00C0-\u024F\u1E00-\u1EFF]$/;
const KEYWORD_MIN_LENGTH_ERROR =
  'Kata kunci minimal 3 karakter agar hasil riset tetap relevan.';

/**
 * Validates keyword query hygiene:
 * - Rejects queries whose meaningful text (excluding quotes, parens, AND/OR, punctuation)
 *   has fewer than 3 alphanumeric characters (or is only punctuation / 1-2 digits).
 * - Detects standalone 1-letter stray tokens (e.g., `r` in `"biaya admin" r`)
 *   and produces a `cleanedQuery` with those stray tokens removed.
 */
export function validateKeywordQuery(rawQuery: string): KeywordValidationResult {
  const input = (rawQuery || '').trim();
  if (!input) {
    return {
      isValid: false,
      errorMessage: KEYWORD_MIN_LENGTH_ERROR,
      strayTokens: [],
      cleanedQuery: '',
    };
  }

  type Part =
    | { kind: 'quoted'; value: string }
    | { kind: 'paren'; value: '(' | ')' }
    | { kind: 'op'; value: 'AND' | 'OR' }
    | { kind: 'word'; value: string };

  const parts: Part[] = [];
  const strayTokens: string[] = [];
  const seenStray = new Set<string>();

  const pushStray = (tok: string) => {
    if (!seenStray.has(tok)) {
      seenStray.add(tok);
      strayTokens.push(tok);
    }
  };

  // Tokenize into quoted segments and unquoted chunks
  const segmentRegex = /"([^"]*)"|([^"]+)/g;
  let match: RegExpExecArray | null;
  while ((match = segmentRegex.exec(input)) !== null) {
    if (match[1] !== undefined) {
      const inner = match[1].trim();
      if (!inner) continue;
      if (SINGLE_LETTER_REGEX.test(inner)) {
        pushStray(inner);
      } else {
        parts.push({ kind: 'quoted', value: `"${inner}"` });
      }
    } else if (match[2] !== undefined) {
      const tokens = match[2].split(/(\s+|[()])/).filter((t) => t && !/^\s+$/.test(t));
      for (const tok of tokens) {
        if (tok === '(' || tok === ')') {
          parts.push({ kind: 'paren', value: tok });
        } else if (/^(?:AND|OR)$/i.test(tok)) {
          parts.push({ kind: 'op', value: tok.toUpperCase() as 'AND' | 'OR' });
        } else if (SINGLE_LETTER_REGEX.test(tok)) {
          pushStray(tok);
        } else {
          parts.push({ kind: 'word', value: tok });
        }
      }
    }
  }

  // Clean dangling operators and empty parentheses iteratively
  let changed = true;
  let cleaned = parts;
  while (changed) {
    changed = false;
    const next: Part[] = [];
    for (let i = 0; i < cleaned.length; i++) {
      const cur = cleaned[i];
      const prev = next[next.length - 1];

      // Drop empty `()`
      if (
        cur.kind === 'paren' &&
        cur.value === ')' &&
        prev?.kind === 'paren' &&
        prev.value === '('
      ) {
        next.pop();
        changed = true;
        continue;
      }

      if (cur.kind === 'op') {
        // Leading operator or right after '(' or consecutive operators
        if (!prev || prev.kind === 'op' || (prev.kind === 'paren' && prev.value === '(')) {
          changed = true;
          continue;
        }
      }

      // Trailing operator right before ')'
      if (cur.kind === 'paren' && cur.value === ')' && prev?.kind === 'op') {
        next.pop();
        changed = true;
      }

      next.push(cur);
    }
    while (next.length > 0 && next[next.length - 1].kind === 'op') {
      next.pop();
      changed = true;
    }
    cleaned = next;
  }

  // Unwrap redundant outer parentheses when there is no top-level OR/AND inside
  while (
    cleaned.length >= 2 &&
    cleaned[0].kind === 'paren' &&
    cleaned[0].value === '(' &&
    cleaned[cleaned.length - 1].kind === 'paren' &&
    cleaned[cleaned.length - 1].value === ')'
  ) {
    let depth = 0;
    let wrapsWhole = true;
    let hasTopLevelOp = false;
    for (let i = 0; i < cleaned.length; i++) {
      const p = cleaned[i];
      if (p.kind === 'paren') {
        depth += p.value === '(' ? 1 : -1;
        if (depth === 0 && i < cleaned.length - 1) {
          wrapsWhole = false;
          break;
        }
      } else if (depth === 1 && p.kind === 'op') {
        hasTopLevelOp = true;
      }
    }
    if (wrapsWhole && !hasTopLevelOp) {
      cleaned = cleaned.slice(1, -1);
    } else {
      break;
    }
  }

  let cleanedQuery = '';
  for (let i = 0; i < cleaned.length; i++) {
    const cur = cleaned[i];
    const prev = cleaned[i - 1];
    if (
      prev &&
      !(prev.kind === 'paren' && prev.value === '(') &&
      !(cur.kind === 'paren' && cur.value === ')')
    ) {
      cleanedQuery += ' ';
    }
    cleanedQuery += cur.value;
  }
  cleanedQuery = cleanedQuery.trim();

  const meaningfulText = cleaned
    .filter((p) => p.kind === 'quoted' || p.kind === 'word')
    .map((p) => (p.kind === 'quoted' ? p.value.slice(1, -1) : p.value))
    .join(' ');
  const alnumChars = meaningfulText.replace(
    /[^a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF]/g,
    ''
  );

  if (alnumChars.length < 3) {
    return {
      isValid: false,
      errorMessage: KEYWORD_MIN_LENGTH_ERROR,
      strayTokens,
      cleanedQuery,
    };
  }

  return {
    isValid: true,
    strayTokens,
    cleanedQuery,
  };
}

/**
 * Extracts core search words (>= 3 alphanumeric characters) from a query string
 * for worker relevance gating across channels.
 */
export function extractCoreQueryTerms(rawQuery: string): string[] {
  const { cleanedQuery } = validateKeywordQuery(rawQuery);
  const source = cleanedQuery || (rawQuery || '').trim();
  const stripped = source
    .replace(/[()"']/g, ' ')
    .replace(/\b(?:AND|OR)\b/gi, ' ');

  const rawTokens = stripped
    .split(/[\s,;/|]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  const terms: string[] = [];
  const seen = new Set<string>();
  const addTerm = (t: string) => {
    const clean = t.replace(/^[^a-z0-9\u00C0-\u024F\u1E00-\u1EFF]+|[^a-z0-9\u00C0-\u024F\u1E00-\u1EFF]+$/gi, '');
    if (clean.length >= 3 && !seen.has(clean)) {
      seen.add(clean);
      terms.push(clean);
    }
  };

  for (const tok of rawTokens) {
    addTerm(tok);
    if (tok.includes('-')) {
      for (const sub of tok.split('-')) {
        addTerm(sub);
      }
    }
  }
  return terms;
}

export function matchesCoreQueryTerms(
  content: string,
  coreTerms: string[]
): boolean {
  if (coreTerms.length === 0) return true;
  const normalized = (content || '').toLowerCase();
  if (!normalized) return false;
  return coreTerms.some((term) => normalized.includes(term));
}

export interface ChannelReadinessInfo {
  ready: boolean;
  reason: 'free_ready' | 'session_active' | 'unauthenticated' | 'disabled';
  badgeLabel: string;
}

export function getChannelReadiness(
  source: SourcePlatform,
  settings?: Partial<WorkspaceSettings> & { apifyApiToken?: string }
): ChannelReadinessInfo {
  const enabled = settings?.enabledSources;
  if (source === 'Play Store') {
    if (enabled && enabled.playStore === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return { ready: true, reason: 'free_ready', badgeLabel: 'Akses Publik · Siap' };
  }
  if (source === 'Jurnal (OpenAlex)') {
    if (enabled && enabled.openAlex === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return { ready: true, reason: 'free_ready', badgeLabel: 'Akses Publik · Siap' };
  }

  const cookies = settings?.sessionCookies || {};
  const hasApify = Boolean(settings?.apifyApiToken?.trim());

  if (source === 'X / Twitter') {
    if (enabled && enabled.twitter === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return cookies.twitter?.trim() || hasApify
      ? { ready: true, reason: 'session_active', badgeLabel: 'Akun Terhubung · Siap' }
      : { ready: false, reason: 'unauthenticated', badgeLabel: 'Perlu Login Akun' };
  }
  if (source === 'Instagram') {
    if (enabled && enabled.instagram === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return cookies.instagram?.trim() || hasApify
      ? { ready: true, reason: 'session_active', badgeLabel: 'Akun Terhubung · Siap' }
      : { ready: false, reason: 'unauthenticated', badgeLabel: 'Perlu Login Akun' };
  }
  if (source === 'TikTok') {
    if (enabled && enabled.tiktok === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return cookies.tiktok?.trim() || hasApify
      ? { ready: true, reason: 'session_active', badgeLabel: 'Akun Terhubung · Siap' }
      : { ready: false, reason: 'unauthenticated', badgeLabel: 'Perlu Login Akun' };
  }
  if (source === 'Threads') {
    if (enabled && enabled.threads === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return cookies.threads?.trim() || hasApify
      ? { ready: true, reason: 'session_active', badgeLabel: 'Akun Terhubung · Siap' }
      : { ready: false, reason: 'unauthenticated', badgeLabel: 'Perlu Login Akun' };
  }

  return { ready: true, reason: 'free_ready', badgeLabel: 'Siap' };
}
