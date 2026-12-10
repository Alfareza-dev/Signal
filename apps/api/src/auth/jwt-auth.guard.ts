import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { getRequiredJwtSecret } from './jwt-secret';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    @Optional() private readonly prisma?: PrismaService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const authHeader: string | undefined = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Token autentikasi tidak ditemukan.');
    }

    const token = authHeader.slice(7).trim();
    let payload: {
      sub?: string;
      email?: string;
      name?: string;
      role?: string;
      sid?: string;
    };
    try {
      payload = await this.jwtService.verifyAsync(token, {
        secret: getRequiredJwtSecret(),
      });
    } catch {
      throw new UnauthorizedException('Token tidak valid atau kedaluwarsa.');
    }

    if (this.prisma && payload?.sub) {
      let user: { id: string; isBanned?: boolean } | null = null;
      try {
        user = await this.prisma.user.findUnique({
          where: { id: String(payload.sub) },
          select: { id: true, isBanned: true },
        });
      } catch (err) {
        const code = (err as { code?: unknown })?.code;
        if (code !== 'P2022') {
          throw err;
        }
        user = await this.prisma.user.findUnique({
          where: { id: String(payload.sub) },
          select: { id: true },
        });
      }

      if (!user) {
        throw new UnauthorizedException('Sesi pengguna tidak ditemukan.');
      }
      if (user.isBanned === true) {
        throw new UnauthorizedException(
          'Akun ini telah dinonaktifkan oleh Admin.'
        );
      }

      if (payload.sid) {
        const session = await this.prisma.userSession.findFirst({
          where: { id: String(payload.sid), userId: user.id },
          select: { id: true, revokedAt: true, lastActiveAt: true },
        });
        if (!session || session.revokedAt !== null) {
          throw new UnauthorizedException(
            'Sesi perangkat ini telah berakhir atau dicabut. Silakan login kembali.'
          );
        }

        const FIVE_MINUTES_MS = 5 * 60 * 1000;
        if (Date.now() - session.lastActiveAt.getTime() >= FIVE_MINUTES_MS) {
          this.prisma.userSession
            .update({
              where: { id: session.id },
              data: { lastActiveAt: new Date() },
            })
            .catch(() => undefined);
        }
      }
    }

    req.user = payload;
    return true;
  }
}
