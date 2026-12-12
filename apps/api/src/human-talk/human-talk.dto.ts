import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreatePointDto {
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  description?: string;

  @IsOptional()
  @IsString()
  suggestedMoscow?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  evidenceIds?: string[];
}

export class UpdatePointDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  suggestedMoscow?: string;

  @IsOptional()
  @IsString()
  validationStatus?: string;

  @IsOptional()
  @IsString()
  editedTitle?: string;

  @IsOptional()
  @IsString()
  editedDescription?: string;

  @IsOptional()
  @IsString()
  decisionNote?: string;

  @IsOptional()
  @IsBoolean()
  moscowRevisionApplied?: boolean;
}

export class CreateMessageDto {
  @IsIn(['note', 'ai_chat'])
  messageType!: 'note' | 'ai_chat';

  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  text!: string;

  @IsOptional()
  @IsIn(['local', 'external'])
  providerMode?: 'local' | 'external';
}

export class ResolvePointDto {
  @IsOptional()
  @IsString()
  decisionNote?: string;

  @IsOptional()
  @IsString()
  suggestedMoscow?: string;
}

export class ResolveMessageDto {
  @IsOptional()
  @IsBoolean()
  resolved?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  text?: string;
}
