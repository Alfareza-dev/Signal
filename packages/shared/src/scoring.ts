import { Finding, ThresholdConfig } from './types';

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
  authorFrequencyMap?: Record<string, number>
): ScoreEvaluationResult {
  const breakdown: ScoreBreakdownItem[] = [];
  const lowerText = input.quote.toLowerCase();
  const lowerMention = (input.mentionedAccount || '').toLowerCase();

  const normalizedHandles = monitoredHandles
    .map((h) => h.trim().toLowerCase())
    .filter((h) => h.startsWith('@') && h.length > 1);

  const isMonitoredMention = normalizedHandles.some(
    (handle) => lowerText.includes(handle) || lowerMention === handle
  );
  const hasMentionMatch =
    isMonitoredMention ||
    Boolean(input.mentionedAccount) ||
    Boolean(input.isDirectTag);

  const computedInteractions =
    (input.likes ?? 0) + (input.shares ?? 0) + (input.comments ?? 0);
  const totalInteractions =
    computedInteractions > 0 ? computedInteractions : (input.interactions ?? 0);

  const isScoringEnabled = config.enabled !== false;

  if (isScoringEnabled) {
    for (const param of config.parameters) {
      if (!param.active) continue;

      if (param.type === 'keyword') {
        const kws = param.keywords || [];
        const matched = kws.filter((k) => lowerText.includes(k.toLowerCase()));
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
  const isMentionCollection =
    isMonitoredMention ||
    Boolean(input.mentionedAccount) ||
    passedThreshold;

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

export function deduplicateFindings(findings: Finding[]): Finding[] {
  const seenIds = new Set<string>();
  const seenQuotes = new Set<string>();
  const seenUrls = new Set<string>();
  let maxIdNum = 100;

  for (const f of findings) {
    const m = f.id.match(/FND-(\d+)/);
    if (m) maxIdNum = Math.max(maxIdNum, parseInt(m[1], 10));
  }

  const result: Finding[] = [];
  for (const f of findings) {
    const normalizedUrl = normalizeDedupUrl(f.referenceUrl);
    if (normalizedUrl) {
      if (seenUrls.has(normalizedUrl)) {
        continue;
      }
      seenUrls.add(normalizedUrl);
    }

    const normalizedQuote = (f.quote || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();

    if (normalizedQuote.length > 0) {
      if (seenQuotes.has(normalizedQuote)) {
        continue;
      }
      seenQuotes.add(normalizedQuote);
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
