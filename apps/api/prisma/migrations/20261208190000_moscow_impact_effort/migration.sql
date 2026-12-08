-- AlterTable
ALTER TABLE "MoscowItem" ADD COLUMN     "impactLevel" TEXT,
ADD COLUMN     "effortLevel" TEXT;

-- CreateIndex
CREATE INDEX "MoscowItem_sourcePointId_idx" ON "MoscowItem"("sourcePointId");
