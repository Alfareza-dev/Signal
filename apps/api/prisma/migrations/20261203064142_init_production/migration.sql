-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "FindingStatusEnum" AS ENUM ('raw', 'pain', 'workaround', 'positive', 'noise');

-- CreateEnum
CREATE TYPE "DiscussionSenderEnum" AS ENUM ('user', 'ai');

-- CreateEnum
CREATE TYPE "DiscussionMessageTypeEnum" AS ENUM ('note', 'ai_chat');

-- CreateEnum
CREATE TYPE "MoscowCategoryEnum" AS ENUM ('must', 'should', 'could', 'wont');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "passwordResetRequestedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkspaceSetting" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "strictZeroAI" BOOLEAN NOT NULL DEFAULT false,
    "localClusteringModel" TEXT NOT NULL DEFAULT 'minilm-l12-v2',
    "clusteringSimilarityThreshold" DOUBLE PRECISION NOT NULL DEFAULT 0.72,
    "clusteringConcurrency" INTEGER NOT NULL DEFAULT 1,
    "llmProvider" TEXT NOT NULL DEFAULT 'gemini-flash-lite',
    "apiKey" TEXT NOT NULL DEFAULT '',
    "llmBaseUrl" TEXT NOT NULL DEFAULT '',
    "llmModelName" TEXT NOT NULL DEFAULT '',
    "ollamaBaseUrl" TEXT NOT NULL DEFAULT 'http://localhost:11434',
    "temperature" DOUBLE PRECISION NOT NULL DEFAULT 0.2,
    "synthesisLanguage" TEXT NOT NULL DEFAULT 'id',
    "strictStructuredJson" BOOLEAN NOT NULL DEFAULT true,
    "monthlyTokenCap" INTEGER NOT NULL DEFAULT 20000,
    "quotaWarningPct" INTEGER NOT NULL DEFAULT 80,
    "blockOnQuotaFull" BOOLEAN NOT NULL DEFAULT true,
    "maxQuotesPerCall" INTEGER NOT NULL DEFAULT 35,
    "maxOutputTokens" INTEGER NOT NULL DEFAULT 1500,
    "enableCache" BOOLEAN NOT NULL DEFAULT true,
    "cacheTtl" TEXT NOT NULL DEFAULT '30d',
    "cacheHits" INTEGER NOT NULL DEFAULT 0,
    "enabledSources" JSONB NOT NULL,
    "scraperProvider" TEXT NOT NULL DEFAULT 'builtin',
    "apifyApiToken" TEXT NOT NULL DEFAULT '',
    "sessionCookies" JSONB NOT NULL DEFAULT '{}',
    "maxItemsPerScrape" INTEGER NOT NULL DEFAULT 50,
    "requestDelayMs" INTEGER NOT NULL DEFAULT 800,
    "maxRetries" INTEGER NOT NULL DEFAULT 3,
    "proxyEndpoint" TEXT NOT NULL DEFAULT '',
    "rotateUserAgent" BOOLEAN NOT NULL DEFAULT true,
    "schedulerTimezone" TEXT NOT NULL DEFAULT 'Asia/Jakarta',
    "schedulerDefaultTime" TEXT NOT NULL DEFAULT '09:00',
    "separateJournalFromEmpathy" BOOLEAN NOT NULL DEFAULT true,
    "autoHighlightKeywords" BOOLEAN NOT NULL DEFAULT true,
    "humanTalkAccuracyTarget" INTEGER NOT NULL DEFAULT 80,
    "pdfPaperSize" TEXT NOT NULL DEFAULT 'A4',
    "pdfSections" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ThresholdConfig" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "scoreThreshold" INTEGER NOT NULL DEFAULT 10,
    "parameters" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ThresholdConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonitoredAccount" (
    "id" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastChecked" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MonitoredAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "activeVersionId" TEXT,
    "farmingPresets" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResearchVersion" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "keywordQuery" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "researchNotes" TEXT NOT NULL DEFAULT '',
    "isAiStale" BOOLEAN NOT NULL DEFAULT false,
    "schedule" JSONB,
    "aiObjective" TEXT,
    "aiExtraContext" TEXT,
    "brief" JSONB,
    "finalReport" JSONB,
    "stickyNotes" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResearchVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Keyword" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "operator" TEXT,
    "sources" JSONB NOT NULL,
    "schedule" JSONB,
    "totalScraped" INTEGER NOT NULL DEFAULT 0,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Keyword_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Finding" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "keywordId" TEXT,
    "keywordLabel" TEXT NOT NULL DEFAULT '',
    "quote" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "referenceUrl" TEXT NOT NULL DEFAULT '',
    "score" INTEGER NOT NULL DEFAULT 0,
    "status" "FindingStatusEnum" NOT NULL DEFAULT 'raw',
    "labels" JSONB NOT NULL,
    "empathyQuadrant" TEXT,
    "isMentionCollection" BOOLEAN NOT NULL DEFAULT false,
    "interactions" INTEGER NOT NULL DEFAULT 0,
    "likes" INTEGER NOT NULL DEFAULT 0,
    "shares" INTEGER NOT NULL DEFAULT 0,
    "comments" INTEGER NOT NULL DEFAULT 0,
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "hasMedia" BOOLEAN NOT NULL DEFAULT false,
    "isDirectTag" BOOLEAN NOT NULL DEFAULT false,
    "mentionedAccount" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Finding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cluster" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "theme" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "findingIds" JSONB NOT NULL,
    "frequency" INTEGER NOT NULL DEFAULT 0,
    "selected" BOOLEAN NOT NULL DEFAULT true,
    "isManual" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Cluster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtractedPoint" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "suggestedMoscow" TEXT NOT NULL DEFAULT 'Must-Have',
    "evidenceIds" JSONB NOT NULL,
    "validationStatus" TEXT NOT NULL DEFAULT 'pending',
    "editedTitle" TEXT,
    "editedDescription" TEXT,
    "decisionNote" TEXT,
    "moscowRevisionApplied" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtractedPoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscussionMessage" (
    "id" TEXT NOT NULL,
    "pointId" TEXT NOT NULL,
    "sender" "DiscussionSenderEnum" NOT NULL,
    "messageType" "DiscussionMessageTypeEnum" NOT NULL DEFAULT 'note',
    "text" TEXT NOT NULL,
    "suggestedRevision" JSONB,
    "applied" BOOLEAN NOT NULL DEFAULT false,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "tokensUsed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscussionMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MoscowItem" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" "MoscowCategoryEnum" NOT NULL,
    "sourceType" TEXT NOT NULL DEFAULT 'Manual',
    "sourcePointId" TEXT,
    "notes" TEXT,
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MoscowItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiInsightCache" (
    "id" TEXT NOT NULL,
    "cacheKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "tokensSaved" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiInsightCache_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "MonitoredAccount_handle_key" ON "MonitoredAccount"("handle");

