-- Split sentiment label from active analysis participation flag cleanly and preserve existing valid findings
ALTER TABLE "Finding" ADD COLUMN IF NOT EXISTS "sentimentLabel" TEXT;
ALTER TABLE "Finding" ADD COLUMN IF NOT EXISTS "isIncludedInAnalysis" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Finding"
SET
  "sentimentLabel" = CASE
    WHEN "status" = 'pain' THEN 'pain'
    WHEN "status" = 'workaround' THEN 'workaround'
    WHEN "status" = 'positive' THEN 'positive'
    ELSE "sentimentLabel"
  END,
  "isIncludedInAnalysis" = CASE
    WHEN "status" IN ('pain', 'workaround', 'positive') THEN true
    ELSE false
  END;

CREATE INDEX IF NOT EXISTS "Finding_versionId_isIncludedInAnalysis_idx"
  ON "Finding"("versionId", "isIncludedInAnalysis");
