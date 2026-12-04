import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { AuthResponseDto, UserProfileDto, UserRole } from '@signal/shared';
import { PrismaService } from '../prisma/prisma.service';

const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_FAILED_ATTEMPTS = 5;

@Injectable()
export class AuthService {
  private readonly failedAttempts = new Map<string, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService
  ) {}

  private normalizeRole(role: string): UserRole {
    return role === 'super_admin' ? 'super_admin' : 'member';
  }

  private toProfile(user: {
    id: string;
    email: string;
    name: string;
    role: string;
    mustChangePassword: boolean;
    passwordResetRequestedAt?: Date | null;
    createdAt?: Date;
  }): UserProfileDto {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: this.normalizeRole(user.role),
      mustChangePassword: Boolean(user.mustChangePassword),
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
    rememberDevice = true
  ): Promise<AuthResponseDto> {
    const normalizedEmail = email.trim().toLowerCase();
    const rateKey = `login:${clientIp}:${normalizedEmail}`;

    this.checkRateLimit(rateKey);

    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      this.recordAttempt(rateKey);
      throw new UnauthorizedException('Email atau password tidak valid.');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      this.recordAttempt(rateKey);
      throw new UnauthorizedException('Email atau password tidak valid.');
    }

    this.failedAttempts.delete(rateKey);

    // Jika sebelumnya user mengajukan lupa password dan kini berhasil login (misal memakai password sementara baru), bersihkan flag permintaan
    if (user.passwordResetRequestedAt && !user.mustChangePassword) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { passwordResetRequestedAt: null },
      });
      user.passwordResetRequestedAt = null;
    }

    const role = this.normalizeRole(user.role);
    const payload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role,
    };

    const accessToken = await this.jwtService.signAsync(payload, {
      expiresIn: rememberDevice ? '30d' : '12h',
    });

    return {
      accessToken,
      user: this.toProfile(user),
    };
  }

  async requestPasswordReset(email: string, clientIp = 'unknown') {
    const rateKey = `forgot:${clientIp}`;
    this.checkRateLimit(rateKey);
    this.recordAttempt(rateKey);

    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (user && user.role !== 'super_admin') {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { passwordResetRequestedAt: new Date() },
      });
    }

    return {
      ok: true,
      message:
        'Permintaan reset password telah dicatat. Super Admin akan menerbitkan password sementara baru untuk akun Anda.',
    };
  }

  async getProfile(userId: string): Promise<UserProfileDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new UnauthorizedException('Sesi pengguna tidak ditemukan.');
    }
    return this.toProfile(user);
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<UserProfileDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new UnauthorizedException('Sesi pengguna tidak ditemukan.');
    }

    const validCurrent = await bcrypt.compare(
      currentPassword,
      user.passwordHash
    );
    if (!validCurrent) {
      throw new BadRequestException('Password sementara/lama tidak sesuai.');
    }

    const trimmedNew = newPassword.trim();
    if (trimmedNew.length < 8) {
      throw new BadRequestException('Password baru minimal 8 karakter.');
    }

    const sameAsOld = await bcrypt.compare(trimmedNew, user.passwordHash);
    if (sameAsOld) {
      throw new BadRequestException(
        'Password baru tidak boleh sama dengan password lama.'
      );
    }

    const passwordHash = await bcrypt.hash(trimmedNew, 10);
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        mustChangePassword: false,
        passwordResetRequestedAt: null,
      },
    });

    return this.toProfile(updated);
  }
}
