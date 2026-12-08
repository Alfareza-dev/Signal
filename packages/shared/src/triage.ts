import { Finding, FindingStatus } from './types';

export interface TriageSuggestionResult {
  suggestedStatus: FindingStatus;
  confidence: number;
  reason: string;
  lane: 'pain' | 'workaround' | 'positive' | 'noise';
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
  /(error|gagal|bug|crash|hang|lemot|lambat|lelet|lag|mahal|potongan|biaya\s+admin|adminnya|tidak\s+bisa|tak\s+bisa|gabisa|gak\s+bisa|nggak\s+bisa|ga\s+bisa|tdk\s+bisa|susah|sulit|ribet|kecewa|parah|hilang|saldo\s+terpotong|terpotong|pending|nyangkut|tertahan|ditolak|blokir|terblokir|kendala|masalah|gangguan|trouble|otp\s+tidak|gagal\s+login|tidak\s+masuk|force\s+close|keluar\s+sendiri|aneh|keberatan|memberatkan|bikin\s+kesel|kesal|kapok|rugi|mengecewakan|jelek|buruk|parah\s+banget|maintenance\s+terus)/i;

const WORKAROUND_RE =
  /(terpaksa|akhirnya\s+pakai|akhirnya\s+pindah|akalin|akal-akalan|cara\s+lain|alternatif|solusinya|seharusnya\s+ada|tolong\s+tambahkan|minta\s+fitur|perlu\s+fitur|fitur\s+.*\s+kurang|mending\s+pakai|pindah\s+ke|manual\s+dulu|pakai\s+browser|pakai\s+web|lewat\s+atm|pakai\s+bank\s+lain|akal\s+manual|workaround|saran\s+saya|masukan\s+untuk)/i;

const POSITIVE_FEATURE_RE =
  /(membantu|memudahkan|mudah\s+digunakan|gampang\s+dipakai|fiturnya\s+lengkap|proses\s+cepat|cepat\s+dan\s+aman|transaksi\s+lancar|tampilan\s+bersih|ui\s+bagus|gratis\s+admin|tanpa\s+biaya|bebas\s+admin|hemat\s+waktu|efisien|responsif|sat\s*set)/i;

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
}): TriageSuggestionResult {
  const quote = (input.quote || '').trim();
  const lower = quote.toLowerCase();
  const rating = extractAuthorRating(input.author);
  const words = lower
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const nonGenericWords = words.filter(
    (w) => w.length > 2 && !GENERIC_PRAISE_TOKENS.has(w)
  );

  const hasPain = PAIN_RE.test(lower);
  const hasWorkaround = WORKAROUND_RE.test(lower);
  const hasPositiveFeature = POSITIVE_FEATURE_RE.test(lower);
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

  // 6. Default low-confidence neutral mention -> leave unconfirmed for researcher / neutral lane
  return {
    suggestedStatus: 'Pain Point',
    confidence: 0.45,
    reason: 'Perlu tinjauan peneliti',
    lane: 'pain',
  };
}

export function isGenericNoiseFinding(f: {
  quote: string;
  author?: string;
  source?: string;
  suggestedStatus?: string;
}): boolean {
  if (f.suggestedStatus === 'Noise / Archived') return true;
  const h = classifyFindingHeuristic({
    quote: f.quote,
    author: f.author,
    source: f.source,
  });
  return h.suggestedStatus === 'Noise / Archived' && h.confidence >= 0.85;
}
