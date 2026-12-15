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

const AUTH_CACHE_TTL_MS = 20_000;
const AUTH_CACHE_MAX_ENTRIES = 2000;
const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

interface CachedAuthState {
  userId: string;
  sid?: string;
  lastActiveAt: number;
  expiresAt: number;
}

const authStateCache = new Map<string, CachedAuthState>();

export function invalidateAuthSessionCache(sessionId: string): void {
  if (!sessionId) return;
  for (const [key, entry] of authStateCache) {
    if (entry.sid === sessionId) {
      authStateCache.delete(key);
    }
  }
}

export function invalidateAuthUserCache(userId: string): void {
  if (!userId) return;
  for (const [key, entry] of authStateCache) {
    if (entry.userId === userId) {
      authStateCache.delete(key);
    }
  }
}

function setCachedAuthState(key: string, entry: CachedAuthState): void {
  if (!authStateCache.has(key) && authStateCache.size >= AUTH_CACHE_MAX_ENTRIES) {
    const oldestKey = authStateCache.keys().next().value;
    if (oldestKey) {
      authStateCache.delete(oldestKey);
    }
  }
  authStateCache.set(key, entry);
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    @Optional() private readonly prisma?: PrismaService
  ) {}

  private touchSessionIfDue(entry: CachedAuthState): void {
    if (!this.prisma || !entry.sid) return;
    const now = Date.now();
    if (now - entry.lastActiveAt < SESSION_TOUCH_INTERVAL_MS) return;

    // Advance cached timestamp eagerly so concurrent bursts only issue one write.
    entry.lastActiveAt = now;
    this.prisma.userSession
      .update({
        where: { id: entry.sid },
        data: { lastActiveAt: new Date(now) },
      })
      .catch(() => undefined);
  }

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
      const userId = String(payload.sub);
      const sid = payload.sid ? String(payload.sid) : undefined;
      const cacheKey = sid ? `sid:${userId}:${sid}` : `uid:${userId}`;
      const cached = authStateCache.get(cacheKey);
      const now = Date.now();

      if (cached && cached.expiresAt > now) {
        this.touchSessionIfDue(cached);
        req.user = payload;
        return true;
      }

      if (cached) {
        authStateCache.delete(cacheKey);
      }

      if (sid) {
        let session: {
          id: string;
          revokedAt: Date | null;
          lastActiveAt: Date;
          user: { id: string; isBanned?: boolean };
        } | null = null;
        try {
          session = await this.prisma.userSession.findFirst({
            where: { id: sid, userId },
            select: {
              id: true,
              revokedAt: true,
              lastActiveAt: true,
              user: { select: { id: true, isBanned: true } },
            },
          });
        } catch (err) {
          const code = (err as { code?: unknown })?.code;
          if (code !== 'P2022') {
            throw err;
          }
          session = await this.prisma.userSession.findFirst({
            where: { id: sid, userId },
            select: {
              id: true,
              revokedAt: true,
              lastActiveAt: true,
              user: { select: { id: true } },
            },
          });
        }

        if (!session || !session.user || session.revokedAt !== null) {
          throw new UnauthorizedException(
            'Sesi perangkat ini telah berakhir atau dicabut. Silakan login kembali.'
          );
        }
        if (session.user.isBanned === true) {
          throw new UnauthorizedException(
            'Akun ini telah dinonaktifkan oleh Admin.'
          );
        }

        const entry: CachedAuthState = {
          userId,
          sid: session.id,
          lastActiveAt: session.lastActiveAt.getTime(),
          expiresAt: Date.now() + AUTH_CACHE_TTL_MS,
        };
        setCachedAuthState(cacheKey, entry);
        this.touchSessionIfDue(entry);
      } else {
        let user: { id: string; isBanned?: boolean } | null = null;
        try {
          user = await this.prisma.user.findUnique({
            where: { id: userId },
            select: { id: true, isBanned: true },
          });
        } catch (err) {
          const code = (err as { code?: unknown })?.code;
          if (code !== 'P2022') {
            throw err;
          }
          user = await this.prisma.user.findUnique({
            where: { id: userId },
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

        setCachedAuthState(cacheKey, {
          userId,
          lastActiveAt: 0,
          expiresAt: Date.now() + AUTH_CACHE_TTL_MS,
        });
      }
    }

    req.user = payload;
    return true;
  }
}
