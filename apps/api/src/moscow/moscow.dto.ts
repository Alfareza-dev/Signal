import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class CreateMoscowItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  title!: string;

  @IsString()
  @IsIn(['Must-Have', 'Should-Have', 'Could-Have', "Won't-Have"])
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

  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== '')
  @IsIn(['High', 'Medium', 'Low'])
  impactLevel?: 'High' | 'Medium' | 'Low' | null;

  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== '')
  @IsIn(['Small', 'Medium', 'Large'])
  effortLevel?: 'Small' | 'Medium' | 'Large' | null;
}

export class UpdateMoscowItemDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  title?: string;

  @IsOptional()
  @IsString()
  @IsIn(['Must-Have', 'Should-Have', 'Could-Have', "Won't-Have"])
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  decisionNote?: string;

  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== '')
  @IsIn(['High', 'Medium', 'Low'])
  impactLevel?: 'High' | 'Medium' | 'Low' | null;

  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== '')
  @IsIn(['Small', 'Medium', 'Large'])
  effortLevel?: 'Small' | 'Medium' | 'Large' | null;
}
