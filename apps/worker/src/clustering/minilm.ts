type FeatureExtractorFn = (
  text: string,
  opts: { pooling: 'mean'; normalize: boolean }
) => Promise<{ data: Float32Array | number[] }>;

let cachedExtractorPromise: Promise<FeatureExtractorFn> | null = null;

export async function getMiniLmExtractor(): Promise<FeatureExtractorFn> {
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
        {
          dtype: 'q8',
          session_options: {
            intraOpNumThreads: 1,
            interOpNumThreads: 1,
          },
        }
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

export function l2Normalize(vec: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

export function dotProduct(a: number[], b: number[]): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

export async function computeEmbeddings(
  texts: string[],
  modelPreference = 'minilm-l12-v2'
): Promise<{ vectors: number[][] | null; engine: string }> {
  if (modelPreference !== 'minilm-l12-v2' || texts.length === 0) {
    return { vectors: null, engine: 'tfidf-cosine' };
  }

  try {
    const extractor = await getMiniLmExtractor();
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i++) {
      const out = await extractor(texts[i], { pooling: 'mean', normalize: true });
      vectors.push(l2Normalize(Array.from(out.data)));
      // Yield between embeddings so BullMQ lock renewal timers can fire
      if (i + 1 < texts.length) {
        await new Promise((resolve) => setImmediate(resolve));
      }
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
