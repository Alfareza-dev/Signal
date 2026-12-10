-- AlterTable
ALTER TABLE "WorkspaceSetting" ALTER COLUMN "aiMaxQuotesPerRun" SET DEFAULT 0;
UPDATE "WorkspaceSetting" SET "aiMaxQuotesPerRun" = 0;
