import { IsBoolean, IsIn, IsObject, IsOptional, IsString } from 'class-validator';

export class CreateVersionDto {
  @IsString()
  label!: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsIn(['empty', 'continue_keywords'])
  mode!: 'empty' | 'continue_keywords';
}

export class UpdateVersionDto {
  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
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
