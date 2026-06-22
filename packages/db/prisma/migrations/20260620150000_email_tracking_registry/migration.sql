-- Durable Trackkit-style email tracking registry.

CREATE TABLE "EmailCampaign" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "contentId" TEXT,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "expectedRecipients" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'active',
  "completedAt" TIMESTAMP(3),
  "archivedAt" TIMESTAMP(3),
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "EmailCampaign_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EmailMessage" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "campaignId" TEXT,
  "contentId" TEXT,
  "smartLinkId" TEXT,
  "tokenHash" TEXT NOT NULL,
  "recipientEmail" TEXT,
  "recipientEmailHash" TEXT,
  "subject" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'registered',
  "firstOpenedAt" TIMESTAMP(3),
  "lastOpenedAt" TIMESTAMP(3),
  "openCount" INTEGER NOT NULL DEFAULT 0,
  "firstClickedAt" TIMESTAMP(3),
  "lastClickedAt" TIMESTAMP(3),
  "clickCount" INTEGER NOT NULL DEFAULT 0,
  "bouncedAt" TIMESTAMP(3),
  "bounceReason" TEXT,
  "expiresAt" TIMESTAMP(3),
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "EmailMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EmailTrackedLink" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "smartLinkId" TEXT,
  "linkKey" TEXT NOT NULL,
  "linkText" TEXT,
  "destinationUrl" TEXT NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "firstClickedAt" TIMESTAMP(3),
  "lastClickedAt" TIMESTAMP(3),
  "clickCount" INTEGER NOT NULL DEFAULT 0,
  "uniqueClicks" INTEGER NOT NULL DEFAULT 0,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "EmailTrackedLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailMessage_tokenHash_key" ON "EmailMessage"("tokenHash");
CREATE UNIQUE INDEX "EmailTrackedLink_messageId_linkKey_key" ON "EmailTrackedLink"("messageId", "linkKey");

CREATE INDEX "EmailCampaign_workspaceId_status_idx" ON "EmailCampaign"("workspaceId", "status");
CREATE INDEX "EmailCampaign_workspaceId_contentId_idx" ON "EmailCampaign"("workspaceId", "contentId");
CREATE INDEX "EmailMessage_workspaceId_campaignId_idx" ON "EmailMessage"("workspaceId", "campaignId");
CREATE INDEX "EmailMessage_workspaceId_contentId_idx" ON "EmailMessage"("workspaceId", "contentId");
CREATE INDEX "EmailMessage_workspaceId_recipientEmailHash_idx" ON "EmailMessage"("workspaceId", "recipientEmailHash");
CREATE INDEX "EmailMessage_workspaceId_status_idx" ON "EmailMessage"("workspaceId", "status");
CREATE INDEX "EmailTrackedLink_workspaceId_messageId_idx" ON "EmailTrackedLink"("workspaceId", "messageId");
CREATE INDEX "EmailTrackedLink_workspaceId_smartLinkId_idx" ON "EmailTrackedLink"("workspaceId", "smartLinkId");

ALTER TABLE "EmailCampaign" ADD CONSTRAINT "EmailCampaign_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailCampaign" ADD CONSTRAINT "EmailCampaign_contentId_fkey"
  FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_campaignId_fkey"
  FOREIGN KEY ("campaignId") REFERENCES "EmailCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_contentId_fkey"
  FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_smartLinkId_fkey"
  FOREIGN KEY ("smartLinkId") REFERENCES "SmartLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EmailTrackedLink" ADD CONSTRAINT "EmailTrackedLink_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailTrackedLink" ADD CONSTRAINT "EmailTrackedLink_messageId_fkey"
  FOREIGN KEY ("messageId") REFERENCES "EmailMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailTrackedLink" ADD CONSTRAINT "EmailTrackedLink_smartLinkId_fkey"
  FOREIGN KEY ("smartLinkId") REFERENCES "SmartLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;
