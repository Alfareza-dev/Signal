import {
  EmpathyQuadrant,
  Finding,
  FindingStatus,
  MoscowCategory,
  SentimentLabel,
} from './types';

export interface TriageSuggestionResult {
  suggestedStatus: FindingStatus;
  confidence: number;
  reason: string;
  lane: 'pain' | 'workaround' | 'positive' | 'noise';
  isIrrelevant?: boolean;
}

export interface ProjectRelevanceContext {
  name?: string | null;
  description?: string | null;
}

export interface SpamDetectionResult {
  isSpam: boolean;
  reason: string;
  kind:
    | 'custom_keyword'
    | 'commercial'
    | 'giveaway'
    | 'hashtag_stuffing'
    | 'creator_template'
    | 'official_cs'
    | 'cs_scam';
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  quot: '"',
  amp: '&',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

/**
 * Decodes HTML entities such as &quot;, &amp;, &#39;, &lt;, &gt;, and numeric entities.
 */
export function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes('&')) return input || '';
  let decoded = input;
  for (let pass = 0; pass < 2; pass++) {
    const next = decoded.replace(
      /&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g,
      (full, entity: string) => {
        const lower = entity.toLowerCase();
        if (lower in NAMED_HTML_ENTITIES) {
          return NAMED_HTML_ENTITIES[lower];
        }
        if (lower.startsWith('#x')) {
          const code = Number.parseInt(lower.slice(2), 16);
          if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
            return String.fromCodePoint(code);
          }
          return full;
        }
        if (lower.startsWith('#')) {
          const code = Number.parseInt(lower.slice(1), 10);
          if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
            return String.fromCodePoint(code);
          }
          return full;
        }
        return full;
      }
    );
    if (next === decoded) break;
    decoded = next;
  }
  return decoded;
}

