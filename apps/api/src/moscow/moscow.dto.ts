import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateMoscowItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  title!: string;

  @IsString()
  category!: string;

  @IsOptional()
  @IsString()
  sourceType?: string;

  @IsOptional()
  @IsString()
  sourcePointId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  decisionNote?: string;
}

export class UpdateMoscowItemDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  title?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  decisionNote?: string;
}
