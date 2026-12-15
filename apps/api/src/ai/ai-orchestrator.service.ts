import { Injectable, Logger } from '@nestjs/common';
import { FindingStatusEnum, WorkspaceSetting } from '@prisma/client';
import {
  AiBulkJobStage,
  AiExecutionOverrideMode,
  AiProviderMode,
  classifyFindingHeuristic,
  CloudAiVendor,
  decodeHtmlEntities,
  EmpathyQuadrant,
  FindingStatus,
  HumanTalkRevision,
  MoscowCategory,
  TestLlmRequestDto,
  TestLlmResponseDto,
} from '@signal/shared';
import { toFindingStatusEnum } from '../common/mappers';
import { decryptSecret } from '../common/secret-crypto';
import {
  DEFAULT_LLM_RETRY_DELAYS_MS,
  DEFAULT_LLM_TIMEOUT_MS,
  LlmCancelledError,
  LlmClientService,
  LlmRuntimeConfig,
  normalizeOllamaOpenAiBase,
} from './llm-client.service';
import {
  LOCAL_MINILM_MODEL_ID,
  rankTextsWithMiniLm,
  scoreQuadrantsWithMiniLm,
} from './local-minilm';

export interface ResolvedAiExecutionConfig {
  mode: AiProviderMode;
  cloudVendor: CloudAiVendor;
  model: string;
  baseUrl: string;
  apiKey: string;
  localApiKey: string;
  maxQuotesPerRun: 0 | 50 | 100 | 200;
  includeRawFindings: boolean;
  runtimeConfig: LlmRuntimeConfig;
}

