import { Finding, ThresholdConfig } from './types';
import { decodeHtmlEntities } from './triage';

const MENTION_STOP_WORDS = new Set([
  'app',
  'aplikasi',
  'id',
  'co',
  'com',
  'net',
  'org',
  'official',
  'indonesia',
  'store',
  'akun',
  'cs',
  'support',
  'help',
  'care',
]);

function escapeMentionRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWordBoundaryMatch(haystack: string, needle: string): boolean {
  if (!needle) return false;
  const re = new RegExp(
    `(?<![a-z0-9_])${escapeMentionRegex(needle)}(?![a-z0-9_])`,
    'i'
  );
  return re.test(haystack);
}

function stripUrlsAndEmails(text: string): string {
  return decodeHtmlEntities(text || '')
    .replace(/(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\/\S*/gi, ' ')
    .replace(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g, ' ');
}

export function extractContentMentions(quote: string): string[] {
  const sanitized = stripUrlsAndEmails(quote);
  if (!sanitized) return [];

  const mentions: string[] = [];
  const seen = new Set<string>();
  const re = /(?<![a-zA-Z0-9._%+/\-])@([a-zA-Z0-9_][a-zA-Z0-9_.]{1,29})/g;

  for (const match of sanitized.matchAll(re)) {
    const rawHandle = (match[1] || '').replace(/\.+$/, '');
    if (rawHandle.length < 2 || !/[a-zA-Z0-9]/.test(rawHandle)) continue;
    const lower = rawHandle.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    mentions.push(`@${rawHandle}`);
  }

  return mentions;
}

export function hasContentMention(quote: string): boolean {
  return extractContentMentions(quote).length > 0;
}

/**
 * Verifies whether a finding genuinely mentions one of the target handles/brands
 * inside its quote text (never matching author username, emails, or URLs).
 */
export function findVerifiedMentionHandle(
  input: {
    quote: string;
    author?: string;
    mentionedAccount?: string;
  },
  targetTerms: string[] = []
): string | null {
  const sanitizedQuote = stripUrlsAndEmails(input.quote || '');
  const sanitizedLowerQuote = sanitizedQuote.toLowerCase();
  const contentMentions = extractContentMentions(input.quote || '');
  const contentMentionSet = new Set(
    contentMentions.map((m) => m.replace(/^@+/, '').toLowerCase())
  );
  const rawMentioned = (input.mentionedAccount || '').trim();
  const cleanMentioned = rawMentioned.replace(/^@+/, '').toLowerCase();

  for (const rawTerm of targetTerms) {
    const trimmed = String(rawTerm || '').trim();
    if (!trimmed) continue;
    const isAtHandle = trimmed.startsWith('@');
    const clean = trimmed.replace(/^@+/, '').toLowerCase();
    if (clean.length < 3 || MENTION_STOP_WORDS.has(clean)) continue;

    if (isAtHandle) {
      if (
        contentMentionSet.has(clean) ||
        hasWordBoundaryMatch(sanitizedLowerQuote, `@${clean}`) ||
        (clean.length >= 4 && hasWordBoundaryMatch(sanitizedLowerQuote, clean))
      ) {
        return contentMentions.find((m) => m.toLowerCase() === `@${clean}`) || rawMentioned || trimmed;
      }
    } else if (hasWordBoundaryMatch(sanitizedLowerQuote, clean)) {
      return contentMentions.find((m) => m.toLowerCase() === `@${clean}`) || rawMentioned || trimmed;
    }
  }

  if (cleanMentioned.length >= 3 && !MENTION_STOP_WORDS.has(cleanMentioned)) {
    if (
      contentMentionSet.has(cleanMentioned) ||
      hasWordBoundaryMatch(sanitizedLowerQuote, `@${cleanMentioned}`) ||
      (cleanMentioned.length >= 4 &&
        hasWordBoundaryMatch(sanitizedLowerQuote, cleanMentioned))
    ) {
      return (
        contentMentions.find((m) => m.toLowerCase() === `@${cleanMentioned}`) ||
        rawMentioned
      );
    }
  }

  return null;
}

export function doesFindingMentionTarget(
  input: {
    quote: string;
    author?: string;
    mentionedAccount?: string;
  },
  targetTerms: string[] = []
): boolean {
  return findVerifiedMentionHandle(input, targetTerms) !== null;
}

export interface ScoreBreakdownItem {
  label: string;
  points: number;
}

export interface ScoreEvaluationResult {
  totalScore: number;
  totalInteractions: number;
  passedThreshold: boolean;
  isMentionCollection: boolean;
  breakdown: ScoreBreakdownItem[];
  urgency: 'Tinggi' | 'Sedang' | 'Rendah';
}

export function buildAuthorFrequencyMap(
  items: { author?: string }[]
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const item of items) {
    const key = (item.author || '').trim().toLowerCase();
    if (!key) continue;
    map[key] = (map[key] || 0) + 1;
  }
  return map;
}

