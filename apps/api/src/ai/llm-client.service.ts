import { Injectable, Logger } from '@nestjs/common';
import {
  ListLlmModelsResponseDto,
  LlmModelOptionDto,
  TestLlmResponseDto,
} from '@signal/shared';

export interface LlmRuntimeConfig {
  llmProvider: string;
  apiKey: string;
  llmBaseUrl?: string;
  llmModelName?: string;
  ollamaBaseUrl: string;
  temperature: number;
  maxOutputTokens: number;
  strictStructuredJson: boolean;
}

export interface LlmCompletionResult {
  text: string;
  tokensUsed: number;
  provider: string;
  model: string;
}

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  '100.100.100.200',
]);

export function assertSafeEndpointUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Format Alamat Server AI tidak valid.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Alamat Server AI wajib menggunakan protokol http atau https.');
  }
  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_METADATA_HOSTS.has(host) || host.startsWith('169.254.')) {
    throw new Error('Alamat Server AI menuju alamat metadata internal tidak diizinkan.');
  }
  return rawUrl.replace(/\/+$/, '');
}

export function normalizeOllamaOpenAiBase(rawUrl?: string): string {
  const trimmed = (rawUrl || 'http://localhost:11434/v1').trim().replace(/\/+$/, '');
  if (!trimmed) return 'http://localhost:11434/v1';
  if (/\/v1(\/chat\/completions)?$/i.test(trimmed)) {
    return trimmed.replace(/\/chat\/completions$/i, '');
  }
  return `${trimmed}/v1`;
}

export const DEFAULT_LLM_TIMEOUT_MS = 150_000;
export const DEFAULT_LLM_RETRY_DELAYS_MS = [4000, 8000, 14000, 20000] as const;

export function parseRetryAfterMs(
  headers?: Headers | null,
  errorMessage?: string,
  bufferMs = 1500,
  maxMs = 60_000
): number | undefined {
  const headerVal = headers?.get?.('retry-after')?.trim();
  if (headerVal) {
    const asSeconds = Number(headerVal);
    if (Number.isFinite(asSeconds) && asSeconds > 0) {
      return Math.min(maxMs, Math.ceil(asSeconds * 1000) + bufferMs);
    }
    const asDateMs = Date.parse(headerVal);
    if (Number.isFinite(asDateMs)) {
      const diff = Math.max(1000, asDateMs - Date.now());
      return Math.min(maxMs, diff + bufferMs);
    }
  }

  const msg = String(errorMessage || '');
  if (!msg) return undefined;
  const secMatch =
    msg.match(/reset\s+after\s+(\d+(?:\.\d+)?)\s*s/i) ||
    msg.match(/try\s+again\s+in\s+(\d+(?:\.\d+)?)\s*s/i) ||
    msg.match(/retry[\s_-]*after[:\s]+(\d+(?:\.\d+)?)\s*s?/i) ||
    msg.match(/wait\s+(\d+(?:\.\d+)?)\s*s/i);
  if (secMatch) {
    const sec = Number(secMatch[1]);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(maxMs, Math.ceil(sec * 1000) + bufferMs);
    }
  }
  return undefined;
}

export interface LlmRetryEvent {
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  reason: string;
}

export interface LlmCompletionOptions {
  signal?: AbortSignal;
  onRetry?: (event: LlmRetryEvent) => void | Promise<void>;
}

export class LlmCancelledError extends Error {
  constructor(message = 'Proses AI dibatalkan oleh pengguna.') {
    super(message);
    this.name = 'LlmCancelledError';
  }
}

export function isLlmCancelledError(err: unknown): boolean {
  return err instanceof LlmCancelledError || (err instanceof Error && err.name === 'LlmCancelledError');
}

class LlmRequestError extends Error {
  readonly status?: number;
  readonly retryable: boolean;
  readonly isTimeout: boolean;
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    opts?: {
      status?: number;
      retryable?: boolean;
      isTimeout?: boolean;
      retryAfterMs?: number;
    }
  ) {
    super(message);
    this.name = 'LlmRequestError';
    this.status = opts?.status;
    this.retryable = Boolean(opts?.retryable);
    this.isTimeout = Boolean(opts?.isTimeout);
    this.retryAfterMs = opts?.retryAfterMs;
  }
}

