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

function assertSafeEndpointUrl(rawUrl: string): string {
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

@Injectable()
export class LlmClientService {
  private readonly logger = new Logger(LlmClientService.name);

  resolveModelName(provider: string, customModelName?: string): string {
    if (customModelName && customModelName.trim().length > 0) {
      return customModelName.trim();
    }
    switch (provider) {
      case 'claude':
        return 'claude-sonnet-4-20250514';
      case 'openrouter':
        return 'anthropic/claude-3.5-sonnet';
      case 'custom-openai':
        return 'gpt-4o-mini';
      default:
        return 'claude-sonnet-4-20250514';
    }
  }

  canCallProvider(
    config: Pick<LlmRuntimeConfig, 'llmProvider' | 'apiKey' | 'llmBaseUrl'>
  ): boolean {
    if (config.llmProvider === 'custom-openai') {
      return Boolean(config.llmBaseUrl && config.llmBaseUrl.trim().length > 0);
    }
    return Boolean(config.apiKey && config.apiKey.trim().length > 0);
  }

  parseJsonSafely<T>(rawText: string): T | null {
    const cleaned = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    try {
      return JSON.parse(cleaned) as T;
    } catch {
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        try {
          return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
        } catch {
          return null;
        }
      }
      return null;
    }
  }

  async complete(
    systemPrompt: string,
    userPrompt: string,
    config: LlmRuntimeConfig,
    timeoutMs = 60000
  ): Promise<LlmCompletionResult> {
    const provider = config.llmProvider || 'claude';
    const model = this.resolveModelName(provider, config.llmModelName);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      if (provider === 'claude') {
        const apiKey = config.apiKey?.trim();
        if (!apiKey) {
          throw new Error('API Key Anthropic Claude belum diisi.');
        }

        const base = assertSafeEndpointUrl(
          config.llmBaseUrl?.trim() || 'https://api.anthropic.com/v1'
        );
        const endpoint = base.endsWith('/messages') ? base : `${base}/messages`;

        const res = await fetch(endpoint, {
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

        const body = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
          content?: { type?: string; text?: string }[];
          usage?: { input_tokens?: number; output_tokens?: number };
        };

        if (!res.ok) {
          throw new Error(
            body.error?.message || `Claude API HTTP ${res.status}`
          );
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

      const rawBase =
        provider === 'openrouter'
          ? config.llmBaseUrl?.trim() || 'https://openrouter.ai/api/v1'
          : config.llmBaseUrl?.trim() || '';

      if (!rawBase) {
        throw new Error(
          'Endpoint Base URL wajib diisi untuk Custom Provider (contoh: https://api.groq.com/openai/v1 atau http://localhost:11434/v1).'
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

      const buildOpenAiBody = (includeTemp: boolean) =>
        JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          ...(includeTemp ? { temperature: config.temperature ?? 0.2 } : {}),
          max_tokens: config.maxOutputTokens ?? 1500,
          ...(provider === 'custom-openai' && config.strictStructuredJson
            ? { response_format: { type: 'json_object' } }
            : {}),
        });

      let res = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: buildOpenAiBody(true),
      });

      let body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
        choices?: { message?: { content?: string } }[];
        usage?: { total_tokens?: number };
      };

      if (
        !res.ok &&
        (res.status === 400 || res.status === 422) &&
        /temperature/i.test(body.error?.message || '')
      ) {
        this.logger.warn(
          `Endpoint (${provider}) menolak parameter temperature; mengulang tanpa temperature.`
        );
        res = await fetch(endpoint, {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: buildOpenAiBody(false),
        });
        body = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
          choices?: { message?: { content?: string } }[];
          usage?: { total_tokens?: number };
        };
      }

      if (!res.ok) {
        throw new Error(
          body.error?.message || `AI Endpoint HTTP ${res.status}`
        );
      }

      const text = body.choices?.[0]?.message?.content || '';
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
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        throw new Error(
          `Batas waktu koneksi AI (${Math.round(timeoutMs / 1000)} detik) tercapai sebelum respons selesai. Pastikan layanan AI aktif lalu coba ulangi.`
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async completeJson<T>(
    systemPrompt: string,
    userPrompt: string,
    config: LlmRuntimeConfig
  ): Promise<{
    data: T | null;
    rawText: string;
    tokensUsed: number;
    provider: string;
    model: string;
  }> {
    const res = await this.complete(systemPrompt, userPrompt, config);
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
    const provider = config.llmProvider || 'claude';
    const model = this.resolveModelName(provider, config.llmModelName);
    const started = Date.now();

    if (!this.canCallProvider(config)) {
      return {
        ok: false,
        provider,
        model,
        latencyMs: 0,
        message:
          provider === 'custom-openai'
            ? 'Base URL Endpoint wajib diisi untuk Custom Provider.'
            : 'API Key belum diisi untuk provider yang dipilih.',
      };
    }

    try {
      await this.complete(
        'Return strictly valid JSON: {"ok":true}',
        'Respond with {"ok":true}',
        {
          ...config,
          maxOutputTokens: 32,
          temperature: 0.2,
          strictStructuredJson: true,
        },
        30000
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
    config: Pick<LlmRuntimeConfig, 'llmProvider' | 'apiKey' | 'llmBaseUrl'>
  ): Promise<ListLlmModelsResponseDto> {
    const provider = config.llmProvider || 'claude';
    const apiKey = config.apiKey?.trim() || '';

    if (provider === 'claude' && !apiKey) {
      return {
        ok: false,
        provider,
        models: [],
        message: 'Isi API Key Claude terlebih dahulu untuk mengambil daftar model.',
      };
    }

    if (provider === 'custom-openai' && !config.llmBaseUrl?.trim()) {
      return {
        ok: false,
        provider,
        models: [],
        message: 'Isi Base URL Endpoint terlebih dahulu untuk mengambil daftar model.',
      };
    }

    const rawBase =
      provider === 'claude'
        ? config.llmBaseUrl?.trim() || 'https://api.anthropic.com/v1'
        : provider === 'openrouter'
        ? config.llmBaseUrl?.trim() || 'https://openrouter.ai/api/v1'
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
    if (provider === 'claude') {
      headers['x-api-key'] = apiKey;
      headers['anthropic-version'] = '2023-06-01';
    } else if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(endpoint, {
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
          message: 'Endpoint merespons sukses, tetapi daftar model kosong.',
        };
      }

      return {
        ok: true,
        provider,
        models,
        message: `${models.length} model tersedia berhasil dimuat.`,
      };
    } catch (err) {
      const msg =
        controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')
          ? 'Batas waktu pengambilan daftar model (12 detik) habis.'
          : err instanceof Error
          ? err.message
          : 'Gagal mengambil daftar model dari endpoint.';
      this.logger.warn(`LLM listModels failed (${provider}): ${msg}`);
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