export function calculateFindingScore(
  input: {
    quote: string;
    author?: string;
    likes?: number;
    shares?: number;
    comments?: number;
    interactions?: number;
    isVerified?: boolean;
    hasMedia?: boolean;
    isDirectTag?: boolean;
    mentionedAccount?: string;
  },
  config: ThresholdConfig,
  monitoredHandles: string[] = [],
  authorFrequencyMap?: Record<string, number>,
  options?: { trustDirectTag?: boolean }
): ScoreEvaluationResult {
  const breakdown: ScoreBreakdownItem[] = [];
  const lowerText = decodeHtmlEntities(input.quote || '').toLowerCase();

  const verifiedMention = findVerifiedMentionHandle(input, monitoredHandles);
  const isMonitoredMention = verifiedMention !== null;
  const hasMentionMatch =
    isMonitoredMention ||
    Boolean(options?.trustDirectTag && input.isDirectTag);

  const computedInteractions =
    (input.likes ?? 0) + (input.shares ?? 0) + (input.comments ?? 0);
  const totalInteractions =
    computedInteractions > 0 ? computedInteractions : (input.interactions ?? 0);

  const isScoringEnabled = config.enabled !== false;

  if (isScoringEnabled) {
    for (const param of config.parameters) {
      if (!param.active) continue;

      if (param.type === 'keyword') {
        // Abaikan kata kunci kosong: ''.includes selalu true sehingga semua
        // temuan akan mendapat poin (mis. dari backup JSON lama).
        const kws = (param.keywords || [])
          .map((k) => String(k ?? '').trim().toLowerCase())
          .filter(Boolean);
        const matched = kws.filter((k) => lowerText.includes(k));
        if (matched.length > 0) {
          breakdown.push({
            label: `Kata kunci (${matched.slice(0, 2).join(', ')})`,
            points: param.points,
          });
        }
      } else if (param.type === 'interactions') {
        const min = param.minInteractions ?? 500;
        if (totalInteractions >= min) {
          breakdown.push({
            label: `Interaksi >= ${min}`,
            points: param.points,
          });
        }
      } else if (param.type === 'verified' && input.isVerified) {
        breakdown.push({ label: 'Akun terverifikasi', points: param.points });
      } else if (param.type === 'media' && input.hasMedia) {
        breakdown.push({ label: 'Sertaan media', points: param.points });
      } else if (param.type === 'direct_tag' && hasMentionMatch) {
        breakdown.push({ label: 'Deteksi Mention', points: param.points });
      } else if (param.type === 'repeat_reporter') {
        const authorKey = (input.author || '').trim().toLowerCase();
        const freq = authorKey ? (authorFrequencyMap?.[authorKey] ?? 0) : 0;
        if (freq >= 2) {
          breakdown.push({
            label: `Pelapor berulang (${freq}x)`,
            points: param.points,
          });
        }
      }
    }
  }

  const totalScore = breakdown.reduce((sum, item) => sum + item.points, 0);
  const threshold = Math.max(1, config.scoreThreshold);
  const passedThreshold = isScoringEnabled && totalScore >= threshold;
  const isMentionCollection = isMonitoredMention || passedThreshold;

  const urgency: ScoreEvaluationResult['urgency'] =
    totalScore >= threshold
      ? 'Tinggi'
      : totalScore >= Math.max(1, Math.floor(threshold * 0.5))
      ? 'Sedang'
      : 'Rendah';

  return {
    totalScore,
    totalInteractions,
    passedThreshold,
    isMentionCollection,
    breakdown,
    urgency,
  };
}

function normalizeDedupUrl(url: string | undefined): string {
  const trimmed = (url || '').trim();
  if (!trimmed || trimmed.startsWith('local://')) return '';
  return trimmed.toLowerCase();
}

function normalizeChannelForDedup(f: Finding): string {
  const ch = (f.channel || f.source || '').trim().toLowerCase();
  if (ch === 'x / twitter' || ch === 'x') return 'twitter';
  if (ch === 'play store' || ch === 'google play store') return 'playstore';
  if (ch === 'jurnal (openalex)') return 'openalex';
  return ch || 'unknown';
}

export function deduplicateFindings(findings: Finding[]): Finding[] {
  const seenIds = new Set<string>();
  const seenExternalIds = new Set<string>();
  const seenQuotes = new Set<string>();
  const seenUrls = new Set<string>();
  let maxIdNum = 100;

  for (const f of findings) {
    const m = f.id.match(/FND-(\d+)/);
    if (m) maxIdNum = Math.max(maxIdNum, parseInt(m[1], 10));
  }

  const result: Finding[] = [];
  for (const f of findings) {
    const versionScope = (f.versionId || '').trim();
    const channelScope = normalizeChannelForDedup(f);
    const scopePrefix = versionScope
      ? `${versionScope}::${channelScope}`
      : channelScope;

    const extId = (f.externalId || '').trim().toLowerCase();
    if (extId) {
      const extKey = `${scopePrefix}::ext::${extId}`;
      if (seenExternalIds.has(extKey)) {
        continue;
      }
      seenExternalIds.add(extKey);
    }

    const normalizedUrl = normalizeDedupUrl(f.referenceUrl);
    if (normalizedUrl) {
      const urlKey = `${scopePrefix}::url::${normalizedUrl}`;
      if (seenUrls.has(urlKey)) {
        continue;
      }
      seenUrls.add(urlKey);
    }

    const normalizedQuote = (f.quote || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();

    if (normalizedQuote.length > 0) {
      const quoteKey = `${scopePrefix}::quote::${normalizedQuote}`;
      if (seenQuotes.has(quoteKey)) {
        continue;
      }
      seenQuotes.add(quoteKey);
    }

    if (!seenIds.has(f.id)) {
      seenIds.add(f.id);
      result.push(f);
      continue;
    }

    maxIdNum += 1;
    const nextId = `FND-${maxIdNum}`;
    seenIds.add(nextId);
    result.push({ ...f, id: nextId });
  }

  return result;
}
