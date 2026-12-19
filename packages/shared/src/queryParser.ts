import {
  KeywordScopeConfig,
  KeywordScopeTargetAccount,
  KeywordScopeType,
  SocialPlatformKey,
  SourcePlatform,
  WorkspaceSettings,
} from './types';

/**
 * Splits boolean search queries (especially OR-separated multi-term queries
 * such as `"biaya admin" OR "potongan saldo"`) into clean sub-queries suitable
 * for Play Store and social media search endpoints that reject boolean syntax.
 */
export function parseSearchSubQueries(
  rawQuery: string,
  operator: 'AND' | 'OR' = 'OR',
  maxTerms = 4
): string[] {
  const { cleanedQuery } = validateKeywordQuery(rawQuery);
  const trimmed = (cleanedQuery || rawQuery || '').trim();
  if (!trimmed) return [];

  const cleanTerm = (segment: string) =>
    segment
      .replace(/[()"]/g, ' ')
      .replace(/\s+AND\s+/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const hasExplicitOr = /\s+OR\s+/i.test(trimmed);
  if (operator === 'AND' && !hasExplicitOr) {
    const andParts = trimmed
      .split(/\s*,\s*|\s+AND\s+/i)
      .map(cleanTerm)
      .filter(Boolean);
    const combined = Array.from(new Set(andParts)).slice(0, maxTerms).join(' ');
    return combined ? [combined] : [];
  }

  // Split by explicit OR or comma separators into clean sub-queries
  const orSegments = trimmed
    .split(/\s+OR\s+|\s*,\s*/i)
    .map(cleanTerm)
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
    .replace(/\s+(?:AND|OR)\s+/gi, ' ')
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

const UXR_CONTEXT_SYNONYM_GROUPS: string[][] = [
  [
    'login',
    'log in',
    'signin',
    'sign in',
    'masuk akun',
    'gagal masuk',
    'tidak bisa masuk',
    'gak bisa masuk',
    'ga bisa masuk',
    'gabisa masuk',
    'dikeluarkan',
    'logout',
    'log out',
    'akses akun',
    'autentikasi',
    'otp',
    'verifikasi',
  ],
  [
    'susah',
    'sulit',
    'gagal',
    'error',
    'eror',
    'kendala',
    'masalah',
    'bermasalah',
    'gangguan',
    'ribet',
    'tidak bisa',
    'tak bisa',
    'ga bisa',
    'gak bisa',
    'gabisa',
    'nggak bisa',
    'macet',
    'stuck',
    'trouble',
  ],
  ['lemot', 'lambat', 'lelet', 'ngelag', 'lag', 'loading', 'pending', 'freeze', 'berat'],
  ['bug', 'crash', 'force close', 'hang', 'macet', 'blank', 'mental', 'keluar sendiri'],
  ['otp', 'kode otp', 'kode verifikasi', 'verifikasi', 'sms otp', 'pin otp'],
  [
    'saldo',
    'uang',
    'dana',
    'balance',
    'topup',
    'top up',
    'refund',
    'dompet',
  ],
  ['terpotong', 'kepotong', 'potong', 'hilang', 'berkurang', 'raib', 'kurang'],
  ['bayar', 'pembayaran', 'transaksi', 'qris', 'checkout', 'transfer', 'payment'],
  ['daftar', 'registrasi', 'register', 'signup', 'sign up', 'buat akun'],
  ['mahal', 'biaya', 'tarif', 'ongkir', 'potongan', 'admin', 'harga'],
  ['cs', 'customer service', 'bantuan', 'komplain', 'lapor', 'respon', 'support'],
  ['update', 'pembaruan', 'upgrade', 'versi', 'terbaru'],
  ['iklan', 'ads', 'advertisement', 'adverts', 'promosi iklan'],
  ['streak', 'beruntun', 'runtunan', 'day streak'],
  ['energi', 'energy', 'baterai', 'batre', 'battery'],
];

function stripIndonesianAffix(token: string): string {
  let t = token.toLowerCase().trim();
  if (t.length <= 4) return t;
  t = t.replace(/^(?:meng|meny|mem|men|me|ter|ber|per|di|ke|se)/, '');
  if (t.length > 4) {
    t = t.replace(/(?:nya|kan|an)$/, '');
  }
  return t;
}

export function expandContextTermsWithSynonyms(coreTerms: string[]): string[] {
  const expanded = new Set<string>();
  for (const raw of coreTerms) {
    const clean = (raw || '').trim().toLowerCase();
    if (!clean) continue;
    expanded.add(clean);
    const stem = stripIndonesianAffix(clean);
    if (stem.length >= 3) expanded.add(stem);

    for (const group of UXR_CONTEXT_SYNONYM_GROUPS) {
      if (
        group.some(
          (alias) =>
            alias === clean ||
            alias.replace(/\s+/g, '') === clean ||
            (stem.length >= 3 && alias === stem)
        )
      ) {
        for (const alias of group) {
          expanded.add(alias);
        }
      }
    }
  }
  return Array.from(expanded);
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

const QUERY_RELEVANCE_STOPWORDS = new Set([
  'tidak',
  'tak',
  'bukan',
  'bisa',
  'dapat',
  'yang',
  'dari',
  'untuk',
  'dengan',
  'pada',
  'saat',
  'ketika',
  'akan',
  'juga',
  'sudah',
  'belum',
  'masih',
  'saya',
  'aku',
  'kami',
  'kita',
  'anda',
  'ini',
  'itu',
  'dan',
  'atau',
  'tapi',
  'tetapi',
  'karena',
  'kalau',
  'jika',
  'ada',
  'jadi',
  'terus',
  'selalu',
  'sering',
  'sangat',
  'banget',
  'aplikasi',
  'apk',
  'app',
  'apps',
  'the',
  'and',
  'for',
  'with',
  'not',
  'cant',
  'cannot',
]);

const GENERIC_PROBLEM_MODIFIERS = new Set([
  'gagal',
  'susah',
  'sulit',
  'error',
  'eror',
  'kendala',
  'masalah',
  'bermasalah',
  'gangguan',
  'trouble',
  'ribet',
  'rusak',
  'parah',
  'jelek',
  'buruk',
  'aneh',
  'kacau',
  'hilang',
  'sepi',
  'cepat',
  'bosan',
  'bosen',
  'malas',
  'males',
  'sendirian',
  'konsisten',
  // Quantity / intensity words: "iklan terlalu banyak" is about ads, not about "banyak".
  'habis',
  'abis',
  'terlalu',
  'banyak',
  'sedikit',
  'lama',
  'kurang',
  'lebih',
  'makin',
  'semakin',
  'sekali',
  'too',
  'many',
  'much',
  'more',
  'less',
  'very',
]);

function escapeQueryRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesTermSmart(
  normalized: string,
  compact: string,
  term: string
): boolean {
  const clean = (term || '').trim().toLowerCase();
  if (!clean) return false;
  // Require word boundaries for short terms (<= 4 chars) to avoid false hits like "lag" inside "lagi" or "cs" inside "docs"
  if (clean.length <= 4 && !clean.includes(' ')) {
    const re = new RegExp(
      `(?<![a-z0-9])${escapeQueryRegExp(clean)}(?![a-z0-9])`,
      'i'
    );
    return re.test(normalized);
  }
  if (normalized.includes(clean)) return true;
  if (clean.includes(' ') || clean.length >= 6) {
    return compact.includes(clean.replace(/\s+/g, ''));
  }
  return false;
}

/**
 * Context relevance check combining exact tokens, Indonesian-English UXR synonyms,
 * affixed stems, and target brand/account presence so valid user complaints are retained
 * while preventing brand-only, substring ("lag" in "lagi"), or modifier-only false positives.
 */
export function matchesExpandedContext(
  content: string,
  coreTerms: string[],
  targetBrands: string[] = []
): boolean {
  if (coreTerms.length === 0) return true;
  const normalized = (content || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!normalized) return false;

  const brandSet = new Set<string>();
  for (const b of targetBrands) {
    const clean = (b || '').trim().toLowerCase().replace(/^@+/, '');
    if (clean.length >= 2) {
      brandSet.add(clean);
      const stripped = clean
        .replace(/(?:indonesia|official|_id|\.id|care|support|app)$/i, '')
        .replace(/^(?:halo|hello|ask|cs)(?=[a-z0-9]{3,}$)/i, '')
        .trim();
      if (stripped.length >= 3) brandSet.add(stripped);
    }
  }

  // Separate problem/topic terms from pure brand tokens & generic stopwords
  let topicTerms = coreTerms.filter((t) => {
    const clean = (t || '').trim().toLowerCase();
    return (
      clean.length >= 3 &&
      !QUERY_RELEVANCE_STOPWORDS.has(clean) &&
      !brandSet.has(clean)
    );
  });

  // For OTP / verification queries like "otp tidak masuk", drop generic verb "masuk" so "orderan masuk" does not false-match
  if (
    topicTerms.length > 1 &&
    topicTerms.some((t) => t === 'otp' || t === 'verifikasi' || t === 'kode')
  ) {
    const filtered = topicTerms.filter((t) => t !== 'masuk');
    if (filtered.length > 0) topicTerms = filtered;
  }

  // When a query combines a generic failure modifier ("gagal", "susah", "error") with a specific topic ("login", "otp", "saldo"),
  // anchor relevance on the specific topic so unrelated failures (e.g. "susah dapat driver") don't flood "gagal login".
  const specificTopicTerms = topicTerms.filter(
    (t) => !GENERIC_PROBLEM_MODIFIERS.has(t)
  );
  const effectiveTerms =
    specificTopicTerms.length > 0
      ? specificTopicTerms
      : topicTerms.length > 0
        ? topicTerms
        : coreTerms;

  const compact = normalized.replace(/\s+/g, '');
  if (effectiveTerms.some((term) => matchesTermSmart(normalized, compact, term))) {
    return true;
  }

  const expandedTerms = expandContextTermsWithSynonyms(effectiveTerms);
  if (expandedTerms.some((term) => matchesTermSmart(normalized, compact, term))) {
    return true;
  }

  // Relax to brand + general UX issue signals ONLY when query has no specific problem/topic terms
  if (topicTerms.length === 0) {
    const mentionsBrand = Array.from(brandSet).some(
      (cleanBrand) => cleanBrand.length >= 2 && normalized.includes(cleanBrand)
    );
    if (mentionsBrand) {
      const uxIssueSignals = [
        'keluhan',
        'komplain',
        'tolong',
        'kenapa',
        'mengapa',
        'min',
        'admin',
        'bantu',
        'perbaiki',
        'aplikasi',
        'app',
        'akun',
        'fitur',
        'ribet',
        'rusak',
        'parah',
        'kecewa',
      ];
      if (uxIssueSignals.some((sig) => normalized.includes(sig))) {
        return true;
      }
    }
  }

  return false;
}

export interface ChannelReadinessInfo {
  ready: boolean;
  reason:
    | 'free_ready'
    | 'session_active'
    | 'rate_limited'
    | 'unauthenticated'
    | 'disabled';
  badgeLabel: string;
  cooldownUntil?: string | null;
}

const SOCIAL_CHANNEL_KEYS: Partial<Record<SourcePlatform, SocialPlatformKey>> = {
  'X / Twitter': 'twitter',
  Instagram: 'instagram',
  TikTok: 'tiktok',
  Threads: 'threads',
  Facebook: 'facebook',
};

export function getChannelReadiness(
  source: SourcePlatform,
  settings?: Partial<WorkspaceSettings> & { apifyApiToken?: string }
): ChannelReadinessInfo {
  const enabled = settings?.enabledSources;
  if (source === 'Play Store') {
    if (enabled && enabled.playStore === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return { ready: true, reason: 'free_ready', badgeLabel: 'Publik' };
  }
  if (source === 'Jurnal (OpenAlex)') {
    if (enabled && enabled.openAlex === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    return { ready: true, reason: 'free_ready', badgeLabel: 'Publik' };
  }

  const socialKey = SOCIAL_CHANNEL_KEYS[source];
  if (socialKey) {
    if (enabled && enabled[socialKey] === false) {
      return { ready: false, reason: 'disabled', badgeLabel: 'Nonaktif' };
    }
    const cookies = settings?.sessionCookies || {};
    const hasApify = Boolean(settings?.apifyApiToken?.trim());
    const acctState = settings?.socialAccountStates?.[socialKey];

    if (
      cookies[socialKey]?.trim() ||
      hasApify ||
      acctState?.status === 'active'
    ) {
      return { ready: true, reason: 'session_active', badgeLabel: 'Terhubung' };
    }
    if (acctState?.status === 'rate_limited') {
      const cooldownMs = acctState.cooldownUntil
        ? Date.parse(acctState.cooldownUntil)
        : NaN;
      if (!Number.isFinite(cooldownMs) || cooldownMs > Date.now()) {
        return {
          ready: false,
          reason: 'rate_limited',
          badgeLabel: 'Jeda Rate-Limit',
          cooldownUntil: acctState.cooldownUntil ?? null,
        };
      }
      return { ready: true, reason: 'session_active', badgeLabel: 'Terhubung' };
    }
    return {
      ready: false,
      reason: 'unauthenticated',
      badgeLabel: 'Perlu Login',
    };
  }

  return { ready: true, reason: 'free_ready', badgeLabel: 'Tersedia' };
}

const SOCIAL_SCOPED_SOURCES: SourcePlatform[] = [
  'X / Twitter',
  'Instagram',
  'TikTok',
  'Threads',
  'Facebook',
];

const CONTENT_SCOPED_SOURCES: SourcePlatform[] = [
  'Play Store',
  ...SOCIAL_SCOPED_SOURCES,
];

const GLOBAL_SCOPED_SOURCES: SourcePlatform[] = [
  'Play Store',
  'Jurnal (OpenAlex)',
  ...SOCIAL_SCOPED_SOURCES,
];

export function getAllowedSourcesForScope(
  scopeType?: KeywordScopeType | null
): SourcePlatform[] {
  if (scopeType === 'account_mentions') {
    return [...SOCIAL_SCOPED_SOURCES];
  }
  if (scopeType === 'account_content' || scopeType === 'post_urls') {
    return [...CONTENT_SCOPED_SOURCES];
  }
  return [...GLOBAL_SCOPED_SOURCES];
}

export function getDefaultSelectedSources(
  settings?: (Partial<WorkspaceSettings> & { apifyApiToken?: string }) | null,
  scopeType?: KeywordScopeType | null
): SourcePlatform[] {
  const allowed = getAllowedSourcesForScope(scopeType);
  const ready = allowed.filter((src) => {
    const readiness = getChannelReadiness(src, settings ?? undefined);
    return (
      readiness.ready &&
      (readiness.reason === 'free_ready' ||
        readiness.reason === 'session_active')
    );
  });
  // Academic papers rarely contain consumer complaints; keep OpenAlex opt-in so it does not
  // add off-topic results (e.g. "Dana Alokasi Khusus" for a DANA e-wallet study).
  const userVoice = ready.filter((src) => src !== 'Jurnal (OpenAlex)');
  if (userVoice.length > 0) return userVoice;
  if (ready.length > 0) return ready;
  return allowed.includes('Play Store') ? ['Play Store'] : [allowed[0]];
}

const VALID_SCOPE_TYPES = new Set<KeywordScopeType>([
  'global',
  'account_content',
  'account_mentions',
  'post_urls',
]);

export function normalizeKeywordScopeConfig(
  raw: unknown
): KeywordScopeConfig {
  const obj =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const rawScope =
    typeof obj.scopeType === 'string' &&
    VALID_SCOPE_TYPES.has(obj.scopeType as KeywordScopeType)
      ? (obj.scopeType as KeywordScopeType)
      : 'global';

  const targetAccounts: KeywordScopeTargetAccount[] = Array.isArray(
    obj.targetAccounts
  )
    ? obj.targetAccounts
        .filter(
          (item): item is Record<string, unknown> =>
            Boolean(item) && typeof item === 'object'
        )
        .map((item) => ({
          platform: (typeof item.platform === 'string'
            ? item.platform
            : 'Play Store') as SourcePlatform,
          identifier:
            typeof item.identifier === 'string' ? item.identifier.trim() : '',
          ...(typeof item.displayName === 'string' && item.displayName.trim()
            ? { displayName: item.displayName.trim() }
            : {}),
          ...(typeof item.avatarUrl === 'string' && item.avatarUrl.trim()
            ? { avatarUrl: item.avatarUrl.trim() }
            : {}),
        }))
        .filter((item) => item.identifier.length > 0)
    : [];

  const postUrls: string[] = Array.isArray(obj.postUrls)
    ? Array.from(
        new Set(
          obj.postUrls
            .filter((u): u is string => typeof u === 'string')
            .map((u) => u.trim())
            .filter((u) => /^https?:\/\//i.test(u))
        )
      )
    : [];

  const maxRating =
    typeof obj.maxRating === 'number' &&
    Number.isFinite(obj.maxRating) &&
    obj.maxRating >= 1 &&
    obj.maxRating <= 5
      ? Math.round(obj.maxRating)
      : null;

  const dateRangeDays =
    obj.dateRangeDays === 7 ||
    obj.dateRangeDays === 30 ||
    obj.dateRangeDays === 90
      ? obj.dateRangeDays
      : null;

  const excludeKeywords: string[] = Array.isArray(obj.excludeKeywords)
    ? Array.from(
        new Set(
          obj.excludeKeywords
            .filter((k): k is string => typeof k === 'string')
            .map((k) => k.trim().toLowerCase())
            .filter(Boolean)
        )
      )
    : [];

  const keywordFilter =
    typeof obj.keywordFilter === 'string' ? obj.keywordFilter.trim() : undefined;

  return {
    scopeType: rawScope,
    ...(targetAccounts.length > 0 ? { targetAccounts } : {}),
    ...(postUrls.length > 0 ? { postUrls } : {}),
    ...(maxRating !== null ? { maxRating } : { maxRating: null }),
    ...(dateRangeDays !== null
      ? { dateRangeDays }
      : { dateRangeDays: null }),
    ...(excludeKeywords.length > 0 ? { excludeKeywords } : {}),
    ...(keywordFilter !== undefined ? { keywordFilter } : {}),
  };
}

export function buildKeywordDisplayQuery(
  rawQuery: string | undefined,
  scope: KeywordScopeConfig
): { displayQuery: string; keywordFilter: string } {
  const trimmed = (rawQuery || '').trim();
  if (trimmed) {
    return { displayQuery: trimmed, keywordFilter: trimmed };
  }
  if (scope.scopeType === 'account_content' || scope.scopeType === 'account_mentions') {
    const firstTargets = (scope.targetAccounts || [])
      .slice(0, 2)
      .map((a) => a.identifier);
    const suffix =
      (scope.targetAccounts?.length || 0) > 2
        ? ` (+${(scope.targetAccounts?.length || 0) - 2})`
        : '';
    if (firstTargets.length > 0) {
      return {
        displayQuery: `${firstTargets.join(', ')}${suffix}`,
        keywordFilter: '',
      };
    }
  }
  if (scope.postUrls && scope.postUrls.length > 0) {
    return {
      displayQuery:
        scope.postUrls.length === 1
          ? scope.postUrls[0].slice(0, 80)
          : `${scope.postUrls.length} Tautan Postingan`,
      keywordFilter: '',
    };
  }
  return { displayQuery: '', keywordFilter: '' };
}

export function matchesExcludeKeywords(
  content: string,
  excludeKeywords?: string[]
): boolean {
  if (!excludeKeywords || excludeKeywords.length === 0) return false;
  const lower = (content || '').toLowerCase();
  if (!lower) return false;
  return excludeKeywords.some((ex) => {
    const clean = ex.trim().toLowerCase();
    return clean.length > 0 && lower.includes(clean);
  });
}

export function isWithinDateRange(
  dateInput: Date | string | number | undefined | null,
  dateRangeDays?: number | null
): boolean {
  if (!dateRangeDays || dateRangeDays <= 0) return true;
  if (dateInput === undefined || dateInput === null || dateInput === '') {
    return true;
  }

  let tsMs: number | null = null;
  if (dateInput instanceof Date) {
    tsMs = dateInput.getTime();
  } else if (typeof dateInput === 'number' && Number.isFinite(dateInput)) {
    tsMs = dateInput < 1e12 ? dateInput * 1000 : dateInput;
  } else if (typeof dateInput === 'string') {
    const parsed = Date.parse(dateInput.trim());
    if (!Number.isNaN(parsed)) {
      tsMs = parsed;
    }
  }

  if (tsMs === null || Number.isNaN(tsMs)) return true;
  const cutoff = Date.now() - dateRangeDays * 86_400_000;
  return tsMs >= cutoff;
}

const DOMAIN_ANCHOR_STOPWORDS = new Set([
  ...Array.from(QUERY_RELEVANCE_STOPWORDS),
  ...Array.from(GENERIC_PROBLEM_MODIFIERS),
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
  'riset',
  'research',
  'project',
  'proyek',
  'uxr',
  'signal',
  'studi',
  'kasus',
  'evaluasi',
  'audit',
  'analisis',
  'analisa',
  'fitur',
  'layanan',
  'pengguna',
  'user',
  'users',
  'versi',
  'data',
  'baru',
  'utama',
  'bagi',
  'buat',
  'bikin',
  'tentang',
  'dari',
  'pada',
  'dalam',
  'tanpa',
  'agar',
  'supaya',
  'bisa',
  'lebih',
  'mudah',
  'ringan',
  'sederhana',
  'simple',
  'smart',
  'gratis',
  'free',
  'indonesia',
  'indo',
  'test',
  'testing',
  'demo',
  'sample',
  'live',
  // Generic Indonesian words that appear in almost any post; as anchors they let unrelated content through.
  'keluhan',
  'mengeluh',
  'komplain',
  'kendala',
  'saat',
  'ketika',
  'waktu',
  'lama',
  'sering',
  'selalu',
  'banyak',
  'sedikit',
  'datang',
  'pesan',
  'mau',
  'ingin',
  'harus',
  'masih',
  'sudah',
  'belum',
  'juga',
  'yang',
  'untuk',
  'dengan',
  'atau',
  'serta',
  'para',
  'orang',
  'hari',
  'apa',
  'top',
  'cara',
  'proses',
  'pakai',
  'menggunakan',
  'penggunaan',
  'pelanggan',
  'customer',
  'konsumen',
  'aplikasi',
  'app',
  'apps',
]);

const DOMAIN_SYNONYM_CLUSTERS: Record<string, string[]> = {
  education: [
    'belajar',
    'pelajar',
    'gamifikasi',
    'gamification',
    'sekolah',
    'kuliah',
    'mahasiswa',
    'siswa',
    'murid',
    'kampus',
    'ujian',
    'utbk',
    'snbt',
    'skripsi',
    'tugas',
    'pr',
    'fokus',
    'study',
    'studytwt',
    'student',
    'students',
    'learning',
    'learner',
    'learners',
    'education',
    'educational',
    'edukasi',
    'bimbel',
    'kursus',
    'les',
    'materi',
    'soal',
    'latsol',
    'tryout',
    'try out',
    'kuis',
    'quiz',
    'flashcard',
    'pomodoro',
    'duolingo',
    'streak',
    'ruangguru',
    'pahamify',
    'zenius',
    'bangsoal',
    'brainly',
    'quizlet',
    'anki',
    'notion',
    'self study',
    'otodidak',
    'hafal',
    'ngafal',
    'remed',
    'remedial',
    'ielts',
    'toefl',
    'jlpt',
    'hsk',
    'kosakata',
    'vocab',
    'kanji',
    'matematika',
    'bahasa',
    'academic',
    'school',
    'university',
    'college',
    'exam',
    'homework',
    'spaced repetition',
    'motivation',
  ],
  fintech: [
    'bank',
    'banking',
    'mbanking',
    'mobile banking',
    'transfer',
    'qris',
    'saldo',
    'rekening',
    'pin',
    'otp',
    'verifikasi',
    'transaksi',
    'bayar',
    'pembayaran',
    'ewallet',
    'dompet',
    'tagihan',
    'virtual account',
    'topup',
    'top up',
    'tarik tunai',
    'mutasi',
    'biaya admin',
    'kredit',
    'debit',
    'login',
    'akun',
  ],
  ride_hailing: [
    'ojek',
    'ojol',
    'driver',
    'kurir',
    'orderan',
    'antar',
    'jemput',
    'rute',
    'maps',
    'ongkir',
    'tarif',
    'trip',
    'perjalanan',
    'pesanan',
    'pickup',
    'dropoff',
  ],
  ecommerce: [
    'belanja',
    'checkout',
    'keranjang',
    'ongkir',
    'paket',
    'pengiriman',
    'kurir',
    'resi',
    'ekspedisi',
    'seller',
    'penjual',
    'toko',
    'pembeli',
    'refund',
    'retur',
    'voucher',
    'marketplace',
    'pesanan',
  ],
  health: [
    'kesehatan',
    'pasien',
    'dokter',
    'klinik',
    'rumah sakit',
    'obat',
    'resep',
    'konsultasi',
    'medis',
    'gejala',
    'diagnosis',
    'telemedicine',
    'antrean',
    'bpjs',
  ],
};

export interface ProjectDomainAnchorInput {
  projectTitle?: string | null;
  projectDescription?: string | null;
  targetBrands?: string[];
}

export interface ProjectDomainAnchorsResult {
  primaryAnchors: string[];
  expandedAnchors: string[];
  detectedDomains: string[];
}

export function extractProjectDomainAnchors(
  input: ProjectDomainAnchorInput
): ProjectDomainAnchorsResult {
  const primarySet = new Set<string>();
  const rawCombined = `${input.projectTitle || ''} ${input.projectDescription || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9\u00C0-\u024F\u1E00-\u1EFF\s_-]/gi, ' ');

  for (const tok of rawCombined.split(/[\s_-]+/)) {
    const clean = tok.trim();
    if (clean.length < 3 || DOMAIN_ANCHOR_STOPWORDS.has(clean)) continue;
    primarySet.add(clean);
  }

  for (const rawBrand of input.targetBrands || []) {
    const clean = (rawBrand || '').trim().toLowerCase().replace(/^@+/, '');
    if (clean.length >= 2 && !DOMAIN_ANCHOR_STOPWORDS.has(clean)) {
      primarySet.add(clean);
      const stripped = clean
        .replace(/(?:indonesia|official|_id|\.id|care|support|app)$/i, '')
        .replace(/^(?:halo|hello|ask|cs)(?=[a-z0-9]{3,}$)/i, '')
        .trim();
      if (stripped.length >= 3 && !DOMAIN_ANCHOR_STOPWORDS.has(stripped)) {
        primarySet.add(stripped);
      }
    }
  }

  const primaryAnchors = Array.from(primarySet);
  const detectedDomains: string[] = [];
  const expandedSet = new Set<string>(primaryAnchors);

  for (const anchor of primaryAnchors) {
    const stem = stripIndonesianAffix(anchor);
    // Short stems ("luh" from "keluhan", "pes" from "pesan") match inside unrelated words.
    if (stem.length >= 4 && stem !== anchor && !DOMAIN_ANCHOR_STOPWORDS.has(stem)) {
      expandedSet.add(stem);
    }
  }

  for (const [domainName, vocab] of Object.entries(DOMAIN_SYNONYM_CLUSTERS)) {
    const matchesCluster = primaryAnchors.some((anchor) => {
      const stem = stripIndonesianAffix(anchor);
      return vocab.some(
        (term) =>
          term === anchor ||
          (stem.length >= 3 && term === stem) ||
          (anchor.length >= 5 && term.includes(anchor)) ||
          (term.length >= 5 && anchor.includes(term))
      );
    });
    if (matchesCluster) {
      detectedDomains.push(domainName);
      for (const term of vocab) {
        expandedSet.add(term);
      }
    }
  }

  return {
    primaryAnchors,
    expandedAnchors: Array.from(expandedSet),
    detectedDomains,
  };
}

export function passesDomainAnchorGate(
  content: string,
  domainContext: ProjectDomainAnchorInput,
  options?: { source?: string; isDirectTag?: boolean }
): boolean {
  if (options?.isDirectTag) return true;
  const { primaryAnchors, expandedAnchors } =
    extractProjectDomainAnchors(domainContext);
  if (primaryAnchors.length === 0) return true;

  const normalized = (content || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!normalized) return false;
  const compact = normalized.replace(/\s+/g, '');

  return expandedAnchors.some((anchor) =>
    matchesTermSmart(normalized, compact, anchor)
  );
}
