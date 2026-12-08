import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateFindingDto {
  @IsOptional()
  @IsString()
  keywordId?: string;

  @IsOptional()
  @IsString()
  keywordLabel?: string;

  @IsString()
  quote!: string;

  @IsOptional()
  @IsString()
  author?: string;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  referenceUrl?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsArray()
  labels?: string[];

  @IsOptional()
  @IsString()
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
  quote?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsArray()
  labels?: string[];

  @IsOptional()
  @IsString()
  empathyQuadrant?: string | null;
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
}

export class AutoTriageFindingsDto {
  @IsString()
  @IsIn(['apply_suggestions', 'archive_generic_noise'])
  mode!: 'apply_suggestions' | 'archive_generic_noise';
}
