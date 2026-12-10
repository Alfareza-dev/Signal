import { Injectable, Logger } from '@nestjs/common';
import { FindingStatusEnum, WorkspaceSetting } from '@prisma/client';
import {
  AiExecutionOverrideMode,
  AiProviderMode,
  CloudAiVendor,
  EmpathyQuadrant,
  HumanTalkRevision,
  TestLlmRequestDto,
  TestLlmResponseDto,
} from '@signal/shared';
import { decryptSecret } from '../common/secret-crypto';
import {
  LlmClientService,
  LlmRuntimeConfig,
  normalizeOllamaOpenAiBase,
} from './llm-client.service';
import {
  LOCAL_MINILM_MODEL_ID,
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

const MAX_QUOTES_PER_LLM_BATCH = 60;

export interface EmpathyClassificationInput {
  id: string;
  code: string;
  quote: string;
  author: string;
  source: string;
  status: FindingStatusEnum;
}

export interface EmpathyClassificationResult {
  quadrant: EmpathyQuadrant;
  insightSummary: string;
  cleanedQuote: string;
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
    interactions?: number;
    isDirectTag?: boolean;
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
      maxOutputTokens: saved?.maxOutputTokens ?? 1500,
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
    lang: 'id' | 'en'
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

    if (config.mode === 'local_heuristic') {
      const cleanedTexts = items.map((item) => cleanQuoteHashtags(item.quote));
      const miniLmScores = await scoreQuadrantsWithMiniLm(cleanedTexts);

      items.forEach((item, idx) => {
        const cleaned = cleanedTexts[idx];
        const simRow = miniLmScores?.[idx];

        if (!simRow) {
          result.set(item.code, buildFallback(item));
          return;
        }

        const scores: Record<EmpathyQuadrant, number> = {
          Says: simRow.Says,
          Thinks: simRow.Thinks,
          Feels: simRow.Feels,
          Does: simRow.Does,
        };

        if (
          item.status === FindingStatusEnum.workaround ||
          STRONG_WORKAROUND_RE.test(cleaned) ||
          ACTION_RE.test(cleaned)
        ) {
          scores.Does += 0.16;
        }
        if (FEELS_RE.test(cleaned) || FEELS_EMOJI_RE.test(cleaned)) {
          scores.Feels += 0.16;
        }
        if (
          THINKS_RE.test(cleaned) ||
          (/\?/.test(cleaned) && /\b(kenapa|kok|gimana|apakah|apa)\b/i.test(cleaned))
        ) {
          scores.Thinks += 0.15;
        }

        const ranked = (['Says', 'Thinks', 'Feels', 'Does'] as EmpathyQuadrant[]).sort(
          (a, b) => scores[b] - scores[a]
        );
        const bestQuad = ranked[0] || classifyQuadrantHeuristic(item);
        result.set(item.code, {
          quadrant: bestQuad,
          insightSummary: buildHeuristicEmpathyInsight(cleaned, bestQuad, lang),
          cleanedQuote: cleaned,
        });
      });
      return result;
    }

    if (!this.llmClient.canCallProvider(config.runtimeConfig)) {
      throw new Error(
        config.cloudVendor === 'custom'
          ? 'Endpoint Base URL AI Eksternal belum diisi pada Pengaturan AI.'
          : 'API Key penyedia AI Eksternal belum diisi pada Pengaturan AI.'
      );
    }

    const batchSize =
      config.maxQuotesPerRun === 0 ? MAX_QUOTES_PER_LLM_BATCH : 30;
    const systemPrompt =
      lang === 'en'
        ? [
            'You are Signal UXR Empathy Map Classifier.',
            'Classify each user quote into the single best Empathy Map quadrant based on the user primary intent—NEVER dump quotes into "says" just because they are written text. Aim for balanced, accurate distribution across all 4 quadrants:',
            '- "says": Explicit factual issue or technical symptom experienced ("OTP did not arrive", "App logged me out randomly").',
            '- "thinks": Confusion questions, suspected cause, hidden expectations, or risk worries ("Why did this happen?", "Afraid my account is blocked", "Trying to understand the error").',
            '- "feels": Frustration, panic, anger, disappointment, or relief shown via words or emojis ("Please help why is this happening 😭", "Tired of failing login").',
            '- "does": Concrete steps, retries, community help-seeking, or workarounds ("Already uninstalled and reinstalled", "Asking community for tips", "Tried logging in via web").',
            'Also return concise "insightSummary" (max 12 words UX empathy takeaway) and "cleanedQuote" (remove trailing promo/spam hashtags while keeping the real sentence intact).',
            'Respond strictly with valid JSON: {"items":[{"findingId":"FND-101","quadrant":"says|thinks|feels|does","insightSummary":"...","cleanedQuote":"..."}]}.',
          ].join(' ')
        : [
            'Anda adalah Signal UXR Empathy Map Classifier.',
            'Klasifikasikan tiap kutipan pengguna ke 1 kuadran Empathy Map terbaik berdasarkan maksud utama pengguna. JANGAN memasukkan semua kutipan ke "says" hanya karena berbentuk teks ucapan—kelompokkan secara proporsional ke keempat kuadran:',
            '- "says": Laporan faktual atau gejala teknis eksplisit yang dialami pengguna ("OTP tidak masuk", "Akun tiba-tiba logout sendiri").',
            '- "thinks": Pertanyaan kebingungan, kecurigaan penyebab masalah, kekhawatiran risiko, atau ekspektasi tersembunyi ("Kenapa bisa begini?", "Takut akun kena blokir/PM", "Mencari tahu penyebab error").',
            '- "feels": Emosi frustrasi, panik, kesal, kecewa, atau kelegaan yang tampak dari pilihan kata maupun ekspresi/emoji ("Tolong lah kok jadi gini 😭", "Capek gagal login berkali-kali").',
            '- "does": Langkah nyata, percobaan ulang, bertanya ke komunitas, atau workaround pengguna ("Sudah uninstall dan install ulang", "Bertanya/minta tips ke komunitas", "Mencoba daftar/login ulang lewat cara lain").',
            'Sertakan pula "insightSummary" (1 kalimat singkat poin empati UXR, maksimal 12 kata) dan "cleanedQuote" (bersihkan deretan hashtag promo/viral berlebihan di akhir kalimat tanpa mengubah inti ucapan).',
            'Balas ketat dengan JSON valid: {"items":[{"findingId":"FND-101","quadrant":"says|thinks|feels|does","insightSummary":"...","cleanedQuote":"..."}]}.',
          ].join(' ');

    for (let i = 0; i < items.length; i += batchSize) {
      const batch = items.slice(i, i + batchSize);
      const userPrompt = JSON.stringify({
        quotes: batch.map((b) => ({
          findingId: b.code,
          status: b.status,
          quote: b.quote.slice(0, 480),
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
      }>(systemPrompt, userPrompt, config.runtimeConfig, 55000);

      const batchByCode = new Map(batch.map((b) => [b.code, b]));
      const mappedItems = Array.isArray(res.data?.items) ? res.data.items : [];
      for (const row of mappedItems) {
        const code = (row.findingId || row.code || '').trim();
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
        result.set(code, {
          quadrant: normalized,
          insightSummary: insightSummary.slice(0, 180),
          cleanedQuote,
        });
      }

      // Fill any missing item in batch deterministically so no quote is silently dropped
      for (const item of batch) {
        if (!result.has(item.code)) {
          result.set(item.code, buildFallback(item));
        }
      }
    }

    return result;
  }

  async generateSynthesis(input: {
    config: ResolvedAiExecutionConfig;
    lang: 'id' | 'en';
    objective?: string;
    extraContext?: string;
    clustersContext: SynthesisClusterContextInput[];
    allValidCodes: string[];
  }): Promise<SynthesisGeneratedOutput> {
    const { config, lang, objective, extraContext, clustersContext, allValidCodes } = input;

    if (config.mode === 'local_heuristic') {
      const validCodeSet = new Set(allValidCodes);
      const allQuotes = clustersContext.flatMap((c) => c.evidenceQuotes);
      const painCount = allQuotes.filter(
        (q) => q.status === FindingStatusEnum.pain
      ).length;
      const workCount = allQuotes.filter(
        (q) => q.status === FindingStatusEnum.workaround
      ).length;
      const directMentions = allQuotes.filter((q) => q.isDirectTag).length;
      const totalQuotes = Math.max(1, allQuotes.length);

      const reach = clamp10(Math.round(3 + Math.min(7, totalQuotes / 4)));
      const severity = clamp10(
        Math.round(4 + ((painCount + workCount * 0.7) / totalQuotes) * 6)
      );
      const virality = clamp10(
        Math.round(
          3 +
            Math.min(5, directMentions) +
            (clustersContext.length >= 3 ? 2 : 1)
        )
      );

      const topThemes = clustersContext
        .slice(0, 3)
        .map((c) => c.theme)
        .join(', ');
      const problemStatement =
        lang === 'en'
          ? `Key user research themes centered on ${topThemes || 'product friction'} based on ${totalQuotes} validated findings across ${clustersContext.length} cluster(s).${objective?.trim() ? ` Focus objective: ${objective.trim()}.` : ''}`
          : `Ringkasan pola utama menyoroti ${topThemes || 'kendala pengguna'} dari ${totalQuotes} kutipan bukti pada ${clustersContext.length} klaster riset.${objective?.trim() ? ` Fokus riset: ${objective.trim()}.` : ''}`;

      const points = clustersContext.map((c) => {
        const codes = c.findingIds.filter((id) => validCodeSet.has(id));
        const themeLower = c.theme.toLowerCase();
        const cPain = c.evidenceQuotes.filter(
          (q) => q.status === FindingStatusEnum.pain
        ).length;
        const cWork = c.evidenceQuotes.filter(
          (q) => q.status === FindingStatusEnum.workaround
        ).length;
        const cPos = c.evidenceQuotes.filter(
          (q) => q.status === FindingStatusEnum.positive
        ).length;

        let suggestedMoscow = 'Should-Have';
        if (themeLower.startsWith('apresiasi') || (cPos > cPain && cPain === 0)) {
          suggestedMoscow = 'Could-Have';
        } else if (cPain >= 2 || c.frequency >= 3) {
          suggestedMoscow = 'Must-Have';
        } else if (cWork > 0) {
          suggestedMoscow = 'Should-Have';
        }

        const sampleSnippet = c.evidenceQuotes[0]?.quote
          ? `"${c.evidenceQuotes[0].quote.slice(0, 140)}${c.evidenceQuotes[0].quote.length > 140 ? '…' : ''}"`
          : '';
        const description =
          lang === 'en'
            ? `${c.description || `Synthesized from ${codes.length || c.frequency} user finding(s).`}${sampleSnippet ? ` Sample evidence: ${sampleSnippet}` : ''}`
            : `${c.description || `Disintesis dari ${codes.length || c.frequency} kutipan temuan pengguna.`}${sampleSnippet ? ` Contoh bukti: ${sampleSnippet}` : ''}`;

        return {
          title: c.theme,
          description: description.trim(),
          suggestedMoscow,
          evidenceIds: codes,
        };
      });

      return {
        problemBrief: {
          problemStatement,
          impactMatrix: { reach, severity, virality },
        },
        points,
        tokensUsed: 0,
        providerLabel: 'local_heuristic',
        model: LOCAL_MINILM_MODEL_ID,
        modeLabel: 'local-heuristic',
      };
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
    if (clusterBatches.length === 0) {
      clusterBatches.push(clustersContext);
    }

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

    for (const batchClusters of clusterBatches) {
      const userPrompt = JSON.stringify({
        language: lang,
        objective: objective || '',
        extraContext: extraContext || '',
        clusters: batchClusters.map((c) => ({
          theme: c.theme,
          frequency: c.frequency,
          evidenceQuotes: c.evidenceQuotes.map((q) => ({
            id: q.id,
            quote: q.quote,
            source: q.source,
          })),
        })),
      });

      const llmRes = await this.llmClient.completeJson<{
        problemBrief?: {
          problemStatement?: string;
          impactMatrix?: {
            reach?: number;
            severity?: number;
            virality?: number;
          };
        };
        points?: {
          title?: string;
          description?: string;
          suggestedMoscow?: string;
          evidenceIds?: string[];
        }[];
      }>(systemPrompt, userPrompt, config.runtimeConfig, 65000);

      totalTokens += llmRes.tokensUsed;
      lastProvider = llmRes.provider;
      lastModel = llmRes.model;

      const rawStatement = llmRes.data?.problemBrief?.problemStatement?.trim();
      if (rawStatement) {
        problemStatements.push(rawStatement);
      }
      reachScores.push(
        Number(llmRes.data?.problemBrief?.impactMatrix?.reach ?? 6)
      );
      severityScores.push(
        Number(llmRes.data?.problemBrief?.impactMatrix?.severity ?? 7)
      );
      viralityScores.push(
        Number(llmRes.data?.problemBrief?.impactMatrix?.virality ?? 5)
      );

      const rawPoints = llmRes.data?.points;
      if (!Array.isArray(rawPoints) || rawPoints.length === 0) {
        throw new Error(
          'Respons AI belum sesuai format JSON yang dibutuhkan. Coba ulangi atau periksa pemilihan model.'
        );
      }

      rawPoints.forEach((pt, idx) => {
        const fallback = batchClusters[idx % batchClusters.length];
        mergedPoints.push({
          title: (pt.title || fallback.theme).trim(),
          description: (pt.description || fallback.description).trim(),
          suggestedMoscow: pt.suggestedMoscow || 'Should-Have',
          evidenceIds: Array.isArray(pt.evidenceIds) ? pt.evidenceIds : [],
        });
      });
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
    }[];
    chatHistory: { sender: string; type: string; text: string }[];
    researcherMessage: string;
  }): Promise<{
    replyText: string;
    suggestedRevision: HumanTalkRevision | null;
    tokensUsed: number;
  }> {
    const { config, lang, point, evidenceFindings, chatHistory, researcherMessage } =
      input;

    if (config.mode === 'local_heuristic') {
      const evidenceSummary = evidenceFindings
        .slice(0, 3)
        .map((e) => `${e.code} (${e.source}): "${e.quote.slice(0, 110)}"`)
        .join('; ');
      const replyText =
        lang === 'en'
          ? `Based on ${evidenceFindings.length} linked quote(s) for "${point.title}" (${point.currentMoscow}), keep the focus on the core friction shown in the evidence.${evidenceSummary ? ` Key quotes: ${evidenceSummary}.` : ''} You can switch to External AI (API / Endpoint) in Settings for deeper generative analysis.`
          : `Berdasarkan ${evidenceFindings.length} kutipan bukti untuk "${point.title}" (${point.currentMoscow}), pertahankan fokus pada friksi utama yang muncul di data.${evidenceSummary ? ` Kutipan kunci: ${evidenceSummary}.` : ''} Untuk analisis generatif lebih mendalam, Anda dapat mengaktifkan AI Eksternal (API / Endpoint) di Pengaturan.`;
      return {
        replyText,
        suggestedRevision: null,
        tokensUsed: 0,
      };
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
}
