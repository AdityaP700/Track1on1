import type { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';
import crypto from 'crypto';
import { resolveTxt } from 'node:dns/promises';
import { prisma } from 'track1on1-db';

import config from './config.js';
import {
  getWorkspacePlan,
  assertCanAddMember,
  assertCanCreateSmartLink,
  assertMinTier,
  assertPlanFlag,
  currentPeriod,
  PlanLimitError,
  PLAN_SEEDS,
} from './services/plans.js';
import { verifyClerkBearer, upsertUser } from './services/auth-user.js';
import { generateOutline } from './services/content-outliner.js';
import { snapshotCompetitor } from './services/competitor.js';
import { getVslDropoff } from './services/vsl.js';
import { getBehaviorSummary, getExitIntentByContent } from './services/behavior.js';
import { syncCampaignAutomation, teardownCampaignAutomation } from './services/dm-automation.js';
import {
  isZernioConfigured,
  createPost as zernioCreatePost,
  listPosts as zernioListPosts,
  deletePost as zernioDeletePost,
  listSubreddits as zernioListSubreddits,
  getDailyMetrics as zernioDailyMetrics,
  listAutomationLogs as zernioListAutomationLogs,
  sendConversationMessage as zernioSendDm,
  sendCommentPrivateReply as zernioSendCommentDm,
  type ZernioPlatform,
} from './services/zernio.js';
import { getDMKeywordRevenueStats, getRedditRevenueStats } from 'track1on1-clickhouse';
import { sendTeamInviteEmail } from './services/email.js';
import {
  createCheckoutSession,
  createPortalSession,
  applyBillingEvent,
  verifyAndParseBillingEvent,
  isBillingConfigured,
  BillingError,
  type BillablePlanKey,
} from './services/billing.js';

const SOCIAL_PLATFORMS = ['YOUTUBE', 'INSTAGRAM', 'TWITTER', 'LINKEDIN', 'REDDIT', 'TIKTOK', 'FACEBOOK'] as const;

/** Normalize a typed object into a plain JSON value for Prisma Json columns. */
function asJson(value: unknown): any {
  return JSON.parse(JSON.stringify(value));
}

function trimTrailingSlashes(value: string) {
  return value.replace(/\/+$/, '');
}

function getRequestOrigin(c: Context) {
  const requestUrl = new URL(c.req.url);
  const forwardedProto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim();
  const forwardedHost = c.req.header('x-forwarded-host')?.split(',')[0]?.trim();
  const proto = forwardedProto || requestUrl.protocol.replace(':', '');
  const host = forwardedHost || c.req.header('host') || requestUrl.host;
  return `${proto}://${host}`;
}

function getPublicTrackingOrigin(c: Context) {
  return config.PUBLIC_TRACKING_BASE_URL ? trimTrailingSlashes(config.PUBLIC_TRACKING_BASE_URL) : getRequestOrigin(c);
}

function slugPart(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'link'
  );
}

async function createUniqueSmartLinkSlug(workspaceSlug: string, platform: string, externalId: string) {
  const base = `${slugPart(workspaceSlug)}-${platform.toLowerCase().slice(0, 2)}-${slugPart(externalId)}`;
  let slug = base;

  for (let attempt = 0; attempt < 6; attempt++) {
    const existing = await prisma.smartLink.findUnique({ where: { slug }, select: { id: true } });
    if (!existing) return slug;
    slug = `${base}-${crypto.randomBytes(3).toString('hex')}`;
  }

  return `${base}-${crypto.randomUUID()}`;
}

function buildDmTrackingUrl(
  c: Context,
  workspaceSlug: string,
  linkId: string,
  params: { platform: string; campaignId: string; postId?: string | null },
) {
  const url = new URL(`/l/${encodeURIComponent(workspaceSlug)}/${encodeURIComponent(linkId)}`, getPublicTrackingOrigin(c));
  url.searchParams.set('utm_source', params.platform.toLowerCase());
  url.searchParams.set('utm_medium', 'dm');
  url.searchParams.set('utm_campaign', params.postId ?? params.campaignId);
  if (params.postId) {
    const key = params.platform === 'INSTAGRAM' ? 'ig_post_id' : 'post_id';
    url.searchParams.set(key, params.postId);
  }
  return url.toString();
}

