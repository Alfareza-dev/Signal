import { FindingStatusEnum } from '@prisma/client';
import {
  classifyFindingHeuristic,
  doesFindingMentionTarget,
  FindingStatus,
  TriageSuggestionResult,
} from '@signal/shared';
import { computeEmbeddings, dotProduct } from '../clustering/minilm';

type SemanticAnchorGroup = {
  lane: TriageSuggestionResult['lane'];
  status: FindingStatus;
  reason: string;
  samples: string[];
};

const SEMANTIC_ANCHORS: SemanticAnchorGroup[] = [
  {
    lane: 'pain',
    status: 'Pain Point',
    reason: 'Mirip pola keluhan atau kendala pengguna (MiniLM)',
    samples: [
      'aplikasi sering error gagal transaksi saldo terpotong susah login',
      'biaya admin terlalu mahal proses lambat layanan mengecewakan',
    ],
  },
  {
    lane: 'workaround',
    status: 'Workaround',
    reason: 'Mirip pola solusi alternatif atau saran fitur (MiniLM)',
    samples: [
      'terpaksa pakai cara manual pindah ke aplikasi lain karena fitur belum tersedia',
      'akali kendala dengan tangkapan layar atau transfer lewat jalur lain',
    ],
  },
  {
    lane: 'positive',
    status: 'Positif / Delighter',
    reason: 'Mirip pola apresiasi fitur dan pengalaman positif (MiniLM)',
    samples: [
      'fitur aplikasi sangat membantu transaksi cepat tampilan rapi dan mudah dipakai',
    ],
  },
  {
    lane: 'noise',
    status: 'Noise / Archived',
    reason: 'Mirip pola pujian generik atau abstrak metode teknis (MiniLM)',
    samples: [
      'amanah selalu mantap bagus banget terima kasih bintang lima',
      'penelitian menggunakan metode algoritma naive bayes particle swarm optimization',
    ],
  },
];

let cachedAnchorEmbeddingsPromise: Promise<number[][][] | null> | null = null;

async function getAnchorEmbeddings(): Promise<number[][][] | null> {
  if (!cachedAnchorEmbeddingsPromise) {
    cachedAnchorEmbeddingsPromise = (async () => {
      const flatSamples = SEMANTIC_ANCHORS.flatMap((g) => g.samples);
      const { vectors } = await computeEmbeddings(flatSamples, 'minilm-l12-v2');
      if (!vectors) return null;

      const grouped: number[][][] = [];
      let cursor = 0;
      for (const group of SEMANTIC_ANCHORS) {
        grouped.push(vectors.slice(cursor, cursor + group.samples.length));
        cursor += group.samples.length;
      }
      return grouped;
    })().catch(() => {
      cachedAnchorEmbeddingsPromise = null;
      return null;
    });
  }
  return cachedAnchorEmbeddingsPromise;
}

export function findingStatusToEnum(status: FindingStatus): FindingStatusEnum {
  if (status === 'Pain Point') return FindingStatusEnum.pain;
  if (status === 'Workaround') return FindingStatusEnum.workaround;
  if (status === 'Positif / Delighter') return FindingStatusEnum.positive;
  if (status === 'Noise / Archived') return FindingStatusEnum.noise;
  return FindingStatusEnum.raw;
}

export interface PreTriageContextOptions {
  noiseKeywords?: string[];
  scopeType?: string;
  projectAnchorText?: string;
  projectName?: string;
  projectDescription?: string;
  targetTerms?: string[];
}

/**
 * Classifies newly scraped findings using zero-token UXR rules + MiniLM semantic anchors
 * and project topic/brand relevance filtering for global searches.
 * Suggestions never overwrite explicit researcher status decisions.
 */
