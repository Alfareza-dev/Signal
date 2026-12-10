import { IsBoolean, IsEmail, IsOptional, IsString, MinLength } from 'class-validator';

export class CreateAdminUserDto {
  @IsEmail({}, { message: 'Format email tidak valid.' })
  email!: string;

  @IsString()
  @MinLength(8, { message: 'Password sementara minimal 8 karakter.' })
  password!: string;

  @IsOptional()
  @IsString()
  name?: string;
}

export class AdminResetPasswordDto {
  @IsOptional()
  @IsString()
  @MinLength(8, { message: 'Password sementara baru minimal 8 karakter.' })
  newTemporaryPassword?: string;
}

export class UpdateUserBanDto {
  @IsOptional()
  @IsBoolean({ message: 'Status blokir akun harus berupa boolean.' })
  isBanned?: boolean;
}
