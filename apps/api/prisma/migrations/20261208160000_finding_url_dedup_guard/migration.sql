-- Enforce per-version URL deduplication for external scraped/imported findings
-- while preserving empty or local synthetic referenceUrl markers.
CREATE UNIQUE INDEX IF NOT EXISTS "Finding_versionId_referenceUrl_key"
ON "Finding"("versionId", "referenceUrl")
WHERE btrim("referenceUrl") <> '' AND "referenceUrl" NOT LIKE 'local://%';