export const AI_BATCH_SIZE = 8;
export const AI_INTER_BATCH_DELAY_MS = 2000;
export const AI_TRIAGE_BATCH_SIZE = 4;
export const AI_TRIAGE_INTER_BATCH_DELAY_MS = 1000;
export const AI_TRIAGE_TIMEOUT_MS = 45_000;
export const AI_TRIAGE_RETRY_DELAYS_MS = [2000, 4000, 8000] as const;
export const AI_TRIAGE_MAX_OUTPUT_TOKENS = 600;
const MAX_QUOTES_PER_LLM_BATCH = AI_BATCH_SIZE;

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) {
    return Promise.reject(new LlmCancelledError());
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new LlmCancelledError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface AiBatchStageEvent {
  stage: AiBulkJobStage;
  currentBatch: number;
  totalBatches: number;
  processedItems: number;
  totalItems: number;
  retryAttempt?: number;
  maxRetryAttempts?: number;
  modelName?: string;
  message: string;
}

export interface EmpathyClassificationInput {
  id: string;
  code: string;
  quote: string;
  author: string;
  source: string;
  status: FindingStatusEnum;
  sentimentLabel?: string | null;
  score?: number | null;
}

export interface EmpathyClassificationResult {
  quadrant: EmpathyQuadrant;
  insightSummary: string;
  cleanedQuote: string;
}

export interface FindingBatchTriageInput {
  id: string;
  code: string;
  quote: string;
  author: string;
  source: string;
  sentimentLabel?: string | null;
  score?: number | null;
  suggestedStatus?: FindingStatusEnum | null;
  suggestionConfidence?: number | null;
  isIncludedInAnalysis?: boolean;
  isDirectTag?: boolean;
}

export interface FindingBatchTriageDecision {
  id: string;
  code: string;
  targetStatus: FindingStatusEnum;
  reason?: string;
}

export interface SynthesisClusterContextInput {
  id: string;
  theme: string;
  description: string;
  findingIds: string[];
  frequency: number;
  evidenceQuotes: {
    id: string;
    quote: string;
    source: string;
    author?: string;
    status?: FindingStatusEnum;
    sentimentLabel?: string | null;
    score?: number | null;
    interactions?: number;
    isDirectTag?: boolean;
    quadrant?: string | null;
    empathyInsight?: string | null;
  }[];
}

export interface SynthesisGeneratedOutput {
  problemBrief: {
    problemStatement: string;
    impactMatrix: {
      reach: number;
      severity: number;
      virality: number;
    };
  };
  points: {
    title: string;
    description: string;
    suggestedMoscow: string;
    evidenceIds: string[];
  }[];
  tokensUsed: number;
  providerLabel: string;
  model: string;
  modeLabel: 'local-heuristic' | 'local-ollama' | 'live-llm';
}

const STRONG_WORKAROUND_RE =
  /(terpaksa|akhirnya\s+pakai|akhirnya\s+pindah|akalin|akal-akalan|cara\s+lain|pakai\s+aplikasi\s+lain|pindah\s+ke|manual\s+dulu|ganti\s+ke|uninstall|reinstall|clear\s+cache|hapus\s+data|coba\s+ulang|install\s+ulang|lewat\s+web|pakai\s+browser|hubungi\s+cs|laporkan|screenshot|had\s+to|switched\s+to|work\s*around)/i;
const FEELS_RE =
  /(kesal|kecewa|frustrasi|frustasi|bingung|takut|cemas|panik|kesel|marah|jengkel|muak|capek|lelah|khawatir|keberatan|mengecewakan|parah\s+banget|tolong\s+lah|kok\s+jadi\s+gini|puas|senang|nyaman|terbantu|lega|emosi|nyebelin|annoying|frustrated|disappointed|worried|angry|happy)/i;
const FEELS_EMOJI_RE = /[😭😢😡🤬😤😩😫😔😞😰😨💔🙏😒😓]/u;
const THINKS_RE =
  /(kira-kira|pikir|harusnya|seharusnya|mestinya|ekspektasi|berharap|semoga|kenapa\b|kok\s+bisa|apakah\b|kena\s+pm\??|kapan\s+bener|pernah\s+(?:nggak|gak|ga)\s+sih|asumsi|menurutku|menurut\s+saya|sebaiknya|wajarnya|logikanya|butuh\s+fitur|perlu\s+fitur|takutnya|jangan-jangan|curiga|should|expected|wish|wonder|why\s+does)/i;
const ACTION_RE =
  /(sudah\s+(?:coba|coba-coba|uninstall|hapus|reset|ganti|update|lapor)|coba\s+(?:aja|login|daftar|install|hapus|restart|cara|dtng|datang)|dtng\s+ke|datang\s+ke|share\s+tips|minta\s+(?:tips|saran|solusi)|klik|pencet|buka\s+aplikasi|buka\s+lewat|transfer\s+lewat|bayar\s+pakai|daftar\s+ulang|verifikasi\s+ulang|login\s+ulang|masukkan\s+otp|kirim\s+tiket|chat\s+cs|ganti\s+(?:hp|akun|password|nomor))/i;
const TUTORIAL_OR_PROMO_RE =
  /(?:\bpanik\s+jangan\b|\bjangan\s+langsung\s+(?:reset|beli|ganti|bawa|panik)\b|\bbegini\s+cara\b|\bsimak\s+caranya\b|\bikuti\s+langkah|\bberikut\s+caranya\b|\bcaranya\s*:|\blangkah-langkah\b|\btips\s*(?:&|dan)?\s*trik\b|\bvideo\s+tutorial\b|\bsemoga\s+bermanfaat\b|#tips\w*|#tutorial\w*|#edukasi\w*|#diskon\w*|#promo\w*|#jual\w*|\bcek\s+keranjang\b|\bkeranjang\s+kuning\b|\blink\s+di\s+bio\b|\bpromo\s+terbatas\b|\bdiskon\s+\d+%|\border\s+sekarang\b|\bhubungi\s+wa\b|\bopen\s+order\b|\bready\s+stock\b|\bajakan\s+berlangganan\b|\bberlangganan\s+(?:hanya|mulai|sekarang)\b|\brp\s*\d[\d.,]*(?:\s*(?:rb|ribu|jt|juta|k))?\b)/i;
const INSTRUCTION_STEP_RE =
  /(?:^|\n|\s)[1-5][.)]\s*(?:buka|masuk|pilih|klik|tekan|aktifkan|unduh|restart|jika\s+tidak)|(?:\bcaranya\s*:|\blangkah\s+\d|\bklik\s+menu\s+.+\s+lalu\b)/i;
const PERSONAL_EXPERIENCE_RE =
  /\b(?:saya|aku|gue|gw|saldo|gagal|error|terpotong|kenapa|kesal|kecewa|lemot|bug|crash|otp|tiba-tiba)\b/i;

export function isTutorialOrPromoContent(quote: string): boolean {
  const clean = (quote || '').trim();
  if (!clean) return false;
  if (TUTORIAL_OR_PROMO_RE.test(clean)) return true;
  if (/#fyp\b/i.test(clean) && !PERSONAL_EXPERIENCE_RE.test(clean)) return true;
  if (INSTRUCTION_STEP_RE.test(clean) && !PERSONAL_EXPERIENCE_RE.test(clean)) {
    return true;
  }
  return false;
}

export function cleanQuoteHashtags(quote: string): string {
  const raw = (quote || '').trim().replace(/\s+/g, ' ');
  if (!raw) return '';
  // Trim trailing spam/hashtag clusters (>=2 hashtags at end of sentence)
  const stripped = raw.replace(/(?:\s+#[A-Za-z0-9_]+){2,}$/g, '').trim();
  if (stripped.length >= 16) return stripped;
  return raw;
}

function buildHeuristicEmpathyInsight(
  cleanedQuote: string,
  quadrant: EmpathyQuadrant,
  lang: 'id' | 'en'
): string {
  const snippet = cleanedQuote
    .replace(/["“”]/g, '')
    .replace(/\s+#[A-Za-z0-9_]+/g, '')
    .trim();
  const short = snippet.split(/\s+/).slice(0, 9).join(' ');
  const suffix = snippet.split(/\s+/).length > 9 ? '…' : '';
  if (lang === 'en') {
    if (quadrant === 'Feels') return `Expresses frustration or concern: ${short}${suffix}`;
    if (quadrant === 'Thinks') return `Questions or suspects cause: ${short}${suffix}`;
    if (quadrant === 'Does') return `Takes action or workaround: ${short}${suffix}`;
    return `Reports explicit issue: ${short}${suffix}`;
  }
  if (quadrant === 'Feels') return `Merasa frustrasi atau khawatir: ${short}${suffix}`;
  if (quadrant === 'Thinks') return `Mempertanyakan atau curiga penyebab: ${short}${suffix}`;
  if (quadrant === 'Does') return `Mencoba langkah atau workaround: ${short}${suffix}`;
  return `Melaporkan kendala secara langsung: ${short}${suffix}`;
}

export function normalizeCloudVendor(raw?: string | null): CloudAiVendor {
  const s = (raw || '').toLowerCase();
  if (s === 'openai') return 'openai';
  if (s === 'anthropic' || s === 'claude') return 'anthropic';
  if (s === 'openrouter') return 'openrouter';
  if (s === 'custom' || s === 'custom-openai') return 'custom';
  return 'gemini';
}

export function normalizeAiProviderMode(raw?: string | null): AiProviderMode {
  if (raw === 'cloud_token' || raw === 'local_ollama') return 'cloud_token';
  return 'local_heuristic';
}

export function normalizeMaxQuotesPerRun(val: unknown): 0 | 50 | 100 {
  if (val === 'all' || val === 'semua' || val === 0 || val === '0') {
    return 0;
  }
  const n = Number(val);
  if (n === 0 || n === 200) return 0;
  if (n === 50 || n === 100) return n;
  if (Number.isFinite(n)) {
    if (n <= 0) return 0;
    if (n <= 65) return 50;
    if (n <= 150) return 100;
    return 0;
  }
  return 0;
}

export function defaultModelForCloudVendor(vendor: CloudAiVendor): string {
  switch (vendor) {
    case 'gemini':
      return 'gemini-2.5-flash';
    case 'openai':
      return 'gpt-4o-mini';
    case 'anthropic':
      return 'claude-sonnet-4-20250514';
    case 'openrouter':
      return 'anthropic/claude-3.5-sonnet';
    case 'custom':
      return '';
  }
}

export function defaultBaseUrlForCloudVendor(vendor: CloudAiVendor): string {
  switch (vendor) {
    case 'gemini':
      return 'https://generativelanguage.googleapis.com/v1beta';
    case 'openai':
      return 'https://api.openai.com/v1';
    case 'anthropic':
      return 'https://api.anthropic.com/v1';
    case 'openrouter':
      return 'https://openrouter.ai/api/v1';
    case 'custom':
      return '';
  }
}

function classifyQuadrantHeuristic(
  input: Pick<EmpathyClassificationInput, 'quote' | 'status'>
): EmpathyQuadrant {
  const quote = cleanQuoteHashtags(input.quote || '');
  if (INSTRUCTION_STEP_RE.test(quote) && !PERSONAL_EXPERIENCE_RE.test(quote)) {
    return 'Says';
  }
  if (
    input.status === FindingStatusEnum.workaround ||
    STRONG_WORKAROUND_RE.test(quote) ||
    ACTION_RE.test(quote)
  ) {
    return 'Does';
  }
  if (FEELS_RE.test(quote) || FEELS_EMOJI_RE.test(quote)) {
    return 'Feels';
  }
  if (
    THINKS_RE.test(quote) ||
    (/\?/.test(quote) && /\b(kenapa|kok|gimana|apakah|apa)\b/i.test(quote))
  ) {
    return 'Thinks';
  }
  return 'Says';
}

function clamp10(n: number, min = 1, max = 10): number {
  return Math.min(max, Math.max(min, Math.round(n)));
}

@Injectable()
export class AiOrchestratorService {
  private readonly logger = new Logger(AiOrchestratorService.name);

  constructor(private readonly llmClient: LlmClientService) {}

  resolveConfig(
    saved: WorkspaceSetting | null,
    override?: Partial<TestLlmRequestDto> & {
      mode?: AiProviderMode | 'local_ollama';
      providerMode?: AiExecutionOverrideMode;
      cloudVendor?: CloudAiVendor;
      baseUrl?: string;
      model?: string;
      maxQuotesPerRun?: number;
      includeRawFindings?: boolean;
      rawApiKey?: string;
      rawLocalApiKey?: string;
    }
  ): ResolvedAiExecutionConfig {
    const isLegacyOllamaSaved = saved?.aiProviderMode === 'local_ollama';
    const isLegacyOllamaOverride =
      (override?.mode as string | undefined) === 'local_ollama';

    let mode: AiProviderMode = normalizeAiProviderMode(
      override?.mode ?? saved?.aiProviderMode
    );
    if (!override?.mode && !saved?.aiProviderMode) {
      mode = 'local_heuristic';
    }

    if (override?.providerMode === 'local') {
      mode = 'local_heuristic';
    } else if (override?.providerMode === 'external') {
      mode = 'cloud_token';
    }

    const legacyProvider = override?.llmProvider || saved?.llmProvider || '';
    const inferredVendorFromLegacy =
      legacyProvider === 'openrouter'
        ? 'openrouter'
        : legacyProvider === 'custom-openai' || legacyProvider === 'ollama'
        ? 'custom'
        : legacyProvider === 'openai'
        ? 'openai'
        : legacyProvider === 'gemini'
        ? 'gemini'
        : legacyProvider === 'claude' || legacyProvider === 'anthropic'
        ? 'anthropic'
        : 'custom';

    const cloudVendor: CloudAiVendor = isLegacyOllamaOverride
      ? override?.cloudVendor ?? 'custom'
      : isLegacyOllamaSaved && !override?.cloudVendor
      ? 'custom'
      : normalizeCloudVendor(
          override?.cloudVendor ?? saved?.cloudAiVendor ?? inferredVendorFromLegacy
        );

    const savedCloudApiKey = decryptSecret(saved?.apiKey);
    const savedLocalApiKey = decryptSecret(saved?.localApiKey);
    const apiKey =
      mode === 'local_heuristic'
        ? ''
        : override?.rawApiKey !== undefined
        ? override.rawApiKey
        : savedCloudApiKey ||
          (isLegacyOllamaSaved || isLegacyOllamaOverride ? savedLocalApiKey : '') ||
          (override?.rawLocalApiKey ?? '');

    let llmProvider: string;
    let baseUrl: string;
    let model: string;

    if (mode === 'local_heuristic') {
      llmProvider = 'local_heuristic';
      baseUrl = '';
      model = LOCAL_MINILM_MODEL_ID;
    } else {
      llmProvider = cloudVendor;
      const migratedLegacyOllamaBase =
        isLegacyOllamaSaved || isLegacyOllamaOverride
          ? saved?.llmBaseUrl?.trim() ||
            normalizeOllamaOpenAiBase(override?.ollamaBaseUrl || saved?.ollamaBaseUrl)
          : '';
      baseUrl =
        override?.baseUrl?.trim() ||
        override?.llmBaseUrl?.trim() ||
        migratedLegacyOllamaBase ||
        saved?.llmBaseUrl?.trim() ||
        defaultBaseUrlForCloudVendor(cloudVendor);
      const savedModel = (saved?.llmModelName || '').trim();
      const isLocalStubModel =
        savedModel.startsWith('signal-local') ||
        savedModel.includes('paraphrase-multilingual-MiniLM');
      const cleanSavedModel = isLocalStubModel ? '' : savedModel;
      model =
        override?.model?.trim() ||
        override?.llmModelName?.trim() ||
        cleanSavedModel ||
        (isLegacyOllamaSaved ? 'qwen2.5:7b' : defaultModelForCloudVendor(cloudVendor));
    }

    const maxQuotesPerRun = normalizeMaxQuotesPerRun(
      override?.maxQuotesPerRun ?? saved?.aiMaxQuotesPerRun ?? 0
    );
    const includeRawFindings = override?.includeRawFindings ?? true;

    const runtimeConfig: LlmRuntimeConfig = {
      llmProvider,
      apiKey,
      llmBaseUrl: baseUrl,
      llmModelName: model,
      ollamaBaseUrl: saved?.ollamaBaseUrl || 'http://localhost:11434/v1',
      temperature: 0.2,
      maxOutputTokens: Math.max(saved?.maxOutputTokens ?? 4096, 4096),
      strictStructuredJson: true,
    };

    return {
      mode,
      cloudVendor,
      model,
      baseUrl,
      apiKey,
      localApiKey: '',
      maxQuotesPerRun,
      includeRawFindings,
      runtimeConfig,
    };
  }

  async testConnection(
    saved: WorkspaceSetting | null,
    override?: Partial<TestLlmRequestDto> & {
      mode?: AiProviderMode | 'local_ollama';
      rawApiKey?: string;
      rawLocalApiKey?: string;
    }
  ): Promise<TestLlmResponseDto> {
    if (!override?.mode && override?.llmProvider) {
      // Backward compatibility for callers calling /settings/test-llm directly
      const legacyProvider = override.llmProvider;
      const isLegacyOllama =
        legacyProvider === 'custom-openai' &&
        (override.llmBaseUrl || '').includes('11434');
      const resolved = this.resolveConfig(saved, {
        ...override,
        mode: 'cloud_token',
        cloudVendor: isLegacyOllama
          ? 'custom'
          : normalizeCloudVendor(legacyProvider),
        rawApiKey: override.rawApiKey,
      });
      return this.llmClient.testConnection(resolved.runtimeConfig);
    }

    const resolved = this.resolveConfig(saved, override);
    if (resolved.mode === 'local_heuristic') {
      const started = Date.now();
      const probe = await scoreQuadrantsWithMiniLm(['test runtime lokal']);
      const latencyMs = Math.max(1, Date.now() - started);
      return {
        ok: true,
        provider: 'local_heuristic',
        model: LOCAL_MINILM_MODEL_ID,
        latencyMs,
        message: probe
          ? 'Ready · Model lokal aktif'
          : 'Ready · Model lokal aktif (fallback leksikal)',
      };
    }

    return this.llmClient.testConnection(resolved.runtimeConfig);
  }

  async classifyEmpathyQuadrants(
    items: EmpathyClassificationInput[],
    config: ResolvedAiExecutionConfig,
    lang: 'id' | 'en',
    options?: {
      signal?: AbortSignal;
      interBatchDelayMs?: number;
      onStageChange?: (event: AiBatchStageEvent) => Promise<void> | void;
      onBatchComplete?: (info: {
        batchIndex: number;
        totalBatches: number;
        processedItems: number;
        totalItems: number;
        batchResults: Map<string, EmpathyClassificationResult>;
      }) => Promise<void> | void;
    }
  ): Promise<Map<string, EmpathyClassificationResult>> {
    const result = new Map<string, EmpathyClassificationResult>();
    if (items.length === 0) return result;

    const buildFallback = (
      item: EmpathyClassificationInput
    ): EmpathyClassificationResult => {
      const cleaned = cleanQuoteHashtags(item.quote);
      const quad = classifyQuadrantHeuristic(item);
      return {
        quadrant: quad,
        insightSummary: buildHeuristicEmpathyInsight(cleaned, quad, lang),
        cleanedQuote: cleaned,
      };
    };

    const batchSize = AI_BATCH_SIZE;
    const totalBatches = Math.max(1, Math.ceil(items.length / batchSize));
    const interBatchDelayMs = options?.interBatchDelayMs ?? AI_INTER_BATCH_DELAY_MS;

    if (config.mode === 'local_heuristic') {
      throw new Error(
        'Auto-Isi Empathy Map membutuhkan LLM Eksternal. Silakan atur API Key atau Endpoint di Pengaturan > Mesin AI.'
      );
    }

    if (!this.llmClient.canCallProvider(config.runtimeConfig)) {
      throw new Error(
        config.cloudVendor === 'custom'
          ? 'Endpoint Base URL AI Eksternal belum diisi pada Pengaturan AI.'
          : 'API Key penyedia AI Eksternal belum diisi pada Pengaturan AI.'
      );
    }

    const systemPrompt =
      lang === 'en'
        ? 'Classify each UXR quote proportionally into 1 Empathy Map quadrant (says=factual bug/symptom, thinks=question/doubt/expectation, feels=emotion/frustration/relief, does=action/retry/workaround; never dump all into says). Include insightSummary (<=10 words) and cleanedQuote (strip trailing spam hashtags). Reply ONLY with valid JSON: {"items":[{"code":"FND-101","quadrant":"says|thinks|feels|does","insightSummary":"...","cleanedQuote":"..."}]}.'
        : 'Klasifikasikan tiap kutipan UXR proporsional ke 1 kuadran Empathy Map (says=fakta/gejala error, thinks=tanya/dugaan/ekspektasi, feels=emosi/frustrasi/lega, does=aksi/coba ulang/workaround; jangan semua ke says). Sertakan insightSummary (<=10 kata, Bahasa Indonesia) dan cleanedQuote (hapus tagar spam di akhir). Balas HANYA JSON valid: {"items":[{"code":"FND-101","quadrant":"says|thinks|feels|does","insightSummary":"...","cleanedQuote":"..."}]}.';

    const empathyRuntimeConfig: LlmRuntimeConfig = {
      ...config.runtimeConfig,
      maxOutputTokens: Math.max(config.runtimeConfig.maxOutputTokens || 0, 3000),
    };

    for (let i = 0; i < items.length; i += batchSize) {
      if (options?.signal?.aborted) {
        throw new LlmCancelledError();
      }
      const batchIndex = Math.floor(i / batchSize);
      const batch = items.slice(i, i + batchSize);
      await options?.onStageChange?.({
        stage: 'waiting_llm',
        currentBatch: batchIndex + 1,
        totalBatches,
        processedItems: i,
        totalItems: items.length,
        modelName: config.model,
        message: `Menunggu respons model ${config.model} · Batch ${batchIndex + 1}/${totalBatches} (${i}/${items.length} temuan)...`,
      });
      const userPrompt = JSON.stringify({
        quotes: batch.map((b) => ({
          code: b.code,
          text: b.quote.replace(/\s+/g, ' ').trim().slice(0, 280),
          sentimentLabel: b.sentimentLabel ?? null,
          score: b.score ?? 0,
        })),
      });

      const res = await this.llmClient.completeJson<{
        items?: {
          findingId?: string;
          code?: string;
          quadrant?: string;
          insightSummary?: string;
          cleanedQuote?: string;
        }[];
      }>(
        systemPrompt,
        userPrompt,
        empathyRuntimeConfig,
        DEFAULT_LLM_TIMEOUT_MS,
        DEFAULT_LLM_RETRY_DELAYS_MS,
        {
          signal: options?.signal,
          onRetry: async (retry) => {
            await options?.onStageChange?.({
              stage: 'retrying',
              currentBatch: batchIndex + 1,
              totalBatches,
              processedItems: i,
              totalItems: items.length,
              retryAttempt: retry.attempt,
              maxRetryAttempts: retry.maxAttempts,
              modelName: config.model,
              message: `Antrean provider AI (${config.model}) penuh, menunggu ${Math.ceil(retry.delayMs / 1000)} dtk sebelum coba ulang (percobaan ${retry.attempt + 1}/${retry.maxAttempts})...`,
            });
          },
        }
      );

      const batchResults = new Map<string, EmpathyClassificationResult>();
      const batchByCode = new Map(batch.map((b) => [b.code, b]));
      const mappedItems = Array.isArray(res.data?.items) ? res.data.items : [];
      for (const row of mappedItems) {
        const code = (row.code || row.findingId || '').trim();
        const orig = batchByCode.get(code);
        if (!code || !orig) continue;
        const q = (row.quadrant || '').trim().toLowerCase();
        const normalized: EmpathyQuadrant =
          q === 'thinks'
            ? 'Thinks'
            : q === 'feels'
            ? 'Feels'
            : q === 'does'
            ? 'Does'
            : 'Says';
        const cleanedQuote =
          (row.cleanedQuote || '').trim() || cleanQuoteHashtags(orig.quote);
        const insightSummary =
          (row.insightSummary || '').trim() ||
          buildHeuristicEmpathyInsight(cleanedQuote, normalized, lang);
        const mapped: EmpathyClassificationResult = {
          quadrant: normalized,
          insightSummary: insightSummary.slice(0, 180),
          cleanedQuote,
        };
        result.set(code, mapped);
        batchResults.set(code, mapped);
      }

      // Fill any missing item in batch deterministically so no quote is silently dropped
      for (const item of batch) {
        if (!result.has(item.code)) {
          const fb = buildFallback(item);
          result.set(item.code, fb);
          batchResults.set(item.code, fb);
        }
      }

      await options?.onStageChange?.({
        stage: 'saving',
        currentBatch: batchIndex + 1,
        totalBatches,
        processedItems: Math.min(items.length, i + batch.length),
        totalItems: items.length,
        modelName: config.model,
        message: `Menyimpan hasil Batch ${batchIndex + 1}/${totalBatches} (${Math.min(items.length, i + batch.length)}/${items.length} temuan)...`,
      });

      await options?.onBatchComplete?.({
        batchIndex,
        totalBatches,
        processedItems: Math.min(items.length, i + batch.length),
        totalItems: items.length,
        batchResults,
      });

      if (i + batchSize < items.length && interBatchDelayMs > 0) {
        await sleepWithSignal(interBatchDelayMs, options?.signal);
      }
    }

    return result;
  }

  async classifyFindingsBatch(input: {
    items: FindingBatchTriageInput[];
    mode: 'apply_suggestions' | 'archive_generic_noise' | 'ai_classify';
    noiseKeywords: string[];
    projectContext?: { title?: string; description?: string };
    config?: ResolvedAiExecutionConfig;
    lang?: 'id' | 'en';
    signal?: AbortSignal;
    interBatchDelayMs?: number;
    onStageChange?: (event: AiBatchStageEvent) => Promise<void> | void;
    onBatchComplete?: (info: {
      batchIndex: number;
      totalBatches: number;
      processedItems: number;
      totalItems: number;
      decisions: FindingBatchTriageDecision[];
    }) => Promise<void> | void;
  }): Promise<FindingBatchTriageDecision[]> {
    const {
      items,
      mode,
      noiseKeywords,
      projectContext,
      config,
      lang = 'id',
      signal,
      interBatchDelayMs = AI_TRIAGE_INTER_BATCH_DELAY_MS,
      onStageChange,
      onBatchComplete,
    } = input;
    const allDecisions: FindingBatchTriageDecision[] = [];
    if (items.length === 0) return allDecisions;

    const batchSize = AI_TRIAGE_BATCH_SIZE;
    const totalBatches = Math.max(1, Math.ceil(items.length / batchSize));
    const useExternalLlm =
      (mode === 'ai_classify' || mode === 'apply_suggestions') &&
      config?.mode === 'cloud_token' &&
      this.llmClient.canCallProvider(config.runtimeConfig);

    const normalizeTargetDecision = (
      raw?: string
    ): { status: FindingStatus; isIrrelevant?: boolean } | null => {
      const val = (raw || '').trim().toLowerCase();
      if (!val) return null;
      if (
        val.includes('tidak relevan') ||
        val.includes('irrelevant') ||
        val.includes('off-topic') ||
        val.includes('off topic')
      ) {
        return { status: 'Noise / Archived', isIrrelevant: true };
      }
      if (val.includes('pain') || val.includes('kendala')) {
        return { status: 'Pain Point' };
      }
      if (val.includes('work') || val.includes('solusi')) {
        return { status: 'Workaround' };
      }
      if (val.includes('pos') || val.includes('delight') || val.includes('apresiasi')) {
        return { status: 'Positif / Delighter' };
      }
      if (val.includes('noise') || val.includes('spam') || val.includes('archiv')) {
        return { status: 'Noise / Archived' };
      }
      return null;
    };

    const formatTriageReason = (
      rawReason?: string,
      isIrrelevant?: boolean
    ): string | undefined => {
      const cleaned = (rawReason || '').replace(/\s+/g, ' ').trim();
      if (!cleaned) {
        return isIrrelevant
          ? 'Tidak Relevan: Di luar topik dan konteks project riset.'
          : undefined;
      }
      const normalized =
        isIrrelevant && !cleaned.toLowerCase().startsWith('tidak relevan')
          ? `Tidak Relevan: ${cleaned}`
          : cleaned;
      return normalized.slice(0, 220);
    };

    const systemPrompt =
      lang === 'en'
        ? 'You are a senior UX researcher. Use project.title and project.description as the PRIMARY reference to judge each quote relevance. Classify each finding into 1 status: "Pain Point", "Workaround", "Positif / Delighter", "Tidak Relevan" (off-topic, different brand/product/domain outside project context), or "Noise / Archived" (spam, promo, official CS reply, scam, generic filler). Write reason as 1 concise sentence (6-18 words) explaining why that label applies or why it is off-topic. Reply ONLY with valid JSON: {"items":[{"code":"FND-101","status":"Pain Point|Workaround|Positif / Delighter|Tidak Relevan|Noise / Archived","reason":"1 concise sentence"}]}.'
        : 'Anda adalah peneliti UXR senior. Gunakan project.title dan project.description sebagai ACUAN UTAMA untuk menilai relevansi setiap kutipan. Klasifikasikan tiap temuan ke 1 label: "Pain Point" (keluhan/kendala nyata terkait konteks project), "Workaround" (cara akali/saran fitur terkait project), "Positif / Delighter" (apresiasi spesifik terkait project), "Tidak Relevan" (topik nyasar, bahas brand/produk/topik lain di luar judul & deskripsi project), atau "Noise / Archived" (spam, iklan/promo, balasan CS resmi, penipuan, pujian generik). Wajib sertakan reason berupa 1 kalimat singkat yang jelas (6-18 kata) mengapa label itu dipilih atau mengapa tidak relevan. Balas HANYA JSON valid: {"items":[{"code":"FND-101","status":"Pain Point|Workaround|Positif / Delighter|Tidak Relevan|Noise / Archived","reason":"1 kalimat singkat"}]}.';

    const activeModelName =
      useExternalLlm && config
        ? config.model
        : 'signal-local-heuristic-v1';

    for (let i = 0; i < items.length; i += batchSize) {
      if (signal?.aborted) {
        throw new LlmCancelledError();
      }
      const batchIndex = Math.floor(i / batchSize);
      const batch = items.slice(i, i + batchSize);
      const batchDecisions: FindingBatchTriageDecision[] = [];

      await onStageChange?.({
        stage: 'waiting_llm',
        currentBatch: batchIndex + 1,
        totalBatches,
        processedItems: i,
        totalItems: items.length,
        modelName: activeModelName,
        message: useExternalLlm
          ? `Menunggu respons model ${activeModelName} · Batch ${batchIndex + 1}/${totalBatches} (${i}/${items.length} temuan)...`
          : `Menerapkan kategorisasi AI Lokal · Batch ${batchIndex + 1}/${totalBatches} (${i}/${items.length} temuan)...`,
      });

      if (useExternalLlm && config) {
        const userPrompt = JSON.stringify({
          project: {
            title: (projectContext?.title || '').trim(),
            description: (projectContext?.description || '').trim().slice(0, 280),
          },
          findings: batch.map((b) => ({
            code: b.code,
            text: b.quote.replace(/\s+/g, ' ').trim().slice(0, 200),
            source: b.source,
            author: (b.author || '').slice(0, 60),
          })),
        });
        const findingsRuntimeConfig: LlmRuntimeConfig = {
          ...config.runtimeConfig,
          maxOutputTokens: AI_TRIAGE_MAX_OUTPUT_TOKENS,
        };
        const res = await this.llmClient.completeJson<{
          items?: {
            code?: string;
            findingId?: string;
            status?: string;
            label?: string;
            reason?: string;
          }[];
        }>(
          systemPrompt,
          userPrompt,
          findingsRuntimeConfig,
          AI_TRIAGE_TIMEOUT_MS,
          AI_TRIAGE_RETRY_DELAYS_MS,
          {
            signal,
            onRetry: async (retry) => {
              await onStageChange?.({
                stage: 'retrying',
                currentBatch: batchIndex + 1,
                totalBatches,
                processedItems: i,
                totalItems: items.length,
                retryAttempt: retry.attempt,
                maxRetryAttempts: retry.maxAttempts,
                modelName: activeModelName,
                message: `Provider AI (${activeModelName}) lambat/sibuk (${retry.reason.replace(/\s+/g, ' ').trim().slice(0, 90)}). Mencoba ulang dalam ${Math.ceil(retry.delayMs / 1000)} dtk (percobaan ${retry.attempt + 1}/${retry.maxAttempts})...`,
              });
            },
          }
        );

        const llmByCode = new Map<
          string,
          { targetStatus: FindingStatusEnum; reason?: string }
        >();
        for (const row of Array.isArray(res.data?.items) ? res.data.items : []) {
          const code = (row.code || row.findingId || '').trim();
          const mapped = normalizeTargetDecision(row.status || row.label);
          if (code && mapped) {
            llmByCode.set(code, {
              targetStatus: toFindingStatusEnum(mapped.status),
              reason: formatTriageReason(row.reason, mapped.isIrrelevant),
            });
          }
        }

        for (const row of batch) {
          const aiHit = llmByCode.get(row.code);
          if (aiHit) {
            batchDecisions.push({
              id: row.id,
              code: row.code,
              targetStatus: aiHit.targetStatus,
              reason: aiHit.reason,
            });
            continue;
          }
          const h = classifyFindingHeuristic({
            quote: row.quote,
            author: row.author,
            source: row.source,
            noiseKeywords,
            projectContext: {
              name: projectContext?.title,
              description: projectContext?.description,
            },
            isDirectTag: row.isDirectTag,
          });
          if (h.suggestedStatus !== 'Raw / Perlu Triage' && h.confidence >= 0.72) {
            batchDecisions.push({
              id: row.id,
              code: row.code,
              targetStatus: toFindingStatusEnum(h.suggestedStatus),
              reason: h.reason,
            });
          }
        }
      } else if (mode === 'archive_generic_noise') {
        for (const row of batch) {
          if (
            row.suggestedStatus === FindingStatusEnum.noise &&
            (row.suggestionConfidence ?? 0.9) >= 0.72
          ) {
            batchDecisions.push({
              id: row.id,
              code: row.code,
              targetStatus: FindingStatusEnum.noise,
            });
            continue;
          }
          const h = classifyFindingHeuristic({
            quote: row.quote,
            author: row.author,
            source: row.source,
            noiseKeywords,
            projectContext: {
              name: projectContext?.title,
              description: projectContext?.description,
            },
            isDirectTag: row.isDirectTag,
          });
          if (h.suggestedStatus === 'Noise / Archived' && h.confidence >= 0.85) {
            batchDecisions.push({
              id: row.id,
              code: row.code,
              targetStatus: FindingStatusEnum.noise,
              reason: h.reason,
            });
          }
        }
      } else {
        for (const row of batch) {
          let targetStatus = row.suggestedStatus ?? null;
          let confidence = row.suggestionConfidence ?? 0;
          let reason: string | undefined;
          if (!targetStatus) {
            const h = classifyFindingHeuristic({
              quote: row.quote,
              author: row.author,
              source: row.source,
              noiseKeywords,
              projectContext: {
                name: projectContext?.title,
                description: projectContext?.description,
              },
              isDirectTag: row.isDirectTag,
            });
            targetStatus = toFindingStatusEnum(h.suggestedStatus);
            confidence = h.confidence;
            reason = h.reason;
          }
          if (targetStatus === FindingStatusEnum.raw || confidence < 0.72) {
            continue;
          }
          batchDecisions.push({
            id: row.id,
            code: row.code,
            targetStatus,
            ...(reason ? { reason } : {}),
          });
        }
      }

      allDecisions.push(...batchDecisions);
      await onStageChange?.({
        stage: 'saving',
        currentBatch: batchIndex + 1,
        totalBatches,
        processedItems: Math.min(items.length, i + batch.length),
        totalItems: items.length,
        modelName: activeModelName,
        message: `Menyimpan label Batch ${batchIndex + 1}/${totalBatches} (${Math.min(items.length, i + batch.length)}/${items.length} temuan)...`,
      });
      await onBatchComplete?.({
        batchIndex,
        totalBatches,
        processedItems: Math.min(items.length, i + batch.length),
        totalItems: items.length,
        decisions: batchDecisions,
      });
      if (useExternalLlm && i + batchSize < items.length && interBatchDelayMs > 0) {
        await sleepWithSignal(interBatchDelayMs, signal);
      }
    }

    return allDecisions;
  }

  async generateSynthesis(input: {
    config: ResolvedAiExecutionConfig;
    lang: 'id' | 'en';
    objective?: string;
    extraContext?: string;
    clustersContext: SynthesisClusterContextInput[];
    allValidCodes: string[];
    signal?: AbortSignal;
    interBatchDelayMs?: number;
    onStageChange?: (event: AiBatchStageEvent) => Promise<void> | void;
    onBatchComplete?: (info: {
      batchIndex: number;
      totalBatches: number;
      processedItems: number;
      totalItems: number;
      batchPoints: {
        title: string;
        description: string;
        suggestedMoscow: string;
        evidenceIds: string[];
      }[];
      partialProblemStatement: string;
      partialImpactMatrix: { reach: number; severity: number; virality: number };
      tokensUsed: number;
      providerLabel: string;
      model: string;
    }) => Promise<void> | void;
  }): Promise<SynthesisGeneratedOutput> {
    const {
      config,
      lang,
      objective,
      extraContext,
      clustersContext,
      allValidCodes,
      signal,
      interBatchDelayMs = AI_INTER_BATCH_DELAY_MS,
      onStageChange,
      onBatchComplete,
    } = input;

    const clusterBatches: SynthesisClusterContextInput[][] = [];
    let currentBatch: SynthesisClusterContextInput[] = [];
    let currentBatchQuotes = 0;

    for (const cluster of clustersContext) {
      const quotes = cluster.evidenceQuotes;
      if (quotes.length <= MAX_QUOTES_PER_LLM_BATCH) {
        const qCount = Math.max(1, quotes.length);
        if (
          currentBatch.length > 0 &&
          currentBatchQuotes + qCount > MAX_QUOTES_PER_LLM_BATCH
        ) {
          clusterBatches.push(currentBatch);
          currentBatch = [];
          currentBatchQuotes = 0;
        }
        currentBatch.push(cluster);
        currentBatchQuotes += qCount;
      } else {
        if (currentBatch.length > 0) {
          clusterBatches.push(currentBatch);
          currentBatch = [];
          currentBatchQuotes = 0;
        }
        for (let offset = 0; offset < quotes.length; offset += MAX_QUOTES_PER_LLM_BATCH) {
          const slice = quotes.slice(offset, offset + MAX_QUOTES_PER_LLM_BATCH);
          const sliceIds = slice.map((q) => q.id);
          clusterBatches.push([
            {
              ...cluster,
              frequency: slice.length,
              findingIds: sliceIds,
              evidenceQuotes: slice,
            },
          ]);
        }
      }
    }
    if (currentBatch.length > 0) {
      clusterBatches.push(currentBatch);
    }
    if (clusterBatches.length === 0 && clustersContext.length > 0) {
      clusterBatches.push(clustersContext);
    }

    const totalItems = Math.max(
      1,
      clustersContext.reduce((acc, c) => acc + Math.max(1, c.evidenceQuotes.length), 0)
    );
    const totalBatches = Math.max(1, clusterBatches.length);

    if (config.mode === 'local_heuristic') {
      throw new Error(
        'Generate Sintesis AI & prioritas MoSCoW membutuhkan LLM Eksternal. Silakan atur API Key atau Endpoint di Pengaturan > Mesin AI.'
      );
    }

    if (!this.llmClient.canCallProvider(config.runtimeConfig)) {
      throw new Error(
        config.cloudVendor === 'custom'
          ? 'Endpoint Base URL AI Eksternal belum diisi di Pengaturan > AI Engine.'
          : 'API Key AI Eksternal belum diatur di Pengaturan > AI Engine.'
      );
    }

    const systemPrompt =
      lang === 'en'
        ? 'You are Signal UXR Synthesis AI. Analyze the real user research clusters and quotes, and write all output text (problemStatement, title, description) strictly in clear, natural English. Synthesize: (1) a concise core problemBrief with 1-10 impactMatrix scores, and (2) actionable MoSCoW candidate points grounded strictly in real evidenceIds (FND-xxx) from the input quotes without fabricating any ID. Respond strictly with valid JSON: {"problemBrief":{"problemStatement":"...","impactMatrix":{"reach":7,"severity":8,"virality":5}},"points":[{"title":"...","description":"...","suggestedMoscow":"Must-Have|Should-Have|Could-Have|Won\'t-Have","evidenceIds":["FND-101"]}]}'
        : 'Anda adalah Signal UXR Synthesis AI. Analisis klaster dan kutipan riset pengguna riil berikut, lalu tulis seluruh hasil teks (problemStatement, title, description) dalam Bahasa Indonesia yang ringkas dan profesional. Hasilkan: (1) ringkasan masalah inti (problemBrief) beserta skor impactMatrix 1-10, dan (2) kandidat poin aksi prioritas MoSCoW yang WAJIB menautkan evidenceIds (FND-xxx) asli dari kutipan input tanpa mengarang ID atau fakta baru. Balas ketat dalam format JSON valid: {"problemBrief":{"problemStatement":"...","impactMatrix":{"reach":7,"severity":8,"virality":5}},"points":[{"title":"...","description":"...","suggestedMoscow":"Must-Have|Should-Have|Could-Have|Won\'t-Have","evidenceIds":["FND-101"]}]}';

    let totalTokens = 0;
    let lastProvider = config.runtimeConfig.llmProvider;
    let lastModel = config.model;
    const problemStatements: string[] = [];
    const reachScores: number[] = [];
    const severityScores: number[] = [];
    const viralityScores: number[] = [];
    const mergedPoints: {
      title: string;
      description: string;
      suggestedMoscow: string;
      evidenceIds: string[];
    }[] = [];

    let processedItems = 0;
    for (let batchIndex = 0; batchIndex < clusterBatches.length; batchIndex += 1) {
      if (signal?.aborted) {
        throw new LlmCancelledError();
      }
      const batchClusters = clusterBatches[batchIndex];
      await onStageChange?.({
        stage: 'waiting_llm',
        currentBatch: batchIndex + 1,
        totalBatches,
        processedItems,
        totalItems,
        modelName: config.model,
        message: `Menunggu respons model ${config.model} · Batch ${batchIndex + 1}/${totalBatches} (${processedItems}/${totalItems} temuan)...`,
      });
      const userPrompt = JSON.stringify({
        language: lang,
        objective: objective || '',
        extraContext: extraContext || '',
        clusters: batchClusters.map((c) => ({
          theme: c.theme,
          frequency: c.frequency,
          evidenceQuotes: c.evidenceQuotes.map((q) => ({
            code: q.id,
            text: q.quote.replace(/\s+/g, ' ').trim().slice(0, 280),
            quadrant: q.quadrant ?? null,
            ...(q.empathyInsight
              ? {
                  empathyInsight: q.empathyInsight
                    .replace(/\s+/g, ' ')
                    .trim()
                    .slice(0, 180),
                }
              : {}),
            sentimentLabel: q.sentimentLabel ?? null,
            score: q.score ?? 0,
          })),
        })),
      });

      const synthesisRuntimeConfig: LlmRuntimeConfig = {
        ...config.runtimeConfig,
        maxOutputTokens: Math.max(config.runtimeConfig.maxOutputTokens || 0, 4096),
      };

      const synthLlmOptions = {
        signal,
        onRetry: async (retry: {
          attempt: number;
          maxAttempts: number;
          delayMs: number;
        }) => {
          await onStageChange?.({
            stage: 'retrying',
            currentBatch: batchIndex + 1,
            totalBatches,
            processedItems,
            totalItems,
            retryAttempt: retry.attempt,
            maxRetryAttempts: retry.maxAttempts,
            modelName: config.model,
            message: `Antrean provider AI (${config.model}) penuh, menunggu ${Math.ceil(retry.delayMs / 1000)} dtk sebelum coba ulang (percobaan ${retry.attempt + 1}/${retry.maxAttempts})...`,
          });
        },
      };

      let llmRes = await this.llmClient.completeJson<unknown>(
        systemPrompt,
        userPrompt,
        synthesisRuntimeConfig,
        DEFAULT_LLM_TIMEOUT_MS,
        DEFAULT_LLM_RETRY_DELAYS_MS,
        synthLlmOptions
      );

      totalTokens += llmRes.tokensUsed;
      lastProvider = llmRes.provider;
      lastModel = llmRes.model;

      const normalizeSynthesisJson = (raw: unknown) => {
        if (Array.isArray(raw)) {
          const pts = raw.filter(
            (item): item is Record<string, unknown> =>
              Boolean(item && typeof item === 'object')
          );
          return pts.length > 0 ? { brief: undefined, points: pts } : null;
        }
        if (!raw || typeof raw !== 'object') return null;
        const root = raw as Record<string, unknown>;
        const nested =
          (root.data && typeof root.data === 'object'
            ? (root.data as Record<string, unknown>)
            : null) ||
          (root.result && typeof root.result === 'object'
            ? (root.result as Record<string, unknown>)
            : null) ||
          root;

        const briefCandidate =
          (nested.problemBrief as Record<string, unknown> | undefined) ||
          (nested.problem_brief as Record<string, unknown> | undefined) ||
          (nested.brief as Record<string, unknown> | undefined);

        const rawPointsCandidate =
          nested.points ??
          nested.candidatePoints ??
          nested.candidate_points ??
          nested.candidates ??
          nested.items ??
          nested.recommendations;

        const pointsList = Array.isArray(rawPointsCandidate)
          ? rawPointsCandidate.filter(
              (item): item is Record<string, unknown> =>
                Boolean(item && typeof item === 'object')
            )
          : [];

        if (pointsList.length > 0 || briefCandidate) {
          return { brief: briefCandidate, points: pointsList };
        }
        return null;
      };

      let normalized = normalizeSynthesisJson(llmRes.data);
      if (!normalized || normalized.points.length === 0) {
        this.logger.warn(
          `LLM synthesis response (${lastProvider}/${lastModel}) tidak valid atau points kosong (raw=${llmRes.rawText.slice(0, 220).replace(/\s+/g, ' ')}); menunggu 1,5 dtk sebelum mengulang tanpa response_format.`
        );
        await sleepWithSignal(1500, signal);
        llmRes = await this.llmClient.completeJson<unknown>(
          `${systemPrompt} CRITICAL: Output ONLY one valid raw JSON object starting with { and ending with }. Do NOT include <think> blocks, prose, or markdown fences.`,
          userPrompt,
          {
            ...synthesisRuntimeConfig,
            strictStructuredJson: false,
            maxOutputTokens: Math.max(synthesisRuntimeConfig.maxOutputTokens, 6144),
          },
          DEFAULT_LLM_TIMEOUT_MS,
          DEFAULT_LLM_RETRY_DELAYS_MS,
          synthLlmOptions
        );
        totalTokens += llmRes.tokensUsed;
        lastProvider = llmRes.provider;
        lastModel = llmRes.model;
        normalized = normalizeSynthesisJson(llmRes.data);
      }

      if (!normalized || normalized.points.length === 0) {
        this.logger.warn(
          `LLM synthesis retry failed (${lastProvider}/${lastModel}) raw=${llmRes.rawText.slice(0, 320).replace(/\s+/g, ' ')}`
        );
        throw new Error(
          'Respons AI belum sesuai format JSON yang dibutuhkan. Coba ulangi atau periksa pemilihan model.'
        );
      }

      const briefObj = normalized.brief as
        | {
            problemStatement?: string;
            problem_statement?: string;
            impactMatrix?: {
              reach?: number;
              severity?: number;
              virality?: number;
            };
            impact_matrix?: {
              reach?: number;
              severity?: number;
              virality?: number;
            };
          }
        | undefined;

      const rawStatement = (
        briefObj?.problemStatement ||
        briefObj?.problem_statement ||
        ''
      ).trim();
      if (rawStatement) {
        problemStatements.push(rawStatement);
      }
      const matrix = briefObj?.impactMatrix || briefObj?.impact_matrix;
      reachScores.push(Number(matrix?.reach ?? 6));
      severityScores.push(Number(matrix?.severity ?? 7));
      viralityScores.push(Number(matrix?.virality ?? 5));

      const batchPointsOut: {
        title: string;
        description: string;
        suggestedMoscow: string;
        evidenceIds: string[];
      }[] = [];
      normalized.points.forEach((pt, idx) => {
        const fallback = batchClusters[idx % batchClusters.length];
        const title =
          (typeof pt.title === 'string' && pt.title.trim()) ||
          (typeof pt.theme === 'string' && pt.theme.trim()) ||
          fallback.theme;
        const description =
          (typeof pt.description === 'string' && pt.description.trim()) ||
          (typeof pt.summary === 'string' && pt.summary.trim()) ||
          fallback.description;
        const moscowRaw =
          (typeof pt.suggestedMoscow === 'string' && pt.suggestedMoscow) ||
          (typeof pt.suggested_moscow === 'string' && pt.suggested_moscow) ||
          (typeof pt.moscow === 'string' && pt.moscow) ||
          'Should-Have';
        const evRaw = pt.evidenceIds ?? pt.evidence_ids ?? pt.evidence;
        const formatted = {
          title: title.trim(),
          description: description.trim(),
          suggestedMoscow: moscowRaw,
          evidenceIds: Array.isArray(evRaw)
            ? evRaw.filter((id): id is string => typeof id === 'string')
            : [],
        };
        mergedPoints.push(formatted);
        batchPointsOut.push(formatted);
      });

      processedItems = Math.min(
        totalItems,
        processedItems +
          batchClusters.reduce((acc, c) => acc + Math.max(1, c.evidenceQuotes.length), 0)
      );
      const avgSoFar = (vals: number[], def: number) =>
        vals.length > 0
          ? clamp10(Math.round(vals.reduce((a, b) => a + b, 0) / vals.length))
          : def;
      await onStageChange?.({
        stage: 'saving',
        currentBatch: batchIndex + 1,
        totalBatches,
        processedItems,
        totalItems,
        modelName: lastModel,
        message: `Menyimpan hasil sintesis Batch ${batchIndex + 1}/${totalBatches} (${processedItems}/${totalItems} temuan)...`,
      });
      await onBatchComplete?.({
        batchIndex,
        totalBatches,
        processedItems,
        totalItems,
        batchPoints: batchPointsOut,
        partialProblemStatement: problemStatements.join(' ').trim(),
        partialImpactMatrix: {
          reach: avgSoFar(reachScores, 6),
          severity: avgSoFar(severityScores, 7),
          virality: avgSoFar(viralityScores, 5),
        },
        tokensUsed: totalTokens,
        providerLabel: lastProvider,
        model: lastModel,
      });

      if (batchIndex + 1 < clusterBatches.length && interBatchDelayMs > 0) {
        await sleepWithSignal(interBatchDelayMs, signal);
      }
    }

    const avg = (vals: number[], def: number) =>
      vals.length > 0
        ? clamp10(Math.round(vals.reduce((a, b) => a + b, 0) / vals.length))
        : def;

    return {
      problemBrief: {
        problemStatement: problemStatements.join(' ').trim(),
        impactMatrix: {
          reach: avg(reachScores, 6),
          severity: avg(severityScores, 7),
          virality: avg(viralityScores, 5),
        },
      },
      points: mergedPoints,
      tokensUsed: totalTokens,
      providerLabel: lastProvider,
      model: lastModel,
      modeLabel: 'live-llm',
    };
  }

  async generateHumanTalkReply(input: {
    config: ResolvedAiExecutionConfig;
    lang: 'id' | 'en';
    point: {
      title: string;
      description: string;
      currentMoscow: string;
      validationStatus: string;
    };
    evidenceFindings: {
      code: string;
      quote: string;
      source: string;
      author: string;
      score?: number;
      status?: string;
      interactions?: number;
    }[];
    candidateVersionFindings?: {
      code: string;
      quote: string;
      source: string;
      author: string;
      score?: number;
      status?: string;
      interactions?: number;
    }[];
    chatHistory: { sender: string; type: string; text: string }[];
    researcherMessage: string;
  }): Promise<{
    replyText: string;
    suggestedRevision: HumanTalkRevision | null;
    tokensUsed: number;
  }> {
    const {
      config,
      lang,
      point,
      evidenceFindings,
      candidateVersionFindings = [],
      chatHistory,
      researcherMessage,
    } = input;

    if (config.mode === 'local_heuristic') {
      const lowerPrompt = researcherMessage.trim().toLowerCase();
      const isEvidenceLookup =
        /(\d+)\s*(?:bukti|kutipan|contoh|temuan|quotes?|examples?|items?)/.test(
          lowerPrompt
        ) ||
        /\b(cek\s*bukti|daftar\s*bukti|bukti|kutipan|contoh|check\s+linked\s+evidence|evidence|quotes?)\b/i.test(
          lowerPrompt
        );
      if (!isEvidenceLookup) {
        throw new Error(
          'Diskusi AI Human Talk membutuhkan LLM Eksternal. Gunakan tombol "Simpan Catatan" untuk catatan manual, "Cek Bukti" untuk menelusuri kutipan, atau atur LLM Eksternal di Pengaturan > Mesin AI.'
        );
      }
      return this.buildLocalHumanTalkReply({
        lang,
        point,
        evidenceFindings,
        candidateVersionFindings,
        researcherMessage,
      });
    }

    if (!this.llmClient.canCallProvider(config.runtimeConfig)) {
      throw new Error(
        config.cloudVendor === 'custom'
          ? 'Endpoint Base URL AI Eksternal belum diisi di Pengaturan AI.'
          : 'API Key AI Eksternal belum diatur di Pengaturan AI. Gunakan tombol Simpan Catatan atau aktifkan AI Lokal.'
      );
    }

    const systemPrompt =
      lang === 'en'
        ? 'You are Signal AI, a senior UX Research & Product Strategy co-pilot. Write your reply and all revision fields (replyText, title, description, decisionSummary) strictly in natural English grounded only in the provided real evidence quotes and chat history. Respond strictly with JSON: {"replyText":"...","suggestedRevision":{"title":"...","description":"...","suggestedMoscow":"Must-Have|Should-Have|Could-Have|Won\'t-Have","decisionSummary":"...","newPointIdea":{"title":"...","description":"...","suggestedMoscow":"Should-Have"}}}. Set suggestedRevision to null if no revision is needed.'
        : 'Anda adalah Signal AI, co-pilot riset UX & strategi produk. Tulis seluruh balasan dan bidang revisi (replyText, title, description, decisionSummary) dalam Bahasa Indonesia yang ringkas dan jelas berdasarkan kutipan bukti riil serta riwayat percakapan tanpa mengarang data. Balas ketat dalam format JSON: {"replyText":"...","suggestedRevision":{"title":"...","description":"...","suggestedMoscow":"Must-Have|Should-Have|Could-Have|Won\'t-Have","decisionSummary":"...","newPointIdea":{"title":"...","description":"...","suggestedMoscow":"Should-Have"}}}. Isi suggestedRevision dengan null bila tidak ada usulan perubahan.';

    const userPrompt = JSON.stringify({
      language: lang,
      point,
      evidenceQuotes: evidenceFindings,
      chatHistory,
      researcherMessage,
    });

    const llmRes = await this.llmClient.completeJson<{
      replyText?: string;
      suggestedRevision?: HumanTalkRevision | null;
    }>(systemPrompt, userPrompt, config.runtimeConfig);

    if (llmRes.data?.replyText) {
      return {
        replyText: llmRes.data.replyText.trim(),
        suggestedRevision: llmRes.data.suggestedRevision ?? null,
        tokensUsed: llmRes.tokensUsed,
      };
    }

    if (llmRes.rawText.trim()) {
      return {
        replyText: llmRes.rawText.trim(),
        suggestedRevision: null,
        tokensUsed: llmRes.tokensUsed,
      };
    }

    throw new Error('Model AI mengembalikan respons kosong. Silakan coba ulangi.');
  }

  private async buildLocalHumanTalkReply(input: {
    lang: 'id' | 'en';
    point: {
      title: string;
      description: string;
      currentMoscow: string;
      validationStatus: string;
    };
    evidenceFindings: {
      code: string;
      quote: string;
      source: string;
      author: string;
      score?: number;
      status?: string;
      interactions?: number;
    }[];
    candidateVersionFindings: {
      code: string;
      quote: string;
      source: string;
      author: string;
      score?: number;
      status?: string;
      interactions?: number;
    }[];
    researcherMessage: string;
  }): Promise<{
    replyText: string;
    suggestedRevision: HumanTalkRevision | null;
    tokensUsed: number;
  }> {
    const {
      lang,
      point,
      evidenceFindings,
      candidateVersionFindings,
      researcherMessage,
    } = input;
    const msg = researcherMessage.trim();
    const lowerMsg = msg.toLowerCase();

    const STOPWORDS = new Set([
      'yang',
      'dan',
      'di',
      'ke',
      'dari',
      'untuk',
      'pada',
      'ini',
      'itu',
      'dengan',
      'tidak',
      'tak',
      'gak',
      'nggak',
      'ga',
      'bisa',
      'ada',
      'juga',
      'sudah',
      'lagi',
      'tapi',
      'kalau',
      'karena',
      'atau',
      'saya',
      'aku',
      'kamu',
      'kita',
      'mereka',
      'nya',
      'sih',
      'deh',
      'kok',
      'dong',
      'coba',
      'kasih',
      'bukti',
      'nyata',
      'kenapa',
      'prioritas',
      'fitur',
      'solusi',
      'kendala',
      'the',
      'and',
      'for',
      'with',
      'that',
      'this',
      'from',
      'are',
      'was',
      'have',
      'not',
      'but',
    ]);

    const extractKeywords = (texts: string[], max = 6): string[] => {
      const counts = new Map<string, number>();
      for (const raw of texts) {
        const clean = decodeHtmlEntities(raw || '')
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ');
        for (const w of clean.split(/\s+/)) {
          if (w.length < 4 || STOPWORDS.has(w) || /^\d+$/.test(w)) continue;
          counts.set(w, (counts.get(w) || 0) + 1);
        }
      }
      return Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, max)
        .map(([w]) => w);
    };

    const formatQuoteLine = (item: {
      code: string;
      quote: string;
      source: string;
      score?: number;
    }) => {
      const cleanQuote = decodeHtmlEntities(item.quote).replace(/\s+/g, ' ').trim();
      const snippet =
        cleanQuote.length > 150 ? `${cleanQuote.slice(0, 147)}...` : cleanQuote;
      const scoreTag =
        typeof item.score === 'number' ? ` · Skor ${item.score}` : '';
      return `• ${item.code} (${item.source}${scoreTag}): "${snippet}"`;
    };

    const rankCandidates = async (
      query: string,
      pool: typeof candidateVersionFindings
    ) => {
      if (pool.length === 0) return [];
      const qTokens = extractKeywords([query], 12);
      const mlScores = await rankTextsWithMiniLm(
        query,
        pool.map((c) => decodeHtmlEntities(c.quote))
      );
      return pool
        .map((c, i) => {
          const lowerQ = decodeHtmlEntities(c.quote).toLowerCase();
          const kwHits = qTokens.filter((t) => lowerQ.includes(t)).length;
          const ml = mlScores ? (mlScores[i] ?? 0) : 0;
          const rankScore = ml + kwHits * 0.14 + Math.min((c.score || 0) / 100, 0.1);
          return { item: c, rankScore, ml, kwHits };
        })
        .filter((x) => x.ml >= 0.24 || x.kwHits > 0)
        .sort((a, b) => b.rankScore - a.rankScore);
    };

    // Detect requested count e.g. "5 bukti nyata"
    const countMatch = lowerMsg.match(
      /(\d+)\s*(?:bukti|kutipan|contoh|temuan|quotes?|examples?|items?)/
    );
    const requestedCount = countMatch
      ? Math.min(10, Math.max(1, Number.parseInt(countMatch[1], 10)))
      : 5;

    const isEvidenceIntent =
      Boolean(countMatch) ||
      /\b(cek\s*bukti|daftar\s*bukti|bukti|kutipan|contoh|check\s+linked\s+evidence|evidence|quotes?)\b/i.test(
        lowerMsg
      );
    const isSplitIntent =
      /\b(pecah|sub[\s-]?fitur|fitur\s+baru|split|feature\s+idea|breakdown|turunan)\b/i.test(
        lowerMsg
      );
    const isSharpenIntent =
      /\b(pertajam|perjelas|solusi|perbaik|rekomendasi|rumus|sharpen|solution|improve)\b/i.test(
        lowerMsg
      );
    const isPriorityIntent =
      /(?:\b(?:kenapa|mengapa|alasan)\b.*\b(?:prioritas|moscow|must|should|could|ini)\b|\b(?:why\b.*\bpriority|urgensi|prioritas|moscow)\b)/i.test(
        lowerMsg
      );

    const keywords = extractKeywords(
      evidenceFindings.map((e) => e.quote),
      5
    );
    const totalLinked = evidenceFindings.length;
    const scores = evidenceFindings.map((e) => e.score ?? 0);
    const maxScore = scores.length > 0 ? Math.max(...scores) : 0;
    const avgScore =
      scores.length > 0
        ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) /
          10
        : 0;

    // 1. Evidence lookup / "cek bukti" / "kasih 5 bukti nyata"
    if (isEvidenceIntent) {
      const linkedShown = evidenceFindings.slice(0, requestedCount);
      const remainingNeed = Math.max(0, requestedCount - linkedShown.length);
      const relatedRanked =
        remainingNeed > 0
          ? (
              await rankCandidates(
                `${point.title}. ${point.description}. ${msg}`,
                candidateVersionFindings
              )
            ).slice(0, remainingNeed)
          : [];

      const lines: string[] = [];
      if (totalLinked === 0) {
        lines.push(
          lang === 'en'
            ? `Point "${point.title}" currently has 0 linked evidence quotes.`
            : `Poin "${point.title}" saat ini belum memiliki kutipan bukti tertaut (0 bukti).`
        );
      } else {
        lines.push(
          lang === 'en'
            ? `Linked evidence on "${point.title}" (${totalLinked} quote(s)):`
            : `Bukti yang tertaut langsung ke "${point.title}" (${totalLinked} kutipan):`
        );
        for (const item of linkedShown) {
          lines.push(formatQuoteLine(item));
        }
      }

      if (relatedRanked.length > 0) {
        lines.push('');
        lines.push(
          lang === 'en'
            ? `Related findings in this version (${relatedRanked.length} closest match(es)):`
            : `Temuan relevan lain di versi ini untuk melengkapi permintaan ${requestedCount} bukti (${relatedRanked.length} temuan terdekat):`
        );
        for (const r of relatedRanked) {
          lines.push(formatQuoteLine(r.item));
        }
      } else if (totalLinked < requestedCount) {
        lines.push('');
        lines.push(
          lang === 'en'
            ? `Only ${totalLinked} matching evidence quote(s) exist for this topic right now.`
            : `Saat ini baru ditemukan ${totalLinked} bukti tertaut dan belum ada tambahan temuan non-arsip yang cocok untuk topik ini.`
        );
      }

      return {
        replyText: lines.join('\n'),
        suggestedRevision: null,
        tokensUsed: 0,
      };
    }

    // 2. Priority reasoning / "Kenapa prioritas ini?"
    if (isPriorityIntent) {
      const sourceCounts = new Map<string, number>();
      let painCount = 0;
      let workCount = 0;
      for (const e of evidenceFindings) {
        sourceCounts.set(e.source, (sourceCounts.get(e.source) || 0) + 1);
        if (e.status === 'pain') painCount++;
        else if (e.status === 'workaround') workCount++;
      }
      const sourceSummary = Array.from(sourceCounts.entries())
        .map(([src, n]) => `${n}x ${src}`)
        .join(', ');

      const lines: string[] = [];
      if (lang === 'en') {
        lines.push(
          `Priority assessment for "${point.title}" (currently ${point.currentMoscow}):`
        );
        lines.push(`• Evidence volume: ${totalLinked} quote(s)${sourceSummary ? ` (${sourceSummary})` : ''}.`);
        lines.push(`• Signal intensity: max score ${maxScore}, avg ${avgScore}; ${painCount} Pain Point, ${workCount} Workaround.`);
        if (keywords.length > 0) {
          lines.push(`• Recurring friction terms: ${keywords.join(', ')}.`);
        }
        lines.push(
          totalLinked <= 1
            ? 'Note: Evidence volume is still thin (<=1 quote). Verify with more user reports before locking as Must-Have.'
            : maxScore >= 8 || painCount >= 2
            ? `Recommendation: Strong pain density supports keeping ${point.currentMoscow} focus.`
            : `Recommendation: Moderate urgency; compare against higher-volume blockers in MoSCoW.`
        );
      } else {
        lines.push(
          `Analisis alasan prioritas "${point.title}" (posisi saat ini: ${point.currentMoscow}):`
        );
        lines.push(`• Jumlah & kanal bukti: ${totalLinked} kutipan${sourceSummary ? ` (${sourceSummary})` : ''}.`);
        lines.push(`• Kekuatan sinyal: skor tertinggi ${maxScore} (rata-rata ${avgScore}); terdiri dari ${painCount} Pain Point dan ${workCount} Workaround.`);
        if (keywords.length > 0) {
          lines.push(`• Kata kunci keluhan berulang: ${keywords.join(', ')}.`);
        }
        lines.push(
          totalLinked <= 1
            ? 'Catatan validasi: jumlah bukti masih minimal (<=1 kutipan), disarankan cek temuan terkait sebelum mengunci di Must-Have.'
            : maxScore >= 8 || painCount >= 2
            ? `Kesimpulan: kepadatan keluhan dan skor sinyal mendukung mempertahankan prioritas ${point.currentMoscow}.`
            : 'Kesimpulan: urgensi berada di tingkat menengah — pertimbangkan urutan eksekusi bersama item berdampak tinggi lainnya.'
        );
      }

      return {
        replyText: lines.join('\n'),
        suggestedRevision: null,
        tokensUsed: 0,
      };
    }

    // 3. Sharpen solution / "Pertajam solusi"
    if (isSharpenIntent) {
      const focusTerms = keywords.slice(0, 4).join(', ');
      const sampleQuotes = evidenceFindings.slice(0, 2).map(formatQuoteLine);
      const cleanTitle = point.title.replace(/^Kendala:\s*/i, '').trim();
      const proposedDesc =
        lang === 'en'
          ? `Resolve user friction on "${cleanTitle}" surfaced across ${totalLinked} quote(s)${focusTerms ? ` (focus areas: ${focusTerms})` : ''}, ensuring clear error recovery and visible transaction/process status.`
          : `Atasi hambatan pada "${cleanTitle}" berdasarkan ${totalLinked} bukti pengguna${focusTerms ? ` (fokus: ${focusTerms})` : ''}, dengan status proses yang transparan dan jalur pemulihan yang jelas saat terjadi kendala.`;

      const lines = [
        lang === 'en'
          ? `Sharpened direction for "${point.title}":`
          : `Penajaman fokus masalah & arah solusi untuk "${point.title}":`,
        `• ${proposedDesc}`,
        ...(focusTerms
          ? [
              lang === 'en'
                ? `• Core terms to validate in UX flow: ${focusTerms}.`
                : `• Titik friksi utama dari data: ${focusTerms}.`,
            ]
          : []),
        ...sampleQuotes,
      ];

      return {
        replyText: lines.join('\n'),
        suggestedRevision:
          totalLinked > 0
            ? {
                title: point.title,
                description: proposedDesc,
                suggestedMoscow: (point.currentMoscow || 'Must-Have') as MoscowCategory,
                decisionSummary: proposedDesc,
              }
            : null,
        tokensUsed: 0,
      };
    }

    // 4. Split into sub-features / "Pecah jadi fitur"
    if (isSplitIntent) {
      const lines: string[] = [
        lang === 'en'
          ? `Feature breakdown candidates for "${point.title}" from ${totalLinked} linked quote(s):`
          : `Opsi pemecahan fitur dari "${point.title}" berdasarkan ${totalLinked} bukti:`,
      ];

      const sliceNotes = evidenceFindings.slice(0, 3).map((ev, idx) => {
        const terms = extractKeywords([ev.quote], 3).join(', ');
        const q = decodeHtmlEntities(ev.quote).replace(/\s+/g, ' ').trim();
        const shortQ = q.length > 95 ? `${q.slice(0, 92)}...` : q;
        return lang === 'en'
          ? `${idx + 1}. Scope from ${ev.code}${terms ? ` (${terms})` : ''}: "${shortQ}"`
          : `${idx + 1}. Cakupan dari ${ev.code}${terms ? ` (${terms})` : ''}: "${shortQ}"`;
      });
      if (sliceNotes.length > 0) {
        lines.push(...sliceNotes);
      } else {
        lines.push(
          lang === 'en'
            ? 'No linked quotes yet to split cleanly — attach evidence quotes first.'
            : 'Belum ada kutipan bukti tertaut untuk dipecah menjadi sub-fitur spesifik.'
        );
      }

      const secondEv = evidenceFindings[1];
      const secondKeywords = secondEv
        ? extractKeywords([secondEv.quote], 3)
        : keywords.slice(0, 3);
      const ideaTitle =
        secondKeywords.length > 0
          ? lang === 'en'
            ? `Follow-up: ${secondKeywords.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')}`
            : `Peningkatan Alur: ${secondKeywords.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')}`
          : null;

      return {
        replyText: lines.join('\n'),
        suggestedRevision:
          ideaTitle && secondEv
            ? {
                newPointIdea: {
                  title: ideaTitle,
                  description: decodeHtmlEntities(secondEv.quote).slice(0, 220),
                  suggestedMoscow: 'Should-Have',
                },
              }
            : null,
        tokensUsed: 0,
      };
    }

    // 5. General / free-form query: semantic + keyword retrieval across linked + version findings
    const combinedPool = [...evidenceFindings, ...candidateVersionFindings];
    const rankedMatches = await rankCandidates(msg, combinedPool);
    const queryWords = extractKeywords([msg], 5);

    const lines: string[] = [];
    if (rankedMatches.length > 0) {
      lines.push(
        lang === 'en'
          ? `Top matching findings in your data for "${msg}" (${rankedMatches.length} match(es)):`
          : `Temuan paling relevan untuk pertanyaan "${msg}" (${rankedMatches.length} kecocokan ditemukan):`
      );
      for (const m of rankedMatches.slice(0, requestedCount)) {
        lines.push(formatQuoteLine(m.item));
      }
    } else if (evidenceFindings.length > 0) {
      lines.push(
        lang === 'en'
          ? `Reviewing "${msg}" against ${totalLinked} quote(s) on "${point.title}"${queryWords.length ? ` (query terms: ${queryWords.join(', ')})` : ''}:`
          : `Meninjau "${msg}" pada poin "${point.title}" (${totalLinked} bukti tertaut${keywords.length ? `; topik dominan: ${keywords.join(', ')}` : ''}):`
      );
      for (const ev of evidenceFindings.slice(0, 3)) {
        lines.push(formatQuoteLine(ev));
      }
    } else {
      lines.push(
        lang === 'en'
          ? `No evidence quotes are linked to "${point.title}" yet to answer "${msg}". Link findings or switch to External AI in Settings for generative brainstorming.`
          : `Belum ada kutipan bukti tertaut pada "${point.title}" untuk menjawab "${msg}". Tambahkan bukti temuan atau aktifkan AI Eksternal di Pengaturan untuk diskusi generatif bebas.`
      );
    }

    return {
      replyText: lines.join('\n'),
      suggestedRevision: null,
      tokensUsed: 0,
    };
  }
}
