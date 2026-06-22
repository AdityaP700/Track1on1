import { prisma } from 'track1on1-db';
import type { PlatformType } from 'track1on1-db';

/**
 * Plan + usage enforcement. Tiers and limits mirror the public pricing page
 * (Pro / Max / Agency). `-1` means unlimited. DM limits are per platform.
 *
 * Enforcement is hard-block: write-time actions throw PlanLimitError (HTTP 402)
 * when a workspace is over its quota. The one exception is click metering in the
 * redirect hot path — the redirect always succeeds; only event *capture* stops
 * once the monthly click quota is exhausted (breaking a creator's link would be
 * worse than dropping an analytics row).
 */

export type DmPlatform = 'instagram' | 'twitter' | 'reddit' | 'linkedin';

export interface PlanLimits {
  key: string;
  name: string;
  priceUsd: number;
  maxYoutube: number;
  maxInstagram: number;
  maxTwitter: number;
  maxReddit: number;
  maxLinkedin: number;
  maxClicksPerMonth: number;
  maxSmartLinks: number;
  maxTeamMembers: number;
  dmMonthlyLimit: number;
  queuePriority: number;
  whiteLabel: boolean;
  customDomains: boolean;
  multiClient: boolean;
}

export const PLAN_SEEDS: PlanLimits[] = [
  {
    key: 'starter',
    name: 'Pro',
    priceUsd: 149,
    maxYoutube: 1,
    maxInstagram: 1,
    maxTwitter: 1,
    maxReddit: 1,
    maxLinkedin: 0,
    maxClicksPerMonth: 5000,
    maxSmartLinks: 150,
    maxTeamMembers: 3,
    dmMonthlyLimit: 15000,
    queuePriority: 10,
    whiteLabel: false,
    customDomains: false,
    multiClient: false,
  },
  {
    key: 'pro',
    name: 'Max',
    priceUsd: 298,
    maxYoutube: 3,
    maxInstagram: 2,
    maxTwitter: 2,
    maxReddit: 3,
    maxLinkedin: 2,
    maxClicksPerMonth: 25000,
    maxSmartLinks: 350,
    maxTeamMembers: 10,
    dmMonthlyLimit: 30000,
    queuePriority: 5,
    whiteLabel: false,
    customDomains: false,
    multiClient: false,
  },
  {
    key: 'agency',
    name: 'Agency / Enterprise',
    priceUsd: 908,
    maxYoutube: -1,
    maxInstagram: -1,
    maxTwitter: -1,
    maxReddit: -1,
    maxLinkedin: -1,
    maxClicksPerMonth: 100000,
    maxSmartLinks: 2000,
    maxTeamMembers: 20,
    dmMonthlyLimit: 45000,
    queuePriority: 1,
    whiteLabel: true,
    customDomains: true,
    multiClient: true,
  },
];

const STARTER = PLAN_SEEDS[0];

export class PlanLimitError extends Error {
  readonly status = 402;
  constructor(
    readonly code: string,
    message: string,
    readonly limit?: number,
    readonly current?: number,
  ) {
    super(message);
    this.name = 'PlanLimitError';
  }
}

/** Idempotent: upsert the three pricing tiers. Safe to call on boot. */
export async function ensurePlansSeeded(): Promise<void> {
  for (const seed of PLAN_SEEDS) {
    const { key, ...rest } = seed;
    await prisma.plan.upsert({
      where: { key },
      update: rest,
      create: { key, ...rest },
    });
  }
}

export async function getWorkspacePlan(workspaceId: string): Promise<PlanLimits> {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { plan: true, planKey: true },
  });
  const plan = workspace?.plan;
  if (!plan) {
    // Fall back to the seed constants if the Plan row isn't present yet
    // (e.g. before the seed runs) so enforcement still has sane defaults.
    return PLAN_SEEDS.find((p) => p.key === (workspace?.planKey ?? 'starter')) ?? STARTER;
  }
  return {
    key: plan.key,
    name: plan.name,
    priceUsd: Number(plan.priceUsd),
    maxYoutube: plan.maxYoutube,
    maxInstagram: plan.maxInstagram,
    maxTwitter: plan.maxTwitter,
    maxReddit: plan.maxReddit,
    maxLinkedin: plan.maxLinkedin,
    maxClicksPerMonth: plan.maxClicksPerMonth,
    maxSmartLinks: plan.maxSmartLinks,
    maxTeamMembers: plan.maxTeamMembers,
    dmMonthlyLimit: plan.dmMonthlyLimit,
    queuePriority: plan.queuePriority,
    whiteLabel: plan.whiteLabel,
    customDomains: plan.customDomains,
    multiClient: plan.multiClient,
  };
}

