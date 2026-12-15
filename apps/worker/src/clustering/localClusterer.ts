import { FindingStatusEnum, Prisma } from '@prisma/client';
import {
  classifyFindingHeuristic,
  ClusteringScope,
  extractAuthorRating,
  fromSentimentLabelToStatus,
  isGenericNoiseFinding,
  isValidEmpathyQuadrant,
  toSentimentLabel,
} from '@signal/shared';
import { prisma } from '../prisma';
import { publishWorkspaceEvent } from '../queues/events-publisher';
import { computeEmbeddings, dotProduct, l2Normalize } from './minilm';

type ClusterLane = 'pain' | 'workaround' | 'positive';

const LANE_PREFIX: Record<ClusterLane, string> = {
  pain: 'Kendala',
  workaround: 'Workaround & Saran',
  positive: 'Apresiasi',
};

const STOPWORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'untuk', 'pada', 'dengan',
  'tidak', 'gak', 'nggak', 'ga', 'tdk', 'tak', 'aja', 'saja', 'bisa', 'ada',
  'sudah', 'udah', 'saya', 'aku', 'kami', 'kita', 'nya', 'tapi', 'kalau', 'kalo',
  'buat', 'atau', 'dalam', 'juga', 'lebih', 'sangat', 'banget', 'terus', 'lagi',
  'terlalu', 'sekali', 'jadi', 'bikin', 'malah', 'sama', 'masih', 'belum',
  'cuma', 'hanya', 'kok', 'sih', 'lah', 'dong', 'nih', 'tuh', 'yg', 'dg',
  'utk', 'krn', 'dgn', 'td', 'skrg', 'ya', 'karena', 'agar', 'supaya', 'biar',
  'saat', 'waktu', 'mau', 'akan', 'harus', 'perlu', 'sering', 'selalu', 'semua',
  'apa', 'kenapa', 'mengapa', 'bagaimana', 'the', 'and', 'for', 'with', 'this',
  'that', 'are', 'was', 'from', 'have', 'not', 'but', 'very', 'just', 'aplikasi',
  'apk', 'apl', 'app', 'apps', 'pengguna', 'user', 'users', 'fitur', 'layanan',
  'sistem', 'orang', 'pihak', 'kali',
]);

const KEEP_UPPERCASE = new Set(['qris', 'otp', 'ui', 'ux', 'atm', 'api', 'cs', 'pin', 'va', 'sms', 'ktp']);

function clampClusteringThreshold(raw?: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0.52;
  return Math.min(0.75, Math.max(0.4, Number(n.toFixed(2))));
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && w.length <= 16);
}

function buildTfVector(tokens: string[]): Map<string, number> {
  const vec = new Map<string, number>();
  for (const t of tokens) {
    vec.set(t, (vec.get(t) || 0) + 1);
  }
  return vec;
}

function cosineSimilarity(
  a: Map<string, number>,
  b: Map<string, number>
): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, v] of a.entries()) {
    normA += v * v;
    const bv = b.get(k);
    if (bv) dot += v * bv;
  }
  for (const v of b.values()) normB += v * v;
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export interface LocalClusterInputFinding {
  code?: string;
  id?: string;
  quote: string;
  author?: string;
  source?: string;
  status?: string;
  isIncludedInAnalysis?: boolean;
  suggestedStatus?: string;
  labels?: string[];
  keywordLabel?: string;
}

export interface GeneratedLocalCluster {
  theme: string;
  description: string;
  findingIds: string[];
  frequency: number;
  lane: ClusterLane;
}

