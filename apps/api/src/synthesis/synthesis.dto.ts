import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
} from 'class-validator';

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
}
