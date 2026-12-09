import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  KeywordScopeTargetAccount,
  KeywordScopeType,
} from '@signal/shared';

const VALID_SOURCES = [
  'X / Twitter',
  'Instagram',
  'TikTok',
  'Threads',
  'Facebook',
  'Play Store',
  'Jurnal (OpenAlex)',
  'CSV / Manual',
] as const;

const VALID_SCOPES = [
  'global',
  'account_content',
  'account_mentions',
  'post_urls',
] as const;

export class CreateKeywordDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  query?: string;

  @IsOptional()
  @IsIn(['AND', 'OR'])
  operator?: 'AND' | 'OR';

  @IsOptional()
  @IsArray()
  @IsIn(VALID_SOURCES, { each: true })
  sources?: string[];

  @IsOptional()
  @IsObject()
  schedule?: Record<string, unknown>;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  targetPerChannel?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(300)
  timeoutSeconds?: number;

  @IsOptional()
  @IsIn(VALID_SCOPES)
  scopeType?: KeywordScopeType;

  @IsOptional()
  @IsArray()
  targetAccounts?: KeywordScopeTargetAccount[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  postUrls?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  maxRating?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsIn([7, 30, 90])
  dateRangeDays?: 7 | 30 | 90 | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  excludeKeywords?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  keywordFilter?: string;
}

export class UpdateKeywordDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  query?: string;

  @IsOptional()
  @IsIn(['AND', 'OR'])
  operator?: 'AND' | 'OR';

  @IsOptional()
  @IsArray()
  @IsIn(VALID_SOURCES, { each: true })
  sources?: string[];

  @IsOptional()
  @IsObject()
  schedule?: Record<string, unknown>;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  targetPerChannel?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(300)
  timeoutSeconds?: number;

  @IsOptional()
  @IsIn(VALID_SCOPES)
  scopeType?: KeywordScopeType;

  @IsOptional()
  @IsArray()
  targetAccounts?: KeywordScopeTargetAccount[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  postUrls?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  maxRating?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsIn([7, 30, 90])
  dateRangeDays?: 7 | 30 | 90 | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  excludeKeywords?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  keywordFilter?: string;
}

export class SyncKeywordDto {
  @IsOptional()
  @IsBoolean()
  clearRaw?: boolean;
}

export class RetryKeywordSourceDto {
  @IsString()
  @IsIn([
    'X / Twitter',
    'Instagram',
    'TikTok',
    'Threads',
    'Facebook',
    'Play Store',
    'Jurnal (OpenAlex)',
  ])
  source!: string;

  @IsOptional()
  @IsBoolean()
  clearRaw?: boolean;
}
