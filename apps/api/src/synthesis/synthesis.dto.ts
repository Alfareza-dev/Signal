import { Type } from 'class-transformer';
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
import { AiExecutionOverrideMode, ClusteringScope } from '@signal/shared';

export class AutoPopulateEmpathyMapDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(500)
  maxQuotesPerRun?: number;

  @IsOptional()
  @IsBoolean()
  includeRawFindings?: boolean;

  @IsOptional()
  @IsIn(['local', 'external'])
  providerMode?: AiExecutionOverrideMode;

  @IsOptional()
  @IsBoolean()
  remapAiMapped?: boolean;

  @IsOptional()
  @IsBoolean()
  replaceExistingAiDrafts?: boolean;

  @IsOptional()
  @IsBoolean()
  sync?: boolean;
}

export class RunLocalClusteringDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.4)
  @Max(0.75)
  similarityThreshold?: number;

  @IsOptional()
  @IsIn(['valid_only', 'valid_and_raw'])
  scope?: ClusteringScope;
}

export class ClusterBulkTriageDto {
  @IsString()
  @IsIn([
    'Raw / Perlu Triage',
    'Pain Point',
    'Workaround',
    'Positif / Delighter',
    'Noise / Archived',
  ])
  status!: string;
}

export class ExtractSynthesisDto {
  @IsOptional()
  @IsArray()
  clusterIds?: string[];

  @IsOptional()
  @IsString()
  objective?: string;

  @IsOptional()
  @IsString()
  extraContext?: string;

  @IsOptional()
  @IsIn(['local', 'external'])
  providerMode?: AiExecutionOverrideMode;

  @IsOptional()
  @IsBoolean()
  sync?: boolean;
}

export class CreateManualClusterDto {
  @IsString()
  theme!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsArray()
  findingIds?: string[];
}

export class UpdateClusterDto {
  @IsOptional()
  @IsBoolean()
  selected?: boolean;

  @IsOptional()
  @IsString()
  theme?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  findingIds?: string[];
}

export class ImportSynthesisJsonDto {
  @IsOptional()
  @IsObject()
  meta?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  resume?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  clusters?: unknown[];

  @IsOptional()
  @IsObject()
  empathyMap?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  humanTalk?: unknown[];

  @IsOptional()
  @IsObject()
  moscow?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  findings?: unknown[];
}
