-- AlterTable
ALTER TABLE "Project" ADD COLUMN "ownerId" TEXT;

-- CreateIndex
CREATE INDEX "Project_ownerId_idx" ON "Project"("ownerId");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill any legacy projects with NULL ownerId to earliest super_admin (or earliest user)
UPDATE "Project"
SET "ownerId" = (
  SELECT "id"
  FROM "User"
  ORDER BY CASE WHEN "role" = 'super_admin' THEN 0 ELSE 1 END, "createdAt" ASC
  LIMIT 1
)
WHERE "ownerId" IS NULL;
