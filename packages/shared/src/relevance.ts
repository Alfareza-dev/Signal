/**
 * Ingestion-time relevance helpers shared by the worker pipeline and tests.
 *
 * The core problem these solve: a global keyword such as "dana top up gagal" used to
 * accept any post containing "top", because the brand token was treated as a pure
 * anchor and dropped from matching. Posts about GoPay, ShopeePay or "minjemin dana"
 * flowed in. A project-level brand requirement plus own-account exclusion keeps the
 * collected voice focused on the product being researched.
 */

const BRAND_STOPWORDS = new Set([
  'app',
  'apps',
  'aplikasi',
  'official',
  'indonesia',
  'indo',
  'the',
  'and',
  'riset',
  'research',
]);

/** Suffixes brands commonly append to their own social handles (danawallet, gojekindonesia, halobca_care). */
const BRAND_HANDLE_SUFFIX_RE =
  /^(?:_|\.)?(?:indonesia|official|id|wallet|app|apps|care|support|help|helpdesk|cs|team|news|info|promo|store|pay|ind)?(?:_?(?:id|official|indonesia|care))?$/i;

function normalizeHandle(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/\s*\(.*?\)\s*$/, '')
    .replace(/^@+/, '')
    .toLowerCase();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Parses the free-text "Produk / brand target" field: comma, semicolon or newline separated
 * aliases such as "DANA, @danawallet, dana.id".
 */
export function parseBrandKeywords(raw?: string | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(/[,;\n]+/)) {
    const clean = normalizeHandle(part).replace(/\s+/g, ' ');
    if (clean.length < 2 || BRAND_STOPWORDS.has(clean) || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out.slice(0, 12);
}

/**
 * Brand terms that every social post must mention in global scope.
 * - Explicit project brand keywords win.
 * - Otherwise a title-derived brand anchor is required only when the user also typed it in the
 *   keyword (e.g. title "Riset keluhan DANA" + keyword "dana top up gagal"), which signals intent
 *   without guessing from generic project titles like "riset kendala login".
 */
export function resolveRequiredBrandTerms(input: {
  explicitBrandKeywords?: string | null;
  titleBrandAnchors?: string[];
  queryTerms?: string[];
}): string[] {
  const explicit = parseBrandKeywords(input.explicitBrandKeywords);
  if (explicit.length > 0) return explicit;

  const query = new Set(
    (input.queryTerms || []).map((t) => (t || '').trim().toLowerCase()).filter(Boolean)
  );
  const out: string[] = [];
  for (const anchor of input.titleBrandAnchors || []) {
    const clean = normalizeHandle(anchor);
    if (clean.length >= 2 && !BRAND_STOPWORDS.has(clean) && query.has(clean)) {
      out.push(clean);
    }
  }
  return Array.from(new Set(out));
}

/**
 * Brand terms derived from researched accounts (@HaloBCA -> "bca"), used to recognise the
 * brand's other official accounts (@bankbca, "Bank BCA") as non-user voice.
 */
export function deriveBrandTermsFromHandles(handles: string[]): string[] {
  const out = new Set<string>();
  for (const raw of handles) {
    const clean = normalizeHandle(raw).replace(/[\s_.-]+/g, '');
    if (!clean || /^[a-z0-9]+(\.[a-z0-9]+)+$/.test(raw.replace(/^@+/, ''))) continue;
    const stripped = clean
      .replace(/^(?:halo|hello|ask|cs|bank)(?=[a-z0-9]{3,}$)/, '')
      .replace(/(?:indonesia|official|support|helpdesk|care|app|id)$/, '');
    if (stripped.length >= 3 && !BRAND_STOPWORDS.has(stripped)) out.add(stripped);
  }
  return Array.from(out);
}

/** True when text mentions one of the brand terms as a whole word, hashtag or @handle. */
export function mentionsBrandTerm(
  text: string,
  brandTerms: string[],
  extra?: { mentionedAccount?: string | null }
): boolean {
  if (brandTerms.length === 0) return true;
  const haystack = `${text || ''} ${extra?.mentionedAccount || ''}`.toLowerCase();
  if (!haystack.trim()) return false;
  return brandTerms.some((rawTerm) => {
    const term = normalizeHandle(rawTerm);
    if (term.length < 2) return false;
    const pattern = escapeRegExp(term).replace(/\\?\s+/g, '[\\s_.-]*');
    // Whole word / hashtag / @handle. A handle that starts with the brand plus a known suffix
    // ("@danawallet", "@gojekindonesia") also counts.
    const re = new RegExp(
      `(?<![a-z0-9])[@#]?${pattern}(?:(?![a-z0-9])|(?:indonesia|official|wallet|care|support|app|id)(?![a-z0-9]))`,
      'i'
    );
    return re.test(haystack);
  });
}

/**
 * True when the author is the brand itself or one of the researched target accounts
 * (own posts, CS replies). Those are not user voice and must not become findings.
 */
export function isBrandOwnedAuthor(
  author: string | null | undefined,
  brandTerms: string[],
  targetHandles: string[] = []
): boolean {
  const handle = normalizeHandle(author || '');
  if (handle.length < 2) return false;
  const compactHandle = handle.replace(/[\s_.-]+/g, '');

  for (const target of targetHandles) {
    const t = normalizeHandle(target).replace(/[\s_.-]+/g, '');
    if (t.length >= 3 && t === compactHandle) return true;
  }

  for (const rawTerm of brandTerms) {
    const term = normalizeHandle(rawTerm).replace(/[\s_.-]+/g, '');
    if (term.length < 3) continue;
    if (compactHandle === term) return true;
    // halodana, cs_dana style prefixes
    const withoutPrefix = compactHandle.replace(/^(?:halo|hello|hai|cs|ask|info|official|bank)/, '');
    const candidates = [compactHandle, withoutPrefix];
    for (const cand of candidates) {
      if (cand.startsWith(term) && BRAND_HANDLE_SUFFIX_RE.test(cand.slice(term.length))) {
        return true;
      }
    }
  }
  return false;
}
