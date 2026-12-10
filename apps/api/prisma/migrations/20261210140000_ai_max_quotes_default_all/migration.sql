-- Ensure earlier Finding & WorkspaceSetting AI columns exist cleanly on databases updated via migrate deploy
ALTER TABLE "Finding"
  ADD COLUMN IF NOT EXISTS "empathyCleanedQuote" TEXT,
  ADD COLUMN IF NOT EXISTS "empathyInsight" TEXT,
  ADD COLUMN IF NOT EXISTS "empathySource" TEXT;

ALTER TABLE "WorkspaceSetting"
  ADD COLUMN IF NOT EXISTS "aiIncludeRawFindings" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "aiMaxQuotesPerRun" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "aiProviderMode" TEXT NOT NULL DEFAULT 'local_heuristic',
  ADD COLUMN IF NOT EXISTS "cloudAiVendor" TEXT NOT NULL DEFAULT 'gemini',
  ADD COLUMN IF NOT EXISTS "localApiKey" TEXT NOT NULL DEFAULT '';

-- Set aiMaxQuotesPerRun default & existing rows to 0 (Semua)
ALTER TABLE "WorkspaceSetting" ALTER COLUMN "aiMaxQuotesPerRun" SET DEFAULT 0;
UPDATE "WorkspaceSetting" SET "aiMaxQuotesPerRun" = 0;
