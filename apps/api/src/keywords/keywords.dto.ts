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
  Min,
} from 'class-validator';

export class CreateKeywordDto {
  @IsString()
  query!: string;

  @IsOptional()
  @IsIn(['AND', 'OR'])
  operator?: 'AND' | 'OR';

  @IsOptional()
  @IsArray()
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
  query?: string;

  @IsOptional()
  @IsIn(['AND', 'OR'])
  operator?: 'AND' | 'OR';

  @IsOptional()
  @IsArray()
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
