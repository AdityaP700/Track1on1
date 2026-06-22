import crypto from 'crypto';
import { prisma } from 'track1on1-db';
import { insertEvents } from 'track1on1-clickhouse';
import config from '../config.js';
import { buildCanonicalJourneyEvent, toAnalyticsPlatform, toUuid } from './journey-events.js';
import { resolveIdentity } from '../identity.js';

/**
 * Inbound Zernio webhooks → Track1on1 leads.
 *
 * When someone comments on a tracked post, sends a DM, or submits a lead-gen
 * form on a connected account, Zernio fires a webhook. We turn that social
 * engagement into a BuyerDetectionProfile (the same lead model the YouTube
 * pipeline feeds), so all inbound interest lands in one CRM.
 *
 * Signature: X-Zernio-Signature = lowercase hex HMAC-SHA256 of the raw body,
 * keyed by ZERNIO_WEBHOOK_SECRET. Idempotency: payload.id (also X-Zernio-Event-Id).
 */

export function verifyZernioSignature(rawBody: string, signature: string | undefined): boolean {
  const secret = config.ZERNIO_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  // Constant-time compare; lengths must match for timingSafeEqual.
  const a = Buffer.from(signature, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export interface ZernioEvent {
  id?: string;
  type?: string;
  event?: string;
  data?: Record<string, any>;
  [key: string]: any;
}

/** Pull the Zernio account id out of whichever shape the event uses. */
function extractAccountId(ev: ZernioEvent): string | null {
  const d = ev.data ?? ev;
  return (
    d.accountId ||
    d.account?._id ||
    d.account?.id ||
    d.message?.accountId ||
    d.comment?.accountId ||
    d.conversation?.accountId ||
    null
  );
}

/** Find the workspace that owns a given Zernio account id. */
async function resolveWorkspaceForAccount(accountId: string): Promise<{
  workspaceId: string;
  account: { accountId: string; platform?: string; username?: string; platformId?: string; displayName?: string } | null;
} | null> {
  // accounts are stored on the zernio IntegrationConnection metadata.
  const connections = await prisma.integrationConnection.findMany({
    where: { provider: 'zernio', status: 'connected' },
    select: { workspaceId: true, metadata: true },
  });
  for (const conn of connections) {
    const accounts = (conn.metadata as { accounts?: Array<{ accountId: string; platform?: string; username?: string; platformId?: string; displayName?: string }> } | null)?.accounts;
    const account = Array.isArray(accounts) ? accounts.find((a) => a.accountId === accountId) : null;
    if (account) {
      return { workspaceId: conn.workspaceId, account };
    }
  }
  return null;
}

interface ExtractedActor {
  authorChannelId: string;
  authorDisplayName: string;
  avatar: string | null;
  text: string | null;
  platform: string | null;
  isAd: boolean;
}

interface ExtractedSocialEvent {
  accountId: string;
  actor: ExtractedActor | null;
  platform: string;
  text: string | null;
  postId: string | null;
  commentId: string | null;
  conversationId: string | null;
  messageId: string | null;
  providerEventId: string | null;
  occurredAt: Date;
  contentId: string | null;
  smartLinkId: string | null;
  keyword: string | null;
}

/** Normalize the commenter/sender across comment/message/lead event shapes. */
function extractActor(ev: ZernioEvent): ExtractedActor | null {
  const d = ev.data ?? ev;
  const c = d.comment;
  const m = d.message;
  const lead = d.lead;
  const conv = d.conversation;

  if (c) {
    const author = c.from || c.author || c.sender || {};
    const id = author.id || author.username || c.fromId;
    if (!id) return null;
    return {
      authorChannelId: String(id),
      authorDisplayName: author.username || author.name || String(id),
      avatar: author.profilePictureUrl || author.avatar || null,
      text: c.text || c.message || null,
      platform: c.platform || d.platform || null,
      isAd: Boolean(c.ad),
    };
  }
  if (m) {
    const sender = m.sender || m.from || {};
    const id = sender.id || sender.platformId || m.senderId;
    if (!id) return null;
    return {
      authorChannelId: String(id),
      authorDisplayName: sender.username || sender.name || String(id),
      avatar: sender.profilePictureUrl || sender.avatar || null,
      text: m.text || null,
      platform: m.platform || conv?.platform || d.platform || null,
      isAd: false,
    };
  }
  if (lead) {
    const fields = lead.fields || {};
    const id = lead.leadgenId || fields.email || lead.id;
    if (!id) return null;
    return {
      authorChannelId: String(id),
      authorDisplayName: fields.full_name || fields.name || fields.email || String(id),
      avatar: null,
      text: JSON.stringify(fields).slice(0, 500),
      platform: 'metaads',
      isAd: true,
    };
  }
  return null;
}

const eventType = (ev: ZernioEvent): string => ev.type || ev.event || '';

// Lead/comment events that should create or bump a lead profile.
const LEAD_EVENTS = new Set([
  'comment.received',
  'message.received',
  'conversation.started',
  'lead.received',
]);

const JOURNEY_EVENTS = new Set([
  'comment.received',
  'message.received',
  'conversation.started',
  'message.sent',
  'message.delivered',
  'message.read',
  'message.failed',
  'message.edited',
  'message.deleted',
  'reaction.received',
  'lead.received',
  'post.external.created',
  'post.external.updated',
  'post.external.deleted',
  'account.connected',
  'account.disconnected',
]);

function firstString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

function parseDate(value: unknown) {
  const raw = firstString(value);
  if (!raw) return new Date();
  const asNumber = Number(raw);
  const date = Number.isFinite(asNumber) && asNumber > 1000000000
    ? new Date(asNumber < 100000000000 ? asNumber * 1000 : asNumber)
    : new Date(raw);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function findSmartLinkUrl(text: string | null) {
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s)]+/i);
  return match?.[0] ?? null;
}

