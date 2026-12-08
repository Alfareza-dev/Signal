import './config/env';
import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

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
