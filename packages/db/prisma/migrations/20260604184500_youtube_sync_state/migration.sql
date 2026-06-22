-- CreateTable
CREATE TABLE "YouTubeSyncState" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "contentId" TEXT NOT NULL,
    "externalVideoId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'idle',
    "syncMode" TEXT NOT NULL DEFAULT 'incremental',
    "nextPageToken" TEXT,
    "lastStartedAt" TIMESTAMP(3),
    "lastCompletedAt" TIMESTAMP(3),
    "lastPageSyncedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "pagesSynced" INTEGER NOT NULL DEFAULT 0,
    "commentsSynced" INTEGER NOT NULL DEFAULT 0,
    "createdComments" INTEGER NOT NULL DEFAULT 0,
    "updatedComments" INTEGER NOT NULL DEFAULT 0,
    "unchangedComments" INTEGER NOT NULL DEFAULT 0,
    "totalReportedComments" BIGINT NOT NULL DEFAULT 0,
    "exhaustedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "YouTubeSyncState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "YouTubeSyncState_contentId_key" ON "YouTubeSyncState"("contentId");

-- CreateIndex
CREATE UNIQUE INDEX "YouTubeSyncState_workspaceId_externalVideoId_key" ON "YouTubeSyncState"("workspaceId", "externalVideoId");

-- CreateIndex
CREATE INDEX "YouTubeSyncState_workspaceId_status_lastPageSyncedAt_idx" ON "YouTubeSyncState"("workspaceId", "status", "lastPageSyncedAt");

-- CreateIndex
CREATE INDEX "YouTubeSyncState_workspaceId_syncMode_updatedAt_idx" ON "YouTubeSyncState"("workspaceId", "syncMode", "updatedAt");

-- AddForeignKey
ALTER TABLE "YouTubeSyncState" ADD CONSTRAINT "YouTubeSyncState_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YouTubeSyncState" ADD CONSTRAINT "YouTubeSyncState_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;
