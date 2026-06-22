CREATE TYPE "IntegrationState" AS ENUM (
  'DISCONNECTED',
  'CONNECTED',
  'TRIGGERS_DEPLOYING',
  'WAITING_FOR_FIRST_EVENT',
  'ACTIVE',
  'ERROR'
);

ALTER TABLE "WebhookEvent"
  ADD COLUMN IF NOT EXISTS "providerAccountId" TEXT;

ALTER TABLE "IntegrationConnection"
  ADD COLUMN IF NOT EXISTS "integrationState" "IntegrationState" NOT NULL DEFAULT 'DISCONNECTED',
  ADD COLUMN IF NOT EXISTS "triggerDeploymentAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "triggerDeploymentStatus" TEXT,
  ADD COLUMN IF NOT EXISTS "firstEventAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastEventAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastSuccessfulEventAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastErrorAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastErrorMessage" TEXT,
  ADD COLUMN IF NOT EXISTS "lastWebhookProviderEventId" TEXT;

UPDATE "IntegrationConnection"
SET "integrationState" = CASE
  WHEN "status" = 'disconnected' THEN 'DISCONNECTED'::"IntegrationState"
  WHEN "status" = 'error' OR "setupStatus" = 'failed' THEN 'ERROR'::"IntegrationState"
  WHEN "status" = 'connected' AND "setupStatus" = 'configured' THEN 'WAITING_FOR_FIRST_EVENT'::"IntegrationState"
  WHEN "status" = 'connected' THEN 'WAITING_FOR_FIRST_EVENT'::"IntegrationState"
  ELSE 'DISCONNECTED'::"IntegrationState"
END
WHERE "integrationState" = 'DISCONNECTED'::"IntegrationState";

CREATE UNIQUE INDEX IF NOT EXISTS "WebhookEvent_provider_providerAccountId_providerEventId_key"
  ON "WebhookEvent"("provider", "providerAccountId", "providerEventId");

CREATE INDEX IF NOT EXISTS "WebhookEvent_provider_providerAccountId_receivedAt_idx"
  ON "WebhookEvent"("provider", "providerAccountId", "receivedAt");

CREATE INDEX IF NOT EXISTS "IntegrationConnection_workspaceId_integrationState_idx"
  ON "IntegrationConnection"("workspaceId", "integrationState");
