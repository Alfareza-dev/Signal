import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { SocialPlatformKey, SourcePlatform } from '@signal/shared';

export class UpdateSettingsDto {
  @IsOptional() @IsBoolean() strictZeroAI?: boolean;
  @IsOptional() @IsString() localClusteringModel?: string;
  @IsOptional() @IsNumber() clusteringSimilarityThreshold?: number;
  @IsOptional() @IsInt() clusteringConcurrency?: number;
  @IsOptional() @IsString() llmProvider?: string;
  @IsOptional() @IsString() apiKey?: string;
  @IsOptional() @IsString() llmBaseUrl?: string;
  @IsOptional() @IsString() llmModelName?: string;
  @IsOptional() @IsString() ollamaBaseUrl?: string;
  @IsOptional() @IsNumber() temperature?: number;
  @IsOptional() @IsString() synthesisLanguage?: string;
  @IsOptional() @IsBoolean() strictStructuredJson?: boolean;
  @IsOptional() @IsInt() @Min(0) monthlyTokenCap?: number;
  @IsOptional() @IsInt() quotaWarningPct?: number;
  @IsOptional() @IsBoolean() blockOnQuotaFull?: boolean;
  @IsOptional() @IsInt() maxQuotesPerCall?: number;
  @IsOptional() @IsInt() maxOutputTokens?: number;
  @IsOptional() @IsBoolean() enableCache?: boolean;
  @IsOptional() @IsString() cacheTtl?: string;
  @IsOptional() @IsInt() cacheHits?: number;
  @IsOptional() @IsObject() enabledSources?: Record<string, boolean>;
  @IsOptional() @IsObject() sessionCookies?: Record<string, string>;
  @IsOptional() @IsInt() maxItemsPerScrape?: number;
  @IsOptional() @IsInt() requestDelayMs?: number;
  @IsOptional() @IsInt() maxRetries?: number;
  @IsOptional() @IsString() proxyEndpoint?: string;
  @IsOptional() @IsBoolean() rotateUserAgent?: boolean;
  @IsOptional() @IsString() schedulerTimezone?: string;
  @IsOptional() @IsString() schedulerDefaultTime?: string;
  @IsOptional() @IsBoolean() separateJournalFromEmpathy?: boolean;
  @IsOptional() @IsBoolean() autoHighlightKeywords?: boolean;
  @IsOptional() @IsInt() humanTalkAccuracyTarget?: number;
  @IsOptional() @IsString() pdfPaperSize?: string;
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
}

export class CreateAccountDto {
  @IsString()
  handle!: string;

  @IsString()
  platform!: SourcePlatform;

  @IsString()
  category!: string;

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
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  lastChecked?: string;
}

export class TestLlmDto {
  @IsOptional()
  @IsString()
  llmProvider?: string;

  @IsOptional()
  @IsString()
  apiKey?: string;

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
  @IsString()
  llmProvider?: string;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsOptional()
  @IsString()
  llmBaseUrl?: string;
}

export class CreateSocialAccountSlotDto {
  @IsIn(['twitter', 'instagram', 'tiktok', 'threads'])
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
  @IsIn(['twitter', 'instagram', 'tiktok', 'threads'])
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
