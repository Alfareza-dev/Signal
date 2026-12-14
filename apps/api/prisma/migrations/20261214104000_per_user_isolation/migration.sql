-- Add per-user ownership columns cleanly and backfill existing data to primary Super Admin
ALTER TABLE "WorkspaceSetting" ADD COLUMN IF NOT EXISTS "userId" TEXT;
ALTER TABLE "ThresholdConfig" ADD COLUMN IF NOT EXISTS "userId" TEXT;
ALTER TABLE "SocialScraperAccount" ADD COLUMN IF NOT EXISTS "userId" TEXT;
ALTER TABLE "MonitoredAccount" ADD COLUMN IF NOT EXISTS "userId" TEXT;
ALTER TABLE "AiInsightCache" ADD COLUMN IF NOT EXISTS "userId" TEXT;

DO $$
DECLARE
  primary_admin_id TEXT;
BEGIN
  SELECT id INTO primary_admin_id
  FROM "User"
  WHERE role = 'super_admin'
  ORDER BY "createdAt" ASC
  LIMIT 1;

  IF primary_admin_id IS NULL THEN
    SELECT id INTO primary_admin_id
    FROM "User"
    ORDER BY "createdAt" ASC
    LIMIT 1;
  END IF;

  IF primary_admin_id IS NOT NULL THEN
    UPDATE "Project" SET "ownerId" = primary_admin_id WHERE "ownerId" IS NULL;
    UPDATE "WorkspaceSetting" SET "userId" = primary_admin_id WHERE "userId" IS NULL;
    UPDATE "ThresholdConfig" SET "userId" = primary_admin_id WHERE "userId" IS NULL;
    UPDATE "SocialScraperAccount" SET "userId" = primary_admin_id WHERE "userId" IS NULL;
    UPDATE "MonitoredAccount" SET "userId" = primary_admin_id WHERE "userId" IS NULL;
    UPDATE "AiInsightCache" SET "userId" = primary_admin_id WHERE "userId" IS NULL;
  ELSE
    DELETE FROM "Project" WHERE "ownerId" IS NULL;
    DELETE FROM "WorkspaceSetting" WHERE "userId" IS NULL;
    DELETE FROM "ThresholdConfig" WHERE "userId" IS NULL;
    DELETE FROM "SocialScraperAccount" WHERE "userId" IS NULL;
    DELETE FROM "MonitoredAccount" WHERE "userId" IS NULL;
    DELETE FROM "AiInsightCache" WHERE "userId" IS NULL;
  END IF;
END $$;

ALTER TABLE "Project" ALTER COLUMN "ownerId" SET NOT NULL;
ALTER TABLE "WorkspaceSetting" ALTER COLUMN "userId" SET NOT NULL;
ALTER TABLE "ThresholdConfig" ALTER COLUMN "userId" SET NOT NULL;
ALTER TABLE "SocialScraperAccount" ALTER COLUMN "userId" SET NOT NULL;
ALTER TABLE "MonitoredAccount" ALTER COLUMN "userId" SET NOT NULL;
ALTER TABLE "AiInsightCache" ALTER COLUMN "userId" SET NOT NULL;

DROP INDEX IF EXISTS "SocialScraperAccount_platform_label_key";
DROP INDEX IF EXISTS "SocialScraperAccount_platform_active_status_idx";
DROP INDEX IF EXISTS "MonitoredAccount_platform_handle_key";
DROP INDEX IF EXISTS "AiInsightCache_cacheKey_key";

CREATE UNIQUE INDEX IF NOT EXISTS "WorkspaceSetting_userId_key" ON "WorkspaceSetting"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "ThresholdConfig_userId_key" ON "ThresholdConfig"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "MonitoredAccount_userId_platform_handle_key" ON "MonitoredAccount"("userId", "platform", "handle");
CREATE INDEX IF NOT EXISTS "MonitoredAccount_userId_active_idx" ON "MonitoredAccount"("userId", "active");
CREATE UNIQUE INDEX IF NOT EXISTS "SocialScraperAccount_userId_platform_label_key" ON "SocialScraperAccount"("userId", "platform", "label");
CREATE INDEX IF NOT EXISTS "SocialScraperAccount_userId_platform_active_status_idx" ON "SocialScraperAccount"("userId", "platform", "active", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "AiInsightCache_userId_cacheKey_key" ON "AiInsightCache"("userId", "cacheKey");
CREATE INDEX IF NOT EXISTS "AiInsightCache_userId_idx" ON "AiInsightCache"("userId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkspaceSetting_userId_fkey') THEN
    ALTER TABLE "WorkspaceSetting" ADD CONSTRAINT "WorkspaceSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ThresholdConfig_userId_fkey') THEN
    ALTER TABLE "ThresholdConfig" ADD CONSTRAINT "ThresholdConfig_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'MonitoredAccount_userId_fkey') THEN
    ALTER TABLE "MonitoredAccount" ADD CONSTRAINT "MonitoredAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SocialScraperAccount_userId_fkey') THEN
    ALTER TABLE "SocialScraperAccount" ADD CONSTRAINT "SocialScraperAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AiInsightCache_userId_fkey') THEN
    ALTER TABLE "AiInsightCache" ADD CONSTRAINT "AiInsightCache_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
