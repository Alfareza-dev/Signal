import './config/env';
import { PrismaClient } from '@prisma/client';

function resolvePooledDatabaseUrl(
  rawUrl = process.env.DATABASE_URL,
  defaultLimit = 8,
  defaultTimeout = 20
): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const url = new URL(rawUrl);
    if (!url.searchParams.has('connection_limit')) {
      const envLimit = Number.parseInt(
        process.env.PRISMA_CONNECTION_LIMIT || '',
        10
      );
      const limit =
        Number.isFinite(envLimit) && envLimit > 0 ? envLimit : defaultLimit;
      url.searchParams.set('connection_limit', String(limit));
    }
    if (!url.searchParams.has('pool_timeout')) {
      const envTimeout = Number.parseInt(
        process.env.PRISMA_POOL_TIMEOUT || '',
        10
      );
      const timeout =
        Number.isFinite(envTimeout) && envTimeout > 0
          ? envTimeout
          : defaultTimeout;
      url.searchParams.set('pool_timeout', String(timeout));
    }
    return url.toString();
  } catch {
    return rawUrl;
  }
}

const pooledUrl = resolvePooledDatabaseUrl();
export const prisma = new PrismaClient(
  pooledUrl ? { datasources: { db: { url: pooledUrl } } } : undefined
);

export function isMissingSchemaTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (code === 'P2021') return true;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('does not exist in the current database') ||
    msg.includes('relation') && msg.includes('does not exist')
  );
}

export async function connectPrismaSafely(): Promise<boolean> {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
    console.log('[worker:db] PostgreSQL connected.');
    try {
      await prisma.$queryRaw`SELECT 1 FROM "WorkspaceSetting" LIMIT 1`;
    } catch (schemaErr) {
      if (isMissingSchemaTableError(schemaErr)) {
        console.warn(
          '[worker:db] Tabel database belum dimigrasi ("WorkspaceSetting" belum ada). Jalankan di root: pnpm db:migrate && pnpm db:seed'
        );
      }
    }
    return true;
  } catch (err) {
    console.warn(
      '[worker:db] PostgreSQL belum terhubung, berjalan dalam mode offline-ready.',
      err instanceof Error ? err.message : ''
    );
    return false;
  }
}