async function resolveSmartLinkFromText(workspaceId: string, text: string | null) {
  const url = findSmartLinkUrl(text);
  if (!url) return null;
  const links = await prisma.smartLink.findMany({
    where: { workspaceId },
    select: { id: true, contentId: true, slug: true, destination: true },
    take: 1000,
  });
  return links.find((link) => url.includes(link.id) || url.includes(link.slug) || url === link.destination) ?? null;
}

async function resolveContentForSocialEvent(workspaceId: string, platform: string, postId: string | null) {
  if (!postId) return null;
  return prisma.content.findFirst({
    where: {
      workspaceId,
      platform: platform.toUpperCase() as any,
      externalId: postId,
    },
    select: { id: true },
  }).catch(() => null);
}

async function resolveDmCampaign(workspaceId: string, input: { postId: string | null; text: string | null; eventId: string | null }) {
  const campaign = await prisma.dMCampaign.findFirst({
    where: {
      workspaceId,
      OR: [
        input.eventId ? { zernioAutomationId: input.eventId } : undefined,
        input.postId ? { platformPostId: input.postId } : undefined,
      ].filter(Boolean) as any,
    },
    include: { keywords: true },
  });
  if (!campaign) return null;
  const text = input.text?.toLowerCase() ?? '';
  const keyword = campaign.keywords.find((item) => text.includes(item.keyword.toLowerCase())) ?? campaign.keywords[0] ?? null;
  return { campaign, keyword };
}

function extractSocialEvent(ev: ZernioEvent): ExtractedSocialEvent | null {
  const d = ev.data ?? ev;
  const type = eventType(ev);
  const accountId = extractAccountId(ev);
  if (!accountId) return null;
  const c = d.comment ?? {};
  const m = d.message ?? {};
  const conv = d.conversation ?? {};
  const lead = d.lead ?? {};
  const post = d.post ?? {};
  const reaction = d.reaction ?? {};
  const actor = extractActor(ev);
  const text = firstString(c.text, c.message, m.text, lead.fields ? JSON.stringify(lead.fields) : null, reaction.emoji, post.text, post.content);
  return {
    accountId,
    actor,
    platform: firstString(c.platform, m.platform, conv.platform, post.platform, d.platform, actor?.platform) ?? 'custom',
    text,
    postId: firstString(c.postId, c.platformPostId, c.mediaId, post.platformPostId, post.id, d.postId),
    commentId: firstString(c.id, c.commentId, c.platformCommentId),
    conversationId: firstString(conv.id, conv._id, m.conversationId, d.conversationId),
    messageId: firstString(m.id, m._id, m.messageId, m.platformMessageId, reaction.messageId),
    providerEventId: firstString(ev.id, d.id, d.eventId, c.id, m.id, lead.leadgenId),
    occurredAt: parseDate(ev.timestamp ?? d.timestamp ?? d.createdAt ?? c.createdAt ?? m.createdAt ?? lead.createdAt ?? post.createdAt),
    contentId: null,
    smartLinkId: null,
    keyword: type.startsWith('message.') ? firstString(m.keyword, d.keyword) : null,
  };
}

function zernioToJourneyEventType(type: string) {
  if (type === 'message.sent') return 'dm_sent' as const;
  if (type === 'message.read' || type === 'message.delivered') return 'dm_opened' as const;
  if (type === 'lead.received') return 'form_submit' as const;
  return 'click' as const;
}

export interface ZernioInboxResult {
  handled: boolean;
  reason?: string;
  workspaceId?: string;
  profileId?: string;
  eventId?: string;
}

/**
 * Apply one verified Zernio event. Upserts a BuyerDetectionProfile keyed by
 * (workspaceId, authorChannelId), bumping comment counts and logging activity.
 * Returns a skip reason for events we don't turn into leads.
 */
