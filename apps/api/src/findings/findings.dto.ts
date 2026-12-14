import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

const VALID_FINDING_STATUSES = [
  'Raw / Perlu Triage',
  'Pain Point',
  'Workaround',
  'Positif / Delighter',
  'Noise / Archived',
] as const;

const VALID_EMPATHY_QUADRANTS = ['Says', 'Thinks', 'Feels', 'Does'] as const;
const VALID_SENTIMENT_LABELS = ['pain', 'workaround', 'positive'] as const;

export class CreateFindingDto {
  @IsOptional()
  @IsString()
  keywordId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  keywordLabel?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  quote!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  author?: string;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  referenceUrl?: string;

  @IsOptional()
  @IsIn(VALID_FINDING_STATUSES)
  status?: string;

  @IsOptional()
  @IsIn(VALID_SENTIMENT_LABELS)
  sentimentLabel?: 'pain' | 'workaround' | 'positive' | null;

  @IsOptional()
  @IsBoolean()
  isIncludedInAnalysis?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  labels?: string[];

  @IsOptional()
  @IsIn(VALID_EMPATHY_QUADRANTS)
  empathyQuadrant?: string;

  @IsOptional()
  @IsInt()
  interactions?: number;

  @IsOptional()
  @IsBoolean()
  isVerified?: boolean;

  @IsOptional()
  @IsBoolean()
  hasMedia?: boolean;

  @IsOptional()
  @IsBoolean()
  isDirectTag?: boolean;

  @IsOptional()
  @IsString()
  mentionedAccount?: string;
}

export class UpdateFindingDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  quote?: string;

  @IsOptional()
  @IsIn(VALID_FINDING_STATUSES)
  status?: string;

  @IsOptional()
  @IsIn(VALID_SENTIMENT_LABELS)
  sentimentLabel?: 'pain' | 'workaround' | 'positive' | null;

  @IsOptional()
  @IsBoolean()
  isIncludedInAnalysis?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  labels?: string[];

  @IsOptional()
  @IsIn(VALID_EMPATHY_QUADRANTS)
  empathyQuadrant?: string | null;

  @IsOptional()
  @IsIn(['ai', 'manual'])
  empathySource?: 'ai' | 'manual' | null;
}

export class BulkUpdateFindingsStatusDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  findingIds!: string[];

  @IsString()
  @IsIn([
    'Raw / Perlu Triage',
    'Pain Point',
    'Workaround',
    'Positif / Delighter',
    'Noise / Archived',
  ])
  status!: string;

  @IsOptional()
  @IsBoolean()
  isIncludedInAnalysis?: boolean;
}

export class BulkUpdateFindingsAnalysisDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  findingIds!: string[];

  @IsBoolean()
  isIncludedInAnalysis!: boolean;
}

export class AutoTriageFindingsDto {
  @IsString()
  @IsIn(['apply_suggestions', 'archive_generic_noise', 'ai_classify'])
  mode!: 'apply_suggestions' | 'archive_generic_noise' | 'ai_classify';

  @IsOptional()
  @IsIn(['local', 'external'])
  providerMode?: 'local' | 'external';

  @IsOptional()
  @IsBoolean()
  sync?: boolean;
}
