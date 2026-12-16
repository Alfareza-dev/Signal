import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import {
  AiProviderMode,
  CloudAiVendor,
  SocialPlatformKey,
  SourcePlatform,
} from '@signal/shared';

export class AiConfigInputDto {
  @IsOptional() @IsIn(['local_heuristic', 'local_ollama', 'cloud_token']) mode?: AiProviderMode | 'local_ollama';
  @IsOptional() @IsIn(['gemini', 'openai', 'anthropic', 'openrouter', 'custom']) cloudVendor?: CloudAiVendor;
  @IsOptional() @IsString() apiKey?: string;
  @IsOptional() @IsString() localApiKey?: string;
  @IsOptional() @IsBoolean() hasApiKey?: boolean;
  @IsOptional() @IsString() baseUrl?: string;
  @IsOptional() @IsString() model?: string;
  @IsOptional() @IsInt() @Min(0) @Max(500) maxQuotesPerRun?: number;
  @IsOptional() @IsBoolean() includeRawFindings?: boolean;
}

export class UpdateSettingsDto {
  @IsOptional() @IsBoolean() strictZeroAI?: boolean;
  @IsOptional() @IsIn(['minilm-l12-v2', 'tfidf-fast']) localClusteringModel?: string;
  @IsOptional() @IsNumber() @Min(0.4) @Max(0.75) clusteringSimilarityThreshold?: number;
  @IsOptional() @IsInt() @Min(1) @Max(2) clusteringConcurrency?: number;
  @IsOptional() @IsIn(['local_heuristic', 'local_ollama', 'cloud_token']) aiProviderMode?: AiProviderMode | 'local_ollama';
  @IsOptional() @IsIn(['gemini', 'openai', 'anthropic', 'openrouter', 'custom']) cloudAiVendor?: CloudAiVendor;
  @IsOptional() @IsInt() @Min(0) @Max(500) aiMaxQuotesPerRun?: number;
  @IsOptional() @IsBoolean() aiIncludeRawFindings?: boolean;
  @IsOptional() @IsObject() aiConfig?: AiConfigInputDto;
  @IsOptional() @IsIn(['claude', 'openrouter', 'custom-openai', 'gemini', 'openai', 'ollama']) llmProvider?: string;
  @IsOptional() @IsString() apiKey?: string;
  @IsOptional() @IsString() localApiKey?: string;
  @IsOptional() @IsString() llmBaseUrl?: string;
  @IsOptional() @IsString() llmModelName?: string;
  @IsOptional() @IsString() ollamaBaseUrl?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1) temperature?: number;
  @IsOptional() @IsIn(['id', 'en']) synthesisLanguage?: string;
  @IsOptional() @IsBoolean() strictStructuredJson?: boolean;
  @IsOptional() @IsInt() @Min(0) monthlyTokenCap?: number;
  @IsOptional() @IsInt() @Min(10) @Max(100) quotaWarningPct?: number;
  @IsOptional() @IsBoolean() blockOnQuotaFull?: boolean;
  @IsOptional() @IsInt() @Min(5) @Max(100) maxQuotesPerCall?: number;
  @IsOptional() @IsInt() @Min(256) @Max(8192) maxOutputTokens?: number;
  @IsOptional() @IsBoolean() enableCache?: boolean;
  @IsOptional() @IsIn(['permanent', '30d', '7d']) cacheTtl?: string;
  @IsOptional() @IsInt() @Min(0) cacheHits?: number;
  @IsOptional() @IsObject() enabledSources?: Record<string, boolean>;
  @IsOptional() @IsObject() sessionCookies?: Record<string, string>;
  @IsOptional() @IsInt() @Min(1) @Max(500) maxItemsPerScrape?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10000) requestDelayMs?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10) maxRetries?: number;
  @IsOptional() @IsString() proxyEndpoint?: string;
  @IsOptional() @IsBoolean() rotateUserAgent?: boolean;
  @IsOptional() @IsString() schedulerTimezone?: string;
  @IsOptional() @IsString() schedulerDefaultTime?: string;
  @IsOptional() @IsBoolean() separateJournalFromEmpathy?: boolean;
  @IsOptional() @IsBoolean() autoHighlightKeywords?: boolean;
  @IsOptional() @IsInt() @Min(10) @Max(100) humanTalkAccuracyTarget?: number;
  @IsOptional() @IsIn(['A4', 'Letter']) pdfPaperSize?: string;
  @IsOptional() @IsObject() pdfSections?: Record<string, boolean>;
}