function isRetryableHttpStatus(status: number, errorMessage?: string): boolean {
  if (status === 429 || status === 502 || status === 503 || status === 504 || status === 529) {
    return true;
  }
  const msg = (errorMessage || '').toLowerCase();
  return (
    status >= 500 ||
    /\b429\b|rate[\s_-]*limit|model_concurrency|too many requests|concurrency|overloaded/.test(
      msg
    )
  );
}

function isRetryableLlmFailure(err: unknown): boolean {
  if (isLlmCancelledError(err)) {
    return false;
  }
  if (err instanceof LlmRequestError) {
    return err.retryable || err.isTimeout;
  }
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError' || err.name === 'TimeoutError') return true;
  const msg = err.message.toLowerCase();
  if (
    /wajib diisi|belum diisi|tidak valid|metadata internal|protokol http/.test(msg)
  ) {
    return false;
  }
  return /timeout ai|batas waktu koneksi ai|fetch failed|econnreset|etimedout|eai_again|enotfound|socket hang up|network|rate[\s_-]*limit|model_concurrency|\b429\b|too many requests/.test(
    msg
  );
}

function extractProviderErrorDetail(rawText: string, status: number): string {
  const trimmed = rawText.trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { message?: string; code?: string | number } | string;
        message?: string;
        detail?: string;
      };
      const rawErr = parsed?.error;
      const candidate =
        (typeof rawErr === 'object' && rawErr?.message) ||
        (typeof rawErr === 'string' ? rawErr : '') ||
        parsed?.message ||
        parsed?.detail ||
        '';
      if (candidate.trim()) {
        return candidate.replace(/\s+/g, ' ').trim().slice(0, 180);
      }
    } catch {
      // Non-JSON gateway / HTML response
    }
    const titleMatch = trimmed.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const plain = (
      titleMatch ? titleMatch[1] : trimmed.replace(/<[^>]+>/g, ' ')
    )
      .replace(/\s+/g, ' ')
      .trim();
    if (plain) {
      return plain.slice(0, 180);
    }
  }
  if (status === 429) return 'Rate limit / kapasitas antrean provider penuh';
  if (status === 502) return 'Bad Gateway (upstream provider AI tidak merespons)';
  if (status === 503) return 'Service Unavailable (layanan AI sibuk/maintenance)';
  if (status === 504) return 'Gateway Timeout dari server provider AI';
  return `AI Endpoint HTTP ${status}`;
}

async function readJsonResponsePayload<T>(
  res: Response
): Promise<{ body: T; rawText: string }> {
  const rawText = await res.text().catch(() => '');
  if (!rawText) return { body: {} as T, rawText: '' };
  try {
    return { body: JSON.parse(rawText) as T, rawText };
  } catch {
    return { body: {} as T, rawText };
  }
}

@Injectable()
export class LlmClientService {
  private readonly logger = new Logger(LlmClientService.name);

  resolveModelName(provider: string, customModelName?: string): string {
    if (customModelName && customModelName.trim().length > 0) {
      return customModelName.trim();
    }
    switch (provider) {
      case 'gemini':
        return 'gemini-2.5-flash';
      case 'openai':
        return 'gpt-4o-mini';
      case 'ollama':
        return 'qwen2.5:7b';
      case 'claude':
      case 'anthropic':
        return 'claude-sonnet-4-20250514';
      case 'openrouter':
        return 'anthropic/claude-3.5-sonnet';
      case 'custom':
      case 'custom-openai':
        return 'gpt-4o-mini';
      default:
        return 'gemini-2.5-flash';
    }
  }

