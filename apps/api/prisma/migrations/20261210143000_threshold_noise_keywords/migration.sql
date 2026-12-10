-- Add customizable noise keywords blocklist to ThresholdConfig
ALTER TABLE "ThresholdConfig" ADD COLUMN IF NOT EXISTS "noiseKeywords" JSONB NOT NULL DEFAULT '[]';