export class UpdateThresholdDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  autoArchiveBelowThreshold?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  scoreThreshold?: number;

  @IsOptional()
  @IsArray()
  parameters?: Record<string, unknown>[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  noiseKeywords?: string[];
}

export class CreateAccountDto {
  @IsString()
  handle!: string;

  @IsString()
  platform!: SourcePlatform;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsString()
  avatarUrl?: string;

  @IsOptional()
  @IsBoolean()
  verified?: boolean;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class UpdateAccountDto {
  @IsOptional()
  @IsString()
  handle?: string;

  @IsOptional()
  @IsString()
  platform?: SourcePlatform;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsString()
  avatarUrl?: string;

  @IsOptional()
  @IsBoolean()
  verified?: boolean;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  lastChecked?: string;
}

export class TestLlmDto {
  @IsOptional()
  @IsIn(['local_heuristic', 'local_ollama', 'cloud_token'])
  mode?: AiProviderMode | 'local_ollama';

  @IsOptional()
  @IsIn(['gemini', 'openai', 'anthropic', 'openrouter', 'custom'])
  cloudVendor?: CloudAiVendor;

  @IsOptional()
  @IsString()
  baseUrl?: string;

  @IsOptional()
  @IsString()
  model?: string;

  @IsOptional()
  @IsString()
  llmProvider?: string;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsOptional()
  @IsString()
  localApiKey?: string;

  @IsOptional()
  @IsString()
  llmBaseUrl?: string;

  @IsOptional()
  @IsString()
  llmModelName?: string;

  @IsOptional()
  @IsString()
  ollamaBaseUrl?: string;

  @IsOptional()
  @IsNumber()
  temperature?: number;

  @IsOptional()
  @IsBoolean()
  strictStructuredJson?: boolean;
}

export class ListLlmModelsDto {
  @IsOptional()
  @IsIn(['local_heuristic', 'local_ollama', 'cloud_token'])
  mode?: AiProviderMode | 'local_ollama';

  @IsOptional()
  @IsIn(['gemini', 'openai', 'anthropic', 'openrouter', 'custom'])
  cloudVendor?: CloudAiVendor;

  @IsOptional()
  @IsString()
  baseUrl?: string;

  @IsOptional()
  @IsString()
  llmProvider?: string;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsOptional()
  @IsString()
  localApiKey?: string;

  @IsOptional()
  @IsString()
  llmBaseUrl?: string;
}

export class CreateSocialAccountSlotDto {
  @IsIn(['twitter', 'instagram', 'tiktok', 'threads', 'facebook'])
  platform!: SocialPlatformKey;

  @IsString()
  label!: string;
}

export class UpdateSocialAccountSlotDto {
  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class SocialConnectDto {
  @IsIn(['twitter', 'instagram', 'tiktok', 'threads', 'facebook'])
  platform!: SocialPlatformKey;

  @IsIn(['credentials', 'manual_cookie'])
  mode!: 'credentials' | 'manual_cookie';

  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsString()
  username?: string;

  @IsOptional()
  @IsString()
  password?: string;

  @IsOptional()
  @IsString()
  verificationCode?: string;

  @IsOptional()
  @IsString()
  manualCookie?: string;
}

export class RemoteLoginStartDto {
  @IsIn(['twitter', 'instagram', 'tiktok', 'threads', 'facebook'])
  platform!: SocialPlatformKey;

  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsString()
  label?: string;
}
