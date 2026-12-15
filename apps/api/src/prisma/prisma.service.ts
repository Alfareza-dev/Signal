import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

function resolvePooledDatabaseUrl(
  rawUrl = process.env.DATABASE_URL,
  defaultLimit = 15,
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

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const url = resolvePooledDatabaseUrl();
    super(url ? { datasources: { db: { url } } } : undefined);
  }

  async onModuleInit() {
    try {
      await this.$connect();
      try {
        await this.$queryRaw`SELECT 1 FROM "WorkspaceSetting" LIMIT 1`;
        await this.$executeRawUnsafe(
          'ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "isBanned" BOOLEAN NOT NULL DEFAULT false'
        ).catch(() => undefined);
        await this.$executeRawUnsafe(
          'ALTER TABLE "ThresholdConfig" ADD COLUMN IF NOT EXISTS "noiseKeywords" JSONB NOT NULL DEFAULT \'[]\''
        ).catch(() => undefined);
        await this.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "UserSession" (
            "id" TEXT NOT NULL,
            "userId" TEXT NOT NULL,
            "deviceLabel" TEXT NOT NULL,
            "userAgent" TEXT NOT NULL DEFAULT '',
            "ipAddress" TEXT NOT NULL DEFAULT 'unknown',
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "revokedAt" TIMESTAMP(3),
            CONSTRAINT "UserSession_pkey" PRIMARY KEY ("id")
          )
        `).catch(() => undefined);
      } catch (schemaErr) {
        const msg =
          schemaErr instanceof Error ? schemaErr.message : String(schemaErr);
        const code = (schemaErr as { code?: unknown })?.code;
        if (
          code === 'P2021' ||
          msg.includes('does not exist in the current database') ||
          (msg.includes('relation') && msg.includes('does not exist'))
        ) {
          this.logger.warn(
            'Tabel database belum dimigrasi. Jalankan "pnpm db:migrate && pnpm db:seed" pada direktori root.'
          );
        }
      }
    } catch {
      this.logger.warn(
        'Database belum terhubung, berjalan dalam mode offline-ready'
      );
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
