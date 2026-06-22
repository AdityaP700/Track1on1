ALTER TABLE "ContentSource"
  ADD COLUMN "provider" TEXT,
  ADD COLUMN "providerAccountId" TEXT,
  ADD COLUMN "providerProfileId" TEXT,
  ADD COLUMN "providerUsername" TEXT,
  ADD COLUMN "metadata" JSONB;

ALTER TABLE "Content" ADD COLUMN "contentSourceId" TEXT;

CREATE TABLE "ContentAnalyticsSnapshot" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "contentId" TEXT,
  "contentSourceId" TEXT,
  "provider" TEXT NOT NULL,
  "providerAccountId" TEXT,
  "platform" "PlatformType" NOT NULL,
  "externalContentId" TEXT,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "views" BIGINT NOT NULL DEFAULT 0,
  "impressions" BIGINT NOT NULL DEFAULT 0,
  "reach" BIGINT NOT NULL DEFAULT 0,
  "watchTimeSeconds" BIGINT NOT NULL DEFAULT 0,
  "likes" BIGINT NOT NULL DEFAULT 0,
  "comments" BIGINT NOT NULL DEFAULT 0,
  "shares" BIGINT NOT NULL DEFAULT 0,
  "followers" BIGINT NOT NULL DEFAULT 0,
  "profileLinkTaps" BIGINT NOT NULL DEFAULT 0,
  "raw" JSONB,
  "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ContentAnalyticsSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ContentSource_workspaceId_provider_providerAccountId_idx" ON "ContentSource"("workspaceId", "provider", "providerAccountId");
CREATE INDEX "Content_contentSourceId_idx" ON "Content"("contentSourceId");
CREATE UNIQUE INDEX "ContentAnalyticsSnapshot_workspaceId_provider_providerAccountId_externalContentId_periodStart_periodEnd_key"
  ON "ContentAnalyticsSnapshot"("workspaceId", "provider", "providerAccountId", "externalContentId", "periodStart", "periodEnd");
CREATE INDEX "ContentAnalyticsSnapshot_workspaceId_platform_periodStart_idx" ON "ContentAnalyticsSnapshot"("workspaceId", "platform", "periodStart");
CREATE INDEX "ContentAnalyticsSnapshot_contentId_periodStart_idx" ON "ContentAnalyticsSnapshot"("contentId", "periodStart");
CREATE INDEX "ContentAnalyticsSnapshot_contentSourceId_periodStart_idx" ON "ContentAnalyticsSnapshot"("contentSourceId", "periodStart");

ALTER TABLE "Content"
  ADD CONSTRAINT "Content_contentSourceId_fkey" FOREIGN KEY ("contentSourceId") REFERENCES "ContentSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ContentAnalyticsSnapshot"
  ADD CONSTRAINT "ContentAnalyticsSnapshot_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ContentAnalyticsSnapshot"
  ADD CONSTRAINT "ContentAnalyticsSnapshot_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ContentAnalyticsSnapshot"
  ADD CONSTRAINT "ContentAnalyticsSnapshot_contentSourceId_fkey" FOREIGN KEY ("contentSourceId") REFERENCES "ContentSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;
