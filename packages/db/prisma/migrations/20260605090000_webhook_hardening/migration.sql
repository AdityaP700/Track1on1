-- Phase 0 webhook hardening: raw event log, provider secrets, and DB-level
-- conversion idempotency guard.

ALTER TABLE "Conversion" ADD COLUMN "externalEventId" TEXT;

CREATE UNIQUE INDEX "Conversion_externalEventId_key" ON "Conversion"("externalEventId");

CREATE TABLE "WebhookEvent" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "providerEventId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'received',
  "payload" JSONB NOT NULL,
  "error" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),

  CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IntegrationSecret" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "signingSecret" TEXT NOT NULL,
  "enabledEvents" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "allowUnsigned" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "IntegrationSecret_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WebhookEvent_workspaceId_provider_providerEventId_key"
  ON "WebhookEvent"("workspaceId", "provider", "providerEventId");

CREATE INDEX "WebhookEvent_workspaceId_provider_receivedAt_idx"
  ON "WebhookEvent"("workspaceId", "provider", "receivedAt");

CREATE INDEX "WebhookEvent_workspaceId_status_receivedAt_idx"
  ON "WebhookEvent"("workspaceId", "status", "receivedAt");

CREATE UNIQUE INDEX "IntegrationSecret_workspaceId_provider_key"
  ON "IntegrationSecret"("workspaceId", "provider");

ALTER TABLE "WebhookEvent"
  ADD CONSTRAINT "WebhookEvent_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "IntegrationSecret"
  ADD CONSTRAINT "IntegrationSecret_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
