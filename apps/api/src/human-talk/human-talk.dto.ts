import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreatePointDto {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  suggestedMoscow?: string;

  @IsOptional()
  @IsArray()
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
  text!: string;
}

export class ResolvePointDto {
  @IsOptional()
  @IsString()
  decisionNote?: string;

  @IsOptional()
  @IsString()
  suggestedMoscow?: string;
}
