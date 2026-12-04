import { Injectable, Logger } from '@nestjs/common';
import { TestLlmResponseDto } from '@signal/shared';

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

@Injectable()
export class LlmClientService {
  private readonly logger = new Logger(LlmClientService.name);

  resolveModelName(provider: string, customModelName?: string): string {
    if (customModelName && customModelName.trim().length > 0) {
      return customModelName.trim();
    }
    switch (provider) {
      case 'gemini-flash':
        return 'gemini-2.5-flash';
      case 'gemini-flash-lite':
        return 'gemini-2.5-flash-lite';
      case 'gpt-4o-mini':
        return 'gpt-4o-mini';
      case 'custom-openai':
        return 'gpt-4o-mini';
      case 'ollama-qwen':
        return process.env.OLLAMA_MODEL || 'qwen2.5:7b';
      default:
        return 'gemini-2.5-flash-lite';
    }
  }

  canCallProvider(
    config: Pick<LlmRuntimeConfig, 'llmProvider' | 'apiKey' | 'llmBaseUrl'>
  ): boolean {
    if (config.llmProvider === 'ollama-qwen') {
      return true;
    }
    if (config.llmProvider === 'custom-openai') {
      return Boolean(
        config.llmBaseUrl &&
          config.llmBaseUrl.trim().length > 0 &&
          config.apiKey &&
          config.apiKey.trim().length > 0
      );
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
    timeoutMs = 25000
  ): Promise<LlmCompletionResult> {
    const provider = config.llmProvider || 'gemini-flash-lite';
    const model = this.resolveModelName(provider, config.llmModelName);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      if (provider === 'gemini-flash-lite' || provider === 'gemini-flash') {
        const apiKey = config.apiKey?.trim();
        if (!apiKey) {
          throw new Error('API Key Gemini belum diisi.');
        }

        const base = (
          config.llmBaseUrl?.trim() ||
          'https://generativelanguage.googleapis.com/v1beta'
        ).replace(/\/+$/, '');

        const url = `${base}/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;

        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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

        const body = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
          candidates?: { content?: { parts?: { text?: string }[] } }[];
          usageMetadata?: { totalTokenCount?: number };
        };

        if (!res.ok) {
          throw new Error(
            body.error?.message || `Gemini HTTP ${res.status}`
          );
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

        return { text, tokensUsed, provider, model };
      }

      if (provider === 'gpt-4o-mini' || provider === 'custom-openai') {
        const apiKey = config.apiKey?.trim();
        if (!apiKey) {
          throw new Error('API Key / Bearer Token belum diisi.');
        }

        const rawBase =
          provider === 'custom-openai'
            ? config.llmBaseUrl?.trim()
            : config.llmBaseUrl?.trim() || 'https://api.openai.com/v1';

        if (!rawBase) {
          throw new Error(
            'Endpoint Base URL wajib diisi untuk Custom AI Endpoint (contoh: https://api.openai.com/v1).'
          );
        }

        const cleanBase = rawBase.replace(/\/+$/, '');
        const endpoint = cleanBase.endsWith('/chat/completions')
          ? cleanBase
          : `${cleanBase}/chat/completions`;

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            temperature: config.temperature ?? 0.2,
            max_tokens: config.maxOutputTokens ?? 1500,
            ...(config.strictStructuredJson
              ? { response_format: { type: 'json_object' } }
              : {}),
          }),
        });

        const body = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
          choices?: { message?: { content?: string } }[];
          usage?: { total_tokens?: number };
        };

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
      }

      // ollama-qwen (mendukung juga optional API key / Bearer token jika di balik reverse proxy)
      const baseUrl = (
        config.ollamaBaseUrl?.trim() || 'http://localhost:11434'
      ).replace(/\/+$/, '');

      const ollamaHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (config.apiKey?.trim()) {
        ollamaHeaders['Authorization'] = `Bearer ${config.apiKey.trim()}`;
      }

      const res = await fetch(`${baseUrl}/api/generate`, {
        method: 'POST',
        headers: ollamaHeaders,
        signal: controller.signal,
        body: JSON.stringify({
          model,
          system: systemPrompt,
          prompt: userPrompt,
          stream: false,
          ...(config.strictStructuredJson ? { format: 'json' } : {}),
          options: {
            temperature: config.temperature ?? 0.2,
            num_predict: config.maxOutputTokens ?? 1500,
          },
        }),
      });

      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        response?: string;
        prompt_eval_count?: number;
        eval_count?: number;
      };

      if (!res.ok) {
        throw new Error(body.error || `Ollama HTTP ${res.status}`);
      }

      const text = body.response || '';
      const tokensUsed =
        (body.prompt_eval_count ?? 0) + (body.eval_count ?? 0) ||
        Math.max(
          40,
          Math.ceil((systemPrompt.length + userPrompt.length + text.length) / 4)
        );

      return { text, tokensUsed, provider, model };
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
    const provider = config.llmProvider || 'gemini-flash-lite';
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
            ? 'Endpoint Base URL dan API Token wajib diisi untuk Custom AI Endpoint.'
            : 'API Key belum diisi untuk provider cloud yang dipilih.',
      };
    }

    try {
      await this.complete(
        'Return strictly valid JSON: {"ok":true}',
        'Respond with {"ok":true}',
        {
          ...config,
          maxOutputTokens: 32,
          strictStructuredJson: true,
        },
        12000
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
}
