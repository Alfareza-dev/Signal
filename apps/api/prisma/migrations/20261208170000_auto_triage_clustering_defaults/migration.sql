-- AlterTable
ALTER TABLE "WorkspaceSetting"
ALTER COLUMN "clusteringSimilarityThreshold" SET DEFAULT 0.52;

UPDATE "WorkspaceSetting"
SET "clusteringSimilarityThreshold" = 0.52
WHERE id = 'default' AND "clusteringSimilarityThreshold" = 0.72;

-- AlterTable
ALTER TABLE "Finding"
ADD COLUMN IF NOT EXISTS "suggestedStatus" "FindingStatusEnum",
ADD COLUMN IF NOT EXISTS "suggestionConfidence" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "suggestionReason" TEXT;