function resolveFindingLane(
  f: LocalClusterInputFinding
): ClusterLane | null {
  const s = (f.status || '').toLowerCase();
  if (s === 'noise' || s === 'noise / archived') {
    return null;
  }
  if (s === 'pain' || s === 'pain point') return 'pain';
  if (s === 'workaround') return 'workaround';
  if (s === 'positive' || s === 'positif / delighter') return 'positive';

  // Raw finding (or explicitly opted-in without explicit sentiment): infer sentiment lane from suggestion or heuristics
  const suggested = (f.suggestedStatus || '').toLowerCase();
  if (!f.isIncludedInAnalysis && (suggested === 'noise / archived' || suggested === 'noise')) {
    return null;
  }
  if (suggested === 'workaround') return 'workaround';
  if (suggested === 'positif / delighter' || suggested === 'positive') {
    return 'positive';
  }
  if (suggested === 'pain point' || suggested === 'pain') {
    return 'pain';
  }

  if (!f.isIncludedInAnalysis && isGenericNoiseFinding(f)) {
    return null;
  }

  const h = classifyFindingHeuristic({
    quote: f.quote,
    author: f.author,
    source: f.source,
  });
  if (
    !f.isIncludedInAnalysis &&
    h.suggestedStatus === 'Noise / Archived' &&
    h.confidence >= 0.85
  ) {
    return null;
  }
  if (h.lane === 'workaround') return 'workaround';
  if (h.lane === 'positive') return 'positive';

  const rating = extractAuthorRating(f.author);
  if (rating !== null && rating >= 4 && h.lane !== 'pain') {
    return 'positive';
  }
  return 'pain';
}

