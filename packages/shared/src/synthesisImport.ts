import { EmpathyQuadrant, MoscowCategory } from './types';

export type ImportedFindingStatus =
  | 'raw'
  | 'pain'
  | 'workaround'
  | 'positive'
  | 'noise';

export interface ParsedImportFinding {
  code: string;
  status: ImportedFindingStatus;
  sentimentLabel: 'pain' | 'workaround' | 'positive' | null;
  empathyQuadrant: EmpathyQuadrant | null;
  isIncludedInAnalysis: boolean;
  empathySource: 'ai' | null;
  empathyInsight: string | null;
  suggestionReason: string | null;
  labels: string[];
  quote: string;
  author: string;
  source: string;
  referenceUrl: string;
  keywordLabel: string;
  score: number;
  interactions: number;
  createdAt: string | null;
}

export interface ParsedImportCluster {
  externalId: string;
  theme: string;
  description: string;
  findingIds: string[];
  frequency: number;
}

export interface ParsedImportHumanTalkNote {
  code: string;
  author: string;
  source: string;
  quadrant: EmpathyQuadrant | null;
  quote: string;
  insight: string;
  text: string;
}

export interface ParsedImportPoint {
  title: string;
  description: string;
  suggestedMoscow: MoscowCategory;
  evidenceIds: string[];
  impactLevel: 'High' | 'Medium' | 'Low';
  notes: ParsedImportHumanTalkNote[];
}

export interface ParsedImportBrief {
  id: string;
  generatedAt: string;
  clusterThemes: string[];
  problemStatement: string;
  impactScore: number;
  impactLevel: 'High' | 'Medium' | 'Low';
  impactMatrix: {
    reach: number;
    severity: number;
    virality: number;
  };
  evidenceIds: string[];
  tokensUsed: number;
  cached: boolean;
}

export interface ParsedSynthesisImport {
  meta: {
    projectSlug: string;
    version: string;
    generatedAt: string;
    sourceCsv: string;
  };
  findings: ParsedImportFinding[];
  empathyMappedCount: number;
  clusters: ParsedImportCluster[];
  moscowPoints: ParsedImportPoint[];
  humanTalkCount: number;
  brief: ParsedImportBrief | null;
  researchNotes: string | null;
}

