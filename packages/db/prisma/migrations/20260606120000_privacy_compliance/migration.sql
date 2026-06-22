-- Privacy & compliance layer: opt-out suppression list, data-subject requests,
-- and a disconnect timestamp on ContentSource to drive the 7-day YouTube purge.

ALTER TABLE "ContentSource" ADD COLUMN "disconnectedAt" TIMESTAMP(3);

CREATE TABLE "PrivacyOptOut" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectValue" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PrivacyOptOut_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PrivacyOptOut_workspaceId_subjectType_subjectValue_key" ON "PrivacyOptOut"("workspaceId", "subjectType", "subjectValue");
CREATE INDEX "PrivacyOptOut_workspaceId_subjectType_idx" ON "PrivacyOptOut"("workspaceId", "subjectType");

ALTER TABLE "PrivacyOptOut" ADD CONSTRAINT "PrivacyOptOut_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PrivacyRequest" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectValue" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'received',
    "resultJson" JSONB,
    "note" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "PrivacyRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PrivacyRequest_workspaceId_status_requestedAt_idx" ON "PrivacyRequest"("workspaceId", "status", "requestedAt");
CREATE INDEX "PrivacyRequest_workspaceId_kind_idx" ON "PrivacyRequest"("workspaceId", "kind");

ALTER TABLE "PrivacyRequest" ADD CONSTRAINT "PrivacyRequest_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