function extractInstagramPostId(value: string | null | undefined) {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const parts = url.pathname.split('/').filter(Boolean);
    const markerIndex = parts.findIndex((part) => ['p', 'reel', 'tv'].includes(part.toLowerCase()));
    if (markerIndex >= 0 && parts[markerIndex + 1]) return parts[markerIndex + 1];
  } catch {
    // Value can be a raw post/reel id.
  }
  return raw.replace(/^@+/, '').replace(/[?#].*$/, '').replace(/^\/+|\/+$/g, '') || null;
}

function instagramPostUrl(postId: string) {
  return `https://www.instagram.com/p/${encodeURIComponent(postId)}/`;
}

async function ensureDmKeywordLink(
  c: Context,
  workspace: { id: string; slug: string },
  campaign: { id: string; platform: string; platformPostId: string | null; name: string },
  keyword: string,
  input: { destinationUrl?: string | null; linkAttached?: string | null; postUrl?: string | null; postTitle?: string | null },
) {
  if (!input.destinationUrl) return input.linkAttached ?? null;

  const postId = extractInstagramPostId(campaign.platformPostId ?? input.postUrl);
  const title = input.postTitle?.trim() || `${campaign.name} ${postId ? `post ${postId}` : 'DM source'}`;
  const content = postId
    ? await prisma.content.upsert({
        where: {
          workspaceId_platform_externalId: {
            workspaceId: workspace.id,
            platform: campaign.platform as any,
            externalId: postId,
          },
        },
        create: {
          workspaceId: workspace.id,
          platform: campaign.platform as any,
          externalId: postId,
          title,
          description: `${campaign.platform.toLowerCase()} comment-to-DM source`,
          url: input.postUrl?.trim() || (campaign.platform === 'INSTAGRAM' ? instagramPostUrl(postId) : ''),
          durationSec: 0,
          publishedAt: new Date(),
        },
        update: {
          title,
          url: input.postUrl?.trim() || undefined,
        },
        select: { id: true, externalId: true },
      })
    : null;

  let link = await prisma.smartLink.findFirst({
    where: {
      workspaceId: workspace.id,
      contentId: content?.id ?? null,
      destination: input.destinationUrl,
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });

  if (!link) {
    await assertCanCreateSmartLink(workspace.id);
    link = await prisma.smartLink.create({
      data: {
        workspaceId: workspace.id,
        contentId: content?.id ?? null,
        slug: await createUniqueSmartLinkSlug(workspace.slug, campaign.platform, content?.externalId ?? `${campaign.id}-${keyword}`),
        destination: input.destinationUrl,
      },
      select: { id: true },
    });
  }

  return buildDmTrackingUrl(c, workspace.slug, link.id, {
    platform: campaign.platform,
    campaignId: campaign.id,
    postId,
  });
}

async function resolveWs(idOrSlug: string) {
  return prisma.workspace.findFirst({
    where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
    select: { id: true, slug: true, name: true, planKey: true },
  });
}

/** Convert a PlanLimitError into an HTTP 402; rethrow anything else. */
function planError(c: Context, error: unknown) {
  if (error instanceof PlanLimitError) {
    return c.json({ error: error.message, code: error.code, limit: error.limit, current: error.current }, error.status);
  }
  throw error;
}

export function registerFeatureRoutes(app: Hono) {
  /* ------------------------------- Plans -------------------------------- */

  app.get('/api/plans', (c) => c.json({ plans: PLAN_SEEDS }));

  app.get('/api/workspaces/:workspaceId/plan', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);

    const plan = await getWorkspacePlan(ws.id);
    const period = currentPeriod();
    const [usage, smartLinks, members, pendingInvites, zernioConn, youtubeSources] = await Promise.all([
      prisma.workspaceUsage.findUnique({ where: { workspaceId_period: { workspaceId: ws.id, period } } }),
      prisma.smartLink.count({ where: { workspaceId: ws.id } }),
      prisma.member.count({ where: { workspaceId: ws.id } }),
      prisma.invite.count({ where: { workspaceId: ws.id, acceptedAt: null } }),
      prisma.integrationConnection.findFirst({ where: { workspaceId: ws.id, provider: 'zernio' }, select: { metadata: true } }),
      prisma.contentSource.count({
        where: {
          workspaceId: ws.id,
          platform: 'YOUTUBE',
          disconnectedAt: null,
          NOT: [
            { platformId: { startsWith: 'UCacme' } },
            { platformId: { contains: 'demo' } },
          ],
        },
      }),
    ]);

    const accounts = (zernioConn?.metadata as { accounts?: Array<{ platform: string }> } | null)?.accounts ?? [];
    const accountsByPlatform = accounts.reduce<Record<string, number>>((acc, a) => {
      acc[a.platform] = (acc[a.platform] ?? 0) + 1;
      return acc;
    }, {});
    accountsByPlatform.YOUTUBE = youtubeSources;

    return c.json({
      plan,
      period,
      usage: {
        clicks: usage?.clicks ?? 0,
        dms: {
          instagram: usage?.dmsInstagram ?? 0,
          twitter: usage?.dmsTwitter ?? 0,
          reddit: usage?.dmsReddit ?? 0,
          linkedin: usage?.dmsLinkedin ?? 0,
        },
        smartLinks,
        teamMembers: members + pendingInvites,
        accountsByPlatform,
      },
    });
  });

  // Admin/internal only. End users cannot set their own plan here — that would
  // let anyone grant themselves a paid tier for free. Self-serve upgrades go
  // through Stripe Checkout (POST /billing/checkout) and are applied by the
  // billing webhook. A Clerk user-context call (memberRole set by the auth
  // guard) is rejected; the service API key (no role) is allowed.
  app.post('/api/workspaces/:workspaceId/plan', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    if (config.REQUIRE_AUTH && c.get('memberRole')) {
      return c.json(
        {
          error: 'Plan changes go through billing. Use /billing/checkout to upgrade, or the Stripe billing portal to change or cancel.',
          code: 'use_billing',
        },
        403,
      );
    }
    const body = z
      .object({ planKey: z.enum(['starter', 'pro', 'agency']) })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: 'Invalid planKey' }, 400);
    await prisma.workspace.update({ where: { id: ws.id }, data: { planKey: body.data.planKey } });
    return c.json({ success: true, planKey: body.data.planKey });
  });

  /* --------------------------- DM Campaigns ----------------------------- */

  function serializeDmCampaign<T extends { zernioAutomationId?: string | null }>(campaign: T) {
    return {
      ...campaign,
      socialAutomationId: campaign.zernioAutomationId ?? null,
    };
  }

  app.get('/api/workspaces/:workspaceId/dm-campaigns', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const campaigns = await prisma.dMCampaign.findMany({
      where: { workspaceId: ws.id },
      include: { keywords: true },
      orderBy: { createdAt: 'desc' },
    });
    return c.json({ campaigns: campaigns.map(serializeDmCampaign) });
  });

  /**
   * DM Closer — manual send of a DM reply in a conversation (Zernio inbox).
   * Used by the AI sales-closer conversation view when the human/AI sends a draft.
   */
  app.post('/api/workspaces/:workspaceId/dm/send', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    if (!isZernioConfigured()) return c.json({ error: 'Zernio is not configured' }, 503);
    const parsed = z
      .object({ accountId: z.string().min(1), conversationId: z.string().min(1), text: z.string().trim().min(1).max(4000) })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'accountId, conversationId and text are required' }, 400);
    try {
      const res = await zernioSendDm(parsed.data);
      return c.json({ ok: true, messageId: res.messageId ?? res.id ?? null });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  /**
   * DM Closer — send a private DM reply triggered by a comment (Instagram/Facebook,
   * 7-day window). This is the "action on the comment" path; the auto-DM-on-comment
   * automation itself is registered with Zernio via dm-campaigns (syncCampaignAutomation).
   */
  app.post('/api/workspaces/:workspaceId/dm/comment-reply', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    if (!isZernioConfigured()) return c.json({ error: 'Zernio is not configured' }, 503);
    const parsed = z
      .object({
        accountId: z.string().min(1),
        postId: z.string().min(1),
        commentId: z.string().min(1),
        text: z.string().trim().min(1).max(2000),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'accountId, postId, commentId and text are required' }, 400);
    try {
      const res = await zernioSendCommentDm(parsed.data);
      return c.json({ ok: true, messageId: res.messageId ?? res.id ?? null });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  app.post('/api/workspaces/:workspaceId/dm-campaigns', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const parsed = z
      .object({
        platform: z.enum(SOCIAL_PLATFORMS),
        name: z.string().trim().min(1).max(120),
        isActive: z.boolean().optional(),
        // Optional Instagram/Facebook post id to scope the auto-DM automation to;
        // omit for account-wide (fires on every comment on the account).
        platformPostId: z.string().trim().max(255).optional(),
        keywords: z
          .array(
            z.object({
              keyword: z.string().trim().min(1).max(120),
              replyMessage: z.string().trim().min(1).max(2000),
              linkAttached: z.string().trim().url().max(2048).optional(),
              destinationUrl: z.string().trim().url().max(2048).optional(),
              postUrl: z.string().trim().url().max(2048).optional(),
              postTitle: z.string().trim().max(200).optional(),
            }),
          )
          .optional(),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid campaign', issues: parsed.error.flatten() }, 400);

    const normalizedPostId = extractInstagramPostId(parsed.data.platformPostId);
    let campaign = await prisma.dMCampaign.create({
      data: {
        workspaceId: ws.id,
        platform: parsed.data.platform,
        name: parsed.data.name,
        isActive: parsed.data.isActive ?? true,
        platformPostId: normalizedPostId,
      },
      include: { keywords: true },
    });

    if (parsed.data.keywords?.length) {
      try {
        for (const k of parsed.data.keywords) {
          const keyword = k.keyword.toLowerCase();
          await prisma.dMKeyword.create({
            data: {
              campaignId: campaign.id,
              keyword,
              replyMessage: k.replyMessage,
              linkAttached: await ensureDmKeywordLink(c, ws, campaign, keyword, {
                destinationUrl: k.destinationUrl ?? null,
                linkAttached: k.linkAttached ?? null,
                postUrl: k.postUrl ?? null,
                postTitle: k.postTitle ?? null,
              }),
            },
          });
        }
      } catch (error) {
        await prisma.dMCampaign.delete({ where: { id: campaign.id } }).catch(() => undefined);
        return planError(c, error);
      }
      campaign = await prisma.dMCampaign.findUniqueOrThrow({ where: { id: campaign.id }, include: { keywords: true } });
    }

    // Register the native Zernio comment-to-DM automation (IG/FB). Non-fatal:
    // the campaign is saved regardless; sync reports why it skipped if it did.
    const automation = await syncCampaignAutomation(campaign.id);
    const syncedCampaign = await prisma.dMCampaign.findUnique({
      where: { id: campaign.id },
      include: { keywords: true },
    });
    return c.json({ campaign: serializeDmCampaign(syncedCampaign ?? campaign), automation }, 201);
  });

  app.patch('/api/workspaces/:workspaceId/dm-campaigns/:campaignId', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(120).optional(),
        isActive: z.boolean().optional(),
        platformPostId: z.string().trim().max(255).nullable().optional(),
        destinationUrl: z.string().trim().url().max(2048).optional(),
        postUrl: z.string().trim().url().max(2048).optional(),
        postTitle: z.string().trim().max(200).optional(),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid update' }, 400);
    const data = {
      name: parsed.data.name,
      isActive: parsed.data.isActive,
      platformPostId:
        parsed.data.platformPostId === undefined ? undefined : extractInstagramPostId(parsed.data.platformPostId) ?? null,
    };
    const result = await prisma.dMCampaign.updateMany({
      where: { id: c.req.param('campaignId'), workspaceId: ws.id },
      data,
    });
    if (result.count === 0) return c.json({ error: 'Campaign not found' }, 404);
    if (parsed.data.destinationUrl) {
      const campaign = await prisma.dMCampaign.findFirst({
        where: { id: c.req.param('campaignId'), workspaceId: ws.id },
        include: { keywords: true },
      });
      if (!campaign) return c.json({ error: 'Campaign not found' }, 404);
      try {
        for (const keyword of campaign.keywords) {
          await prisma.dMKeyword.update({
            where: { id: keyword.id },
            data: {
              linkAttached: await ensureDmKeywordLink(c, ws, campaign, keyword.keyword, {
                destinationUrl: parsed.data.destinationUrl,
                postUrl: parsed.data.postUrl ?? null,
                postTitle: parsed.data.postTitle ?? null,
              }),
            },
          });
        }
      } catch (error) {
        return planError(c, error);
      }
    }
    // Reflect rename / active toggle onto the backing native automation.
    const automation = await syncCampaignAutomation(c.req.param('campaignId'));
    return c.json({ success: true, automation });
  });

  app.post('/api/workspaces/:workspaceId/dm-campaigns/:campaignId/sync', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const campaign = await prisma.dMCampaign.findFirst({
      where: { id: c.req.param('campaignId'), workspaceId: ws.id },
      select: { id: true },
    });
    if (!campaign) return c.json({ error: 'Campaign not found' }, 404);
    const automation = await syncCampaignAutomation(campaign.id);
    const updated = await prisma.dMCampaign.findUnique({
      where: { id: campaign.id },
      include: { keywords: true },
    });
    return c.json({ automation, campaign: updated ? serializeDmCampaign(updated) : null });
  });

  app.delete('/api/workspaces/:workspaceId/dm-campaigns/:campaignId', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const existing = await prisma.dMCampaign.findFirst({
      where: { id: c.req.param('campaignId'), workspaceId: ws.id },
      select: { id: true, zernioAutomationId: true },
    });
    if (!existing) return c.json({ error: 'Campaign not found' }, 404);
    await teardownCampaignAutomation(existing.zernioAutomationId);
    await prisma.dMCampaign.delete({ where: { id: existing.id } });
    return c.json({ success: true });
  });

  app.post('/api/workspaces/:workspaceId/dm-campaigns/:campaignId/keywords', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const campaign = await prisma.dMCampaign.findFirst({
      where: { id: c.req.param('campaignId'), workspaceId: ws.id },
      select: { id: true, platform: true, platformPostId: true, name: true },
    });
    if (!campaign) return c.json({ error: 'Campaign not found' }, 404);
    const parsed = z
      .object({
        keyword: z.string().trim().min(1).max(120),
        replyMessage: z.string().trim().min(1).max(2000),
        linkAttached: z.string().trim().url().max(2048).optional(),
        destinationUrl: z.string().trim().url().max(2048).optional(),
        postUrl: z.string().trim().url().max(2048).optional(),
        postTitle: z.string().trim().max(200).optional(),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid keyword', issues: parsed.error.flatten() }, 400);
    let linkAttached: string | null = null;
    try {
      linkAttached = await ensureDmKeywordLink(c, ws, campaign, parsed.data.keyword.toLowerCase(), {
        destinationUrl: parsed.data.destinationUrl ?? null,
        linkAttached: parsed.data.linkAttached ?? null,
        postUrl: parsed.data.postUrl ?? null,
        postTitle: parsed.data.postTitle ?? null,
      });
    } catch (error) {
      return planError(c, error);
    }
    const keyword = await prisma.dMKeyword.create({
      data: {
        campaignId: campaign.id,
        keyword: parsed.data.keyword.toLowerCase(),
        replyMessage: parsed.data.replyMessage,
        linkAttached,
      },
    });
    // Push the new keyword set to the backing automation.
    await syncCampaignAutomation(campaign.id);
    return c.json({ keyword }, 201);
  });

  app.delete('/api/workspaces/:workspaceId/dm-campaigns/:campaignId/keywords/:keywordId', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const result = await prisma.dMKeyword.deleteMany({
      where: { id: c.req.param('keywordId'), campaign: { id: c.req.param('campaignId'), workspaceId: ws.id } },
    });
    if (result.count === 0) return c.json({ error: 'Keyword not found' }, 404);
    await syncCampaignAutomation(c.req.param('campaignId'));
    return c.json({ success: true });
  });

  /* ------------------------------- Team --------------------------------- */

  app.get('/api/workspaces/:workspaceId/members', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const [members, invites] = await Promise.all([
      prisma.member.findMany({
        where: { workspaceId: ws.id },
        include: { user: { select: { email: true, name: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.invite.findMany({ where: { workspaceId: ws.id, acceptedAt: null }, orderBy: { createdAt: 'desc' } }),
    ]);
    return c.json({
      members: members.map((m) => ({ id: m.id, role: m.role, email: m.user.email, name: m.user.name })),
      pendingInvites: invites.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expiresAt })),
    });
  });

  app.post('/api/workspaces/:workspaceId/invites', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const parsed = z
      .object({ email: z.string().trim().email(), role: z.enum(['ADMIN', 'MEMBER']).optional() })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid invite' }, 400);

    try {
      await assertCanAddMember(ws.id);
    } catch (error) {
      return planError(c, error);
    }

    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const invite = await prisma.invite.upsert({
      where: { workspaceId_email: { workspaceId: ws.id, email: parsed.data.email } },
      update: { role: parsed.data.role ?? 'MEMBER', token, expiresAt, acceptedAt: null },
      create: { workspaceId: ws.id, email: parsed.data.email, role: parsed.data.role ?? 'MEMBER', token, expiresAt },
    });

    // Email the invite link. No-op when email is unconfigured — the invite row
    // still exists and the token is returned for manual/dev sharing.
    const base = (config.PUBLIC_APP_URL ?? '').replace(/\/+$/, '');
    const acceptUrl = base ? `${base}/dashboard?invite=${token}` : '';
    const emailResult = await sendTeamInviteEmail(
      parsed.data.email,
      acceptUrl || token,
      ws.name,
      parsed.data.role ?? 'MEMBER',
    );

    return c.json(
      {
        invite: { id: invite.id, email: invite.email, role: invite.role, token, expiresAt },
        emailSent: emailResult.sent,
      },
      201,
    );
  });

  app.post('/api/invites/:token/accept', async (c) => {
    const bearer = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
    const clerkId = await verifyClerkBearer(bearer);
    if (!clerkId) return c.json({ error: 'Unauthorized' }, 401);
    const user = await upsertUser(clerkId);

    const invite = await prisma.invite.findUnique({ where: { token: c.req.param('token') } });
    if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) {
      return c.json({ error: 'Invite invalid or expired' }, 410);
    }

    await prisma.member.upsert({
      where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId: user.id } },
      update: { role: invite.role },
      create: { workspaceId: invite.workspaceId, userId: user.id, role: invite.role },
    });
    await prisma.invite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } });
    return c.json({ success: true, workspaceId: invite.workspaceId, role: invite.role });
  });

  app.patch('/api/workspaces/:workspaceId/members/:memberId', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const parsed = z.object({ role: z.enum(['OWNER', 'ADMIN', 'MEMBER']) }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid role' }, 400);
    const result = await prisma.member.updateMany({
      where: { id: c.req.param('memberId'), workspaceId: ws.id },
      data: { role: parsed.data.role },
    });
    if (result.count === 0) return c.json({ error: 'Member not found' }, 404);
    return c.json({ success: true });
  });

  app.delete('/api/workspaces/:workspaceId/members/:memberId', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const result = await prisma.member.deleteMany({ where: { id: c.req.param('memberId'), workspaceId: ws.id } });
    if (result.count === 0) return c.json({ error: 'Member not found' }, 404);
    return c.json({ success: true });
  });

  /* -------------------------- Custom Domains ---------------------------- */

  app.get('/api/workspaces/:workspaceId/domains', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const domains = await prisma.customDomain.findMany({ where: { workspaceId: ws.id }, orderBy: { createdAt: 'desc' } });
    return c.json({ domains });
  });

  app.post('/api/workspaces/:workspaceId/domains', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const plan = await getWorkspacePlan(ws.id);
    if (!plan.customDomains) {
      return c.json({ error: `Custom domains require an upgrade (the ${plan.name} plan does not include them).`, code: 'custom_domains_not_in_plan' }, 402);
    }
    const parsed = z
      .object({ domain: z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Invalid domain') })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid domain' }, 400);

    const verificationToken = `t1o1-verify=${crypto.randomBytes(16).toString('hex')}`;
    const domain = await prisma.customDomain.upsert({
      where: { domain: parsed.data.domain },
      update: { workspaceId: ws.id, verificationToken, verified: false, verifiedAt: null },
      create: { workspaceId: ws.id, domain: parsed.data.domain, verificationToken },
    });
    return c.json(
      {
        domain,
        dns: { type: 'TXT', host: `_t1o1.${parsed.data.domain}`, value: verificationToken },
        next: 'Add the TXT record, then POST /domains/:id/verify.',
      },
      201,
    );
  });

  app.post('/api/workspaces/:workspaceId/domains/:id/verify', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const domain = await prisma.customDomain.findFirst({ where: { id: c.req.param('id'), workspaceId: ws.id } });
    if (!domain) return c.json({ error: 'Domain not found' }, 404);

    let found = false;
    try {
      const records = await resolveTxt(`_t1o1.${domain.domain}`);
      found = records.some((chunks) => chunks.join('').includes(domain.verificationToken));
    } catch (error) {
      return c.json({ verified: false, error: 'DNS lookup failed — TXT record not found yet.' }, 200);
    }

    if (!found) return c.json({ verified: false, error: 'TXT record not found.' }, 200);
    await prisma.customDomain.update({ where: { id: domain.id }, data: { verified: true, verifiedAt: new Date() } });
    return c.json({ verified: true });
  });

  app.delete('/api/workspaces/:workspaceId/domains/:id', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const result = await prisma.customDomain.deleteMany({ where: { id: c.req.param('id'), workspaceId: ws.id } });
    if (result.count === 0) return c.json({ error: 'Domain not found' }, 404);
    return c.json({ success: true });
  });

  /* ----------------------------- VSL drop-off --------------------------- */

  app.get('/api/workspaces/:workspaceId/vsl/dropoff', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      await assertMinTier(ws.id, 'pro');
    } catch (e) {
      return planError(c, e);
    }
    try {
      const buckets = await getVslDropoff(ws.id, c.req.query('videoId') || undefined);
      return c.json({ videoId: c.req.query('videoId') ?? null, buckets });
    } catch (error) {
      console.error('VSL drop-off error:', error);
      return c.json({ error: 'ClickHouse unavailable for VSL drop-off' }, 503);
    }
  });

  /* ------------------------ Competitor Intelligence --------------------- */

  app.get('/api/workspaces/:workspaceId/competitors', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      await assertMinTier(ws.id, 'pro');
    } catch (e) {
      return planError(c, e);
    }
    const competitors = await prisma.competitorChannel.findMany({ where: { workspaceId: ws.id }, orderBy: { createdAt: 'desc' } });
    return c.json({ competitors });
  });

  app.post('/api/workspaces/:workspaceId/competitors', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      await assertMinTier(ws.id, 'pro');
    } catch (e) {
      return planError(c, e);
    }
    const parsed = z
      .object({
        platform: z.enum(SOCIAL_PLATFORMS),
        handle: z.string().trim().min(1).max(255),
        displayName: z.string().trim().max(255).optional(),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid competitor' }, 400);

    let snapshot = null;
    try {
      snapshot = await snapshotCompetitor(parsed.data.platform, parsed.data.handle);
    } catch (error) {
      console.error('Competitor snapshot failed on create:', error);
    }

    const competitor = await prisma.competitorChannel.upsert({
      where: { workspaceId_platform_handle: { workspaceId: ws.id, platform: parsed.data.platform, handle: parsed.data.handle } },
      update: { displayName: parsed.data.displayName ?? snapshot?.title ?? null, lastSnapshot: snapshot ? asJson(snapshot) : undefined, lastFetchedAt: snapshot ? new Date() : null },
      create: {
        workspaceId: ws.id,
        platform: parsed.data.platform,
        handle: parsed.data.handle,
        displayName: parsed.data.displayName ?? snapshot?.title ?? null,
        lastSnapshot: snapshot ? asJson(snapshot) : undefined,
        lastFetchedAt: snapshot ? new Date() : null,
      },
    });
    return c.json({ competitor }, 201);
  });

  app.post('/api/workspaces/:workspaceId/competitors/:id/refresh', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const competitor = await prisma.competitorChannel.findFirst({ where: { id: c.req.param('id'), workspaceId: ws.id } });
    if (!competitor) return c.json({ error: 'Competitor not found' }, 404);
    try {
      const snapshot = await snapshotCompetitor(competitor.platform, competitor.handle);
      const updated = await prisma.competitorChannel.update({
        where: { id: competitor.id },
        data: { lastSnapshot: asJson(snapshot), lastFetchedAt: new Date(), displayName: snapshot.title ?? competitor.displayName },
      });
      return c.json({ competitor: updated });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : 'Snapshot failed' }, 502);
    }
  });

  app.delete('/api/workspaces/:workspaceId/competitors/:id', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const result = await prisma.competitorChannel.deleteMany({ where: { id: c.req.param('id'), workspaceId: ws.id } });
    if (result.count === 0) return c.json({ error: 'Competitor not found' }, 404);
    return c.json({ success: true });
  });

  /* --------------------------- Content Outliner ------------------------- */

  app.get('/api/workspaces/:workspaceId/content-outlines', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      await assertMinTier(ws.id, 'pro');
    } catch (e) {
      return planError(c, e);
    }
    const outlines = await prisma.contentOutline.findMany({ where: { workspaceId: ws.id }, orderBy: { createdAt: 'desc' }, take: 50 });
    return c.json({ outlines });
  });

  app.post('/api/workspaces/:workspaceId/content-outlines', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      await assertMinTier(ws.id, 'pro');
    } catch (e) {
      return planError(c, e);
    }
    const parsed = z
      .object({ topic: z.string().trim().min(1).max(300), platform: z.enum(SOCIAL_PLATFORMS).optional() })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid request' }, 400);

    const result = await generateOutline({ topic: parsed.data.topic, platform: parsed.data.platform ?? null });
    const outline = await prisma.contentOutline.create({
      data: {
        workspaceId: ws.id,
        topic: parsed.data.topic,
        platform: parsed.data.platform ?? null,
        outline: asJson({ hook: result.hook, sections: result.sections, cta: result.cta }),
        model: result.model,
      },
    });
    return c.json({ outline }, 201);
  });

  app.delete('/api/workspaces/:workspaceId/content-outlines/:id', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const result = await prisma.contentOutline.deleteMany({ where: { id: c.req.param('id'), workspaceId: ws.id } });
    if (result.count === 0) return c.json({ error: 'Outline not found' }, 404);
    return c.json({ success: true });
  });

  /* ------------------- Visitor behavior + exit intent (Starter) ---------- */

  app.get('/api/workspaces/:workspaceId/behavior/summary', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      return c.json({ summary: await getBehaviorSummary(ws.id) });
    } catch (error) {
      console.error('behavior summary error:', error);
      return c.json({ error: 'ClickHouse unavailable for behavior summary' }, 503);
    }
  });

  app.get('/api/workspaces/:workspaceId/intelligence/exit-intent', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      const [summary, byContent] = await Promise.all([getBehaviorSummary(ws.id), getExitIntentByContent(ws.id)]);
      return c.json({ exitIntents: summary.exitIntents, exitIntentRate: summary.exitIntentRate, byContent });
    } catch (error) {
      console.error('exit-intent error:', error);
      return c.json({ error: 'ClickHouse unavailable for exit-intent' }, 503);
    }
  });

  /* ----------------------- Lead source tagging (Starter) ----------------- */

  app.get('/api/workspaces/:workspaceId/leads/sources', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    // Source breakdown of attributed conversions by the platform of their touch.
    const touches = await prisma.conversionTouch.groupBy({
      by: ['platform'],
      where: { conversion: { journey: { visitor: { workspaceId: ws.id } } } },
      _count: { _all: true },
    });
    const sources = touches.map((t) => ({ source: (t.platform ?? 'unknown').toLowerCase(), conversions: t._count._all }));
    return c.json({ sources });
  });

  /* ---------------- Audience segmentation (Pro): buyers/hesitant/wrong-fit -- */

  app.get('/api/workspaces/:workspaceId/audience/segments', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      await assertMinTier(ws.id, 'pro');
    } catch (e) {
      return planError(c, e);
    }
    const grouped = await prisma.buyerDetectionProfile.groupBy({
      by: ['bestClassification'],
      where: { workspaceId: ws.id },
      _count: { _all: true },
    });
    const count = (cls: string[]) =>
      grouped.filter((g) => cls.includes(g.bestClassification)).reduce((s, g) => s + g._count._all, 0);
    return c.json({
      segments: {
        buyers: count(['buyer_intent', 'high_intent']),
        hesitant: count(['warm_lead']),
        wrongFit: count(['negative']),
        unknown: count(['neutral']),
      },
      breakdown: grouped.map((g) => ({ classification: g.bestClassification, count: g._count._all })),
    });
  });

  /* ------------------ Workspace settings (default destination) ----------- */

  app.get('/api/workspaces/:workspaceId/settings', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const settings = await prisma.workspace.findUnique({
      where: { id: ws.id },
      select: { defaultDestinationUrl: true },
    });
    return c.json({ settings });
  });

  // Set the default destination used for auto-deployed Smart Links on import.
  app.put('/api/workspaces/:workspaceId/settings/default-destination', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const parsed = z
      .object({ defaultDestinationUrl: z.string().trim().url().max(2048).nullable() })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid URL' }, 400);
    await prisma.workspace.update({ where: { id: ws.id }, data: { defaultDestinationUrl: parsed.data.defaultDestinationUrl } });
    return c.json({ success: true, defaultDestinationUrl: parsed.data.defaultDestinationUrl });
  });

  /* ---------------- White-label branding (Agency: whiteLabel flag) -------- */

  app.get('/api/workspaces/:workspaceId/branding', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const full = await prisma.workspace.findUnique({
      where: { id: ws.id },
      select: { brandName: true, brandLogoUrl: true, brandColor: true },
    });
    const plan = await getWorkspacePlan(ws.id);
    return c.json({ whiteLabelEnabled: plan.whiteLabel, branding: full });
  });

  app.put('/api/workspaces/:workspaceId/branding', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      await assertPlanFlag(ws.id, 'whiteLabel');
    } catch (e) {
      return planError(c, e);
    }
    const parsed = z
      .object({
        brandName: z.string().trim().max(120).nullable().optional(),
        brandLogoUrl: z.string().trim().url().max(2048).nullable().optional(),
        brandColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'hex color').nullable().optional(),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid branding', issues: parsed.error.flatten() }, 400);
    const updated = await prisma.workspace.update({
      where: { id: ws.id },
      data: parsed.data,
      select: { brandName: true, brandLogoUrl: true, brandColor: true },
    });
    return c.json({ branding: updated });
  });

  /* ------------------- Agency / multi-client dashboard (Agency) ---------- */

  app.get('/api/me/agency', async (c) => {
    const bearer = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
    const clerkId = await verifyClerkBearer(bearer);
    if (!clerkId) return c.json({ error: 'Unauthorized' }, 401);
    const user = await upsertUser(clerkId);

    const memberships = await prisma.member.findMany({
      where: { userId: user.id },
      include: { workspace: { select: { id: true, slug: true, name: true, planKey: true, plan: { select: { multiClient: true, name: true } } } } },
    });
    if (memberships.length === 0) return c.json({ workspaces: [], totals: { workspaces: 0 } });

    // Gate: the agency dashboard is an Agency-tier feature. Require at least one
    // workspace whose plan enables multi-client.
    const hasMultiClient = memberships.some((m) => m.workspace.plan?.multiClient);
    if (!hasMultiClient) {
      return c.json(
        { error: 'The multi-client/agency dashboard requires the Agency plan on at least one workspace.', code: 'feature_not_in_plan' },
        402,
      );
    }

    const workspaces = await Promise.all(
      memberships.map(async (m) => {
        const ws = m.workspace;
        const [smartLinks, members, revenueAgg, conversions] = await Promise.all([
          prisma.smartLink.count({ where: { workspaceId: ws.id } }),
          prisma.member.count({ where: { workspaceId: ws.id } }),
          prisma.conversion.aggregate({
            _sum: { revenueUsd: true },
            where: { journey: { visitor: { workspaceId: ws.id } } },
          }),
          prisma.conversion.count({ where: { journey: { visitor: { workspaceId: ws.id } } } }),
        ]);
        return {
          id: ws.id,
          slug: ws.slug,
          name: ws.name,
          plan: ws.plan?.name ?? ws.planKey,
          role: m.role,
          smartLinks,
          members,
          conversions,
          revenueUsd: Number(revenueAgg._sum.revenueUsd ?? 0),
        };
      }),
    );

    const totals = workspaces.reduce(
      (acc, w) => ({
        workspaces: acc.workspaces + 1,
        conversions: acc.conversions + w.conversions,
        revenueUsd: acc.revenueUsd + w.revenueUsd,
      }),
      { workspaces: 0, conversions: 0, revenueUsd: 0 },
    );

    return c.json({ workspaces, totals });
  });

  /* ------------------------------- Billing ------------------------------ */

  function billingError(c: Context, error: unknown) {
    if (error instanceof BillingError) {
      return c.json({ error: error.message, code: error.code }, error.status as 400);
    }
    console.error('Billing error:', error);
    return c.json({ error: 'Billing request failed' }, 500);
  }

  // Current billing/subscription state for the workspace.
  app.get('/api/workspaces/:workspaceId/billing', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const full = await prisma.workspace.findUnique({
      where: { id: ws.id },
      select: { planKey: true, planStatus: true, stripeCustomerId: true, stripeSubscriptionId: true },
    });
    return c.json({
      billingConfigured: isBillingConfigured(),
      planKey: full?.planKey ?? 'starter',
      planStatus: full?.planStatus ?? 'inactive',
      hasSubscription: Boolean(full?.stripeSubscriptionId),
      hasCustomer: Boolean(full?.stripeCustomerId),
    });
  });

  // Start a Stripe Checkout for a plan upgrade; returns the hosted URL.
  app.post('/api/workspaces/:workspaceId/billing/checkout', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const parsed = z
      .object({
        planKey: z.enum(['starter', 'pro', 'agency']),
        interval: z.enum(['monthly', 'yearly']).optional(),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid planKey' }, 400);
    try {
      const { url } = await createCheckoutSession(
        ws.id,
        parsed.data.planKey as BillablePlanKey,
        parsed.data.interval ?? 'monthly',
      );
      return c.json({ url });
    } catch (error) {
      return billingError(c, error);
    }
  });

  // Open the Stripe Billing Portal to manage/cancel the subscription.
  app.post('/api/workspaces/:workspaceId/billing/portal', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      const { url } = await createPortalSession(ws.id);
      return c.json({ url });
    } catch (error) {
      return billingError(c, error);
    }
  });

  // Stripe billing webhook (PUBLIC — verified by signature, not auth guard).
  // Reads the raw body so the HMAC matches exactly.
  app.post('/webhooks/billing/stripe', async (c) => {
    const rawBody = await c.req.text();
    const signature = c.req.header('stripe-signature');
    const event = verifyAndParseBillingEvent(rawBody, signature);
    if (!event) return c.json({ error: 'Invalid or unverified Stripe signature' }, 400);
    try {
      await applyBillingEvent(event);
      return c.json({ received: true });
    } catch (error) {
      console.error('Billing webhook apply error:', error);
      return c.json({ error: 'Failed to apply billing event' }, 500);
    }
  });

  /* ----------------------- Publishing (via Zernio) ---------------------- */

  // The connected Zernio accounts for a workspace, for the composer UI.
  async function connectedAccounts(workspaceId: string) {
    const conn = await prisma.integrationConnection.findFirst({
      where: { workspaceId, provider: 'zernio', status: 'connected' },
      select: { metadata: true },
    });
    return (
      (conn?.metadata as { accounts?: Array<{ platform: string; accountId: string; username?: string }> } | null)
        ?.accounts ?? []
    );
  }

  app.get('/api/workspaces/:workspaceId/social/accounts', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const configured = isZernioConfigured();
    return c.json({ socialConfigured: configured, zernioConfigured: configured, accounts: await connectedAccounts(ws.id) });
  });

  app.get('/api/workspaces/:workspaceId/posts', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    if (!isZernioConfigured()) return c.json({ posts: [], socialConfigured: false, zernioConfigured: false });
    try {
      const posts = await zernioListPosts({ limit: 50 });
      return c.json({ posts, socialConfigured: true, zernioConfigured: true });
    } catch (error) {
      console.error('List posts error:', error);
      return c.json({ error: 'Failed to list posts' }, 502);
    }
  });

  // Compose + publish (or schedule) a post to one or more connected platforms.
  app.post('/api/workspaces/:workspaceId/posts', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    if (!isZernioConfigured()) {
      return c.json({ error: 'Publishing requires Zernio to be configured.', code: 'zernio_unconfigured' }, 503);
    }
    const parsed = z
      .object({
        content: z.string().trim().min(1).max(5000),
        accountIds: z.array(z.string().trim().min(1)).min(1),
        publishNow: z.boolean().optional(),
        scheduledFor: z.string().datetime().optional(),
        timezone: z.string().max(64).optional(),
        mediaUrls: z.array(z.string().url()).max(10).optional(),
        // Reddit needs title + subreddit.
        title: z.string().trim().max(300).optional(),
        subreddit: z.string().trim().max(100).optional(),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid post', issues: parsed.error.flatten() }, 400);

    const accounts = await connectedAccounts(ws.id);
    const targets = accounts.filter((a) => parsed.data.accountIds.includes(a.accountId));
    if (targets.length === 0) return c.json({ error: 'No matching connected accounts' }, 400);

    const platforms = targets.map((a) => {
      const target: { platform: ZernioPlatform; accountId: string; platformSpecificData?: Record<string, unknown> } = {
        platform: a.platform as ZernioPlatform,
        accountId: a.accountId,
      };
      // Reddit requires a subreddit + title, flat in its platformSpecificData.
      if (a.platform === 'reddit' && parsed.data.subreddit) {
        target.platformSpecificData = {
          subreddit: parsed.data.subreddit.replace(/^r\//i, ''),
          title: parsed.data.title || parsed.data.content.slice(0, 290),
        };
      }
      return target;
    });

    try {
      const post = await zernioCreatePost({
        content: parsed.data.content,
        platforms,
        publishNow: parsed.data.publishNow ?? !parsed.data.scheduledFor,
        scheduledFor: parsed.data.scheduledFor,
        timezone: parsed.data.timezone,
        mediaUrls: parsed.data.mediaUrls,
      });
      return c.json({ post }, 201);
    } catch (error) {
      console.error('Create post error:', error);
      return c.json({ error: error instanceof Error ? error.message : 'Failed to create post' }, 502);
    }
  });

  app.delete('/api/workspaces/:workspaceId/posts/:postId', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    if (!isZernioConfigured()) return c.json({ error: 'Zernio not configured' }, 503);
    try {
      await zernioDeletePost(c.req.param('postId'));
      return c.json({ success: true });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : 'Failed to delete post' }, 502);
    }
  });

  // Subreddits a connected Reddit account can post to (composer dropdown).
  app.get('/api/workspaces/:workspaceId/social/reddit-subreddits', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const accountId = c.req.query('accountId');
    if (!accountId) return c.json({ error: 'accountId is required' }, 400);
    try {
      return c.json({ subreddits: await zernioListSubreddits(accountId) });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : 'Failed to list subreddits' }, 502);
    }
  });

  /* ----------------------- DM attribution stats ------------------------- */

  // Per-keyword DM funnel: dispatches → link clicks → booked calls → revenue.
  // Dispatch counts come from two disjoint paths: our own dm_sent events in
  // ClickHouse (manual private-reply path) and Zernio automation trigger logs
  // (native comment-to-DM automations, which send without touching our queue).
  app.get('/api/workspaces/:workspaceId/dm-attribution', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      const [campaigns, chStats] = await Promise.all([
        prisma.dMCampaign.findMany({
          where: { workspaceId: ws.id },
          include: { keywords: true },
          orderBy: { createdAt: 'asc' },
        }),
        getDMKeywordRevenueStats(ws.id).catch((error) => {
          console.warn('DM keyword ClickHouse stats unavailable:', error);
          return [] as Awaited<ReturnType<typeof getDMKeywordRevenueStats>>;
        }),
      ]);

      const statKey = (keyword: string, platform: string) =>
        `${keyword.toLowerCase()}|${platform.toLowerCase()}`;
      const statsByKeyword = new Map(chStats.map((row) => [statKey(row.keyword, row.platform), row]));

      // Best-effort Zernio dispatch counts; a Zernio outage must not 500 the page.
      const zernioSents = new Map<string, number>();
      if (isZernioConfigured()) {
        for (const campaign of campaigns) {
          if (!campaign.zernioAutomationId || campaign.keywords.length === 0) continue;
          try {
            const logs = await zernioListAutomationLogs(campaign.zernioAutomationId);
            for (const log of logs) {
              if (log.status !== 'sent') continue;
              // Zernio logs are per automation (= per campaign); attribute each
              // send to the keyword found in the triggering comment, falling
              // back to the campaign's first keyword.
              const text = (log.commentText ?? '').toLowerCase();
              const matched =
                campaign.keywords.find((k) => text.includes(k.keyword.toLowerCase())) ??
                campaign.keywords[0];
              const key = statKey(matched.keyword, campaign.platform);
              zernioSents.set(key, (zernioSents.get(key) ?? 0) + 1);
            }
          } catch (error) {
            console.warn(`Zernio automation logs unavailable (campaign=${campaign.id}):`, error);
          }
        }
      }

      const keywords = campaigns.flatMap((campaign) =>
        campaign.keywords.map((kw) => {
          const key = statKey(kw.keyword, campaign.platform);
          const row = statsByKeyword.get(key);
          return {
            keyword: kw.keyword,
            platform: campaign.platform.toLowerCase(),
            sents: Number(row?.sents_count ?? 0) + (zernioSents.get(key) ?? 0),
            clicks: Number(row?.clicks_count ?? 0),
            leads: Number(row?.bookings_count ?? 0),
            revenue: Number(row?.total_revenue ?? 0),
          };
        }),
      );
      keywords.sort((a, b) => b.revenue - a.revenue);
      return c.json({ keywords });
    } catch (error) {
      console.error('DM attribution stats error:', error);
      return c.json({ error: 'Failed to load DM attribution stats' }, 500);
    }
  });

  /* ----------------------- Reddit revenue stats ------------------------- */

  // Per-subreddit funnel: tracked posts (Zernio composer) → smart-link clicks
  // → booked calls → revenue (ClickHouse, stamped via the redirect's
  // ?subreddit= param).
  app.get('/api/workspaces/:workspaceId/reddit/stats', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      const chStats = await getRedditRevenueStats(ws.id).catch((error) => {
        console.warn('Reddit ClickHouse stats unavailable:', error);
        return [] as Awaited<ReturnType<typeof getRedditRevenueStats>>;
      });

      // Best-effort post counts per subreddit from Zernio-published posts.
      const postsBySubreddit = new Map<string, number>();
      if (isZernioConfigured()) {
        try {
          const posts = await zernioListPosts({ limit: 100 });
          for (const post of posts) {
            for (const target of post.platforms ?? []) {
              if (target.platform !== 'reddit') continue;
              const data = (target as { platformSpecificData?: { subreddit?: unknown } }).platformSpecificData;
              const sub = String(data?.subreddit ?? '').replace(/^r\//i, '').toLowerCase();
              if (sub) postsBySubreddit.set(sub, (postsBySubreddit.get(sub) ?? 0) + 1);
            }
          }
        } catch (error) {
          console.warn('Zernio posts unavailable for Reddit stats:', error);
        }
      }

      const statsBySub = new Map(chStats.map((row) => [row.subreddit.toLowerCase(), row]));
      const allSubs = new Set([...statsBySub.keys(), ...postsBySubreddit.keys()]);
      const communities = [...allSubs]
        .map((sub) => {
          const row = statsBySub.get(sub);
          return {
            subreddit: row?.subreddit ?? sub,
            posts: postsBySubreddit.get(sub) ?? 0,
            clicks: Number(row?.total_clicks ?? 0),
            leads: Number(row?.bookings_count ?? 0),
            revenue: Number(row?.total_revenue ?? 0),
          };
        })
        .sort((a, b) => b.revenue - a.revenue);
      return c.json({ communities });
    } catch (error) {
      console.error('Reddit stats error:', error);
      return c.json({ error: 'Failed to load Reddit stats' }, 500);
    }
  });

  /* ----------------------- Content CRM ----------------------------------- */

  // Bi-directional customer↔content ledger built from conversions: each
  // customer node relates to the content that drove their purchases (last
  // touch), and each content node relates back to its buyers.
  app.get('/api/workspaces/:workspaceId/crm/items', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    try {
      const conversions = await prisma.conversion.findMany({
        where: { journey: { visitor: { workspaceId: ws.id } } },
        include: {
          touches: {
            include: { content: { select: { id: true, title: true, platform: true } } },
            orderBy: { touchSequence: 'desc' },
          },
          journey: { include: { visitor: { include: { customer: true } } } },
        },
        orderBy: { occurredAt: 'desc' },
        take: 1000,
      });

      type Node = {
        type: 'customer' | 'content';
        id: string;
        title: string;
        subtitle: string;
        revenue: number;
        relations: Map<string, { id: string; title: string; revenue: number }>;
      };
      const nodes = new Map<string, Node>();
      const upsert = (id: string, init: Omit<Node, 'relations' | 'revenue'>) => {
        let node = nodes.get(id);
        if (!node) {
          node = { ...init, revenue: 0, relations: new Map() };
          nodes.set(id, node);
        }
        return node;
      };
      const relate = (node: Node, other: { id: string; title: string }, revenue: number) => {
        const rel = node.relations.get(other.id) ?? { id: other.id, title: other.title, revenue: 0 };
        rel.revenue += revenue;
        node.relations.set(other.id, rel);
      };

      for (const conversion of conversions) {
        const revenue = Number(conversion.revenueUsd ?? 0);
        const visitor = conversion.journey.visitor;
        const customer = visitor.customer;
        const customerId = customer?.id ?? `visitor:${visitor.id}`;
        const customerNode = upsert(customerId, {
          type: 'customer',
          id: customerId,
          title: customer?.name || customer?.email || `Visitor ${visitor.id.slice(0, 8)}`,
          subtitle: customer?.email ?? 'Anonymous visitor',
        });
        customerNode.revenue += revenue;

        const content = conversion.touches[0]?.content; // last touch (desc order)
        if (content) {
          const contentNode = upsert(content.id, {
            type: 'content',
            id: content.id,
            title: content.title || content.id,
            subtitle: `${content.platform.toLowerCase()} content`,
          });
          contentNode.revenue += revenue;
          relate(customerNode, { id: contentNode.id, title: contentNode.title }, revenue);
          relate(contentNode, { id: customerNode.id, title: customerNode.title }, revenue);
        }
      }

      const items = [...nodes.values()]
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 100)
        .map((node) => ({
          type: node.type,
          id: node.id,
          title: node.title,
          subtitle: node.subtitle,
          revenue: node.revenue,
          relations: [...node.relations.values()].sort((a, b) => b.revenue - a.revenue),
        }));
      return c.json({ items });
    } catch (error) {
      console.error('Content CRM error:', error);
      return c.json({ error: 'Failed to load CRM items' }, 500);
    }
  });

  /* ----------------------- Exit-intent popups --------------------------- */

  // PUBLIC: the on-site tracker fetches active popups for a workspace by slug.
  // Returns only what the client needs to evaluate + render; sorted by priority
  // so the script can take the first match.
  app.get('/api/track/exit-popups/:workspaceSlug', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceSlug'));
    if (!ws) return c.json({ popups: [] });
    const popups = await prisma.exitPopup.findMany({
      where: { workspaceId: ws.id, isActive: true },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        headline: true,
        body: true,
        ctaText: true,
        ctaUrl: true,
        minWatchPct: true,
        maxWatchPct: true,
      },
    });
    return c.json({ popups });
  });

  // Dashboard CRUD (workspace-scoped, behind the auth guard).
  app.get('/api/workspaces/:workspaceId/exit-popups', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const popups = await prisma.exitPopup.findMany({
      where: { workspaceId: ws.id },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
    return c.json({ popups });
  });

  const exitPopupInput = z.object({
    name: z.string().trim().min(1).max(120),
    isActive: z.boolean().optional(),
    minWatchPct: z.number().int().min(0).max(100).optional(),
    maxWatchPct: z.number().int().min(0).max(100).optional(),
    headline: z.string().trim().min(1).max(140),
    body: z.string().trim().min(1).max(500),
    ctaText: z.string().trim().min(1).max(60),
    ctaUrl: z.string().trim().url().max(2048),
    priority: z.number().int().min(0).max(1000).optional(),
  });

  app.post('/api/workspaces/:workspaceId/exit-popups', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const parsed = exitPopupInput.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid popup', issues: parsed.error.flatten() }, 400);
    const d = parsed.data;
    if ((d.minWatchPct ?? 0) > (d.maxWatchPct ?? 100)) {
      return c.json({ error: 'minWatchPct cannot exceed maxWatchPct' }, 400);
    }
    const popup = await prisma.exitPopup.create({
      data: { workspaceId: ws.id, ...d },
    });
    return c.json({ popup }, 201);
  });

  app.patch('/api/workspaces/:workspaceId/exit-popups/:id', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const parsed = exitPopupInput.partial().safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid popup', issues: parsed.error.flatten() }, 400);
    // Scope the update to this workspace so one workspace can't edit another's.
    const result = await prisma.exitPopup.updateMany({
      where: { id: c.req.param('id'), workspaceId: ws.id },
      data: parsed.data,
    });
    if (result.count === 0) return c.json({ error: 'Popup not found' }, 404);
    const popup = await prisma.exitPopup.findUnique({ where: { id: c.req.param('id') } });
    return c.json({ popup });
  });

  app.delete('/api/workspaces/:workspaceId/exit-popups/:id', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    const result = await prisma.exitPopup.deleteMany({
      where: { id: c.req.param('id'), workspaceId: ws.id },
    });
    if (result.count === 0) return c.json({ error: 'Popup not found' }, 404);
    return c.json({ success: true });
  });

  /* -------------------------- Social analytics -------------------------- */

  app.get('/api/workspaces/:workspaceId/social-analytics', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);
    if (!isZernioConfigured()) {
      return c.json({ socialConfigured: false, platformBreakdown: [], dailyData: [] });
    }
    try {
      const days = Number(c.req.query('days') ?? 30);
      const metrics = await zernioDailyMetrics({ days: Number.isFinite(days) ? days : 30 });
      return c.json({ socialConfigured: true, ...metrics });
    } catch (error) {
      console.error('Social analytics error:', error);
      return c.json({ error: 'Failed to fetch social analytics' }, 502);
    }
  });

  /* ------------------- Attribution by source (providers) ---------------- */

  // Revenue + conversions broken down by the provider/source they came from
  // (Stripe, Kajabi, Calendly, …). The core "where is my revenue coming from"
  // view for an attribution platform.
  app.get('/api/workspaces/:workspaceId/attribution/by-source', async (c) => {
    const ws = await resolveWs(c.req.param('workspaceId'));
    if (!ws) return c.json({ error: 'Workspace not found' }, 404);

    // Group conversions for this workspace by sourceProvider.
    const grouped = await prisma.conversion.groupBy({
      by: ['sourceProvider', 'eventType'],
      where: { journey: { visitor: { workspaceId: ws.id } } },
      _count: { _all: true },
      _sum: { revenueUsd: true },
      _max: { occurredAt: true },
    });

    // Webhook delivery counts per provider (received vs processed), for health.
    const events = await prisma.webhookEvent.groupBy({
      by: ['provider', 'status'],
      where: { workspaceId: ws.id },
      _count: { _all: true },
    });

    const sources: Record<string, {
      provider: string;
      conversions: number;
      revenueUsd: number;
      lastEventAt: string | null;
      byEventType: Record<string, number>;
      webhookEvents: number;
    }> = {};

    for (const g of grouped) {
      const key = g.sourceProvider ?? 'manual/script';
      const s = (sources[key] ??= { provider: key, conversions: 0, revenueUsd: 0, lastEventAt: null, byEventType: {}, webhookEvents: 0 });
      s.conversions += g._count._all;
      s.revenueUsd += Number(g._sum.revenueUsd ?? 0);
      s.byEventType[g.eventType] = (s.byEventType[g.eventType] ?? 0) + g._count._all;
      const at = g._max.occurredAt?.toISOString() ?? null;
      if (at && (!s.lastEventAt || at > s.lastEventAt)) s.lastEventAt = at;
    }
    for (const e of events) {
      const s = (sources[e.provider] ??= { provider: e.provider, conversions: 0, revenueUsd: 0, lastEventAt: null, byEventType: {}, webhookEvents: 0 });
      s.webhookEvents += e._count._all;
    }

    const list = Object.values(sources).sort((a, b) => b.revenueUsd - a.revenueUsd);
    const totals = list.reduce(
      (acc, s) => ({
        providers: acc.providers + 1,
        conversions: acc.conversions + s.conversions,
        revenueUsd: acc.revenueUsd + s.revenueUsd,
      }),
      { providers: 0, conversions: 0, revenueUsd: 0 },
    );
    return c.json({ sources: list, totals });
  });
}