export async function classifyFindingsForPreTriage(
  items: {
    quote: string;
    author?: string;
    source?: string;
    isDirectTag?: boolean;
  }[],
  modelPreference = 'minilm-l12-v2',
  context?: PreTriageContextOptions
): Promise<TriageSuggestionResult[]> {
  const initial = items.map((item) =>
    classifyFindingHeuristic({
      ...item,
      noiseKeywords: context?.noiseKeywords,
      projectContext: {
        name: context?.projectName,
        description: context?.projectDescription,
      },
      isDirectTag: item.isDirectTag,
    })
  );
  if (modelPreference !== 'minilm-l12-v2' || items.length === 0) {
    return initial;
  }

  const scopeType = context?.scopeType || 'global';
  const anchorText = (context?.projectAnchorText || '').trim();
  const targetTerms = context?.targetTerms || [];
  const shouldCheckProjectAnchor =
    scopeType === 'global' && anchorText.length >= 4;

  const anchorCheckIndices = shouldCheckProjectAnchor
    ? initial
        .map((res, idx) => {
          // Never override high-confidence heuristic Pain Point / Workaround (e.g. 1-3 star Play Store reviews or explicit complaints)
          if (
            res.suggestedStatus === 'Noise / Archived' ||
            ((res.suggestedStatus === 'Pain Point' ||
              res.suggestedStatus === 'Workaround') &&
              res.confidence >= 0.72)
          ) {
            return -1;
          }
          if (doesFindingMentionTarget(items[idx], targetTerms)) {
            return -1;
          }
          return idx;
        })
        .filter((idx) => idx >= 0)
    : [];

  try {
    if (anchorCheckIndices.length > 0) {
      const { vectors: relVectors } = await computeEmbeddings(
        [anchorText, ...anchorCheckIndices.map((idx) => items[idx].quote)],
        modelPreference
      );
      if (relVectors && relVectors.length > 1) {
        const anchorVec = relVectors[0];
        for (let k = 0; k < anchorCheckIndices.length; k++) {
          const idx = anchorCheckIndices[k];
          const itemVec = relVectors[k + 1];
          if (!itemVec) continue;
          const similarity = dotProduct(anchorVec, itemVec);
          if (similarity < 0.16) {
            initial[idx] = {
              suggestedStatus: 'Noise / Archived',
              confidence: 0.82,
              reason: 'Konten di luar konteks topik project riset (MiniLM)',
              lane: 'noise',
            };
          }
        }
      }
    }

    const ambiguousIndices = initial
      .map((res, idx) =>
        res.suggestedStatus !== 'Noise / Archived' && res.confidence < 0.75
          ? idx
          : -1
      )
      .filter((idx) => idx >= 0);

    if (ambiguousIndices.length === 0) {
      return initial;
    }

    const anchorGroups = await getAnchorEmbeddings();
    if (!anchorGroups) return initial;

    const ambiguousTexts = ambiguousIndices.map((idx) => items[idx].quote);
    const { vectors } = await computeEmbeddings(
      ambiguousTexts,
      modelPreference
    );
    if (!vectors) return initial;

    for (let k = 0; k < ambiguousIndices.length; k++) {
      const idx = ambiguousIndices[k];
      const vec = vectors[k];
      if (!vec) continue;

      const scores = SEMANTIC_ANCHORS.map((group, gIdx) => {
        const sampleVecs = anchorGroups[gIdx] || [];
        const maxSim = sampleVecs.reduce(
          (best, av) => Math.max(best, dotProduct(vec, av)),
          0
        );
        return { group, maxSim };
      }).sort((a, b) => b.maxSim - a.maxSim);

      const top = scores[0];
      const second = scores[1];
      if (
        top &&
        top.maxSim >= 0.36 &&
        (!second || top.maxSim - second.maxSim >= 0.035)
      ) {
        initial[idx] = {
          suggestedStatus: top.group.status,
          confidence: Number(
            Math.min(0.86, Math.max(0.72, top.maxSim + 0.28)).toFixed(2)
          ),
          reason: top.group.reason,
          lane: top.group.lane,
        };
      }
    }
  } catch {
    // Graceful fallback to heuristic classification
  }

  return initial;
}