/** Current monthly bucket as "YYYY-MM" (UTC). */
export function currentPeriod(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

const DM_COLUMN: Record<DmPlatform, 'dmsInstagram' | 'dmsTwitter' | 'dmsReddit' | 'dmsLinkedin'> = {
  instagram: 'dmsInstagram',
  twitter: 'dmsTwitter',
  reddit: 'dmsReddit',
  linkedin: 'dmsLinkedin',
};

async function getOrCreateUsage(workspaceId: string, period = currentPeriod()) {
  return prisma.workspaceUsage.upsert({
    where: { workspaceId_period: { workspaceId, period } },
    update: {},
    create: { workspaceId, period },
  });
}

function unlimited(limit: number): boolean {
  return limit < 0;
}

/* --------------------------------- DMs --------------------------------- */

export async function assertWithinDmLimit(workspaceId: string, platform: DmPlatform): Promise<void> {
  const plan = await getWorkspacePlan(workspaceId);
  if (unlimited(plan.dmMonthlyLimit)) return;
  const usage = await getOrCreateUsage(workspaceId);
  const sent = usage[DM_COLUMN[platform]];
  if (sent >= plan.dmMonthlyLimit) {
    throw new PlanLimitError(
      'dm_monthly_limit',
      `Monthly ${platform} DM limit reached for the ${plan.name} plan (${plan.dmMonthlyLimit}). Upgrade to send more.`,
      plan.dmMonthlyLimit,
      sent,
    );
  }
}

export async function incrementDm(workspaceId: string, platform: DmPlatform): Promise<void> {
  const period = currentPeriod();
  await getOrCreateUsage(workspaceId, period);
  await prisma.workspaceUsage.update({
    where: { workspaceId_period: { workspaceId, period } },
    data: { [DM_COLUMN[platform]]: { increment: 1 } },
  });
}

/* ------------------------------- Clicks -------------------------------- */

/**
 * True if the workspace still has click quota this month. Read-only (no upsert)
 * so it's cheap on the redirect hot path; a missing usage row counts as 0.
 */
export async function hasClickQuota(workspaceId: string): Promise<boolean> {
  const plan = await getWorkspacePlan(workspaceId);
  if (unlimited(plan.maxClicksPerMonth)) return true;
  const usage = await prisma.workspaceUsage.findUnique({
    where: { workspaceId_period: { workspaceId, period: currentPeriod() } },
    select: { clicks: true },
  });
  return (usage?.clicks ?? 0) < plan.maxClicksPerMonth;
}

export async function incrementClicks(workspaceId: string, by = 1): Promise<void> {
  const period = currentPeriod();
  await getOrCreateUsage(workspaceId, period);
  await prisma.workspaceUsage.update({
    where: { workspaceId_period: { workspaceId, period } },
    data: { clicks: { increment: by } },
  });
}

/* ----------------------------- Smart links ----------------------------- */

export async function assertCanCreateSmartLink(workspaceId: string): Promise<void> {
  const plan = await getWorkspacePlan(workspaceId);
  if (unlimited(plan.maxSmartLinks)) return;
  const count = await prisma.smartLink.count({ where: { workspaceId } });
  if (count >= plan.maxSmartLinks) {
    throw new PlanLimitError(
      'smart_link_limit',
      `Smart Link limit reached for the ${plan.name} plan (${plan.maxSmartLinks}). Upgrade for more.`,
      plan.maxSmartLinks,
      count,
    );
  }
}

/* ------------------------------ Accounts ------------------------------- */

const ACCOUNT_LIMIT_FIELD: Partial<Record<PlatformType, keyof PlanLimits>> = {
  YOUTUBE: 'maxYoutube',
  INSTAGRAM: 'maxInstagram',
  TWITTER: 'maxTwitter',
  REDDIT: 'maxReddit',
  LINKEDIN: 'maxLinkedin',
};

/**
 * Enforce per-platform connected-account caps. `currentCount` is the number of
 * accounts already connected for that platform (caller supplies it because the
 * source of truth varies — ContentSource for YouTube, Zernio metadata for the
 * social platforms).
 */
export async function assertCanConnectAccount(
  workspaceId: string,
  platform: PlatformType,
  currentCount: number,
): Promise<void> {
  const field = ACCOUNT_LIMIT_FIELD[platform];
  if (!field) return; // platform isn't account-limited
  const plan = await getWorkspacePlan(workspaceId);
  const limit = plan[field] as number;
  if (unlimited(limit)) return;
  if (currentCount >= limit) {
    throw new PlanLimitError(
      'account_limit',
      `${platform} account limit reached for the ${plan.name} plan (${limit}). Upgrade to connect more.`,
      limit,
      currentCount,
    );
  }
}

/* -------------------------------- Team --------------------------------- */

/* ----------------------------- Tier gating ----------------------------- */

export const PLAN_RANK: Record<string, number> = { starter: 0, pro: 1, agency: 2 };

/** Throw 402 unless the workspace's plan is at least `minKey` (starter<pro<agency). */
export async function assertMinTier(workspaceId: string, minKey: 'pro' | 'agency'): Promise<void> {
  const plan = await getWorkspacePlan(workspaceId);
  const have = PLAN_RANK[plan.key] ?? 0;
  const need = PLAN_RANK[minKey] ?? 99;
  if (have < need) {
    throw new PlanLimitError(
      'tier_required',
      `This feature requires the ${minKey} plan or higher (current: ${plan.name}). Upgrade to use it.`,
    );
  }
}

/** Throw 402 unless the workspace's plan enables a boolean feature flag. */
export async function assertPlanFlag(
  workspaceId: string,
  flag: 'whiteLabel' | 'customDomains' | 'multiClient',
): Promise<void> {
  const plan = await getWorkspacePlan(workspaceId);
  if (!plan[flag]) {
    throw new PlanLimitError('feature_not_in_plan', `This feature is not included in the ${plan.name} plan. Upgrade to enable it.`);
  }
}

export async function assertCanAddMember(workspaceId: string): Promise<void> {
  const plan = await getWorkspacePlan(workspaceId);
  if (unlimited(plan.maxTeamMembers)) return;
  const [members, pendingInvites] = await Promise.all([
    prisma.member.count({ where: { workspaceId } }),
    prisma.invite.count({ where: { workspaceId, acceptedAt: null } }),
  ]);
  const used = members + pendingInvites;
  if (used >= plan.maxTeamMembers) {
    throw new PlanLimitError(
      'team_member_limit',
      `Team member limit reached for the ${plan.name} plan (${plan.maxTeamMembers}). Upgrade to invite more.`,
      plan.maxTeamMembers,
      used,
    );
  }
}