export interface SynthesisImportSummaryDto {
  updatedFindings: number;
  createdFindings: number;
  totalProcessedFindings: number;
  empathyMappedCount: number;
  clustersCount: number;
  extractedPointsCount: number;
  humanTalkNotesCount: number;
  moscowItemsCount: number;
  hasResumeBrief: boolean;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asString(val: unknown): string {
  return typeof val === 'string' ? val : val == null ? '' : String(val);
}

export function stripCsvEscape(val: unknown): string {
  const trimmed = asString(val).trim();
  if (!trimmed) return '';
  return trimmed.replace(/^'(?=[@=+\-\s~])/, '');
}

function normalizeCode(val: unknown): string {
  return stripCsvEscape(val).trim().toUpperCase();
}

export function normalizeImportStatus(val: unknown): {
  status: ImportedFindingStatus;
  sentimentLabel: 'pain' | 'workaround' | 'positive' | null;
} {
  const s = stripCsvEscape(val).trim().toLowerCase();
  if (s === 'pain point' || s === 'pain') {
    return { status: 'pain', sentimentLabel: 'pain' };
  }
  if (s === 'workaround') {
    return { status: 'workaround', sentimentLabel: 'workaround' };
  }
  if (s === 'positif' || s === 'positif / delighter' || s === 'positive') {
    return { status: 'positive', sentimentLabel: 'positive' };
  }
  if (
    s === 'diarsipkan' ||
    s === 'noise / archived' ||
    s === 'noise' ||
    s === 'tidak relevan'
  ) {
    return { status: 'noise', sentimentLabel: null };
  }
  return { status: 'raw', sentimentLabel: null };
}

export function normalizeImportQuadrant(val: unknown): EmpathyQuadrant | null {
  const s = stripCsvEscape(val).trim().toLowerCase();
  if (s === 'says') return 'Says';
  if (s === 'thinks') return 'Thinks';
  if (s === 'feels') return 'Feels';
  if (s === 'does') return 'Does';
  return null;
}

function normalizeImportLabels(
  tagRaw: unknown,
  clusterNames: string[],
  isNoise: boolean
): string[] {
  const rawParts = stripCsvEscape(tagRaw)
    .split(/[|,]/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !/^bahan\s*analisa$/i.test(part));

  const out: string[] = [];
  const seen = new Set<string>();

  for (const part of rawParts) {
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(part);
  }

  if (!isNoise) {
    for (const cname of clusterNames) {
      const trimmed = cname.trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      // Skip if an existing label already prefixes/matches the cluster name
      const alreadyCovered = Array.from(seen).some(
        (existing) => existing === lower || lower.startsWith(existing)
      );
      if (!alreadyCovered) {
        seen.add(lower);
        out.push(trimmed);
      }
    }
  } else if (out.length === 0) {
    out.push('Tidak Relevan');
  }

  return out;
}

function normalizeMoscowBucket(key: string): {
  category: MoscowCategory;
  impactLevel: 'High' | 'Medium' | 'Low';
} | null {
  const norm = key.trim().toLowerCase().replace(/[^a-z]/g, '');
  if (norm === 'musthave') {
    return { category: 'Must-Have', impactLevel: 'High' };
  }
  if (norm === 'shouldhave') {
    return { category: 'Should-Have', impactLevel: 'Medium' };
  }
  if (norm === 'couldhave') {
    return { category: 'Could-Have', impactLevel: 'Low' };
  }
  if (norm === 'wonthave') {
    return { category: "Won't-Have", impactLevel: 'Low' };
  }
  return null;
}

function toValidDateIso(raw: unknown): string | null {
  const s = stripCsvEscape(raw).trim();
  if (!s) return null;
  const parsed = Date.parse(s);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

function toSafeInt(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(stripCsvEscape(val));
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

export function parseSynthesisImportPayload(raw: unknown): ParsedSynthesisImport {
  const root = asRecord(raw);
  if (!root) {
    throw new Error('Format file JSON tidak valid: root harus berupa objek JSON.');
  }

  const hasKnownSection =
    Array.isArray(root.findings) ||
    Boolean(asRecord(root.empathyMap)) ||
    Array.isArray(root.clusters) ||
    Boolean(asRecord(root.moscow)) ||
    Array.isArray(root.humanTalk) ||
    Boolean(asRecord(root.resume));

  if (!hasKnownSection) {
    throw new Error(
      'Struktur JSON tidak dikenali. Minimal harus berisi salah satu bagian: findings, empathyMap, clusters, moscow, humanTalk, atau resume.'
    );
  }

  const metaRec = asRecord(root.meta) || {};
  const meta = {
    projectSlug: stripCsvEscape(metaRec.projectSlug),
    version: stripCsvEscape(metaRec.version),
    generatedAt: stripCsvEscape(metaRec.generatedAt),
    sourceCsv: stripCsvEscape(metaRec.sourceCsv),
  };

  // 1. Parse Clusters & map code -> cluster names
  const rawClusters = Array.isArray(root.clusters) ? root.clusters : [];
  const clusterNamesByCode = new Map<string, string[]>();
  const clusters: ParsedImportCluster[] = [];
  const rawImpactScores: number[] = [];

  for (let i = 0; i < rawClusters.length; i++) {
    const c = asRecord(rawClusters[i]);
    if (!c) continue;
    const theme = stripCsvEscape(c.nama || c.theme);
    if (!theme) continue;

    const kodeTerkait = Array.isArray(c.kode_terkait || c.findingIds)
      ? ((c.kode_terkait || c.findingIds) as unknown[])
          .map((code) => normalizeCode(code))
          .filter(Boolean)
      : [];

    for (const code of kodeTerkait) {
      const list = clusterNamesByCode.get(code) || [];
      list.push(theme);
      clusterNamesByCode.set(code, list);
    }

    const akarMasalah = stripCsvEscape(c.akar_masalah || c.description);
    const solusiProduk = stripCsvEscape(c.solusi_produk);
    const kategoriDominan = stripCsvEscape(c.kategori_dominan);
    const skorDampak =
      typeof c.skor_dampak === 'number' && Number.isFinite(c.skor_dampak)
        ? c.skor_dampak
        : null;
    if (skorDampak !== null) {
      rawImpactScores.push(skorDampak);
    }

    const metaParts: string[] = [];
    if (kategoriDominan) metaParts.push(`Kategori: ${kategoriDominan}`);
    if (skorDampak !== null) metaParts.push(`Skor Dampak: ${skorDampak}`);

    const descParts = [
      akarMasalah,
      solusiProduk ? `Arah Solusi: ${solusiProduk}` : '',
      metaParts.length > 0 ? metaParts.join(' · ') : '',
    ].filter(Boolean);

    const declaredCount = toSafeInt(c.jumlah_temuan);
    clusters.push({
      externalId: stripCsvEscape(c.id) || `CL-${String(i + 1).padStart(2, '0')}`,
      theme,
      description: descParts.join('\n\n'),
      findingIds: kodeTerkait,
      frequency: kodeTerkait.length || declaredCount,
    });
  }

  // 2. Parse Empathy Map quadrants
  const empathyByCode = new Map<
    string,
    {
      quadrant: EmpathyQuadrant;
      ringkasan: string;
      statusRaw: string;
      author: string;
      source: string;
      quote: string;
    }
  >();

  const empathyObj = asRecord(root.empathyMap);
  if (empathyObj) {
    for (const [quadKey, entries] of Object.entries(empathyObj)) {
      const quadrant = normalizeImportQuadrant(quadKey);
      if (!quadrant || !Array.isArray(entries)) continue;
      for (const entry of entries) {
        const rec = asRecord(entry);
        if (!rec) continue;
        const code = normalizeCode(rec.kode || rec.code || rec.id);
        if (!code) continue;
        empathyByCode.set(code, {
          quadrant,
          ringkasan: stripCsvEscape(rec.ringkasan || rec.insight),
          statusRaw: stripCsvEscape(rec.status),
          author: stripCsvEscape(rec.penulis || rec.author),
          source: stripCsvEscape(rec.sumber || rec.source),
          quote: stripCsvEscape(rec.kutipan || rec.quote),
        });
      }
    }
  }

  // 3. Parse Findings & backfill any code referenced only in empathyMap
  const rawFindings = Array.isArray(root.findings) ? root.findings : [];
  const findings: ParsedImportFinding[] = [];
  const seenFindingCodes = new Set<string>();

  for (const item of rawFindings) {
    const rec = asRecord(item);
    if (!rec) continue;
    const code = normalizeCode(rec.Kode || rec.kode || rec.code || rec.id);
    if (!code || seenFindingCodes.has(code)) continue;
    seenFindingCodes.add(code);

    const empInfo = empathyByCode.get(code);
    const { status, sentimentLabel } = normalizeImportStatus(
      rec.Status ?? rec.status ?? empInfo?.statusRaw
    );
    const isNoise = status === 'noise';
    const rawQuad =
      normalizeImportQuadrant(rec.Kuadran ?? rec.kuadran ?? rec.quadrant) ??
      empInfo?.quadrant ??
      null;
    const empathyQuadrant = isNoise ? null : rawQuad;
    const isIncludedInAnalysis = isNoise
      ? false
      : Boolean(
          rec.Bahan_Analisa ??
            rec.isIncludedInAnalysis ??
            Boolean(empathyQuadrant)
        );
    const clusterNames = clusterNamesByCode.get(code) || [];
    const labels = normalizeImportLabels(
      rec.Tag ?? rec.tag ?? rec.labels,
      clusterNames,
      isNoise
    );
    const reason = stripCsvEscape(
      rec.Alasan_Analisa ?? rec.suggestionReason ?? empInfo?.ringkasan ?? ''
    );
    const insight = empathyQuadrant
      ? empInfo?.ringkasan || reason || null
      : null;

    findings.push({
      code,
      status,
      sentimentLabel,
      empathyQuadrant,
      isIncludedInAnalysis,
      empathySource: empathyQuadrant ? 'ai' : null,
      empathyInsight: insight,
      suggestionReason: reason || null,
      labels,
      quote: stripCsvEscape(rec.Kutipan ?? rec.kutipan ?? rec.quote) || empInfo?.quote || '',
      author:
        stripCsvEscape(rec.Penulis ?? rec.penulis ?? rec.author) ||
        empInfo?.author ||
        'Responden',
      source:
        stripCsvEscape(rec['Sumber Data'] ?? rec.sumber ?? rec.source) ||
        empInfo?.source ||
        'CSV / Manual',
      referenceUrl: stripCsvEscape(rec.Tautan ?? rec.referenceUrl ?? ''),
      keywordLabel: stripCsvEscape(rec['Kata Kunci'] ?? rec.keywordLabel ?? ''),
      score: toSafeInt(rec.Skor ?? rec.score),
      interactions: toSafeInt(rec.Interaksi ?? rec.interactions),
      createdAt: toValidDateIso(rec.Tanggal ?? rec.createdAt),
    });
  }

  for (const [code, empInfo] of empathyByCode.entries()) {
    if (seenFindingCodes.has(code)) continue;
    seenFindingCodes.add(code);
    const { status, sentimentLabel } = normalizeImportStatus(empInfo.statusRaw);
    const isNoise = status === 'noise';
    const empathyQuadrant = isNoise ? null : empInfo.quadrant;
    const clusterNames = clusterNamesByCode.get(code) || [];
    findings.push({
      code,
      status: isNoise ? 'noise' : status === 'raw' ? 'pain' : status,
      sentimentLabel: isNoise ? null : sentimentLabel ?? 'pain',
      empathyQuadrant,
      isIncludedInAnalysis: !isNoise,
      empathySource: empathyQuadrant ? 'ai' : null,
      empathyInsight: empInfo.ringkasan || null,
      suggestionReason: empInfo.ringkasan || null,
      labels: normalizeImportLabels('', clusterNames, isNoise),
      quote: empInfo.quote,
      author: empInfo.author || 'Responden',
      source: empInfo.source || 'CSV / Manual',
      referenceUrl: '',
      keywordLabel: '',
      score: 0,
      interactions: 0,
      createdAt: null,
    });
  }

  // 4. Parse MoSCoW items into ExtractedPoint + linked MoscowItem blueprints
  const moscowObj = asRecord(root.moscow);
  const moscowPoints: ParsedImportPoint[] = [];
  if (moscowObj) {
    for (const [bucketKey, items] of Object.entries(moscowObj)) {
      const normalized = normalizeMoscowBucket(bucketKey);
      if (!normalized || !Array.isArray(items)) continue;
      for (const rawItem of items) {
        const rec = asRecord(rawItem);
        if (!rec) continue;
        const title = stripCsvEscape(rec.fitur || rec.title);
        if (!title) continue;
        const description = stripCsvEscape(rec.alasan || rec.description);
        const evidenceIds = Array.isArray(rec.bukti_kode || rec.evidenceIds)
          ? ((rec.bukti_kode || rec.evidenceIds) as unknown[])
              .map((code) => normalizeCode(code))
              .filter(Boolean)
          : [];
        moscowPoints.push({
          title,
          description,
          suggestedMoscow: normalized.category,
          evidenceIds,
          impactLevel: normalized.impactLevel,
          notes: [],
        });
      }
    }
  }

  // 5. Parse Human Talk curated voices and attach to matching ExtractedPoints
  const rawHumanTalk = Array.isArray(root.humanTalk) ? root.humanTalk : [];
  let humanTalkCount = 0;
  const fallbackNotes: ParsedImportHumanTalkNote[] = [];

  for (const item of rawHumanTalk) {
    const rec = asRecord(item);
    if (!rec) continue;
    const code = normalizeCode(rec.kode || rec.code);
    const quote = stripCsvEscape(rec.kutipan || rec.quote);
    const insight = stripCsvEscape(rec.insight);
    if (!code && !quote && !insight) continue;

    const author = stripCsvEscape(rec.penulis || rec.author) || 'Responden';
    const source = stripCsvEscape(rec.sumber || rec.source);
    const quadrant = normalizeImportQuadrant(rec.kuadran || rec.quadrant);

    const headerParts = [code, author, source, quadrant].filter(Boolean);
    const bodyParts = [insight, quote ? `"${quote}"` : ''].filter(Boolean);
    const text = `[${headerParts.join(' · ')}]\n${bodyParts.join('\n\n')}`.trim();

    const noteObj: ParsedImportHumanTalkNote = {
      code,
      author,
      source,
      quadrant,
      quote,
      insight,
      text,
    };

    humanTalkCount += 1;

    // 5a. Direct evidence code match
    let targetPoint = code
      ? moscowPoints.find((pt) => pt.evidenceIds.includes(code))
      : undefined;

    // 5b. Cluster sibling match (share the same cluster code)
    if (!targetPoint && code) {
      const siblingCodes = new Set<string>();
      for (const cl of clusters) {
        if (cl.findingIds.includes(code)) {
          for (const sibling of cl.findingIds) {
            siblingCodes.add(sibling);
          }
        }
      }
      if (siblingCodes.size > 0) {
        targetPoint = moscowPoints.find((pt) =>
          pt.evidenceIds.some((ev) => siblingCodes.has(ev))
        );
      }
    }

    // 5c. First point fallback
    if (!targetPoint && moscowPoints.length > 0) {
      targetPoint = moscowPoints[0];
    }

    if (targetPoint) {
      targetPoint.notes.push(noteObj);
      if (code && !targetPoint.evidenceIds.includes(code)) {
        targetPoint.evidenceIds.push(code);
      }
    } else {
      fallbackNotes.push(noteObj);
    }
  }

  // If JSON provided humanTalk without moscow points, create a fallback review point
  if (moscowPoints.length === 0 && fallbackNotes.length > 0) {
    moscowPoints.push({
      title: 'Sorotan Suara Pengguna Terkurasi',
      description:
        'Kutipan terkurasi hasil import analisa JSON untuk ditinjau pada diskusi Human Talk.',
      suggestedMoscow: 'Should-Have',
      evidenceIds: Array.from(
        new Set(fallbackNotes.map((n) => n.code).filter(Boolean))
      ),
      impactLevel: 'Medium',
      notes: fallbackNotes,
    });
  }

  // 6. Parse Resume -> brief & researchNotes
  const resumeObj = asRecord(root.resume);
  const problemStatement = stripCsvEscape(resumeObj?.pernyataan_masalah);
  const solutionDirection = stripCsvEscape(resumeObj?.arah_solusi_mvp);
  const summaryStats = asRecord(resumeObj?.ringkasan_data);

  const validFindingsCount = findings.filter(
    (f) => f.isIncludedInAnalysis && f.status !== 'noise'
  ).length;
  const avgClusterImpact =
    rawImpactScores.length > 0
      ? rawImpactScores.reduce((acc, s) => acc + s, 0) / rawImpactScores.length
      : 8.5;
  const reachScore = Math.min(10, Math.max(4, Math.round(avgClusterImpact)));
  const severityScore = Math.min(
    10,
    Math.max(4, Math.round(avgClusterImpact - 0.3))
  );
  const viralityScore = Math.min(
    10,
    Math.max(3, Math.round(avgClusterImpact - 1.0))
  );
  const impactScore = Math.min(
    100,
    Math.max(10, Math.round(avgClusterImpact * 10))
  );
  const impactLevel: 'High' | 'Medium' | 'Low' =
    impactScore >= 75 ? 'High' : impactScore >= 45 ? 'Medium' : 'Low';

  const evidencePool = Array.from(
    new Set([
      ...moscowPoints.flatMap((pt) => pt.notes.map((n) => n.code)).filter(Boolean),
      ...findings
        .filter((f) => f.isIncludedInAnalysis && f.status !== 'noise')
        .map((f) => f.code),
    ])
  ).slice(0, 12);

  const clusterThemes = clusters.map((c) => c.theme).filter(Boolean);

  const brief: ParsedImportBrief | null =
    problemStatement || clusterThemes.length > 0
      ? {
          id: `BRF-IMP-${(meta.generatedAt || new Date().toISOString()).slice(0, 10).replace(/-/g, '')}`,
          generatedAt:
            (meta.generatedAt && meta.generatedAt.slice(0, 10)) ||
            new Date().toISOString().slice(0, 10),
          clusterThemes,
          problemStatement:
            problemStatement ||
            (clusterThemes.length > 0
              ? clusterThemes.join('; ')
              : 'Ringkasan hasil analisa riset UX terkurasi.'),
          impactScore,
          impactLevel,
          impactMatrix: {
            reach: reachScore,
            severity: severityScore,
            virality: viralityScore,
          },
          evidenceIds: evidencePool,
          tokensUsed: 0,
          cached: false,
        }
      : null;

  const researchNoteLines: string[] = [];
  if (solutionDirection) {
    researchNoteLines.push(`Arah Solusi MVP:\n${solutionDirection}`);
  }
  if (summaryStats) {
    const rawTotal = toSafeInt(summaryStats.total_data_mentah);
    const archivedTotal = toSafeInt(summaryStats.total_noise_diarsipkan);
    const validTotal = toSafeInt(summaryStats.total_bahan_analisa_valid);
    const painTotal = toSafeInt(summaryStats.pain_point);
    const workTotal = toSafeInt(summaryStats.workaround);
    const posTotal = toSafeInt(summaryStats.positif);
    if (rawTotal > 0 || validTotal > 0) {
      researchNoteLines.push(
        `Ringkasan Kurasi Data: ${rawTotal || findings.length} total mentah · ${archivedTotal} noise diarsipkan · ${validTotal || validFindingsCount} bahan analisa valid (${painTotal} Pain Point, ${workTotal} Workaround, ${posTotal} Positif).`
      );
    }
  }
  if (meta.sourceCsv) {
    researchNoteLines.push(`Sumber import JSON: ${meta.sourceCsv}`);
  }

  const empathyMappedCount = findings.filter((f) => Boolean(f.empathyQuadrant)).length;

  return {
    meta,
    findings,
    empathyMappedCount,
    clusters,
    moscowPoints,
    humanTalkCount,
    brief,
    researchNotes:
      researchNoteLines.length > 0 ? researchNoteLines.join('\n\n') : null,
  };
}