export function normalizeNoiseKeywords(keywords?: string[]): string[] {
  if (!Array.isArray(keywords)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of keywords) {
    const clean = String(raw || '').trim().toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findMatchedNoiseKeyword(
  text: string,
  noiseKeywords?: string[]
): string | null {
  const normalized = normalizeNoiseKeywords(noiseKeywords);
  if (normalized.length === 0) return null;
  const decodedLower = decodeHtmlEntities(text || '').toLowerCase();
  for (const kw of normalized) {
    const startsWord = /^[a-z0-9_]/i.test(kw);
    const endsWord = /[a-z0-9_]$/i.test(kw);
    if (startsWord && endsWord) {
      const re = new RegExp(
        `(?<![a-z0-9_])${escapeRegExp(kw)}(?![a-z0-9_])`,
        'i'
      );
      if (re.test(decodedLower)) return kw;
    } else if (decodedLower.includes(kw)) {
      return kw;
    }
  }
  return null;
}

const COMMERCIAL_DIRECT_RE =
  /(?:\b(?:jual|dijual|ready\s*stok|open\s*order|open\s*jasa|jasa\s+top\s*up|jasa\s+pembuatan|buka\s+lapak|cek\s+keranjang|keranjang\s+kuning|link\s+(?:ada\s+)?di\s+bio|slot\s*gacor|situs\s*gacor|gacor\s*maxwin|jp\s*maxwin|rtp\s*gacor|judi\s*online|judol|nokos|zonauang|zonajajan)\b|wa\.me\/|t\.me\/|bit\.ly\/)/i;

const PRICE_PATTERN_RE =
  /(?:\brp\.?\s?\d[\d.,]*|\bidr\s?\d[\d.,]*|\b\d{1,4}\s?(?:rb|ribu|jt)\b)/i;

const COMMERCIAL_CUE_RE =
  /\b(?:promo|diskon|murah|order|beli|harga|paket|cod|stok|shop|store|reseller|terlaris|whatsapp|telegram|dm\s+untuk|klik\s+link)\b/i;

const GIVEAWAY_CONTEST_RE =
  /\b(?:giveaway|bagi-?bagi\s+hadiah|bagi\s+thr|syarat\s+(?:&|dan)\s+ketentuan|s&k\s+berlaku|pemenang\s+akan\s+diumumkan|repost\s+(?:&|dan)\s+tag|follow\s+(?:&|dan)\s+like|tag\s+\d*\s*teman|mention\s+\d*\s*teman|wajib\s+follow|periode\s+(?:promo|undian|kontes|giveaway)|menangkan\s+hadiah|undian\s+berhadiah)\b/i;

const CREATOR_TEMPLATE_RE =
  /\b(?:simak\s+(?:caranya|cara\s+atasinya)|cara\s+atasinya|selengkapnya\s+cek|edukatips|yuk\s+simak|save\s+(?:dulu|video\s+ini|postingan\s+ini)|cek\s+setting|jangan\s+panik|tonton\s+sampai\s+habis|begini\s+caranya|begini\s+cara|semoga\s+bermanfaat|tips\s+(?:&|dan)\s+trik|follow\s+untuk\s+tips)\b|#edukatips\b/i;

const OFFICIAL_CS_AUTHOR_RE =
  /^@?(?:halobca|bankbca|goodlifebca|cs[_-]?[a-z0-9]+|[a-z0-9_]+(?:care|help|official|support|cs))$/i;

const OFFICIAL_CS_TEMPLATE_RE =
  /(?:turut\s+prihatin\s+atas\s+kendala|mohon\s+maaf\s+atas\s+ketidaknyamanan(?:nya)?|bapak\/?ibu\s+pelanggan|sahabat\s+(?:bca|bri|mandiri|bni|dana|ovo|gopay|grab|gojek|shopee|[a-z0-9]+)|terima\s+kasih\s+telah\s+menghubungi|dapat\s+kami\s+bantu|silakan\s+(?:dm|hubungi\s+kami|informasikan)|tidak\s+ada\s+(?:informasi\s+)?kendala\s+pada)/i;

const CS_SCAM_PHONE_RE = /(?:\+62|62|0)\s*8\d{7,12}|wa\.me\/628/i;

const CS_SCAM_CUE_RE =
  /(?:customer\s+service|call\s+center|halo\s*bca|1500\d{3,4}|whatsapp\s+resmi|layanan\s+(?:cs|customer|halo)|hubungi\s+wa|kendala\s+mybca)/i;

/**
 * Detects cross-domain structural spam, promo/giveaway, excessive hashtags, official CS templates, or fake CS scams.
 */
export function detectStructuralSpam(
  quote: string,
  noiseKeywords?: string[],
  author?: string
): SpamDetectionResult | null {
  const decoded = decodeHtmlEntities(quote || '').trim();
  if (!decoded) return null;

  const matchedNoise = findMatchedNoiseKeyword(decoded, noiseKeywords);
  if (matchedNoise) {
    return {
      isSpam: true,
      kind: 'custom_keyword',
      reason: `Mengandung kata kunci blokir "${matchedNoise}"`,
    };
  }

  if (CS_SCAM_PHONE_RE.test(decoded) && CS_SCAM_CUE_RE.test(decoded)) {
    return {
      isSpam: true,
      kind: 'cs_scam',
      reason: 'Indikasi spam atau penipuan kontak CS palsu',
    };
  }

  const cleanAuthorHandle = decodeHtmlEntities(author || '')
    .trim()
    .replace(/\s*\(Rating.*$/i, '')
    .trim();
  if (
    OFFICIAL_CS_TEMPLATE_RE.test(decoded) ||
    (cleanAuthorHandle && OFFICIAL_CS_AUTHOR_RE.test(cleanAuthorHandle))
  ) {
    return {
      isSpam: true,
      kind: 'official_cs',
      reason:
        'Balasan / konten akun resmi atau Customer Service (bukan suara pengguna)',
    };
  }

  if (
    COMMERCIAL_DIRECT_RE.test(decoded) ||
    (PRICE_PATTERN_RE.test(decoded) && COMMERCIAL_CUE_RE.test(decoded)) ||
    /\bpromo\b/i.test(decoded) && !PAIN_RE.test(decoded) && !WORKAROUND_RE.test(decoded)
  ) {
    return {
      isSpam: true,
      kind: 'commercial',
      reason: 'Konten promosi, jualan, atau tautan komersial/judol',
    };
  }

  if (GIVEAWAY_CONTEST_RE.test(decoded)) {
    return {
      isSpam: true,
      kind: 'giveaway',
      reason: 'Konten giveaway, kuis, atau pengumuman kontes',
    };
  }

  const hashtags = decoded.match(/#[\p{L}\p{N}_]+/gu) || [];
  const totalWords = decoded.split(/\s+/).filter(Boolean).length;
  if (
    hashtags.length > 5 ||
    (hashtags.length >= 2 && totalWords > 0 && hashtags.length / totalWords > 0.4)
  ) {
    return {
      isSpam: true,
      kind: 'hashtag_stuffing',
      reason: `Terlalu banyak tagar (${hashtags.length} tagar)`,
    };
  }

  if (CREATOR_TEMPLATE_RE.test(decoded)) {
    return {
      isSpam: true,
      kind: 'creator_template',
      reason: 'Template konten tutorial/kreator tanpa pengalaman masalah langsung',
    };
  }

  return null;
}

const GENERIC_PRAISE_RE =
  /^(amanah(\s+selalu)?|mantap(\s+jiwa|\s+banget)?|bagus(\s+banget|\s+sekali)?|keren(\s+banget)?|top(\s+markotop)?|good(\s+job)?|nice(\s+app)?|best|recommended|jos+|suka(\s+banget)?|oke(\s+banget)?|ok+|terima\s+kasih|makasih|sip+|lumayan|memuaskan|the\s+best|love\s+it|awesome|great|excellent|5\s+bintang|bintang\s+5)[!.\s🙏👍❤️🔥]*$/i;

const GENERIC_PRAISE_TOKENS = new Set([
  'amanah',
  'selalu',
  'mantap',
  'bagus',
  'keren',
  'top',
  'good',
  'nice',
  'best',
  'recommended',
  'jos',
  'oke',
  'ok',
  'sip',
  'terbaik',
  'memuaskan',
  'semoga',
  'sukses',
  'lancar',
  'jaya',
  'terima',
  'kasih',
  'makasih',
  'alhamdulillah',
  'bintang',
  'puas',
  'senang',
  'nyaman',
  'app',
  'aplikasi',
  'nya',
  'banget',
  'sekali',
  'sangat',
  'ya',
  'dan',
  'di',
  'yg',
]);

const ACADEMIC_METHOD_RE =
  /(na[iï]ve\s+bayes|particle\s+swarm|pso|k-means|k\s+means|random\s+forest|decision\s+tree|support\s+vector|svm|waterfall|agile\s+scrum|r&d\s+model|research\s+and\s+development|black\s*box\s+testing|system\s+usability\s+scale|sus\s+score|skala\s+likert|uji\s+validitas|regresi\s+linear|algoritma|framework\s+flutter|laravel|codeigniter|prototype\s+method|design\s+thinking\s+pada\s+perancangan|implementasi\s+sistem|rancang\s+bangun)/i;

const PAIN_RE =
  /\b(?:error|eror|gagal|bug|crash|hang|lemot|lambat|lelet|ngelag|lag|mahal|potongan|biaya\s+admin|adminnya|tidak\s+bisa|tak\s+bisa|gabisa|gak\s+bisa|nggak\s+bisa|ga\s+bisa|tdk\s+bisa|susah|sulit|ribet|kecewa|parah|hilang|saldo\s+terpotong|terpotong|pending|nyangkut|tertahan|ditolak|blokir|terblokir|kendala|masalah|gangguan|trouble|otp\s+tidak|gagal\s+login|tidak\s+masuk|force\s+close|keluar\s+sendiri|aneh|keberatan|memberatkan|bikin\s+kesel|kesal|kapok|rugi|mengecewakan|jelek|buruk|parah\s+banget|maintenance\s+terus)\b/i;

const WORKAROUND_RE =
  /(terpaksa|akhirnya\s+pakai|akhirnya\s+pindah|akalin|akal-akalan|cara\s+lain|alternatif|solusinya|seharusnya\s+ada|tolong\s+tambahkan|minta\s+fitur|perlu\s+fitur|fitur\s+.*\s+kurang|mending\s+pakai|pindah\s+ke|manual\s+dulu|pakai\s+browser|pakai\s+web|lewat\s+atm|pakai\s+bank\s+lain|akal\s+manual|workaround|saran\s+saya|masukan\s+untuk)/i;

const POSITIVE_FEATURE_RE =
  /(membantu|memudahkan|mudah\s+digunakan|gampang\s+dipakai|fiturnya\s+lengkap|proses\s+cepat|cepat\s+dan\s+aman|transaksi\s+lancar|tampilan\s+bersih|ui\s+bagus|gratis\s+admin|tanpa\s+biaya|bebas\s+admin|hemat\s+waktu|efisien|responsif|sat\s*set)/i;

const PROJECT_CONTEXT_STOPWORDS = new Set([
  'aplikasi',
  'analisis',
  'riset',
  'project',
  'proyek',
  'pengguna',
  'keluhan',
  'masalah',
  'fitur',
  'layanan',
  'sistem',
  'user',
  'app',
  'uxr',
  'data',
  'hasil',
  'studi',
  'kasus',
  'tentang',
  'untuk',
  'yang',
  'dan',
  'dari',
  'pada',
  'dengan',
  'mobile',
  'digital',
  'produk',
  'versi',
  'baru',
  'utama',
  'evaluasi',
  'audit',
  'uji',
  'coba',
  'review',
  'ulasan',
  'feedback',
  'kendala',
  'sentimen',
  'social',
  'media',
  'platform',
  'the',
  'and',
  'for',
  'with',
  'from',
  'this',
  'that',
]);

const OFF_TOPIC_SOCIAL_NOISE_RE =
  /\b(free\s*fire|mlbb|pubg|valorant|genshin|drakor|anime|sepak\s+bola|timnas|pilpres|pilkada|pemilu|resep\s+masak|skincare|ootd|giveaway|slot\s*gacor|judi\s+online|togel)\b/i;

export function extractProjectContextTokens(
  context?: ProjectRelevanceContext
): string[] {
  if (!context) return [];
  const raw = `${context.name || ''} ${context.description || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ');
  const tokens = raw
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !PROJECT_CONTEXT_STOPWORDS.has(t));
  return Array.from(new Set(tokens));
}

export function extractAuthorRating(author?: string): number | null {
  if (!author) return null;
  const m = author.match(/Rating\s+(\d+(?:\.\d+)?)\s*\/\s*5/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/**
 * Classifies a finding quote/metadata locally (0 AI tokens) into a UXR triage suggestion.
 */
export function classifyFindingHeuristic(input: {
  quote: string;
  author?: string;
  source?: string;
  noiseKeywords?: string[];
  projectContext?: ProjectRelevanceContext;
  isDirectTag?: boolean;
}): TriageSuggestionResult {
  const quote = decodeHtmlEntities(input.quote || '').trim();
  const author = decodeHtmlEntities(input.author || '').trim();
  const lower = quote.toLowerCase();
  const rating = extractAuthorRating(author);
  const words = lower
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const nonGenericWords = words.filter(
    (w) => w.length > 2 && !GENERIC_PRAISE_TOKENS.has(w)
  );

  // 0. Custom Noise Keywords & cross-domain structural spam filter
  const structuralSpam = detectStructuralSpam(quote, input.noiseKeywords, author);
  if (structuralSpam) {
    const spamConf =
      structuralSpam.kind === 'cs_scam'
        ? 0.95
        : structuralSpam.kind === 'official_cs'
        ? 0.94
        : structuralSpam.kind === 'creator_template'
        ? 0.89
        : 0.93;
    return {
      suggestedStatus: 'Noise / Archived',
      confidence: spamConf,
      reason: structuralSpam.reason,
      lane: 'noise',
    };
  }

  // 1b. Project context relevance check for social/public sources (non-Play Store, non-direct-tag)
  const projectTokens = extractProjectContextTokens(input.projectContext);
  const hasPain = PAIN_RE.test(lower);
  const hasWorkaround = WORKAROUND_RE.test(lower);
  const hasPositiveFeature = POSITIVE_FEATURE_RE.test(lower);

  if (
    input.source !== 'Play Store' &&
    !input.isDirectTag &&
    projectTokens.length > 0
  ) {
    const combinedText = `${lower} ${author.toLowerCase()}`;
    const matchesProjectContext = projectTokens.some((tok) =>
      combinedText.includes(tok)
    );
    if (!matchesProjectContext) {
      const projectLabel =
        (input.projectContext?.name || '').trim() || 'project ini';
      if (
        OFF_TOPIC_SOCIAL_NOISE_RE.test(lower) ||
        words.length <= 4 ||
        (!hasPain && !hasWorkaround && !hasPositiveFeature)
      ) {
        return {
          suggestedStatus: 'Noise / Archived',
          confidence: 0.89,
          reason: `Tidak Relevan: Di luar konteks riset "${projectLabel}".`,
          lane: 'noise',
          isIrrelevant: true,
        };
      }
      return {
        suggestedStatus: 'Raw / Perlu Triage',
        confidence: 0.48,
        reason: `Belum menyebut konteks "${projectLabel}", perlu verifikasi relevansi.`,
        lane: 'pain',
      };
    }
  }

  const isAcademicSource = input.source === 'Jurnal (OpenAlex)';
  const hasMethodJargon = ACADEMIC_METHOD_RE.test(lower);

  // 1. Academic / methodology abstracts without real user pain or behavior signals
  if ((isAcademicSource || hasMethodJargon) && hasMethodJargon && !hasPain && !hasWorkaround) {
    return {
      suggestedStatus: 'Noise / Archived',
      confidence: 0.9,
      reason: 'Abstrak akademik/metode teknis tanpa sinyal masalah pengguna',
      lane: 'noise',
    };
  }

  // 2. Generic 5-star / short filler praise without feature context
  if (
    !hasPain &&
    !hasWorkaround &&
    (GENERIC_PRAISE_RE.test(quote) ||
      ((rating === null || rating >= 4) &&
        words.length <= 7 &&
        nonGenericWords.length <= 1 &&
        !hasPositiveFeature))
  ) {
    return {
      suggestedStatus: 'Noise / Archived',
      confidence: 0.91,
      reason: 'Pujian generik tanpa konteks fitur spesifik',
      lane: 'noise',
    };
  }

  // 3. Workarounds & explicit feature requests
  if (hasWorkaround) {
    return {
      suggestedStatus: 'Workaround',
      confidence: hasPain ? 0.82 : 0.85,
      reason: 'Indikasi workaround atau saran perbaikan fitur',
      lane: 'workaround',
    };
  }

  // 4. Pain points / low rating complaints
  if (hasPain || (rating !== null && rating <= 3 && !hasPositiveFeature)) {
    const conf =
      hasPain && rating !== null && rating <= 3
        ? 0.92
        : hasPain
        ? 0.84
        : 0.78;
    return {
      suggestedStatus: 'Pain Point',
      confidence: conf,
      reason:
        rating !== null && rating <= 3
          ? `Ulasan rating ${rating}/5 dengan indikasi kendala`
          : 'Mengandung sinyal keluhan atau kendala produk',
      lane: 'pain',
    };
  }

  // 5. Concrete feature appreciation (no complaint cues)
  if (hasPositiveFeature || (rating !== null && rating >= 4 && nonGenericWords.length >= 2)) {
    return {
      suggestedStatus: 'Positif / Delighter',
      confidence: hasPositiveFeature ? 0.84 : 0.76,
      reason: 'Apresiasi dengan konteks fitur atau pengalaman positif',
      lane: 'positive',
    };
  }

  // 6. Default low-confidence neutral mention -> leave unconfirmed for researcher / LLM triage
  return {
    suggestedStatus: 'Raw / Perlu Triage',
    confidence: 0.45,
    reason: 'Perlu tinjauan peneliti',
    lane: 'pain',
  };
}

export function isGenericNoiseFinding(
  f: {
    quote: string;
    author?: string;
    source?: string;
    suggestedStatus?: string;
  },
  noiseKeywords?: string[]
): boolean {
  if (f.suggestedStatus === 'Noise / Archived') return true;
  const h = classifyFindingHeuristic({
    quote: f.quote,
    author: f.author,
    source: f.source,
    noiseKeywords,
  });
  return h.suggestedStatus === 'Noise / Archived' && h.confidence >= 0.85;
}

export function toSentimentLabel(val?: string | null): SentimentLabel | null {
  switch ((val || '').trim()) {
    case 'pain':
    case 'Pain Point':
      return 'pain';
    case 'workaround':
    case 'Workaround':
      return 'workaround';
    case 'positive':
    case 'Positif / Delighter':
      return 'positive';
    default:
      return null;
  }
}

export function fromSentimentLabelToStatus(
  label?: SentimentLabel | null
): FindingStatus {
  switch (label) {
    case 'pain':
      return 'Pain Point';
    case 'workaround':
      return 'Workaround';
    case 'positive':
      return 'Positif / Delighter';
    default:
      return 'Raw / Perlu Triage';
  }
}

export function isFindingIncludedInAnalysis(f: {
  status?: FindingStatus | string;
  isIncludedInAnalysis?: boolean;
}): boolean {
  if (f.status === 'Noise / Archived' || f.status === 'noise') {
    return false;
  }
  if (typeof f.isIncludedInAnalysis === 'boolean') {
    return f.isIncludedInAnalysis;
  }
  return (
    f.status === 'Pain Point' ||
    f.status === 'Workaround' ||
    f.status === 'Positif / Delighter'
  );
}

export const VALID_EMPATHY_QUADRANTS = new Set<EmpathyQuadrant>([
  'Says',
  'Thinks',
  'Feels',
  'Does',
]);

export function isValidEmpathyQuadrant(
  value?: string | null
): value is EmpathyQuadrant {
  return Boolean(
    value && VALID_EMPATHY_QUADRANTS.has(value as EmpathyQuadrant)
  );
}

export function isFindingMappedToEmpathy(f: {
  quadrant?: string | null;
  empathyQuadrant?: string | null;
  status?: FindingStatus | string | null;
  isIncludedInAnalysis?: boolean | null;
}): boolean {
  const quad = f.quadrant ?? f.empathyQuadrant;
  if (!isValidEmpathyQuadrant(quad)) {
    return false;
  }
  return isFindingIncludedInAnalysis({
    status: f.status ?? undefined,
    isIncludedInAnalysis:
      typeof f.isIncludedInAnalysis === 'boolean'
        ? f.isIncludedInAnalysis
        : undefined,
  });
}

export function getFindingDisplayStatusLabel(status: FindingStatus): string {
  switch (status) {
    case 'Raw / Perlu Triage':
      return 'Perlu Label Sentimen';
    case 'Pain Point':
      return 'Pain Point';
    case 'Workaround':
      return 'Workaround';
    case 'Positif / Delighter':
      return 'Positif';
    case 'Noise / Archived':
      return 'Diarsipkan';
    default:
      return status;
  }
}

export function getFindingShortStatusLabel(status: FindingStatus): string {
  switch (status) {
    case 'Raw / Perlu Triage':
      return 'Perlu Label';
    case 'Pain Point':
      return 'Pain';
    case 'Workaround':
      return 'Workaround';
    case 'Positif / Delighter':
      return 'Positif';
    case 'Noise / Archived':
      return 'Diarsipkan';
    default:
      return status;
  }
}

export function getQuadrantDisplayLabel(quadrant: EmpathyQuadrant): string {
  switch (quadrant) {
    case 'Says':
      return 'Says (Dikatakan)';
    case 'Thinks':
      return 'Thinks (Dipikirkan)';
    case 'Feels':
      return 'Feels (Dirasakan)';
    case 'Does':
      return 'Does (Dilakukan)';
    default:
      return quadrant;
  }
}

export function getMoscowDisplayLabel(category: MoscowCategory): string {
  switch (category) {
    case 'Must-Have':
      return 'Must-Have';
    case 'Should-Have':
      return 'Should-Have';
    case 'Could-Have':
      return 'Could-Have';
    case "Won't-Have":
      return "Won't-Have";
    default:
      return category;
  }
}

export function formatScrapeBreakdown(params: {
  fetchedCount?: number;
  passedFilterCount?: number;
  filteredOutCount?: number;
}): string | null {
  if (
    typeof params.fetchedCount !== 'number' ||
    !Number.isFinite(params.fetchedCount)
  ) {
    return null;
  }
  const fetched = Math.max(0, Math.round(params.fetchedCount));
  const passed = Math.max(
    0,
    Math.min(fetched, Math.round(params.passedFilterCount ?? fetched))
  );
  const filtered = Math.max(
    0,
    Math.round(params.filteredOutCount ?? fetched - passed)
  );
  return `Ditarik ${fetched} mentah · ${passed} lolos filter · ${filtered} dibuang spam`;
}
