import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthResponseDto, UserProfileDto } from '@signal/shared';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  ResetPasswordDto,
} from './auth.dto';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';

function extractIp(req: {
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
}): string {
  const forwarded = req.headers?.['x-forwarded-for'];
  return (
    (Array.isArray(forwarded)
      ? forwarded[0]
      : forwarded?.split(',')[0]?.trim()) ||
    req.ip ||
    'unknown'
  );
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  login(
    @Body() dto: LoginDto,
    @Req() req: { ip?: string; headers?: Record<string, string | string[] | undefined> }
  ): Promise<AuthResponseDto> {
    return this.authService.login(
      dto.email,
      dto.password,
      extractIp(req),
      dto.rememberDevice ?? true
    );
  }

  @Post('forgot-password')
  forgotPassword(
    @Body() dto: ForgotPasswordDto,
    @Req() req: { ip?: string; headers?: Record<string, string | string[] | undefined> }
  ) {
    return this.authService.requestPasswordReset(dto.email, extractIp(req));
  }

  @Post('reset-password')
  resetPassword(
    @Body() dto: ResetPasswordDto,
    @Req() req: { ip?: string; headers?: Record<string, string | string[] | undefined> }
  ) {
    return this.authService.resetPasswordWithCode(
      dto.email,
      dto.code,
      dto.newPassword,
      extractIp(req)
    );
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@Req() req: { user: { sub: string } }): Promise<UserProfileDto> {
    return this.authService.getProfile(req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Post('change-password')
  changePassword(
    @Req() req: { user: { sub: string } },
    @Body() dto: ChangePasswordDto
  ): Promise<UserProfileDto> {
    return this.authService.changePassword(
      req.user.sub,
      dto.currentPassword,
      dto.newPassword
    );
  }
}
