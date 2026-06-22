-- Exit-intent popups: behavior-targeted popups fired by the on-site tracker.
CREATE TABLE "ExitPopup" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "minWatchPct" INTEGER NOT NULL DEFAULT 0,
    "maxWatchPct" INTEGER NOT NULL DEFAULT 100,
    "headline" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "ctaText" TEXT NOT NULL,
    "ctaUrl" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExitPopup_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ExitPopup_workspaceId_isActive_priority_idx" ON "ExitPopup"("workspaceId", "isActive", "priority");

ALTER TABLE "ExitPopup" ADD CONSTRAINT "ExitPopup_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
