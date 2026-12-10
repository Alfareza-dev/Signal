import {
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  MinLength,
} from 'class-validator';

export class LoginDto {
  @IsEmail({}, { message: 'Format email tidak valid.' })
  @MaxLength(254, { message: 'Email maksimal 254 karakter.' })
  email!: string;

  @IsString()
  @MinLength(1, { message: 'Password wajib diisi.' })
  @MaxLength(128, { message: 'Password maksimal 128 karakter.' })
  password!: string;

  @IsOptional()
  @IsBoolean()
  rememberDevice?: boolean;
}

export class ForgotPasswordDto {
  @IsEmail({}, { message: 'Format email tidak valid.' })
  @MaxLength(254, { message: 'Email maksimal 254 karakter.' })
  email!: string;
}

export class ResetPasswordDto {
  @IsEmail({}, { message: 'Format email tidak valid.' })
  @MaxLength(254, { message: 'Email maksimal 254 karakter.' })
  email!: string;

  @IsString()
  @Length(6, 6, { message: 'Kode verifikasi harus tepat 6 digit.' })
  code!: string;

  @IsString()
  @MinLength(8, { message: 'Password baru minimal 8 karakter.' })
  @MaxLength(128, { message: 'Password maksimal 128 karakter.' })
  newPassword!: string;
}

export class UpdateProfileDto {
  @IsString()
  @MinLength(2, { message: 'Nama tampilan minimal 2 karakter.' })
  @MaxLength(80, { message: 'Nama tampilan maksimal 80 karakter.' })
  name!: string;
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1, { message: 'Password saat ini wajib diisi.' })
  @MaxLength(128, { message: 'Password maksimal 128 karakter.' })
  currentPassword!: string;

  @IsString()
  @MinLength(8, { message: 'Password baru minimal 8 karakter.' })
  @MaxLength(128, { message: 'Password maksimal 128 karakter.' })
  newPassword!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128, { message: 'Password maksimal 128 karakter.' })
  confirmPassword?: string;
}
