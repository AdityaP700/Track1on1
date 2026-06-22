import { prisma } from 'track1on1-db';
import {
  isZernioConfigured,
  createCommentAutomation,
  getCommentAutomation,
  listCommentAutomations,
  updateCommentAutomation,
  deleteCommentAutomation,
  ZernioError,
} from './zernio.js';

/**
 * Bridges a Track1on1 DMCampaign to a Zernio comment-to-DM automation.
 *
 * Zernio natively watches comments on Instagram/Facebook and DMs the commenter,
 * so for those platforms we register one automation per campaign rather than
 * handling each comment ourselves. The campaign's keywords + first keyword's
 * reply message (plus any attached tracking link) become the automation config.
 *
 * Only Instagram is wired today (Facebook shares the same Zernio capability and
 * can be enabled the same way). Other platforms are no-ops here — they fall back
 * to the manual webhook path or are simply unsupported for auto-DM.
 */

const AUTOMATION_PLATFORMS = new Set(['INSTAGRAM', 'FACEBOOK']);

function resolveZernioProfileAndAccount(
  metadata: unknown,
  platform: string,
): { profileId: string | null; accountId: string | null } {
  const meta = metadata as {
    profileId?: string;
    accounts?: Array<{ platform: string; accountId: string }>;
  } | null;
  const profileId = meta?.profileId ?? null;
  const accountId =
    meta?.accounts?.find((a) => a.platform.toLowerCase() === platform.toLowerCase())?.accountId ?? null;
  return { profileId, accountId };
}

export interface DmAutomationSyncResult {
  status: 'created' | 'updated' | 'skipped';
  automationId?: string;
  reason?: string;
}

function samePost(left?: string | null, right?: string | null) {
  return (left ?? '') === (right ?? '');
}

async function findExistingAutomation(input: {
  profileId: string;
  accountId: string;
  platformPostId?: string | null;
}) {
  const automations = await listCommentAutomations({ profileId: input.profileId, accountId: input.accountId });
  return automations.find((automation) => {
    const automationAccountId = automation.accountId ?? (automation as { account?: { _id?: string; id?: string } }).account?._id ?? (automation as { account?: { _id?: string; id?: string } }).account?.id;
    if (automationAccountId && automationAccountId !== input.accountId) return false;
    return samePost(automation.platformPostId, input.platformPostId);
  }) ?? null;
}

/**
 * Create or update the Zernio automation backing a campaign. Idempotent: if the
 * campaign already has a zernioAutomationId we PATCH it, otherwise we POST a new
 * one and persist the id. Never throws — returns a skip reason instead so a
 * campaign still saves even when Zernio isn't configured/connected.
 */
export async function syncCampaignAutomation(campaignId: string): Promise<DmAutomationSyncResult> {
  const campaign = await prisma.dMCampaign.findUnique({
    where: { id: campaignId },
    include: { keywords: true },
  });
  if (!campaign) return { status: 'skipped', reason: 'campaign_not_found' };

  if (!AUTOMATION_PLATFORMS.has(campaign.platform)) {
    return { status: 'skipped', reason: 'platform_unsupported' };
  }
  if (!isZernioConfigured()) {
    return { status: 'skipped', reason: 'zernio_unconfigured' };
  }
  if (campaign.keywords.length === 0) {
    return { status: 'skipped', reason: 'no_keywords' };
  }

  const connection = await prisma.integrationConnection.findFirst({
    where: { workspaceId: campaign.workspaceId, provider: 'zernio', status: 'connected' },
    select: { metadata: true },
  });
  const { profileId, accountId } = resolveZernioProfileAndAccount(connection?.metadata, campaign.platform);
  if (!profileId || !accountId) {
    return { status: 'skipped', reason: 'no_connected_account' };
  }

  // Compose the DM body from the first keyword's reply + its tracking link.
  const primary = campaign.keywords[0];
  const dmMessage = primary.linkAttached
    ? `${primary.replyMessage}\n\n${primary.linkAttached}`
    : primary.replyMessage;
  const keywords = campaign.keywords.map((k) => k.keyword);

  try {
    if (campaign.zernioAutomationId) {
      const current = await getCommentAutomation(campaign.zernioAutomationId).catch(() => null);
      if (!current) {
        await prisma.dMCampaign.update({
          where: { id: campaign.id },
          data: { zernioAutomationId: null },
        });
      } else {
      await updateCommentAutomation(campaign.zernioAutomationId, {
        keywords,
        dmMessage,
        isActive: campaign.isActive,
      });
      return { status: 'updated', automationId: campaign.zernioAutomationId };
      }
    }

    const existing = await findExistingAutomation({
      profileId,
      accountId,
      platformPostId: campaign.platformPostId,
    });
    if (existing?._id) {
      await updateCommentAutomation(existing._id, {
        keywords,
        dmMessage,
        isActive: campaign.isActive,
      });
      await prisma.dMCampaign.update({
        where: { id: campaign.id },
        data: { zernioAutomationId: existing._id },
      });
      return { status: 'updated', automationId: existing._id };
    }

    const automation = await createCommentAutomation({
      profileId,
      accountId,
      name: campaign.name,
      dmMessage,
      keywords,
      platformPostId: campaign.platformPostId ?? undefined,
      isActive: campaign.isActive,
    });
    await prisma.dMCampaign.update({
      where: { id: campaign.id },
      data: { zernioAutomationId: automation._id },
    });
    return { status: 'created', automationId: automation._id };
  } catch (error) {
    if (error instanceof ZernioError && error.status === 409) {
      try {
        const existing = await findExistingAutomation({
          profileId,
          accountId,
          platformPostId: campaign.platformPostId,
        });
        if (existing?._id) {
          await updateCommentAutomation(existing._id, {
            keywords,
            dmMessage,
            isActive: campaign.isActive,
          });
          await prisma.dMCampaign.update({
            where: { id: campaign.id },
            data: { zernioAutomationId: existing._id },
          });
          return { status: 'updated', automationId: existing._id };
        }
      } catch (conflictRecoveryError) {
        console.error(`DM automation conflict recovery failed for campaign ${campaign.id}:`, conflictRecoveryError);
      }
    }
    const reason = error instanceof ZernioError ? `zernio_${error.status ?? 'error'}` : 'zernio_error';
    console.error(`DM automation sync failed for campaign ${campaign.id}:`, error);
    return { status: 'skipped', reason };
  }
}

/** Remove the Zernio automation backing a campaign, if any. Never throws. */
export async function teardownCampaignAutomation(zernioAutomationId: string | null | undefined): Promise<void> {
  if (!zernioAutomationId || !isZernioConfigured()) return;
  try {
    await deleteCommentAutomation(zernioAutomationId);
  } catch (error) {
    console.error(`Failed to delete Zernio automation ${zernioAutomationId}:`, error);
  }
}
