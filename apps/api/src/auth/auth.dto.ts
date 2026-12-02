import { IsEmail, IsString, MinLength } from 'class-validator';
import { LoginRequestDto } from '@signal/shared';

export class LoginDto implements LoginRequestDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(4)
  password!: string;
}
