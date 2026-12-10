import { EmpathyQuadrant } from '@signal/shared';

type FeatureExtractorFn = (
  text: string,
  opts: { pooling: 'mean'; normalize: boolean }
) => Promise<{ data: Float32Array | number[] }>;

export const LOCAL_MINILM_MODEL_ID =
  'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2';

const HF_MODEL_NAME = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

const QUADRANT_PROTOTYPES: Record<EmpathyQuadrant, string[]> = {
  Says: [
    'kode otp tidak masuk aplikasi error tidak bisa login saldo terpotong',
    'akun tiba-tiba logout sendiri halaman gagal dimuat setelah update aplikasi',
    'transaksi gagal diproses jaringan error verifikasi akun ditolak sistem',
  ],
  Thinks: [
    'kenapa bisa begini kok akun tiba-tiba dibekukan apakah sistem sedang bermasalah',
    'kena pm atau suspend curiga ada bug pada pembaruan aplikasi kira-kira apa penyebabnya',
    'takut akun terkena blokir berharap proses masuk lebih mudah dan segera diperbaiki',
  ],
  Feels: [
    'kesal banget capek gagal login berkali-kali sangat mengecewakan dan bikin panik',
    'tolong lah kok jadi gini frustrasi marah cemas takut saldo tidak kembali',
    'senang terbantu sekali proses cepat terasa nyaman dan lega',
  ],
  Does: [
    'sudah coba uninstall dan install ulang hapus cache serta restart ponsel',
    'terpaksa datang ke kantor operasional atau hubungi customer service untuk lapor',
    'kalau ada yang pernah mengalami tolong share tips atau cara mengatasinya',
  ],
};

let cachedExtractorPromise: Promise<FeatureExtractorFn> | null = null;
let cachedPrototypeVectorsPromise: Promise<
  Record<EmpathyQuadrant, number[][]> | null
> | null = null;

function l2Normalize(vec: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

function dotProduct(a: number[], b: number[]): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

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
      return pipeline('feature-extraction', HF_MODEL_NAME, {
        dtype: 'q8',
        session_options: {
          intraOpNumThreads: 1,
          interOpNumThreads: 1,
        },
      });
    })().catch((err) => {
      cachedExtractorPromise = null;
      throw err;
    });
  }
  return cachedExtractorPromise;
}

async function getPrototypeVectors(): Promise<
  Record<EmpathyQuadrant, number[][]> | null
> {
  if (!cachedPrototypeVectorsPromise) {
    cachedPrototypeVectorsPromise = (async () => {
      const extractor = await getMiniLmExtractor();
      const result: Record<EmpathyQuadrant, number[][]> = {
        Says: [],
        Thinks: [],
        Feels: [],
        Does: [],
      };
      for (const quad of ['Says', 'Thinks', 'Feels', 'Does'] as EmpathyQuadrant[]) {
        for (const proto of QUADRANT_PROTOTYPES[quad]) {
          const out = await extractor(proto, { pooling: 'mean', normalize: true });
          result[quad].push(l2Normalize(Array.from(out.data)));
        }
      }
      return result;
    })().catch(() => {
      cachedPrototypeVectorsPromise = null;
      return null;
    });
  }
  return cachedPrototypeVectorsPromise;
}

/**
 * Computes normalized 384-dim cosine similarity scores for each Empathy Map
 * quadrant using Xenova/paraphrase-multilingual-MiniLM-L12-v2. Returns null if
 * the local ONNX runtime or model weights are unavailable so callers can fall back.
 */
export async function scoreQuadrantsWithMiniLm(
  texts: string[],
  timeoutMs = 12000
): Promise<Record<EmpathyQuadrant, number>[] | null> {
  if (texts.length === 0) return [];

  const timeoutPromise = new Promise<null>((resolve) => {
    setTimeout(() => resolve(null), timeoutMs);
  });

  const computePromise = (async (): Promise<
    Record<EmpathyQuadrant, number>[] | null
  > => {
    try {
      const [protoVectors, extractor] = await Promise.all([
        getPrototypeVectors(),
        getMiniLmExtractor(),
      ]);
      if (!protoVectors) return null;

      const scoresPerItem: Record<EmpathyQuadrant, number>[] = [];
      for (const text of texts) {
        const clean = (text || '').trim().slice(0, 480);
        if (!clean) {
          scoresPerItem.push({ Says: 0, Thinks: 0, Feels: 0, Does: 0 });
          continue;
        }
        const out = await extractor(clean, { pooling: 'mean', normalize: true });
        const vec = l2Normalize(Array.from(out.data));
        const row: Record<EmpathyQuadrant, number> = {
          Says: 0,
          Thinks: 0,
          Feels: 0,
          Does: 0,
        };
        for (const quad of ['Says', 'Thinks', 'Feels', 'Does'] as EmpathyQuadrant[]) {
          const protos = protoVectors[quad];
          let maxSim = 0;
          let sumSim = 0;
          for (const pv of protos) {
            const sim = dotProduct(vec, pv);
            if (sim > maxSim) maxSim = sim;
            sumSim += sim;
          }
          const avgSim = protos.length > 0 ? sumSim / protos.length : 0;
          row[quad] = maxSim * 0.65 + avgSim * 0.35;
        }
        scoresPerItem.push(row);
      }
      return scoresPerItem;
    } catch {
      return null;
    }
  })();

  return Promise.race([computePromise, timeoutPromise]);
}

/**
 * Computes cosine similarity [0..1] between a query string and each candidate text
 * using MiniLM-L12-v2, returning null on timeout or runtime unavailability.
 */
export async function rankTextsWithMiniLm(
  queryText: string,
  candidates: string[],
  timeoutMs = 4000
): Promise<number[] | null> {
  if (!queryText.trim() || candidates.length === 0) return [];

  const timeoutPromise = new Promise<null>((resolve) => {
    setTimeout(() => resolve(null), timeoutMs);
  });

  const computePromise = (async (): Promise<number[] | null> => {
    try {
      const extractor = await getMiniLmExtractor();
      const cleanQuery = queryText.trim().slice(0, 480);
      const qOut = await extractor(cleanQuery, {
        pooling: 'mean',
        normalize: true,
      });
      const qVec = l2Normalize(Array.from(qOut.data));

      const scores: number[] = [];
      for (const item of candidates) {
        const clean = (item || '').trim().slice(0, 480);
        if (!clean) {
          scores.push(0);
          continue;
        }
        const out = await extractor(clean, { pooling: 'mean', normalize: true });
        const vec = l2Normalize(Array.from(out.data));
        scores.push(dotProduct(qVec, vec));
      }
      return scores;
    } catch {
      return null;
    }
  })();

  return Promise.race([computePromise, timeoutPromise]);
}
