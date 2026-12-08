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
  MinLength,
} from 'class-validator';

const VALID_SOURCES = [
  'X / Twitter',
  'Instagram',
  'TikTok',
  'Threads',
  'Play Store',
  'Jurnal (OpenAlex)',
  'CSV / Manual',
] as const;

export class CreateKeywordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  query!: string;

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
}

export class UpdateKeywordDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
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
    'Play Store',
    'Jurnal (OpenAlex)',
  ])
  source!: string;

  @IsOptional()
  @IsBoolean()
  clearRaw?: boolean;
}
