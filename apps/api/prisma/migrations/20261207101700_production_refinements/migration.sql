-- AlterTable
ALTER TABLE "ThresholdConfig" ADD COLUMN     "autoArchiveBelowThreshold" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "enabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "passwordResetCodeExpiresAt" TIMESTAMP(3),
ADD COLUMN     "passwordResetCodeHash" TEXT;

-- AlterTable
ALTER TABLE "WorkspaceSetting" DROP COLUMN "apifyApiToken",
DROP COLUMN "scraperProvider",
ALTER COLUMN "llmProvider" SET DEFAULT 'claude';

UPDATE "WorkspaceSetting"
SET "llmProvider" = 'claude'
WHERE "llmProvider" NOT IN ('claude', 'openrouter', 'custom-openai');

