-- AlterTable
ALTER TABLE "Keyword" ADD COLUMN     "targetPerChannel" INTEGER NOT NULL DEFAULT 25,
ADD COLUMN     "timeoutSeconds" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN     "syncStartedAt" TIMESTAMP(3);