function formatThemeWord(word: string): string {
  const lower = word.toLowerCase();
  if (KEEP_UPPERCASE.has(lower)) return lower.toUpperCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function pickRepresentativeMedoidIndex(
  items: LocalClusterInputFinding[],
  vectors: number[][] | null,
  idxs: number[]
): number {
  if (idxs.length <= 1) return idxs[0] ?? 0;

  if (vectors) {
    const dim = vectors[idxs[0]].length;
    const sum = new Array<number>(dim).fill(0);
    for (const idx of idxs) {
      const v = vectors[idx];
      for (let d = 0; d < dim; d++) sum[d] += v[d];
    }
    const centroid = l2Normalize(sum);

    let bestIdx = idxs[0];
    let bestScore = -Infinity;
    for (const idx of idxs) {
      const sim = dotProduct(vectors[idx], centroid);
      const qLen = items[idx].quote.trim().length;
      const lenBonus = qLen >= 20 && qLen <= 160 ? 0.03 : 0;
      if (sim + lenBonus > bestScore) {
        bestScore = sim + lenBonus;
        bestIdx = idx;
      }
    }
    return bestIdx;
  }

  return [...idxs].sort((a, b) => {
    const la = items[a].quote.length;
    const lb = items[b].quote.length;
    const target = 70;
    return Math.abs(la - target) - Math.abs(lb - target);
  })[0];
}

/**
 * Generates clean, human-readable cluster names from centroid medoid phrases & cluster term frequencies.
 * Filters stopwords, fused typos (>16 chars), and 1-time typo tokens.
 */
function buildCleanClusterTheme(
  lane: ClusterLane,
  items: LocalClusterInputFinding[],
  vectors: number[][] | null,
  idxs: number[],
  globalTermFreq: Map<string, number>,
  clusterIdx: number
): string {
  const prefix = LANE_PREFIX[lane];

  const labelCounts = new Map<string, number>();
  for (const idx of idxs) {
    for (const lbl of items[idx].labels || []) {
      const clean = lbl.trim();
      if (clean) labelCounts.set(clean, (labelCounts.get(clean) || 0) + 1);
    }
  }
  const topLabel = Array.from(labelCounts.entries()).sort(
    (a, b) => b[1] - a[1]
  )[0];
  if (topLabel && (topLabel[1] >= 2 || idxs.length === 1)) {
    return topLabel[0].startsWith(prefix)
      ? topLabel[0]
      : `${prefix}: ${topLabel[0]}`;
  }

  const clusterTermFreq = new Map<string, number>();
  for (const idx of idxs) {
    const uniqueInQuote = new Set(tokenize(items[idx].quote));
    for (const tok of uniqueInQuote) {
      if (tok.length < 3 || STOPWORDS.has(tok) || /^\d+$/.test(tok)) continue;
      clusterTermFreq.set(tok, (clusterTermFreq.get(tok) || 0) + 1);
    }
  }

  const minFreq = idxs.length >= 3 ? 2 : 1;
  const medoidIdx = pickRepresentativeMedoidIndex(items, vectors, idxs);
  const medoidRawWords = items[medoidIdx].quote
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && w.length <= 16);

  // Find cleanest 3..5 word window inside the medoid quote scoring highest on shared clean terms
  let bestWindow: string[] = [];
  let bestWindowScore = -1;

  for (let start = 0; start < medoidRawWords.length; start++) {
    const firstLower = medoidRawWords[start].toLowerCase();
    if (STOPWORDS.has(firstLower) || firstLower.length < 3) continue;

    for (let len = 2; len <= 5 && start + len <= medoidRawWords.length; len++) {
      const slice = medoidRawWords.slice(start, start + len);
      const lastLower = slice[slice.length - 1].toLowerCase();
      if (STOPWORDS.has(lastLower) || lastLower.length < 3) continue;

      let score = 0;
      let validWords = 0;
      for (const rawW of slice) {
        const lower = rawW.toLowerCase();
        if (STOPWORDS.has(lower) || /^\d+$/.test(lower)) continue;
        const gFreq = globalTermFreq.get(lower) || 0;
        const cFreq = clusterTermFreq.get(lower) || 0;
        if (idxs.length >= 2 && gFreq <= 1 && cFreq <= 1) continue;
        validWords += 1;
        score += cFreq * 2 + Math.min(gFreq, 4) * 0.4;
      }

      if (validWords >= 2 && score > bestWindowScore) {
        bestWindowScore = score;
        bestWindow = slice;
      }
    }
  }

  if (bestWindow.length >= 2) {
    const cleanedWords = bestWindow
      .filter((w, i) => {
        const lower = w.toLowerCase();
        if ((i === 0 || i === bestWindow.length - 1) && STOPWORDS.has(lower)) {
          return false;
        }
        return w.length <= 16;
      })
      .slice(0, 5)
      .map(formatThemeWord);
    if (cleanedWords.length >= 2) {
      return `${prefix}: ${cleanedWords.join(' ')}`;
    }
  }

  // Fallback to highest-frequency clean cluster keywords (strictly deduplicated, max 4 words)
  const cleanTopTerms = Array.from(clusterTermFreq.entries())
    .filter(([tok, freq]) => {
      if (tok.length < 3 || tok.length > 16 || STOPWORDS.has(tok)) return false;
      if (idxs.length >= 2 && freq < minFreq && (globalTermFreq.get(tok) || 0) <= 1) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([tok]) => formatThemeWord(tok));

  if (cleanTopTerms.length > 0) {
    return `${prefix}: ${cleanTopTerms.join(' ')}`;
  }

  const kw = items[medoidIdx].keywordLabel?.trim();
  return kw ? `${prefix}: ${kw} (#${clusterIdx + 1})` : `${prefix} (#${clusterIdx + 1})`;
}

/**
 * Average-linkage / centroid agglomerative clustering inside a single sentiment lane.
 * Cosine similarity of mean normalized vectors equals average pairwise cosine similarity.
 */
function agglomerativeClusterLane(
  laneItems: LocalClusterInputFinding[],
  laneVectors: number[][] | null,
  laneTfVectors: Map<string, number>[] | null,
  threshold: number
): number[][] {
  if (laneItems.length === 0) return [];

  if (laneVectors) {
    const groups: number[][] = laneItems.map((_, idx) => [idx]);
    const meanVectors: number[][] = laneVectors.map((v) => [...v]);

    while (groups.length > 1) {
      let bestI = -1;
      let bestJ = -1;
      let bestSim = -1;

      for (let i = 0; i < groups.length; i++) {
        for (let j = i + 1; j < groups.length; j++) {
          let sim = dotProduct(meanVectors[i], meanVectors[j]);

          const labelsI = laneItems[groups[i][0]]?.labels || [];
          const labelsJ = laneItems[groups[j][0]]?.labels || [];
          const sharedLabel = labelsI.some((l) => labelsJ.includes(l));
          if (sharedLabel && sim >= threshold - 0.12) {
            sim = Math.max(sim, threshold);
          }

          if (sim > bestSim) {
            bestSim = sim;
            bestI = i;
            bestJ = j;
          }
        }
      }

      if (bestSim < threshold || bestI < 0 || bestJ < 0) {
        break;
      }

      const countA = groups[bestI].length;
      const countB = groups[bestJ].length;
      const total = countA + countB;
      const mergedMean = new Array<number>(meanVectors[bestI].length);
      for (let d = 0; d < mergedMean.length; d++) {
        mergedMean[d] =
          (meanVectors[bestI][d] * countA + meanVectors[bestJ][d] * countB) /
          total;
      }

      groups[bestI] = [...groups[bestI], ...groups[bestJ]];
      meanVectors[bestI] = mergedMean;
      groups.splice(bestJ, 1);
      meanVectors.splice(bestJ, 1);
    }

    return groups.sort((a, b) => b.length - a.length);
  }

  // TF-IDF average-linkage fallback
  const tfThreshold = Math.max(0.16, Math.min(0.42, threshold * 0.42));
  const groups: number[][] = laneItems.map((_, idx) => [idx]);

  while (groups.length > 1) {
    let bestI = -1;
    let bestJ = -1;
    let bestSim = -1;

    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        let pairSum = 0;
        for (const a of groups[i]) {
          for (const b of groups[j]) {
            pairSum += cosineSimilarity(laneTfVectors![a], laneTfVectors![b]);
          }
        }
        let avgSim = pairSum / (groups[i].length * groups[j].length);
        const labelsI = laneItems[groups[i][0]]?.labels || [];
        const labelsJ = laneItems[groups[j][0]]?.labels || [];
        if (labelsI.some((l) => labelsJ.includes(l))) {
          avgSim = Math.max(avgSim, tfThreshold);
        }
        if (avgSim > bestSim) {
          bestSim = avgSim;
          bestI = i;
          bestJ = j;
        }
      }
    }

    if (bestSim < tfThreshold || bestI < 0 || bestJ < 0) {
      break;
    }

    groups[bestI] = [...groups[bestI], ...groups[bestJ]];
    groups.splice(bestJ, 1);
  }

  return groups.sort((a, b) => b.length - a.length);
}

