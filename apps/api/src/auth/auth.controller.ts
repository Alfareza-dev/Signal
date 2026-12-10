import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  AuthResponseDto,
  UserProfileDto,
  UserSessionDto,
} from '@signal/shared';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  ResetPasswordDto,
  UpdateProfileDto,
} from './auth.dto';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import {
  extractClientIp,
  extractUserAgent,
  LoginRateLimitGuard,
} from './login-rate-limit.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @UseGuards(LoginRateLimitGuard)
  @Post('login')
  login(
    @Body() dto: LoginDto,
    @Req() req: { ip?: string; headers?: Record<string, string | string[] | undefined> }
  ): Promise<AuthResponseDto> {
    return this.authService.login(
      dto.email,
      dto.password,
      extractClientIp(req),
      dto.rememberDevice ?? true,
      extractUserAgent(req)
    );
  }

  @Post('forgot-password')
  forgotPassword(
    @Body() dto: ForgotPasswordDto,
    @Req() req: { ip?: string; headers?: Record<string, string | string[] | undefined> }
  ) {
    return this.authService.requestPasswordReset(dto.email, extractClientIp(req));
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
      extractClientIp(req)
    );
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@Req() req: { user: { sub: string } }): Promise<UserProfileDto> {
    return this.authService.getProfile(req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(['profile', 'me'])
  updateProfile(
    @Req() req: { user: { sub: string } },
    @Body() dto: UpdateProfileDto
  ): Promise<UserProfileDto> {
    return this.authService.updateProfile(req.user.sub, dto.name);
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
      dto.newPassword,
      dto.confirmPassword
    );
  }

  @UseGuards(JwtAuthGuard)
  @Get('sessions')
  listSessions(
    @Req() req: { user: { sub: string; sid?: string } }
  ): Promise<UserSessionDto[]> {
    return this.authService.listSessions(req.user.sub, req.user.sid);
  }

  @UseGuards(JwtAuthGuard)
  @Post('sessions/revoke-others')
  revokeOtherSessions(
    @Req() req: { user: { sub: string; sid?: string } }
  ): Promise<{ ok: boolean; revokedCount: number }> {
    return this.authService.revokeOtherSessions(req.user.sub, req.user.sid);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('sessions/:id')
  revokeSession(
    @Req() req: { user: { sub: string; sid?: string } },
    @Param('id') sessionId: string
  ): Promise<{ ok: boolean; revokedCount: number; revokedCurrent: boolean }> {
    return this.authService.revokeSession(
      req.user.sub,
      sessionId,
      req.user.sid
    );
  }
}
