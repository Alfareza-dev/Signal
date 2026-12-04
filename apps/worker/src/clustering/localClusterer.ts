import { FindingStatusEnum, Prisma } from '@prisma/client';
import { prisma } from '../prisma';

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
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

type FeatureExtractorFn = (
  text: string,
  opts: { pooling: 'mean'; normalize: boolean }
) => Promise<{ data: Float32Array | number[] }>;

let cachedExtractorPromise: Promise<FeatureExtractorFn> | null = null;

async function getMiniLmExtractor(): Promise<FeatureExtractorFn> {
  if (!cachedExtractorPromise) {
    cachedExtractorPromise = (async () => {
      const dynamicImport = new Function('m', 'return import(m)') as (
        m: string
      ) => Promise<{
        pipeline: (
          task: string,
          model: string,
          opts?: Record<string, unknown>
        ) => Promise<FeatureExtractorFn>;
      }>;
      const { pipeline } = await dynamicImport('@huggingface/transformers');
      console.log(
        '[clustering] Loading HuggingFace Xenova/paraphrase-multilingual-MiniLM-L12-v2 (ONNX q8)...'
      );
      const extractor = await pipeline(
        'feature-extraction',
        'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
        { dtype: 'q8' }
      );
      console.log(
        '[clustering] Model paraphrase-multilingual-MiniLM-L12-v2 ready.'
      );
      return extractor;
    })().catch((err) => {
      cachedExtractorPromise = null;
      throw err;
    });
  }
  return cachedExtractorPromise;
}

async function computeEmbeddings(
  texts: string[],
  modelPreference: string
): Promise<{ vectors: number[][] | null; engine: string }> {
  if (modelPreference !== 'minilm-l12-v2') {
    return { vectors: null, engine: 'tfidf-cosine' };
  }

  try {
    const extractor = await getMiniLmExtractor();
    const vectors: number[][] = [];
    for (const text of texts) {
      const out = await extractor(text, { pooling: 'mean', normalize: true });
      vectors.push(Array.from(out.data));
    }
    return { vectors, engine: 'paraphrase-multilingual-MiniLM-L12-v2' };
  } catch (err) {
    console.warn(
      '[clustering] Gagal memuat model ONNX MiniLM, beralih ke tfidf-cosine:',
      err instanceof Error ? err.message : ''
    );
    return { vectors: null, engine: 'tfidf-cosine-fallback' };
  }
}

