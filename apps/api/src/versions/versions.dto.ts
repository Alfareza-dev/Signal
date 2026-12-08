import { IsBoolean, IsIn, IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateVersionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  label!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsIn(['empty', 'continue_keywords'])
  mode!: 'empty' | 'continue_keywords';
}

export class UpdateVersionDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  label?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  researchNotes?: string;

  @IsOptional()
  @IsBoolean()
  isAiStale?: boolean;

  @IsOptional()
  @IsString()
  aiObjective?: string;

  @IsOptional()
  @IsString()
  aiExtraContext?: string;

  @IsOptional()
  @IsObject()
  schedule?: Record<string, unknown>;

  @IsOptional()
  stickyNotes?: Record<string, unknown>[];
}
