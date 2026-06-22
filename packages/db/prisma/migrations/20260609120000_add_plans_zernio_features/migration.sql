-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN     "planKey" TEXT NOT NULL DEFAULT 'starter';

-- CreateTable
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceUsd" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "maxYoutube" INTEGER NOT NULL DEFAULT 1,
    "maxInstagram" INTEGER NOT NULL DEFAULT 1,
    "maxTwitter" INTEGER NOT NULL DEFAULT 1,
    "maxReddit" INTEGER NOT NULL DEFAULT 1,
    "maxLinkedin" INTEGER NOT NULL DEFAULT 0,
    "maxClicksPerMonth" INTEGER NOT NULL DEFAULT 5000,
    "maxSmartLinks" INTEGER NOT NULL DEFAULT 150,
    "maxTeamMembers" INTEGER NOT NULL DEFAULT 3,
    "dmMonthlyLimit" INTEGER NOT NULL DEFAULT 15000,
    "queuePriority" INTEGER NOT NULL DEFAULT 10,
    "whiteLabel" BOOLEAN NOT NULL DEFAULT false,
    "customDomains" BOOLEAN NOT NULL DEFAULT false,
    "multiClient" BOOLEAN NOT NULL DEFAULT false,
    "features" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkspaceUsage" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "dmsInstagram" INTEGER NOT NULL DEFAULT 0,
    "dmsTwitter" INTEGER NOT NULL DEFAULT 0,
    "dmsReddit" INTEGER NOT NULL DEFAULT 0,
    "dmsLinkedin" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invite" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'MEMBER',
    "token" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomDomain" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "verificationToken" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomDomain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetitorChannel" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "platform" "PlatformType" NOT NULL,
    "handle" TEXT NOT NULL,
    "displayName" TEXT,
    "lastSnapshot" JSONB,
    "lastFetchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompetitorChannel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentOutline" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "platform" "PlatformType",
    "outline" JSONB NOT NULL,
    "model" TEXT NOT NULL DEFAULT 'gpt-4o-mini',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentOutline_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Plan_key_key" ON "Plan"("key");

-- CreateIndex
CREATE INDEX "WorkspaceUsage_workspaceId_idx" ON "WorkspaceUsage"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceUsage_workspaceId_period_key" ON "WorkspaceUsage"("workspaceId", "period");

-- CreateIndex
CREATE UNIQUE INDEX "Invite_token_key" ON "Invite"("token");

-- CreateIndex
CREATE INDEX "Invite_workspaceId_idx" ON "Invite"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Invite_workspaceId_email_key" ON "Invite"("workspaceId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "CustomDomain_domain_key" ON "CustomDomain"("domain");

-- CreateIndex
CREATE INDEX "CustomDomain_workspaceId_idx" ON "CustomDomain"("workspaceId");

-- CreateIndex
CREATE INDEX "CompetitorChannel_workspaceId_idx" ON "CompetitorChannel"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "CompetitorChannel_workspaceId_platform_handle_key" ON "CompetitorChannel"("workspaceId", "platform", "handle");

-- CreateIndex
CREATE INDEX "ContentOutline_workspaceId_idx" ON "ContentOutline"("workspaceId");

-- Seed pricing tiers BEFORE adding the Workspace.planKey FK. Existing Workspace
-- rows default to 'starter', so that key must already exist in Plan or the FK
-- fails. App boot (ensurePlansSeeded) later updates the limit columns to their
-- authoritative values; these rows only need to satisfy the constraint.
INSERT INTO "Plan" ("id", "key", "name", "updatedAt") VALUES
  ('plan_starter', 'starter', 'Starter', CURRENT_TIMESTAMP),
  ('plan_pro', 'pro', 'Pro', CURRENT_TIMESTAMP),
  ('plan_agency', 'agency', 'Agency / Enterprise', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- AddForeignKey
ALTER TABLE "Workspace" ADD CONSTRAINT "Workspace_planKey_fkey" FOREIGN KEY ("planKey") REFERENCES "Plan"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceUsage" ADD CONSTRAINT "WorkspaceUsage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invite" ADD CONSTRAINT "Invite_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomDomain" ADD CONSTRAINT "CustomDomain_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitorChannel" ADD CONSTRAINT "CompetitorChannel_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentOutline" ADD CONSTRAINT "ContentOutline_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

