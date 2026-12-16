import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import * as bcrypt from 'bcryptjs';
import {
  AdminResetPasswordResponseDto,
  AdminUserItemDto,
} from '@signal/shared';
import { ConfigService } from '../config/config.service';
import { invalidateAuthUserCache } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdminResetPasswordDto,
  CreateAdminUserDto,
  UpdateUserBanDto,
} from './admin-users.dto';

function generateTemporaryPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars.charAt(randomInt(0, chars.length));
  }
  return `Sig#${suffix}9`;
}

function deriveNameFromEmail(email: string): string {
  const localPart = email.split('@')[0] || 'member';
  const words = localPart
    .split(/[._-]+/)
    .map((w) => w.trim())
    .filter(Boolean);
  if (words.length === 0) return 'Workspace Member';
  return words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService
  ) {}

  private toDto(user: {
    id: string;
    email: string;
    name: string;
    role: string;
    mustChangePassword: boolean;
    isBanned?: boolean;
    passwordResetRequestedAt?: Date | null;
    createdAt: Date;
  }): AdminUserItemDto {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role === 'super_admin' ? 'super_admin' : 'member',
      mustChangePassword: Boolean(user.mustChangePassword),
      isBanned: Boolean(user.isBanned),
      passwordResetRequestedAt:
        user.passwordResetRequestedAt?.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async listUsers(): Promise<AdminUserItemDto[]> {
    const rows = await this.prisma.user.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        mustChangePassword: true,
        isBanned: true,
        passwordResetRequestedAt: true,
        createdAt: true,
      },
    });
    return rows.map((u) => this.toDto(u));
  }

  async createUser(dto: CreateAdminUserDto): Promise<AdminUserItemDto> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (existing) {
      throw new ConflictException('Email tersebut sudah terdaftar.');
    }

    const name = dto.name?.trim() || deriveNameFromEmail(normalizedEmail);
    const passwordHash = await bcrypt.hash(dto.password.trim(), 10);

    const created = await this.prisma.user.create({
      data: {
        email: normalizedEmail,
        name,
        passwordHash,
        role: 'member',
        mustChangePassword: true,
      },
    });

    await this.configService.ensureUserDefaults(created.id);

    return this.toDto(created);
  }

  async resetUserPassword(
    targetId: string,
    dto: AdminResetPasswordDto,
    requesterId?: string
  ): Promise<AdminResetPasswordResponseDto> {
    if (requesterId && targetId === requesterId) {
      throw new BadRequestException(
        'Gunakan halaman Profil untuk mengubah password akun sendiri.'
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: targetId },
    });
    if (!existing) {
      throw new NotFoundException(`User ${targetId} tidak ditemukan.`);
    }

    const temporaryPassword =
      dto?.newTemporaryPassword?.trim() || generateTemporaryPassword();
    if (temporaryPassword.length < 8) {
      throw new BadRequestException('Password sementara baru minimal 8 karakter.');
    }

    const passwordHash = await bcrypt.hash(temporaryPassword, 10);
    const updated = await this.prisma.user.update({
      where: { id: targetId },
      data: {
        passwordHash,
        mustChangePassword: true,
        passwordResetRequestedAt: null,
        passwordResetCodeHash: null,
        passwordResetCodeExpiresAt: null,
      },
    });
    // Password direset Admin: cabut semua sesi lama agar user wajib login ulang.
    await this.prisma.userSession.updateMany({
      where: { userId: targetId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    invalidateAuthUserCache(targetId);

    return {
      ...this.toDto(updated),
      temporaryPassword,
    };
  }

  async setUserBanStatus(
    targetId: string,
    dto: UpdateUserBanDto,
    requesterId: string
  ): Promise<AdminUserItemDto> {
    if (targetId === requesterId) {
      throw new BadRequestException(
        'Super Admin tidak dapat menonaktifkan akunnya sendiri.'
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: targetId },
    });
    if (!existing) {
      throw new NotFoundException(`User ${targetId} tidak ditemukan.`);
    }

    const nextBanned =
      typeof dto?.isBanned === 'boolean' ? dto.isBanned : !existing.isBanned;
    const updated = await this.prisma.user.update({
      where: { id: targetId },
      data: { isBanned: nextBanned },
    });
    invalidateAuthUserCache(targetId);

    return this.toDto(updated);
  }

  async deleteUser(targetId: string, requesterId: string) {
    if (targetId === requesterId) {
      throw new BadRequestException(
        'Super Admin tidak dapat menghapus akunnya sendiri.'
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: targetId },
    });
    if (!existing) {
      throw new NotFoundException(`User ${targetId} tidak ditemukan.`);
    }

    await this.prisma.user.delete({ where: { id: targetId } });
    invalidateAuthUserCache(targetId);
    return { deleted: true, id: targetId };
  }
}
