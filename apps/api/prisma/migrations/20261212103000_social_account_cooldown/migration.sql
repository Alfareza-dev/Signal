-- AlterTable
ALTER TABLE "SocialScraperAccount" ADD COLUMN IF NOT EXISTS "cooldownUntil" TIMESTAMP(3);
ALTER TABLE "SocialScraperAccount" ADD COLUMN IF NOT EXISTS "consecutiveFailures" INTEGER NOT NULL DEFAULT 0;
