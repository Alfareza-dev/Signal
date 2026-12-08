-- AlterTable
ALTER TABLE "Keyword" ADD COLUMN     "syncStatus" TEXT NOT NULL DEFAULT 'idle',
ADD COLUMN     "lastSyncReport" JSONB NOT NULL DEFAULT '[]';
