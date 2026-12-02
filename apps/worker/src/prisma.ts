import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

export async function connectPrismaSafely(): Promise<boolean> {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
    console.log('[worker:db] PostgreSQL connected.');
    return true;
  } catch (err) {
    console.warn(
      '[worker:db] PostgreSQL belum terhubung, berjalan dalam mode offline-ready.',
      err instanceof Error ? err.message : ''
    );
    return false;
  }
}
