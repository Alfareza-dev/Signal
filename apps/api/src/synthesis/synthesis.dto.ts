import { IsArray, IsOptional, IsString } from 'class-validator';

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