export async function applyZernioInboxEvent(ev: ZernioEvent): Promise<ZernioInboxResult> {
  const type = eventType(ev);
  if (!LEAD_EVENTS.has(type) && !JOURNEY_EVENTS.has(type)) return { handled: false, reason: `ignored_event:${type}` };

  const socialEvent = extractSocialEvent(ev);
  if (!socialEvent) return { handled: false, reason: 'no_account_id' };

  const owner = await resolveWorkspaceForAccount(socialEvent.accountId);
  if (!owner) return { handled: false, reason: 'unknown_account' };
  const { workspaceId } = owner;

  const smartLink = await resolveSmartLinkFromText(workspaceId, socialEvent.text);
  const content = await resolveContentForSocialEvent(workspaceId, socialEvent.platform, socialEvent.postId);
  const dmCampaign = await resolveDmCampaign(workspaceId, {
    postId: socialEvent.postId,
    text: socialEvent.text,
    eventId: firstString(ev.automationId, ev.data?.automationId, ev.data?.automation?._id, ev.data?.automation?.id),
  });
  socialEvent.smartLinkId = smartLink?.id ?? null;
  socialEvent.contentId = smartLink?.contentId ?? content?.id ?? null;
  socialEvent.keyword = socialEvent.keyword ?? dmCampaign?.keyword?.keyword ?? null;

  let profileId: string | undefined;
  const actor = socialEvent.actor;
  if (LEAD_EVENTS.has(type)) {
    if (!actor) return { handled: false, reason: 'no_actor' };
    const isHighIntent = type === 'lead.received' || actor.isAd;
    const classification = isHighIntent ? 'high_intent' : 'warm_lead';

    const profile = await prisma.buyerDetectionProfile.upsert({
      where: { workspaceId_authorChannelId: { workspaceId, authorChannelId: actor.authorChannelId } },
      create: {
        workspaceId,
        authorChannelId: actor.authorChannelId,
        authorDisplayName: actor.authorDisplayName,
        authorProfileImageUrl: actor.avatar,
        totalComments: 1,
        bestClassification: classification,
        bestIntent: isHighIntent ? 'purchase_intent' : 'product_interest',
        buyerProbability: isHighIntent ? 0.6 : 0.4,
        leadScore: isHighIntent ? 60 : 40,
        compositeScore: isHighIntent ? 60 : 40,
        latestCommentAt: socialEvent.occurredAt,
        topKeywords: actor.text ? [actor.text.slice(0, 120)] : [],
        latestReasoning: { source: `social:${type}`, platform: actor.platform, text: actor.text },
      },
      update: {
        totalComments: { increment: 1 },
        latestCommentAt: socialEvent.occurredAt,
        authorDisplayName: actor.authorDisplayName,
        latestReasoning: { source: `social:${type}`, platform: actor.platform, text: actor.text },
      },
    });
    profileId = profile.id;

    await prisma.leadActivity.create({
      data: {
        workspaceId,
        profileId: profile.id,
        authorChannelId: actor.authorChannelId,
        type: 'note',
        actor: 'social_webhook',
        detail: `${type} on ${actor.platform ?? 'social'}${actor.text ? `: ${actor.text.slice(0, 140)}` : ''}`,
        metadata: {
          accountId: socialEvent.accountId,
          postId: socialEvent.postId,
          commentId: socialEvent.commentId,
          conversationId: socialEvent.conversationId,
          messageId: socialEvent.messageId,
          smartLinkId: socialEvent.smartLinkId,
          contentId: socialEvent.contentId,
        },
      },
    });
  }

  if (JOURNEY_EVENTS.has(type)) {
    const identities = [
      actor?.authorChannelId ? { type: 'FINGERPRINT' as const, value: `${socialEvent.platform}:${actor.authorChannelId}` } : null,
      actor?.authorChannelId ? { type: 'FINGERPRINT' as const, value: `social:${actor.authorChannelId}` } : null,
      actor?.authorChannelId && socialEvent.platform === 'instagram' ? { type: 'IG_USERNAME' as const, value: actor.authorChannelId } : null,
      socialEvent.conversationId ? { type: 'FINGERPRINT' as const, value: `conversation:${socialEvent.conversationId}` } : null,
      socialEvent.messageId ? { type: 'FINGERPRINT' as const, value: `message:${socialEvent.messageId}` } : null,
    ].filter(Boolean) as Array<{ type: 'FINGERPRINT' | 'IG_USERNAME'; value: string }>;
    const visitorId = await resolveIdentity(
      workspaceId,
      identities.length ? identities : [{ type: 'FINGERPRINT', value: `social-event:${socialEvent.providerEventId ?? crypto.randomUUID()}` }],
    );
    const event = buildCanonicalJourneyEvent({
      workspaceId,
      visitorId,
      sessionId: toUuid(socialEvent.conversationId ?? socialEvent.messageId ?? socialEvent.providerEventId),
      contentId: socialEvent.contentId,
      smartLinkId: socialEvent.smartLinkId,
      eventType: zernioToJourneyEventType(type),
      platform: toAnalyticsPlatform(socialEvent.platform),
      keyword: socialEvent.keyword ?? undefined,
      provider: 'zernio',
      providerEventId: socialEvent.providerEventId ?? undefined,
      metadata: {
        type,
        accountId: socialEvent.accountId,
        account: owner.account,
        actor,
        postId: socialEvent.postId,
        commentId: socialEvent.commentId,
        conversationId: socialEvent.conversationId,
        messageId: socialEvent.messageId,
        text: socialEvent.text,
        raw: ev,
      },
      occurredAt: socialEvent.occurredAt,
    });
    await insertEvents([event]);
  }

  return { handled: true, workspaceId, profileId, eventId: socialEvent.providerEventId ?? undefined };
}
