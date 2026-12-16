import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateProjectDto {
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  brandKeywords?: string;
}

export class UpdateProjectDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  brandKeywords?: string;

  @IsOptional()
  @IsString()
  activeVersionId?: string;

  @IsOptional()
  @IsArray()
  farmingPresets?: Record<string, unknown>[];
}

export class ImportBackupDto {
  @IsArray()
  @ArrayMinSize(1)
  projects!: Record<string, unknown>[];

  @IsOptional()
  @IsBoolean()
  restoreSettings?: boolean;

  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown>;
}