function dotProduct(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

export interface LocalClusterInputFinding {
  code?: string;
  id?: string;
  quote: string;
  status?: string;
  labels?: string[];
  keywordLabel?: string;
}

export interface GeneratedLocalCluster {
  theme: string;
  description: string;
  findingIds: string[];
  frequency: number;
}

export async function clusterFindingsLocally(
  findings: LocalClusterInputFinding[],
  options?: {
    similarityThreshold?: number;
    modelPreference?: string;
  }
): Promise<{ engine: string; clusters: GeneratedLocalCluster[] }> {
  const validFindings = findings.filter((f) => {
    if (!f.status) return true;
    const s = f.status.toLowerCase();
    return (
      s === 'pain' ||
      s === 'pain point' ||
      s === 'workaround' ||
      s === 'positive' ||
      s === 'positif / delighter'
    );
  });

  if (validFindings.length === 0) {
    return { engine: 'none', clusters: [] };
  }

  const modelPref = options?.modelPreference || 'minilm-l12-v2';
  const texts = validFindings.map((f) => {
    const labels = Array.isArray(f.labels) ? f.labels.join(' ') : '';
    return `${labels} ${f.quote}`.trim();
  });

  const { vectors, engine } = await computeEmbeddings(texts, modelPref);
  const tfVectors = vectors
    ? null
    : texts.map((t) => buildTfVector(tokenize(t)));

  const rawThreshold = options?.similarityThreshold ?? (vectors ? 0.68 : 0.22);
  const threshold = vectors ? rawThreshold : Math.min(rawThreshold, 0.28);

  const assigned = new Set<number>();
  const groups: number[][] = [];

  for (let i = 0; i < validFindings.length; i++) {
    if (assigned.has(i)) continue;
    assigned.add(i);
    const group = [i];

    for (let j = i + 1; j < validFindings.length; j++) {
      if (assigned.has(j)) continue;
      const sim = vectors
        ? dotProduct(vectors[i], vectors[j])
        : cosineSimilarity(tfVectors![i], tfVectors![j]);

      const labelsI = Array.isArray(validFindings[i].labels)
        ? validFindings[i].labels!
        : [];
      const labelsJ = Array.isArray(validFindings[j].labels)
        ? validFindings[j].labels!
        : [];
      const sharedLabel = labelsI.some((l) => labelsJ.includes(l));

      if (sim >= threshold || sharedLabel) {
        assigned.add(j);
        group.push(j);
      }
    }

    groups.push(group);
  }

  const STOPWORDS = new Set([
    'yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'untuk', 'pada', 'dengan',
    'tidak', 'gak', 'nggak', 'aja', 'saja', 'bisa', 'ada', 'sudah', 'udah',
    'saya', 'aku', 'kami', 'kita', 'nya', 'tapi', 'kalau', 'kalo', 'buat',
    'atau', 'dalam', 'juga', 'lebih', 'sangat', 'banget', 'terus', 'lagi',
    'the', 'and', 'for', 'with', 'this', 'that', 'are', 'was', 'from', 'have',
    'aplikasi', 'app', 'apps',
  ]);

  const clusters: GeneratedLocalCluster[] = groups.map((idxs, clusterIdx) => {
    const rep = validFindings[idxs[0]];
    const repId = rep.code || rep.id || 'FND-100';
    const repLabels = Array.isArray(rep.labels) ? rep.labels : [];
    const isPositive =
      rep.status?.toLowerCase() === 'positive' ||
      rep.status === 'Positif / Delighter';

    const termCounts = new Map<string, number>();
    for (const idx of idxs) {
      for (const tok of tokenize(validFindings[idx].quote)) {
        if (tok.length >= 4 && !STOPWORDS.has(tok) && !/^\d+$/.test(tok)) {
          termCounts.set(tok, (termCounts.get(tok) || 0) + 1);
        }
      }
    }
    const topTerms = Array.from(termCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));

    const autoTopic =
      topTerms.length > 0
        ? `${isPositive ? 'Apresiasi' : 'Pola Masalah'}: ${topTerms.join(', ')}`
        : rep.keywordLabel
        ? `${rep.keywordLabel} (#${clusterIdx + 1})`
        : `Tema ${repId}`;

    const theme = repLabels[0] || autoTopic;

    const findingIds = idxs.map(
      (idx) => validFindings[idx].code || validFindings[idx].id || `FND-${idx}`
    );

    return {
      theme,
      description: `${findingIds.length} temuan dikelompokkan secara semantik (${engine})`,
      findingIds,
      frequency: findingIds.length,
    };
  });

  return { engine, clusters };
}

export async function runLocalSemanticClustering(versionId: string): Promise<{
  engine: string;
  clusterCount: number;
}> {
  const [version, settings] = await Promise.all([
    prisma.researchVersion.findUnique({
      where: { id: versionId },
      include: { findings: true },
    }),
    prisma.workspaceSetting.findUnique({ where: { id: 'default' } }),
  ]);

  if (!version) {
    throw new Error(`ResearchVersion ${versionId} not found`);
  }

  const validFindings = version.findings.filter(
    (f) =>
      f.status === FindingStatusEnum.pain ||
      f.status === FindingStatusEnum.workaround ||
      f.status === FindingStatusEnum.positive
  );

  await prisma.cluster.deleteMany({
    where: { versionId, isManual: false },
  });

  if (validFindings.length === 0) {
    await prisma.researchVersion.update({
      where: { id: versionId },
      data: { isAiStale: false },
    });
    return { engine: 'none', clusterCount: 0 };
  }

  const { engine, clusters } = await clusterFindingsLocally(
    validFindings.map((f) => ({
      code: f.code,
      quote: f.quote,
      status: f.status,
      labels: Array.isArray(f.labels) ? (f.labels as string[]) : [],
      keywordLabel: f.keywordLabel,
    })),
    {
      similarityThreshold: settings?.clusteringSimilarityThreshold ?? 0.68,
      modelPreference: settings?.localClusteringModel || 'minilm-l12-v2',
    }
  );

  for (const cluster of clusters) {
    await prisma.cluster.create({
      data: {
        versionId,
        theme: cluster.theme,
        description: cluster.description,
        findingIds: cluster.findingIds as Prisma.InputJsonValue,
        frequency: cluster.frequency,
        selected: true,
        isManual: false,
      },
    });
  }

  await prisma.researchVersion.update({
    where: { id: versionId },
    data: { isAiStale: false },
  });

  return { engine, clusterCount: clusters.length };
}