export async function clusterFindingsLocally(
  findings: LocalClusterInputFinding[],
  options?: {
    similarityThreshold?: number;
    modelPreference?: string;
    scope?: ClusteringScope;
  }
): Promise<{ engine: string; clusters: GeneratedLocalCluster[] }> {
  const scope: ClusteringScope = options?.scope || 'valid_only';
  const eligible: { item: LocalClusterInputFinding; lane: ClusterLane }[] = [];

  for (const f of findings) {
    const statusLower = (f.status || '').toLowerCase();
    const isValidStatus =
      statusLower === 'pain' ||
      statusLower === 'pain point' ||
      statusLower === 'workaround' ||
      statusLower === 'positive' ||
      statusLower === 'positif / delighter';

    if (!f.isIncludedInAnalysis && scope === 'valid_only' && f.status && !isValidStatus) {
      continue;
    }

    const lane = resolveFindingLane(f);
    if (!lane) continue;
    eligible.push({ item: f, lane });
  }

  if (eligible.length === 0) {
    return { engine: 'none', clusters: [] };
  }

  const threshold = clampClusteringThreshold(options?.similarityThreshold ?? 0.52);
  const modelPref = options?.modelPreference || 'minilm-l12-v2';

  const texts = eligible.map(({ item }) => {
    const labels = Array.isArray(item.labels) ? item.labels.join(' ') : '';
    return `${labels} ${item.quote}`.trim();
  });

  const { vectors, engine } = await computeEmbeddings(texts, modelPref);
  const tfVectors = vectors ? null : texts.map((t) => buildTfVector(tokenize(t)));

  const globalTermFreq = new Map<string, number>();
  for (const { item } of eligible) {
    for (const tok of tokenize(item.quote)) {
      if (!STOPWORDS.has(tok) && !/^\d+$/.test(tok)) {
        globalTermFreq.set(tok, (globalTermFreq.get(tok) || 0) + 1);
      }
    }
  }

  const allClusters: GeneratedLocalCluster[] = [];

  for (const lane of ['pain', 'workaround', 'positive'] as ClusterLane[]) {
    const globalIdxs: number[] = [];
    for (let i = 0; i < eligible.length; i++) {
      if (eligible[i].lane === lane) globalIdxs.push(i);
    }
    if (globalIdxs.length === 0) continue;

    const laneItems = globalIdxs.map((gi) => eligible[gi].item);
    const laneVecs = vectors ? globalIdxs.map((gi) => vectors[gi]) : null;
    const laneTfVecs = tfVectors ? globalIdxs.map((gi) => tfVectors[gi]) : null;

    const groups = agglomerativeClusterLane(
      laneItems,
      laneVecs,
      laneTfVecs,
      threshold
    );

    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const localIdxs = groups[gIdx];
      const theme = buildCleanClusterTheme(
        lane,
        laneItems,
        laneVecs,
        localIdxs,
        globalTermFreq,
        gIdx
      );

      const findingIds = localIdxs.map(
        (li) => laneItems[li].code || laneItems[li].id || `FND-${li}`
      );
      const rawCount = localIdxs.filter((li) => {
        const st = (laneItems[li].status || '').toLowerCase();
        return !st || st === 'raw' || st === 'raw / perlu triage';
      }).length;
      const validCount = findingIds.length - rawCount;

      allClusters.push({
        theme,
        description:
          rawCount > 0
            ? `${findingIds.length} temuan (${validCount} valid, ${rawCount} raw) dikelompokkan berdasarkan kemiripan makna.`
            : `${findingIds.length} temuan valid dikelompokkan berdasarkan kemiripan makna.`,
        findingIds,
        frequency: findingIds.length,
        lane,
      });
    }
  }

  // Sort by cluster size descending, keeping Kendala/Workaround prominent above same-sized praise
  const laneWeight: Record<ClusterLane, number> = {
    pain: 3,
    workaround: 2,
    positive: 1,
  };
  allClusters.sort(
    (a, b) =>
      b.frequency - a.frequency || laneWeight[b.lane] - laneWeight[a.lane]
  );

  return { engine, clusters: allClusters };
}