  canCallProvider(
    config: Pick<LlmRuntimeConfig, 'llmProvider' | 'apiKey' | 'llmBaseUrl' | 'ollamaBaseUrl'>
  ): boolean {
    const provider = (config.llmProvider || '').toLowerCase();
    if (provider === 'ollama') {
      return Boolean((config.llmBaseUrl || config.ollamaBaseUrl || '').trim());
    }
    if (provider === 'custom-openai' || provider === 'custom') {
      return Boolean(config.llmBaseUrl && config.llmBaseUrl.trim().length > 0);
    }
    return Boolean(config.apiKey && config.apiKey.trim().length > 0);
  }

  private extractOpenAiMessageText(body: {
    choices?: {
      message?: {
        content?:
          | string
          | Array<{ type?: string; text?: string; content?: string }>;
        reasoning_content?: string;
        reasoning?: string;
      };
    }[];
  }): string {
    const msg = body.choices?.[0]?.message;
    if (!msg) return '';
    if (typeof msg.content === 'string') {
      return msg.content.trim().length > 0
        ? msg.content
        : msg.reasoning_content || msg.reasoning || '';
    }
    if (Array.isArray(msg.content)) {
      const joined = msg.content
        .map((part) =>
          typeof part?.text === 'string'
            ? part.text
            : typeof part?.content === 'string'
            ? part.content
            : ''
        )
        .join('');
      if (joined.trim().length > 0) return joined;
    }
    return msg.reasoning_content || msg.reasoning || '';
  }

