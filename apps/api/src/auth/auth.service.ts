import {
  BadRequestException,
  forwardRef,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomInt, timingSafeEqual } from 'crypto';
import * as nodemailer from 'nodemailer';
import {
  AuthResponseDto,
  ForgotPasswordResponseDto,
  UserProfileDto,
  UserRole,
  UserSessionDto,
} from '@signal/shared';
import { ConfigService } from '../config/config.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  invalidateAuthSessionCache,
  invalidateAuthUserCache,
} from './jwt-auth.guard';

const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_FAILED_ATTEMPTS = 5;
const RESET_CODE_TTL_MS = 15 * 60 * 1000;
// Batas salah tebak per kode OTP (lintas IP). Setelah tercapai kode dibatalkan.
const MAX_RESET_CODE_FAILURES = 5;
const DUMMY_BCRYPT_HASH =
  '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

export function parseUserAgent(userAgent?: string): {
  browser: string;
  os: string;
  deviceType: 'desktop' | 'mobile';
  deviceLabel: string;
} {
  const ua = (userAgent || '').trim();
  if (!ua) {
    return {
      browser: 'Browser',
      os: 'Perangkat Tidak Dikenal',
      deviceType: 'desktop',
      deviceLabel: 'Perangkat Tidak Dikenal',
    };
  }

  let os = 'Sistem Lainnya';
  let deviceType: 'desktop' | 'mobile' = 'desktop';
  if (/iphone|ipod/i.test(ua)) {
    os = 'iOS';
    deviceType = 'mobile';
  } else if (/ipad/i.test(ua)) {
    os = 'iPadOS';
    deviceType = 'mobile';
  } else if (/android/i.test(ua)) {
    os = 'Android';
    deviceType = 'mobile';
  } else if (/windows nt/i.test(ua)) {
    os = 'Windows';
  } else if (/macintosh|mac os x/i.test(ua)) {
    os = 'macOS';
  } else if (/cros/i.test(ua)) {
    os = 'ChromeOS';
  } else if (/linux/i.test(ua)) {
    os = 'Linux';
  }

  let browser = 'Browser';
  if (/edg(?:a|ios)?\//i.test(ua)) {
    browser = 'Edge';
  } else if (/opr\/|opera/i.test(ua)) {
    browser = 'Opera';
  } else if (/samsungbrowser\//i.test(ua)) {
    browser = 'Samsung Internet';
  } else if (/firefox|fxios/i.test(ua)) {
    browser = 'Firefox';
  } else if (/chrome|crios/i.test(ua)) {
    browser = 'Chrome';
  } else if (/safari\//i.test(ua)) {
    browser = 'Safari';
  } else if (/curl\//i.test(ua)) {
    browser = 'cURL';
  }

  return {
    browser,
    os,
    deviceType,
    deviceLabel: `${browser} · ${os}`,
  };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly failedAttempts = new Map<string, number[]>();
  // Hitungan salah tebak per email untuk kode OTP aktif, tidak tergantung IP.
  private readonly resetCodeFailures = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    @Optional()
    @Inject(forwardRef(() => ConfigService))
    private readonly configService?: ConfigService
  ) {}

  private hashResetCode(email: string, code: string): string {
    return createHash('sha256')
      .update(`${email.trim().toLowerCase()}:${code.trim()}`)
      .digest('hex');
  }

  private async sendResetCodeEmail(
    toEmail: string,
    recipientName: string,
    code: string
  ): Promise<boolean> {
    const host = process.env.SMTP_HOST?.trim();
    if (!host) return false;

    const port = Number(process.env.SMTP_PORT || 587);
    const secure =
      process.env.SMTP_SECURE === 'true' || port === 465;
    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();
    const from =
      process.env.SMTP_FROM?.trim() ||
      (user ? `Signal UXR <${user}>` : 'Signal UXR <no-reply@signal.local>');

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      ...(user && pass ? { auth: { user, pass } } : {}),
    });

    await transporter.sendMail({
      from,
      to: toEmail,
      subject: `Kode Verifikasi Reset Password Signal: ${code}`,
      text: [
        `Halo ${recipientName || 'Peneliti'},`,
        '',
        `Kode verifikasi 6 digit untuk reset password akun Signal Anda adalah:`,
        '',
        `    ${code}`,
        '',
        'Kode ini berlaku selama 15 menit. Abaikan email ini jika Anda tidak mengajukan reset password.',
      ].join('\n'),
      html: `<div style="font-family:sans-serif;max-width:480px;padding:20px;color:#121224;background:#FBF8F0;border:1px solid #121224;border-radius:12px">
        <h2 style="margin:0 0 12px;font-size:18px;">Reset Password Signal</h2>
        <p style="margin:0 0 16px;font-size:14px;color:#5B5A6E;">Halo ${recipientName || 'Peneliti'}, masukkan kode verifikasi 6 digit di bawah ini pada halaman Reset Password (berlaku 15 menit):</p>
        <div style="font-family:monospace;font-size:28px;font-weight:700;letter-spacing:6px;padding:14px 18px;background:#F4EFE2;border:1px solid #121224;border-radius:8px;text-align:center;color:#1A1AFF;">${code}</div>
        <p style="margin:16px 0 0;font-size:12px;color:#5B5A6E;">Jika Anda tidak merasa meminta kode ini, abaikan email ini.</p>
      </div>`,
    });

    return true;
  }

  private normalizeRole(role: string): UserRole {
    return role === 'super_admin' ? 'super_admin' : 'member';
  }

  private toProfile(user: {
    id: string;
    email: string;
    name: string;
    role: string;
    mustChangePassword: boolean;
    isBanned?: boolean;
    passwordResetRequestedAt?: Date | null;
    createdAt?: Date;
  }): UserProfileDto {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: this.normalizeRole(user.role),
      mustChangePassword: Boolean(user.mustChangePassword),
      isBanned: Boolean(user.isBanned),
      passwordResetRequestedAt:
        user.passwordResetRequestedAt?.toISOString() ?? null,
      createdAt: user.createdAt?.toISOString(),
    };
  }

  private checkRateLimit(rateKey: string) {
    const now = Date.now();
    const recent = (this.failedAttempts.get(rateKey) || []).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS
    );
    if (recent.length === 0) {
      this.failedAttempts.delete(rateKey);
    } else {
      this.failedAttempts.set(rateKey, recent);
    }

    if (recent.length >= MAX_FAILED_ATTEMPTS) {
      throw new HttpException(
        'Terlalu banyak percobaan gagal. Silakan coba lagi dalam 1 menit.',
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
  }

  private recordAttempt(rateKey: string) {
    const now = Date.now();
    if (this.failedAttempts.size > 1000) {
      for (const [key, timestamps] of this.failedAttempts.entries()) {
        const active = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
        if (active.length === 0) this.failedAttempts.delete(key);
        else this.failedAttempts.set(key, active);
      }
    }
    const recent = (this.failedAttempts.get(rateKey) || []).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS
    );
    recent.push(now);
    this.failedAttempts.set(rateKey, recent);
  }

  async login(
    email: string,
    password: string,
    clientIp = 'unknown',
    rememberDevice = true,
    userAgent = ''
  ): Promise<AuthResponseDto> {
    const normalizedEmail = email.trim().toLowerCase();

    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
      throw new UnauthorizedException('Email atau password salah.');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Email atau password salah.');
    }

    if (user.isBanned) {
      throw new UnauthorizedException(
        'Akun ini telah dinonaktifkan oleh Admin.'
      );
    }

    // Bersihkan flag permintaan reset atau kode OTP lama jika user berhasil login
    if (
      (user.passwordResetRequestedAt && !user.mustChangePassword) ||
      user.passwordResetCodeHash
    ) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          passwordResetRequestedAt:
            user.mustChangePassword ? user.passwordResetRequestedAt : null,
          passwordResetCodeHash: null,
          passwordResetCodeExpiresAt: null,
        },
      });
      if (!user.mustChangePassword) {
        user.passwordResetRequestedAt = null;
      }
    }

    const role = this.normalizeRole(user.role);
    await this.configService?.ensureUserDefaults(user.id).catch(() => undefined);
    const parsedUa = parseUserAgent(userAgent);
    const session = await this.prisma.userSession.create({
      data: {
        userId: user.id,
        deviceLabel: parsedUa.deviceLabel,
        userAgent,
        ipAddress: (clientIp || 'unknown').slice(0, 120),
      },
    });

    const payload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role,
      sid: session.id,
    };

    const accessToken = await this.jwtService.signAsync(payload, {
      expiresIn: rememberDevice ? '30d' : '12h',
    });

    return {
      accessToken,
      user: this.toProfile(user),
    };
  }

  async requestPasswordReset(
    email: string,
    clientIp = 'unknown'
  ): Promise<ForgotPasswordResponseDto> {
    const normalizedEmail = email.trim().toLowerCase();
    const rateKey = `forgot:${clientIp}:${normalizedEmail}`;
    this.checkRateLimit(rateKey);
    this.recordAttempt(rateKey);

    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    const smtpConfigured = Boolean(process.env.SMTP_HOST?.trim());
    let emailSent = false;

    if (user) {
      const code = String(randomInt(100000, 1000000));
      const codeHash = this.hashResetCode(normalizedEmail, code);
      const expiresAt = new Date(Date.now() + RESET_CODE_TTL_MS);

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          passwordResetRequestedAt: new Date(),
          passwordResetCodeHash: codeHash,
          passwordResetCodeExpiresAt: expiresAt,
        },
      });
      this.resetCodeFailures.delete(normalizedEmail);

      if (smtpConfigured) {
        try {
          emailSent = await this.sendResetCodeEmail(
            user.email,
            user.name,
            code
          );
        } catch (err) {
          this.logger.error(
            `Gagal mengirim email OTP reset password ke ${user.email}`,
            err instanceof Error ? err.stack : String(err)
          );
          throw new HttpException(
            'Gagal mengirim email kode verifikasi. Periksa konfigurasi SMTP server.',
            HttpStatus.BAD_GATEWAY
          );
        }
      } else {
        this.logger.warn(
          `[SMTP belum dikonfigurasi] Kode OTP reset password untuk ${user.email} (berlaku 15 menit): ${code}`
        );
      }
    }

    if (smtpConfigured) {
      return {
        ok: true,
        emailSent: true,
        message:
          'Jika email terdaftar, kode verifikasi 6 digit telah dikirim ke kotak masuk Anda (berlaku 15 menit).',
      };
    }

    return {
      ok: true,
      emailSent: false,
      message:
        'Layanan email belum tersedia saat ini. Hubungi Super Admin untuk mereset password melalui menu Kelola User.',
    };
  }

  async resetPasswordWithCode(
    email: string,
    code: string,
    newPassword: string,
    clientIp = 'unknown'
  ) {
    const normalizedEmail = email.trim().toLowerCase();
    const rateKey = `reset:${clientIp}:${normalizedEmail}`;
    this.checkRateLimit(rateKey);

    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (
      !user ||
      !user.passwordResetCodeHash ||
      !user.passwordResetCodeExpiresAt
    ) {
      this.recordAttempt(rateKey);
      throw new BadRequestException(
        'Kode verifikasi tidak valid atau belum diminta untuk email ini.'
      );
    }

    if (user.passwordResetCodeExpiresAt.getTime() < Date.now()) {
      this.recordAttempt(rateKey);
      throw new BadRequestException(
        'Kode verifikasi sudah kedaluwarsa (lebih dari 15 menit). Silakan minta kode baru.'
      );
    }

    const expectedBuf = Buffer.from(user.passwordResetCodeHash, 'hex');
    const actualBuf = Buffer.from(
      this.hashResetCode(normalizedEmail, code),
      'hex'
    );
    if (
      expectedBuf.length !== actualBuf.length ||
      !timingSafeEqual(expectedBuf, actualBuf)
    ) {
      this.recordAttempt(rateKey);
      const failures = (this.resetCodeFailures.get(normalizedEmail) || 0) + 1;
      if (failures >= MAX_RESET_CODE_FAILURES) {
        this.resetCodeFailures.delete(normalizedEmail);
        await this.prisma.user.update({
          where: { id: user.id },
          data: {
            passwordResetCodeHash: null,
            passwordResetCodeExpiresAt: null,
          },
        });
        throw new BadRequestException(
          'Kode verifikasi salah terlalu banyak dan telah dibatalkan. Silakan minta kode baru.'
        );
      }
      if (this.resetCodeFailures.size > 1000) this.resetCodeFailures.clear();
      this.resetCodeFailures.set(normalizedEmail, failures);
      throw new BadRequestException('Kode verifikasi 6 digit tidak sesuai.');
    }

    const trimmedNew = newPassword.trim();
    if (trimmedNew.length < 8) {
      throw new BadRequestException('Password baru minimal 8 karakter.');
    }

    const passwordHash = await bcrypt.hash(trimmedNew, 10);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        mustChangePassword: false,
        passwordResetRequestedAt: null,
        passwordResetCodeHash: null,
        passwordResetCodeExpiresAt: null,
      },
    });
    // Password direset: cabut semua sesi perangkat lama agar token lama tidak berlaku.
    await this.prisma.userSession.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    invalidateAuthUserCache(user.id);

    this.resetCodeFailures.delete(normalizedEmail);
    this.failedAttempts.delete(rateKey);
    return {
      ok: true,
      message: 'Password berhasil diperbarui. Silakan masuk dengan password baru.',
    };
  }

  async getProfile(userId: string): Promise<UserProfileDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new UnauthorizedException('Sesi pengguna tidak ditemukan.');
    }
    if (user.isBanned) {
      throw new UnauthorizedException(
        'Akun ini telah dinonaktifkan oleh Admin.'
      );
    }
    return this.toProfile(user);
  }

  async updateProfile(userId: string, name: string): Promise<UserProfileDto> {
    const cleanedName = name.trim().replace(/\s+/g, ' ');
    if (cleanedName.length < 2) {
      throw new BadRequestException('Nama tampilan minimal 2 karakter.');
    }
    if (cleanedName.length > 80) {
      throw new BadRequestException('Nama tampilan maksimal 80 karakter.');
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!existing) {
      throw new UnauthorizedException('Sesi pengguna tidak ditemukan.');
    }
    if (existing.isBanned) {
      throw new UnauthorizedException(
        'Akun ini telah dinonaktifkan oleh Admin.'
      );
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { name: cleanedName },
    });

    return this.toProfile(updated);
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    confirmPassword?: string
  ): Promise<UserProfileDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new UnauthorizedException('Sesi pengguna tidak ditemukan.');
    }
    if (user.isBanned) {
      throw new UnauthorizedException(
        'Akun ini telah dinonaktifkan oleh Admin.'
      );
    }

    const validCurrent = await bcrypt.compare(
      currentPassword,
      user.passwordHash
    );
    if (!validCurrent) {
      throw new BadRequestException(
        'Password saat ini salah. Silakan periksa kembali.'
      );
    }

    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      throw new BadRequestException(
        'Konfirmasi password baru tidak sesuai.'
      );
    }

    const trimmedNew = newPassword.trim();
    if (trimmedNew.length < 8) {
      throw new BadRequestException('Password baru minimal 8 karakter.');
    }

    const sameAsOld = await bcrypt.compare(trimmedNew, user.passwordHash);
    if (sameAsOld) {
      throw new BadRequestException(
        'Password baru tidak boleh sama dengan password saat ini.'
      );
    }

    const passwordHash = await bcrypt.hash(trimmedNew, 10);
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        mustChangePassword: false,
        passwordResetRequestedAt: null,
        passwordResetCodeHash: null,
        passwordResetCodeExpiresAt: null,
      },
    });

    return this.toProfile(updated);
  }

  async listSessions(
    userId: string,
    currentSid?: string
  ): Promise<UserSessionDto[]> {
    const rows = await this.prisma.userSession.findMany({
      where: { userId, revokedAt: null },
      orderBy: [{ lastActiveAt: 'desc' }, { createdAt: 'desc' }],
      take: 30,
    });

    return rows.map((row) => {
      const parsed = parseUserAgent(row.userAgent);
      return {
        id: row.id,
        deviceLabel: row.deviceLabel || parsed.deviceLabel,
        deviceType: parsed.deviceType,
        browser: parsed.browser,
        os: parsed.os,
        ipAddress: row.ipAddress || 'unknown',
        createdAt: row.createdAt.toISOString(),
        lastActiveAt: row.lastActiveAt.toISOString(),
        revokedAt: row.revokedAt?.toISOString() ?? null,
        isCurrent: Boolean(currentSid && row.id === currentSid),
      };
    });
  }

  async revokeSession(
    userId: string,
    sessionId: string,
    currentSid?: string
  ): Promise<{ ok: boolean; revokedCount: number; revokedCurrent: boolean }> {
    const existing = await this.prisma.userSession.findFirst({
      where: { id: sessionId, userId },
      select: { id: true, revokedAt: true },
    });
    if (!existing) {
      throw new NotFoundException('Sesi perangkat tidak ditemukan.');
    }
    if (!existing.revokedAt) {
      await this.prisma.userSession.update({
        where: { id: existing.id },
        data: { revokedAt: new Date() },
      });
    }
    invalidateAuthSessionCache(existing.id);
    return {
      ok: true,
      revokedCount: existing.revokedAt ? 0 : 1,
      revokedCurrent: Boolean(currentSid && existing.id === currentSid),
    };
  }

  async revokeOtherSessions(
    userId: string,
    currentSid?: string
  ): Promise<{ ok: boolean; revokedCount: number }> {
    const res = await this.prisma.userSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(currentSid ? { id: { not: currentSid } } : {}),
      },
      data: { revokedAt: new Date() },
    });
    invalidateAuthUserCache(userId);
    return {
      ok: true,
      revokedCount: res.count,
    };
  }
}
