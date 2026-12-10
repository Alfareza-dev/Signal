import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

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