  private extractBalancedJsonSlices(source: string): string[] {
    const slices: string[] = [];
    for (let i = 0; i < source.length; i += 1) {
      const startChar = source[i];
      if (startChar !== '{' && startChar !== '[') continue;
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let j = i; j < source.length; j += 1) {
        const ch = source[j];
        if (inString) {
          if (escaped) {
            escaped = false;
          } else if (ch === '\\') {
            escaped = true;
          } else if (ch === '"') {
            inString = false;
          }
          continue;
        }
        if (ch === '"') {
          inString = true;
          continue;
        }
        if (ch === '{' || ch === '[') {
          depth += 1;
        } else if (ch === '}' || ch === ']') {
          depth -= 1;
          if (depth === 0) {
            slices.push(source.slice(i, j + 1));
            i = j;
            break;
          }
        }
      }
    }
    return slices;
  }

  parseJsonSafely<T>(rawText: string): T | null {
    const tryParse = (candidate: string): T | null => {
      const trimmed = candidate.trim();
      if (!trimmed) return null;
      try {
        return JSON.parse(trimmed) as T;
      } catch {
        return null;
      }
    };

    const strippedThink = rawText
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/^[\s\S]*<\/think>/i, '')
      .trim();

    const sources =
      strippedThink && strippedThink !== rawText.trim()
        ? [strippedThink, rawText.trim()]
        : [rawText.trim()];

    for (const src of sources) {
      const cleaned = src
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      const direct = tryParse(cleaned);
      if (direct !== null) return direct;

      // 1. Check fenced ```json ... ``` blocks (preferring the last valid block)
      const fencedMatches: string[] = [];
      const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
      let match: RegExpExecArray | null;
      while ((match = fenceRe.exec(src)) !== null) {
        if (match[1]) fencedMatches.push(match[1]);
      }
      for (let idx = fencedMatches.length - 1; idx >= 0; idx -= 1) {
        const parsedFence = tryParse(fencedMatches[idx]);
        if (parsedFence !== null) return parsedFence;
      }

      // 2. Scan balanced JSON objects/arrays outside prose & quotes
      const slices = this.extractBalancedJsonSlices(src);
      for (let idx = slices.length - 1; idx >= 0; idx -= 1) {
        const parsedSlice = tryParse(slices[idx]);
        if (parsedSlice !== null) return parsedSlice;
      }
    }

    return null;
  }

  async complete(
    systemPrompt: string,
    userPrompt: string,
    config: LlmRuntimeConfig,
    timeoutMs = DEFAULT_LLM_TIMEOUT_MS,
    retryDelaysMs: readonly number[] = DEFAULT_LLM_RETRY_DELAYS_MS,
    options?: LlmCompletionOptions
  ): Promise<LlmCompletionResult> {
    const provider = (config.llmProvider || 'claude').toLowerCase();
    const maxRetries = Math.max(0, Math.min(4, retryDelaysMs.length));
    const signal = options?.signal;
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (signal?.aborted) {
        throw new LlmCancelledError();
      }
      try {
        return await this.completeOnce(
          systemPrompt,
          userPrompt,
          config,
          timeoutMs,
          signal
        );
      } catch (err) {
        if (isLlmCancelledError(err) || signal?.aborted) {
          throw err instanceof LlmCancelledError ? err : new LlmCancelledError();
        }
        lastError = err;
        const canRetry = attempt < maxRetries && isRetryableLlmFailure(err);
        if (!canRetry) {
          throw err;
        }
        const parsedRetryAfter =
          err instanceof LlmRequestError ? err.retryAfterMs : undefined;
        const delayMs = parsedRetryAfter ?? retryDelaysMs[attempt] ?? 4000;
        const reason = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `LLM transient error (${provider}, percobaan ${attempt + 1}/${maxRetries + 1}): ${reason}. Retry dalam ${delayMs}ms...`
        );
        await options?.onRetry?.({
          attempt: attempt + 1,
          maxAttempts: maxRetries + 1,
          delayMs,
          reason,
        });
        await new Promise<void>((resolve, reject) => {
          if (signal?.aborted) {
            reject(new LlmCancelledError());
            return;
          }
          const onAbort = () => {
            clearTimeout(backoffTimer);
            signal?.removeEventListener('abort', onAbort);
            reject(new LlmCancelledError());
          };
          const backoffTimer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
          }, delayMs);
          signal?.addEventListener('abort', onAbort, { once: true });
        });
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error('Gagal menghubungi penyedia AI.');
  }

  private async completeOnce(
    systemPrompt: string,
    userPrompt: string,
    config: LlmRuntimeConfig,
    timeoutMs = DEFAULT_LLM_TIMEOUT_MS,
    externalSignal?: AbortSignal
  ): Promise<LlmCompletionResult> {
    if (externalSignal?.aborted) {
      throw new LlmCancelledError();
    }
    const provider = (config.llmProvider || 'claude').toLowerCase();
    const model = this.resolveModelName(provider, config.llmModelName);
    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      if (provider === 'gemini') {
        const apiKey = config.apiKey?.trim();
        if (!apiKey) {
          throw new Error('API Key Google Gemini belum diisi.');
        }

        const base = assertSafeEndpointUrl(
          config.llmBaseUrl?.trim() ||
            'https://generativelanguage.googleapis.com/v1beta'
        );
        const cleanModel = model.replace(/^models\//, '');
        const endpoint = `${base}/models/${encodeURIComponent(cleanModel)}:generateContent`;

        const res = await fetch(endpoint, {
          redirect: 'error',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: systemPrompt }],
            },
            contents: [
              {
                role: 'user',
                parts: [{ text: userPrompt }],
              },
            ],
            generationConfig: {
              temperature: config.temperature ?? 0.2,
              maxOutputTokens: config.maxOutputTokens ?? 1500,
              ...(config.strictStructuredJson
                ? { responseMimeType: 'application/json' }
                : {}),
            },
          }),
        });

        const { body, rawText } = await readJsonResponsePayload<{
          error?: { message?: string };
          candidates?: { content?: { parts?: { text?: string }[] } }[];
          usageMetadata?: { totalTokenCount?: number };
        }>(res);

        if (!res.ok) {
          const detail = extractProviderErrorDetail(rawText, res.status);
          const msg = `[${provider}/${cleanModel}] HTTP ${res.status}: ${detail}`;
          throw new LlmRequestError(msg, {
            status: res.status,
            retryable: isRetryableHttpStatus(res.status, detail),
            retryAfterMs: parseRetryAfterMs(res.headers, detail),
          });
        }

        const text =
          body.candidates?.[0]?.content?.parts
            ?.map((p) => p.text || '')
            .join('') || '';
        const tokensUsed =
          body.usageMetadata?.totalTokenCount ??
          Math.max(
            60,
            Math.ceil(
              (systemPrompt.length + userPrompt.length + text.length) / 4
            )
          );

        return { text, tokensUsed, provider, model: cleanModel };
      }

      if (provider === 'claude' || provider === 'anthropic') {
        const apiKey = config.apiKey?.trim();
        if (!apiKey) {
          throw new Error('API Key Anthropic Claude belum diisi.');
        }

        const base = assertSafeEndpointUrl(
          config.llmBaseUrl?.trim() || 'https://api.anthropic.com/v1'
        );
        const endpoint = base.endsWith('/messages') ? base : `${base}/messages`;

        const res = await fetch(endpoint, {
          redirect: 'error',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            max_tokens: config.maxOutputTokens ?? 1500,
            temperature: 0.2,
            system: systemPrompt,
            messages: [{ role: 'user', content: userPrompt }],
          }),
        });

        const { body, rawText } = await readJsonResponsePayload<{
          error?: { message?: string };
          content?: { type?: string; text?: string }[];
          usage?: { input_tokens?: number; output_tokens?: number };
        }>(res);

        if (!res.ok) {
          const detail = extractProviderErrorDetail(rawText, res.status);
          const msg = `[${provider}/${model}] HTTP ${res.status}: ${detail}`;
          throw new LlmRequestError(msg, {
            status: res.status,
            retryable: isRetryableHttpStatus(res.status, detail),
            retryAfterMs: parseRetryAfterMs(res.headers, detail),
          });
        }

        const text =
          body.content?.map((c) => c.text || '').join('') || '';
        const usageTokens =
          (body.usage?.input_tokens ?? 0) + (body.usage?.output_tokens ?? 0);
        const tokensUsed =
          usageTokens > 0
            ? usageTokens
            : Math.max(
                60,
                Math.ceil(
                  (systemPrompt.length + userPrompt.length + text.length) / 4
                )
              );

        return { text, tokensUsed, provider, model };
      }

      const apiKey = config.apiKey?.trim() || '';
      if (provider === 'openrouter' && !apiKey) {
        throw new Error('API Key OpenRouter belum diisi.');
      }
      if (provider === 'openai' && !apiKey) {
        throw new Error('API Key OpenAI belum diisi.');
      }

      const rawBase =
        provider === 'ollama'
          ? normalizeOllamaOpenAiBase(config.llmBaseUrl || config.ollamaBaseUrl)
          : provider === 'openai'
          ? config.llmBaseUrl?.trim() || 'https://api.openai.com/v1'
          : provider === 'openrouter'
          ? config.llmBaseUrl?.trim() || 'https://openrouter.ai/api/v1'
          : config.llmBaseUrl?.trim() || '';

      if (!rawBase) {
        throw new Error(
          'Endpoint Base URL wajib diisi untuk Custom Endpoint (contoh: https://api.groq.com/openai/v1 atau http://localhost:11434/v1).'
        );
      }

      const cleanBase = assertSafeEndpointUrl(rawBase);
      const endpoint = cleanBase.endsWith('/chat/completions')
        ? cleanBase
        : `${cleanBase}/chat/completions`;

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }
      if (provider === 'openrouter') {
        headers['HTTP-Referer'] =
          process.env.CORS_ORIGIN || 'http://localhost:3000';
        headers['X-Title'] = 'Signal UXR';
      }

      const shouldForceJsonObject =
        config.strictStructuredJson &&
        (provider === 'custom-openai' ||
          provider === 'custom' ||
          provider === 'openai' ||
          provider === 'ollama' ||
          provider === 'openrouter');

      const buildOpenAiBody = (includeTemp: boolean, includeResponseFormat: boolean) =>
        JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          ...(includeTemp ? { temperature: config.temperature ?? 0.2 } : {}),
          max_tokens: config.maxOutputTokens ?? 1500,
          ...(includeResponseFormat
            ? { response_format: { type: 'json_object' } }
            : {}),
        });

      let useTemp = true;
      let useJsonFormat = shouldForceJsonObject;

      let res = await fetch(endpoint, {
        redirect: 'error',
        method: 'POST',
        headers,
        signal: controller.signal,
        body: buildOpenAiBody(useTemp, useJsonFormat),
      });

      type OpenAiChatBody = {
        error?: { message?: string };
        choices?: {
          message?: {
            content?:
              | string
              | Array<{ type?: string; text?: string; content?: string }>;
            reasoning_content?: string;
            reasoning?: string;
          };
        }[];
        usage?: { total_tokens?: number };
      };

      let { body, rawText } = await readJsonResponsePayload<OpenAiChatBody>(res);

      if (
        !res.ok &&
        (res.status === 400 || res.status === 422) &&
        /response_format|json_object/i.test(body.error?.message || rawText)
      ) {
        useJsonFormat = false;
        res = await fetch(endpoint, {
          redirect: 'error',
          method: 'POST',
          headers,
          signal: controller.signal,
          body: buildOpenAiBody(useTemp, useJsonFormat),
        });
        ({ body, rawText } = await readJsonResponsePayload<OpenAiChatBody>(res));
      }

      if (
        !res.ok &&
        (res.status === 400 || res.status === 422) &&
        /temperature/i.test(body.error?.message || rawText)
      ) {
        this.logger.warn(
          `Endpoint (${provider}) menolak parameter temperature; mengulang tanpa temperature.`
        );
        useTemp = false;
        res = await fetch(endpoint, {
          redirect: 'error',
          method: 'POST',
          headers,
          signal: controller.signal,
          body: buildOpenAiBody(useTemp, useJsonFormat),
        });
        ({ body, rawText } = await readJsonResponsePayload<OpenAiChatBody>(res));
      }

      if (!res.ok) {
        const detail = extractProviderErrorDetail(rawText, res.status);
        const msg = `[${provider}/${model}] HTTP ${res.status}: ${detail}`;
        throw new LlmRequestError(msg, {
          status: res.status,
          retryable: isRetryableHttpStatus(res.status, detail),
          retryAfterMs: parseRetryAfterMs(res.headers, detail),
        });
      }

      let text = this.extractOpenAiMessageText(body);
      if (!text.trim() && useJsonFormat) {
        this.logger.warn(
          `Endpoint (${provider}/${model}) mengembalikan konten kosong dengan response_format=json_object; menunggu 1,5 dtk sebelum mencoba ulang tanpa response_format.`
        );
        await new Promise<void>((resolve, reject) => {
          if (externalSignal?.aborted) {
            reject(new LlmCancelledError());
            return;
          }
          const onAbortWait = () => {
            clearTimeout(waitTimer);
            externalSignal?.removeEventListener('abort', onAbortWait);
            reject(new LlmCancelledError());
          };
          const waitTimer = setTimeout(() => {
            externalSignal?.removeEventListener('abort', onAbortWait);
            resolve();
          }, 1500);
          externalSignal?.addEventListener('abort', onAbortWait, { once: true });
        });
        useJsonFormat = false;
        const retryController = new AbortController();
        const onRetryExternalAbort = () => retryController.abort();
        externalSignal?.addEventListener('abort', onRetryExternalAbort, { once: true });
        const retryTimer = setTimeout(() => retryController.abort(), timeoutMs);
        try {
          res = await fetch(endpoint, {
            redirect: 'error',
            method: 'POST',
            headers,
            signal: retryController.signal,
            body: buildOpenAiBody(useTemp, false),
          });
          if (res.ok) {
            body = (await res.json().catch(() => ({}))) as typeof body;
            text = this.extractOpenAiMessageText(body);
          }
        } finally {
          clearTimeout(retryTimer);
          externalSignal?.removeEventListener('abort', onRetryExternalAbort);
        }
      }
      const tokensUsed =
        body.usage?.total_tokens ??
        Math.max(
          60,
          Math.ceil(
            (systemPrompt.length + userPrompt.length + text.length) / 4
          )
        );

      return { text, tokensUsed, provider, model };
    } catch (err) {
      if (externalSignal?.aborted) {
        throw new LlmCancelledError();
      }
      if (
        controller.signal.aborted ||
        (err instanceof Error &&
          (err.name === 'AbortError' || err.name === 'TimeoutError'))
      ) {
        throw new LlmRequestError(
          `Timeout AI (${Math.round(timeoutMs / 1000)} detik) [${provider}/${model}]: Penyedia AI tidak menyelesaikan respons tepat waktu. Pastikan layanan AI aktif atau tunggu beberapa saat.`,
          { retryable: true, isTimeout: true }
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  async completeJson<T>(
    systemPrompt: string,
    userPrompt: string,
    config: LlmRuntimeConfig,
    timeoutMs = DEFAULT_LLM_TIMEOUT_MS,
    retryDelaysMs: readonly number[] = DEFAULT_LLM_RETRY_DELAYS_MS,
    options?: LlmCompletionOptions
  ): Promise<{
    data: T | null;
    rawText: string;
    tokensUsed: number;
    provider: string;
    model: string;
  }> {
    const res = await this.complete(
      systemPrompt,
      userPrompt,
      config,
      timeoutMs,
      retryDelaysMs,
      options
    );
    const data = this.parseJsonSafely<T>(res.text);
    return {
      data,
      rawText: res.text,
      tokensUsed: res.tokensUsed,
      provider: res.provider,
      model: res.model,
    };
  }

  async testConnection(
    config: LlmRuntimeConfig
  ): Promise<TestLlmResponseDto> {
    const provider = (config.llmProvider || 'claude').toLowerCase();
    const model = this.resolveModelName(provider, config.llmModelName);
    const started = Date.now();

    if (!this.canCallProvider(config)) {
      return {
        ok: false,
        provider,
        model,
        latencyMs: 0,
        message:
          provider === 'custom-openai' ||
          provider === 'custom' ||
          provider === 'ollama'
            ? 'Base URL Endpoint wajib diisi untuk penyedia ini.'
            : 'API Key belum diisi untuk penyedia AI yang dipilih.',
      };
    }

    try {
      await this.complete(
        'Return strictly valid JSON: {"ok":true}',
        'Respond with {"ok":true}',
        {
          ...config,
          maxOutputTokens: 48,
          temperature: 0.2,
          strictStructuredJson: true,
        },
        30000,
        []
      );

      const latencyMs = Date.now() - started;
      return {
        ok: true,
        provider,
        model,
        latencyMs,
        message: `Koneksi ke model ${model} berhasil.`,
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const errMsg =
        err instanceof Error ? err.message : 'Gagal menghubungi endpoint LLM.';
      this.logger.warn(`LLM testConnection failed (${provider}): ${errMsg}`);
      return {
        ok: false,
        provider,
        model,
        latencyMs,
        message: errMsg,
      };
    }
  }

  async listModels(
    config: Pick<LlmRuntimeConfig, 'llmProvider' | 'apiKey' | 'llmBaseUrl'> & {
      ollamaBaseUrl?: string;
    }
  ): Promise<ListLlmModelsResponseDto> {
    const provider = (config.llmProvider || 'claude').toLowerCase();
    const apiKey = config.apiKey?.trim() || '';

    if (
      (provider === 'claude' ||
        provider === 'anthropic' ||
        provider === 'gemini' ||
        provider === 'openai') &&
      !apiKey
    ) {
      return {
        ok: false,
        provider,
        models: [],
        message: 'Isi API Key terlebih dahulu untuk mengambil daftar model.',
      };
    }

    if (
      (provider === 'custom-openai' || provider === 'custom') &&
      !config.llmBaseUrl?.trim()
    ) {
      return {
        ok: false,
        provider,
        models: [],
        message: 'Isi Base URL Endpoint terlebih dahulu untuk mengambil daftar model.',
      };
    }

    if (provider === 'gemini') {
      const rawGeminiBase =
        config.llmBaseUrl?.trim() ||
        'https://generativelanguage.googleapis.com/v1beta';
      let cleanBase: string;
      try {
        cleanBase = assertSafeEndpointUrl(rawGeminiBase);
      } catch (err) {
        return {
          ok: false,
          provider,
          models: [],
          message: err instanceof Error ? err.message : 'Format URL tidak valid.',
        };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch(`${cleanBase}/models`, {
          redirect: 'error',
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'x-goog-api-key': apiKey,
          },
          signal: controller.signal,
        });
        const body = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
          models?: Array<{
            name?: string;
            displayName?: string;
            supportedGenerationMethods?: string[];
          }>;
        };
        if (!res.ok) {
          return {
            ok: false,
            provider,
            models: [],
            message:
              body.error?.message || `Gemini /models mengembalikan HTTP ${res.status}.`,
          };
        }
        const models: LlmModelOptionDto[] = (body.models || [])
          .filter((m) =>
            !m.supportedGenerationMethods ||
            m.supportedGenerationMethods.includes('generateContent')
          )
          .map((m) => {
            const id = (m.name || '').replace(/^models\//, '').trim();
            return {
              id,
              label: m.displayName?.trim() || undefined,
              ownedBy: 'Google Gemini',
            };
          })
          .filter((m) => Boolean(m.id));
        return {
          ok: true,
          provider,
          models: models.slice(0, 80),
        };
      } catch (err) {
        return {
          ok: false,
          provider,
          models: [],
          message:
            err instanceof Error
              ? err.message
              : 'Gagal mengambil daftar model Gemini.',
        };
      } finally {
        clearTimeout(timer);
      }
    }

    const rawBase =
      provider === 'claude' || provider === 'anthropic'
        ? config.llmBaseUrl?.trim() || 'https://api.anthropic.com/v1'
        : provider === 'openai'
        ? config.llmBaseUrl?.trim() || 'https://api.openai.com/v1'
        : provider === 'openrouter'
        ? config.llmBaseUrl?.trim() || 'https://openrouter.ai/api/v1'
        : provider === 'ollama'
        ? normalizeOllamaOpenAiBase(config.llmBaseUrl || config.ollamaBaseUrl)
        : config.llmBaseUrl?.trim() || '';

    let cleanBase: string;
    try {
      cleanBase = assertSafeEndpointUrl(rawBase)
        .replace(/\/chat\/completions$/i, '')
        .replace(/\/messages$/i, '')
        .replace(/\/models$/i, '');
    } catch (err) {
      return {
        ok: false,
        provider,
        models: [],
        message: err instanceof Error ? err.message : 'Format Endpoint Base URL tidak valid.',
      };
    }

    const endpoint = `${cleanBase}/models`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (provider === 'claude' || provider === 'anthropic') {
      headers['x-api-key'] = apiKey;
      headers['anthropic-version'] = '2023-06-01';
    } else if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(endpoint, {
        redirect: 'error',
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
        data?: Array<{ id?: string; name?: string; display_name?: string; owned_by?: string }>;
        models?: Array<{ id?: string; name?: string }>;
      };

      if (!res.ok) {
        return {
          ok: false,
          provider,
          models: [],
          message:
            body.error?.message ||
            `Endpoint /models mengembalikan HTTP ${res.status}.`,
        };
      }

      const rawList: Array<{
        id?: string;
        name?: string;
        display_name?: string;
        owned_by?: string;
      }> = Array.isArray(body.data)
        ? body.data
        : Array.isArray(body.models)
        ? body.models
        : [];
      const seen = new Set<string>();
      const models: LlmModelOptionDto[] = [];
      for (const item of rawList) {
        const id = (item.id || item.name || '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const label =
          item.display_name?.trim() || item.name?.trim() || undefined;
        models.push({
          id,
          label: label && label !== id ? label : undefined,
          ownedBy: item.owned_by?.trim() || undefined,
        });
      }

      if (models.length === 0) {
        return {
          ok: false,
          provider,
          models: [],
          message: 'Daftar model tidak ditemukan pada endpoint ini. Anda tetap bisa mengetik Model ID secara manual.',
        };
      }

      return {
        ok: true,
        provider,
        models: models.slice(0, 120),
      };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Permintaan daftar model melewati batas waktu (12 detik).'
          : err instanceof Error
          ? err.message
          : 'Gagal mengambil daftar model.';
      return {
        ok: false,
        provider,
        models: [],
        message: msg,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
