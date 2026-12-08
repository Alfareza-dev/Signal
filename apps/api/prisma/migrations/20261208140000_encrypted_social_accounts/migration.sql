-- CreateTable
CREATE TABLE "SocialScraperAccount" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sessionEnc" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'needs_login',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastUsedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialScraperAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SocialScraperAccount_platform_label_key" ON "SocialScraperAccount"("platform", "label");

-- CreateIndex
CREATE INDEX "SocialScraperAccount_platform_active_status_idx" ON "SocialScraperAccount"("platform", "active", "status");