export async function runLocalSemanticClustering(
  versionId: string,
  options?: {
    similarityThreshold?: number;
    scope?: ClusteringScope;
  }
): Promise<{
  engine: string;
  clusterCount: number;
}> {
  const version = await prisma.researchVersion.findUnique({
    where: { id: versionId },
    include: {
      findings: true,
      project: { select: { ownerId: true } },
    },
  });

  if (!version) {
    return { engine: 'none', clusterCount: 0 };
  }

  const settings = await prisma.workspaceSetting.findUnique({
    where: { userId: version.project.ownerId },
  });

  const scope: ClusteringScope = options?.scope || 'valid_only';
  const threshold = clampClusteringThreshold(
    options?.similarityThreshold ?? settings?.clusteringSimilarityThreshold ?? 0.52
  );

  // Strictly include ONLY findings mapped to Empathy Map and opted into active analysis
  const candidateFindings = version.findings.filter(
    (f) =>
      Boolean(f.isIncludedInAnalysis) &&
      f.status !== FindingStatusEnum.noise &&
      isValidEmpathyQuadrant(f.empathyQuadrant)
  );
  const activeCodes = new Set(candidateFindings.map((f) => f.code));

  // Prune any excluded / unchecked findings out of existing manual clusters too
  const manualClusters = await prisma.cluster.findMany({
    where: { versionId, isManual: true },
  });
  for (const mc of manualClusters) {
    const currentIds = Array.isArray(mc.findingIds)
      ? (mc.findingIds as string[])
      : [];
    const prunedIds = currentIds.filter((code) => activeCodes.has(code));
    if (prunedIds.length !== currentIds.length) {
      await prisma.cluster
        .update({
          where: { id: mc.id },
          data: {
            findingIds: prunedIds as Prisma.InputJsonValue,
            frequency: prunedIds.length,
          },
        })
        .catch(() => undefined);
    }
  }

  if (candidateFindings.length === 0) {
    await prisma.$transaction([
      prisma.cluster.deleteMany({
        where: { versionId, isManual: false },
      }),
      prisma.researchVersion.update({
        where: { id: versionId },
        data: { isAiStale: false },
      }),
    ]);
    await publishWorkspaceEvent({
      type: 'cluster-updated',
      ownerId: version.project.ownerId,
      projectId: version.projectId,
      versionId,
    });
    return { engine: 'none', clusterCount: 0 };
  }

  const statusMap: Record<FindingStatusEnum, string> = {
    [FindingStatusEnum.raw]: 'Raw / Perlu Triage',
    [FindingStatusEnum.pain]: 'Pain Point',
    [FindingStatusEnum.workaround]: 'Workaround',
    [FindingStatusEnum.positive]: 'Positif / Delighter',
    [FindingStatusEnum.noise]: 'Noise / Archived',
  };

  const { engine, clusters } = await clusterFindingsLocally(
    candidateFindings.map((f) => {
      const explicitSentiment = toSentimentLabel(f.sentimentLabel);
      const resolvedStatus = explicitSentiment
        ? fromSentimentLabelToStatus(explicitSentiment)
        : statusMap[f.status];
      return {
        code: f.code,
        quote: f.empathyCleanedQuote?.trim() || f.quote,
        author: f.author,
        source: f.source,
        status: resolvedStatus,
        isIncludedInAnalysis: Boolean(f.isIncludedInAnalysis),
        suggestedStatus: f.suggestedStatus ? statusMap[f.suggestedStatus] : undefined,
        labels: Array.isArray(f.labels) ? (f.labels as string[]) : [],
        keywordLabel: f.keywordLabel,
      };
    }),
    {
      similarityThreshold: threshold,
      modelPreference: settings?.localClusteringModel || 'minilm-l12-v2',
      scope,
    }
  );

  try {
    await prisma.$transaction(async (tx) => {
      await tx.cluster.deleteMany({
        where: { versionId, isManual: false },
      });
      for (let i = 0; i < clusters.length; i++) {
        const cluster = clusters[i];
        await tx.cluster.create({
          data: {
            versionId,
            theme: cluster.theme,
            description: cluster.description,
            findingIds: cluster.findingIds as Prisma.InputJsonValue,
            frequency: cluster.frequency,
            selected: cluster.lane !== 'positive' && i < 5,
            isManual: false,
          },
        });
      }
      await tx.researchVersion.update({
        where: { id: versionId },
        data: { isAiStale: false },
      });
    });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'P2003' || code === 'P2025') {
      return { engine: 'none', clusterCount: 0 };
    }
    throw err;
  }
  await publishWorkspaceEvent({
    type: 'cluster-updated',
    ownerId: version.project.ownerId,
    projectId: version.projectId,
    versionId,
  });

  return { engine, clusterCount: clusters.length };
}
