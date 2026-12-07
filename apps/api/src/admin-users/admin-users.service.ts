import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AdminUserItemDto } from '@signal/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdminResetPasswordDto,
  CreateAdminUserDto,
} from './admin-users.dto';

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
  constructor(private readonly prisma: PrismaService) {}

  private toDto(user: {
    id: string;
    email: string;
    name: string;
    role: string;
    mustChangePassword: boolean;
    passwordResetRequestedAt?: Date | null;
    createdAt: Date;
  }): AdminUserItemDto {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role === 'super_admin' ? 'super_admin' : 'member',
      mustChangePassword: Boolean(user.mustChangePassword),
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

    return this.toDto(created);
  }

  async resetUserPassword(
    targetId: string,
    dto: AdminResetPasswordDto
  ): Promise<AdminUserItemDto> {
    const existing = await this.prisma.user.findUnique({
      where: { id: targetId },
    });
    if (!existing) {
      throw new NotFoundException(`User ${targetId} tidak ditemukan.`);
    }

    const passwordHash = await bcrypt.hash(dto.newTemporaryPassword.trim(), 10);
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
    return { deleted: true, id: targetId };
  }
}
