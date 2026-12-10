import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';

const WINDOW_MS = 60_000;
const MAX_LOGIN_ATTEMPTS_PER_MINUTE = 8;

export function extractClientIp(req: {
  ip?: string;
  socket?: { remoteAddress?: string };
  headers?: Record<string, string | string[] | undefined>;
}): string {
  const cfIp = req.headers?.['cf-connecting-ip'];
  const cfRaw = Array.isArray(cfIp) ? cfIp[0] : cfIp?.split(',')[0]?.trim();
  const forwarded = req.headers?.['x-forwarded-for'];
  const forwardedRaw = Array.isArray(forwarded)
    ? forwarded[0]
    : forwarded?.split(',')[0]?.trim();
  const raw =
    cfRaw ||
    forwardedRaw ||
    req.ip ||
    req.socket?.remoteAddress ||
    'unknown';
  return raw.replace(/^::ffff:/, '');
}

export function extractUserAgent(req: {
  headers?: Record<string, string | string[] | undefined>;
}): string {
  const ua = req.headers?.['user-agent'];
  if (Array.isArray(ua)) return (ua[0] || '').trim().slice(0, 500);
  return (ua || '').trim().slice(0, 500);
}

@Injectable()
export class LoginRateLimitGuard implements CanActivate {
  private readonly ipAttempts = new Map<string, number[]>();

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      ip?: string;
      socket?: { remoteAddress?: string };
      headers?: Record<string, string | string[] | undefined>;
    }>();
    const ip = extractClientIp(req);
    const now = Date.now();

    if (this.ipAttempts.size > 2000) {
      for (const [key, timestamps] of this.ipAttempts.entries()) {
        const active = timestamps.filter((ts) => now - ts < WINDOW_MS);
        if (active.length === 0) {
          this.ipAttempts.delete(key);
        } else {
          this.ipAttempts.set(key, active);
        }
      }
    }

    const recent = (this.ipAttempts.get(ip) || []).filter(
      (ts) => now - ts < WINDOW_MS
    );

    if (recent.length >= MAX_LOGIN_ATTEMPTS_PER_MINUTE) {
      this.ipAttempts.set(ip, recent);
      throw new HttpException(
        'Terlalu banyak percobaan masuk. Coba lagi dalam 1 menit.',
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    recent.push(now);
    this.ipAttempts.set(ip, recent);
    return true;
  }
}