-- CreateIndex
CREATE INDEX "ResearchVersion_projectId_idx" ON "ResearchVersion"("projectId");

-- CreateIndex
CREATE INDEX "Keyword_versionId_idx" ON "Keyword"("versionId");

-- CreateIndex
CREATE INDEX "Finding_versionId_idx" ON "Finding"("versionId");

-- CreateIndex
CREATE INDEX "Finding_keywordId_idx" ON "Finding"("keywordId");

-- CreateIndex
CREATE UNIQUE INDEX "Finding_versionId_code_key" ON "Finding"("versionId", "code");

-- CreateIndex
CREATE INDEX "Cluster_versionId_idx" ON "Cluster"("versionId");

-- CreateIndex
CREATE INDEX "ExtractedPoint_versionId_idx" ON "ExtractedPoint"("versionId");

-- CreateIndex
CREATE INDEX "DiscussionMessage_pointId_idx" ON "DiscussionMessage"("pointId");

-- CreateIndex
CREATE INDEX "MoscowItem_versionId_idx" ON "MoscowItem"("versionId");

-- CreateIndex
CREATE UNIQUE INDEX "AiInsightCache_cacheKey_key" ON "AiInsightCache"("cacheKey");

-- AddForeignKey
ALTER TABLE "ResearchVersion" ADD CONSTRAINT "ResearchVersion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Keyword" ADD CONSTRAINT "Keyword_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ResearchVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ResearchVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cluster" ADD CONSTRAINT "Cluster_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ResearchVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedPoint" ADD CONSTRAINT "ExtractedPoint_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ResearchVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscussionMessage" ADD CONSTRAINT "DiscussionMessage_pointId_fkey" FOREIGN KEY ("pointId") REFERENCES "ExtractedPoint"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MoscowItem" ADD CONSTRAINT "MoscowItem_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ResearchVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

