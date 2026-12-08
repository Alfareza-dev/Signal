import {
  IsArray,
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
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
}

export class SyncKeywordDto {
  @IsOptional()
  @IsBoolean()
  clearRaw?: boolean;
}
