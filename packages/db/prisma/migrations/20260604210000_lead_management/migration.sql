-- AlterTable
ALTER TABLE "BuyerDetectionProfile" ADD COLUMN     "compositeScore" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "contactedAt" TIMESTAMP(3),
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "outreachStatus" TEXT NOT NULL DEFAULT 'new',
ADD COLUMN     "ownerName" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "LeadList" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadListMember" (
    "id" TEXT NOT NULL,
    "listId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadListMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadVerification" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "authorChannelId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'verified',
    "externalId" TEXT,
    "email" TEXT,
    "revenueUsd" DECIMAL(10,2),
    "metadata" JSONB,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadActivity" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "profileId" TEXT,
    "authorChannelId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "detail" TEXT,
    "actor" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeadList_workspaceId_updatedAt_idx" ON "LeadList"("workspaceId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LeadList_workspaceId_name_key" ON "LeadList"("workspaceId", "name");

-- CreateIndex
CREATE INDEX "LeadListMember_profileId_idx" ON "LeadListMember"("profileId");

-- CreateIndex
CREATE UNIQUE INDEX "LeadListMember_listId_profileId_key" ON "LeadListMember"("listId", "profileId");

-- CreateIndex
CREATE INDEX "LeadVerification_workspaceId_source_idx" ON "LeadVerification"("workspaceId", "source");

-- CreateIndex
CREATE INDEX "LeadVerification_profileId_idx" ON "LeadVerification"("profileId");

-- CreateIndex
CREATE INDEX "LeadVerification_workspaceId_authorChannelId_idx" ON "LeadVerification"("workspaceId", "authorChannelId");

-- CreateIndex
CREATE INDEX "LeadActivity_workspaceId_createdAt_idx" ON "LeadActivity"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "LeadActivity_profileId_createdAt_idx" ON "LeadActivity"("profileId", "createdAt");

-- CreateIndex
CREATE INDEX "BuyerDetectionProfile_workspaceId_compositeScore_idx" ON "BuyerDetectionProfile"("workspaceId", "compositeScore");

-- CreateIndex
CREATE INDEX "BuyerDetectionProfile_workspaceId_outreachStatus_idx" ON "BuyerDetectionProfile"("workspaceId", "outreachStatus");

-- AddForeignKey
ALTER TABLE "LeadList" ADD CONSTRAINT "LeadList_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadListMember" ADD CONSTRAINT "LeadListMember_listId_fkey" FOREIGN KEY ("listId") REFERENCES "LeadList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadListMember" ADD CONSTRAINT "LeadListMember_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "BuyerDetectionProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadVerification" ADD CONSTRAINT "LeadVerification_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadVerification" ADD CONSTRAINT "LeadVerification_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "BuyerDetectionProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "BuyerDetectionProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

