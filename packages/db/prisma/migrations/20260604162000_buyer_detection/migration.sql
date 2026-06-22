-- AlterTable
ALTER TABLE "Content" ADD COLUMN     "channelTitle" TEXT,
ADD COLUMN     "commentCount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "durationSec" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastSyncedAt" TIMESTAMP(3),
ADD COLUMN     "likeCount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "thumbnailUrl" TEXT,
ADD COLUMN     "viewCount" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "YouTubeComment" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "contentId" TEXT NOT NULL,
    "youtubeCommentId" TEXT NOT NULL,
    "parentCommentId" TEXT,
    "authorChannelId" TEXT NOT NULL,
    "authorDisplayName" TEXT NOT NULL,
    "authorProfileImageUrl" TEXT,
    "textOriginal" TEXT NOT NULL,
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3),
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "analysisStatus" TEXT NOT NULL DEFAULT 'pending',
    "analysisError" TEXT,
    "analysisTextHash" TEXT,

    CONSTRAINT "YouTubeComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuyerDetectionAnalysis" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "classification" TEXT NOT NULL DEFAULT 'neutral',
    "leadScore" INTEGER NOT NULL DEFAULT 0,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "sentiment" TEXT NOT NULL DEFAULT 'neutral',
    "urgency" INTEGER NOT NULL DEFAULT 0,
    "commercialInterest" INTEGER NOT NULL DEFAULT 0,
    "likelihood" INTEGER NOT NULL DEFAULT 0,
    "keywords" JSONB NOT NULL,
    "reasoning" JSONB NOT NULL,
    "modelName" TEXT NOT NULL,
    "textHash" TEXT NOT NULL,
    "isVerifiedCustomer" BOOLEAN NOT NULL DEFAULT false,
    "verificationSource" TEXT,
    "analyzedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BuyerDetectionAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuyerDetectionCache" (
    "id" TEXT NOT NULL,
    "textHash" TEXT NOT NULL,
    "normalizedText" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "leadScore" INTEGER NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "sentiment" TEXT NOT NULL,
    "urgency" INTEGER NOT NULL,
    "commercialInterest" INTEGER NOT NULL,
    "likelihood" INTEGER NOT NULL,
    "keywords" JSONB NOT NULL,
    "reasoning" JSONB NOT NULL,
    "modelName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BuyerDetectionCache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuyerDetectionProfile" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "authorChannelId" TEXT NOT NULL,
    "authorDisplayName" TEXT NOT NULL,
    "authorProfileImageUrl" TEXT,
    "totalComments" INTEGER NOT NULL DEFAULT 0,
    "analyzedComments" INTEGER NOT NULL DEFAULT 0,
    "buyerIntentComments" INTEGER NOT NULL DEFAULT 0,
    "highIntentComments" INTEGER NOT NULL DEFAULT 0,
    "warmLeadComments" INTEGER NOT NULL DEFAULT 0,
    "negativeComments" INTEGER NOT NULL DEFAULT 0,
    "bestClassification" TEXT NOT NULL DEFAULT 'neutral',
    "leadScore" INTEGER NOT NULL DEFAULT 0,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "latestCommentAt" TIMESTAMP(3),
    "lastAnalyzedAt" TIMESTAMP(3),
    "topKeywords" JSONB NOT NULL,
    "latestReasoning" JSONB NOT NULL,
    "isVerifiedCustomer" BOOLEAN NOT NULL DEFAULT false,
    "verificationSource" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BuyerDetectionProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "YouTubeComment_workspaceId_contentId_publishedAt_idx" ON "YouTubeComment"("workspaceId", "contentId", "publishedAt");

-- CreateIndex
CREATE INDEX "YouTubeComment_workspaceId_authorChannelId_idx" ON "YouTubeComment"("workspaceId", "authorChannelId");

-- CreateIndex
CREATE INDEX "YouTubeComment_workspaceId_analysisStatus_idx" ON "YouTubeComment"("workspaceId", "analysisStatus");

-- CreateIndex
CREATE UNIQUE INDEX "YouTubeComment_workspaceId_youtubeCommentId_key" ON "YouTubeComment"("workspaceId", "youtubeCommentId");

-- CreateIndex
CREATE UNIQUE INDEX "BuyerDetectionAnalysis_commentId_key" ON "BuyerDetectionAnalysis"("commentId");

-- CreateIndex
CREATE INDEX "BuyerDetectionAnalysis_workspaceId_classification_leadScore_idx" ON "BuyerDetectionAnalysis"("workspaceId", "classification", "leadScore");

-- CreateIndex
CREATE INDEX "BuyerDetectionAnalysis_workspaceId_analyzedAt_idx" ON "BuyerDetectionAnalysis"("workspaceId", "analyzedAt");

-- CreateIndex
CREATE INDEX "BuyerDetectionAnalysis_workspaceId_textHash_idx" ON "BuyerDetectionAnalysis"("workspaceId", "textHash");

-- CreateIndex
CREATE UNIQUE INDEX "BuyerDetectionCache_textHash_key" ON "BuyerDetectionCache"("textHash");

-- CreateIndex
CREATE INDEX "BuyerDetectionProfile_workspaceId_leadScore_idx" ON "BuyerDetectionProfile"("workspaceId", "leadScore");

-- CreateIndex
CREATE INDEX "BuyerDetectionProfile_workspaceId_bestClassification_idx" ON "BuyerDetectionProfile"("workspaceId", "bestClassification");

-- CreateIndex
CREATE INDEX "BuyerDetectionProfile_workspaceId_latestCommentAt_idx" ON "BuyerDetectionProfile"("workspaceId", "latestCommentAt");

-- CreateIndex
CREATE UNIQUE INDEX "BuyerDetectionProfile_workspaceId_authorChannelId_key" ON "BuyerDetectionProfile"("workspaceId", "authorChannelId");

-- AddForeignKey
ALTER TABLE "YouTubeComment" ADD CONSTRAINT "YouTubeComment_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YouTubeComment" ADD CONSTRAINT "YouTubeComment_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerDetectionAnalysis" ADD CONSTRAINT "BuyerDetectionAnalysis_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerDetectionAnalysis" ADD CONSTRAINT "BuyerDetectionAnalysis_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "YouTubeComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerDetectionProfile" ADD CONSTRAINT "BuyerDetectionProfile_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
