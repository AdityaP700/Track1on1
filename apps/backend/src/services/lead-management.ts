import { prisma } from 'track1on1-db';
import { updateBuyerDetectionProfile } from './buyer-detection.js';
import { computeCompositeLeadScore } from './lead-scoring.js';
import { resolveIdentity, type IdentityInput } from '../identity.js';
import { BuyerDetectionClassification } from 'track1on1-types';

/**
 * Lead management: outreach status, ownership, notes, saved lead lists,
 * external verification, and an activity audit trail on top of Buyer Detection
 * profiles. This is the layer that turns "detected intent" into a workable
 * sales pipeline.
 */

export const OUTREACH_STATUSES = [
  'new',
  'reviewed',
  'contacted',
  'qualified',
  'won',
  'lost',
  'archived',
] as const;

export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];

export const VERIFICATION_SOURCES = [
  'stripe',
  'hubspot',
  'salesforce',
  'pipedrive',
  'convertkit',
  'kajabi',
  'teachable',
  'skool',
  'circle',
  'manual',
  'webhook',
] as const;

export type VerificationSource = (typeof VERIFICATION_SOURCES)[number];

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function isOutreachStatus(value: unknown): value is OutreachStatus {
  return OUTREACH_STATUSES.includes(value as OutreachStatus);
}

export function isVerificationSource(value: unknown): value is VerificationSource {
  return VERIFICATION_SOURCES.includes(value as VerificationSource);
}

async function logActivity(params: {
  workspaceId: string;
  profileId: string | null;
  authorChannelId: string;
  type: string;
  detail?: string | null;
  actor?: string | null;
  metadata?: Record<string, unknown> | null;
}) {
  await prisma.leadActivity.create({
    data: {
      workspaceId: params.workspaceId,
      profileId: params.profileId,
      authorChannelId: params.authorChannelId,
      type: params.type,
      detail: params.detail ?? null,
      actor: params.actor ?? null,
      metadata: (params.metadata as object) ?? undefined,
    },
  });
}

export interface LeadUpdateInput {
  outreachStatus?: OutreachStatus;
  ownerName?: string | null;
  notes?: string | null;
  reviewed?: boolean;
  actor?: string | null;
}

/**
 * Update outreach state on a single lead (by author channel id) and record
 * an activity entry for every meaningful change.
 */
export async function updateLead(
  workspaceId: string,
  authorChannelId: string,
  input: LeadUpdateInput,
) {
  const profile = await prisma.buyerDetectionProfile.findUnique({
    where: { workspaceId_authorChannelId: { workspaceId, authorChannelId } },
  });

  if (!profile) return null;

  const data: Record<string, unknown> = {};
  const changes: string[] = [];

  if (input.outreachStatus && input.outreachStatus !== profile.outreachStatus) {
    data.outreachStatus = input.outreachStatus;
    if (input.outreachStatus === 'contacted' && !profile.contactedAt) {
      data.contactedAt = new Date();
    }
    changes.push(`status -> ${input.outreachStatus}`);
  }

  if (input.ownerName !== undefined && input.ownerName !== profile.ownerName) {
    data.ownerName = input.ownerName;
    changes.push(input.ownerName ? `assigned to ${input.ownerName}` : 'unassigned');
  }

  if (input.notes !== undefined && input.notes !== profile.notes) {
    data.notes = input.notes;
    changes.push('notes updated');
  }

  if (input.reviewed && !profile.reviewedAt) {
    data.reviewedAt = new Date();
    changes.push('marked reviewed');
  }

  if (Object.keys(data).length === 0) {
    return { profile, changed: false };
  }

  const updated = await prisma.buyerDetectionProfile.update({
    where: { id: profile.id },
    data,
  });

  await logActivity({
    workspaceId,
    profileId: profile.id,
    authorChannelId,
    type: input.outreachStatus ? 'status_change' : 'note',
    detail: changes.join('; '),
    actor: input.actor ?? null,
    metadata: { changes },
  });

  return { profile: updated, changed: true, changes };
}

/** Apply the same outreach update to many leads at once. */
export async function bulkUpdateLeads(
  workspaceId: string,
  authorChannelIds: string[],
  input: LeadUpdateInput,
) {
  let updated = 0;
  for (const authorChannelId of Array.from(new Set(authorChannelIds))) {
    const result = await updateLead(workspaceId, authorChannelId, input);
    if (result?.changed) updated += 1;
  }
  return { requested: authorChannelIds.length, updated };
}

/* --------------------------------- Lists --------------------------------- */

export async function listLeadLists(workspaceId: string) {
  const lists = await prisma.leadList.findMany({
    where: { workspaceId },
    orderBy: { updatedAt: 'desc' },
    include: { _count: { select: { members: true } } },
  });

  return lists.map((list) => ({
    id: list.id,
    name: list.name,
    description: list.description,
    memberCount: list._count.members,
    createdAt: list.createdAt.toISOString(),
    updatedAt: list.updatedAt.toISOString(),
  }));
}

export async function createLeadList(workspaceId: string, name: string, description?: string | null) {
  const trimmed = name.trim();
  if (!trimmed) return null;

  return prisma.leadList.upsert({
    where: { workspaceId_name: { workspaceId, name: trimmed } },
    update: { description: description ?? null },
    create: { workspaceId, name: trimmed, description: description ?? null },
  });
}

export async function deleteLeadList(workspaceId: string, listId: string) {
  const result = await prisma.leadList.deleteMany({ where: { id: listId, workspaceId } });
  return result.count > 0;
}

/** Add buyer profiles (by author channel id) to a saved list. */
export async function addLeadsToList(
  workspaceId: string,
  listId: string,
  authorChannelIds: string[],
  actor?: string | null,
) {
  const list = await prisma.leadList.findFirst({ where: { id: listId, workspaceId } });
  if (!list) return null;

  const profiles = await prisma.buyerDetectionProfile.findMany({
    where: { workspaceId, authorChannelId: { in: Array.from(new Set(authorChannelIds)) } },
    select: { id: true, authorChannelId: true },
  });

  let added = 0;
  for (const profile of profiles) {
    const result = await prisma.leadListMember.upsert({
      where: { listId_profileId: { listId, profileId: profile.id } },
      update: {},
      create: { listId, profileId: profile.id },
    });
    if (result) added += 1;
    await logActivity({
      workspaceId,
      profileId: profile.id,
      authorChannelId: profile.authorChannelId,
      type: 'added_to_list',
      detail: `added to list "${list.name}"`,
      actor: actor ?? null,
      metadata: { listId },
    });
  }

  await prisma.leadList.update({ where: { id: listId }, data: { updatedAt: new Date() } });

  return { listId, name: list.name, matched: profiles.length, added };
}

export async function getLeadListMembers(workspaceId: string, listId: string) {
  const list = await prisma.leadList.findFirst({
    where: { id: listId, workspaceId },
    include: {
      members: {
        include: { profile: true },
        orderBy: { addedAt: 'desc' },
      },
    },
  });

  if (!list) return null;

  return {
    id: list.id,
    name: list.name,
    description: list.description,
    members: list.members.map((member) => ({
      authorChannelId: member.profile.authorChannelId,
      authorDisplayName: member.profile.authorDisplayName,
      outreachStatus: member.profile.outreachStatus,
      ownerName: member.profile.ownerName,
      leadScore: member.profile.leadScore,
      compositeScore: member.profile.compositeScore,
      buyerProbability: member.profile.buyerProbability,
      isVerifiedCustomer: member.profile.isVerifiedCustomer,
      addedAt: member.addedAt.toISOString(),
    })),
  };
}

/* ------------------------------ Verification ------------------------------ */

export interface VerifyLeadInput {
  source: VerificationSource;
  status?: 'verified' | 'customer' | 'refunded' | 'unverified';
  externalId?: string | null;
  email?: string | null;
  revenueUsd?: number | null;
  metadata?: Record<string, unknown> | null;
  actor?: string | null;
}

/**
 * Record an external verification for a lead. Only after this does the platform
 * mark someone as a confirmed customer — intent alone never does.
 */
export async function verifyLead(
  workspaceId: string,
  authorChannelId: string,
  input: VerifyLeadInput,
) {
  const profile = await prisma.buyerDetectionProfile.findUnique({
    where: { workspaceId_authorChannelId: { workspaceId, authorChannelId } },
  });

  if (!profile) return null;

  const status = input.status ?? 'verified';
  const isCustomer = status === 'verified' || status === 'customer';

  const verification = await prisma.leadVerification.create({
    data: {
      workspaceId,
      profileId: profile.id,
      authorChannelId,
      source: input.source,
      status,
      externalId: input.externalId ?? null,
      email: input.email ?? null,
      revenueUsd: input.revenueUsd != null ? input.revenueUsd.toString() : null,
      metadata: (input.metadata as object) ?? undefined,
    },
  });

  await prisma.buyerDetectionProfile.update({
    where: { id: profile.id },
    data: {
      isVerifiedCustomer: isCustomer,
      verificationSource: isCustomer ? input.source : profile.verificationSource,
      ...(isCustomer && profile.outreachStatus === 'new' ? { outreachStatus: 'won' } : {}),
    },
  });

  await logActivity({
    workspaceId,
    profileId: profile.id,
    authorChannelId,
    type: 'verified',
    detail: `${input.source} verification: ${status}`,
    actor: input.actor ?? null,
    metadata: { verificationId: verification.id, source: input.source, status },
  });

  // Link the verified identity into the visitor graph so the YouTube commenter
  // connects to their email / Stripe customer for journey reconstruction.
  await linkVerifiedIdentity(workspaceId, authorChannelId, input);

  // Recompute composite score so verification immediately boosts ranking.
  await updateBuyerDetectionProfile(workspaceId, authorChannelId);

  return verification;
}

/**
 * Connect a verified lead's external identifiers (email, Stripe customer id)
 * into the canonical visitor graph. We anchor on the YouTube channel id so
 * repeated verifications of the same commenter resolve to one visitor.
 */
async function linkVerifiedIdentity(
  workspaceId: string,
  authorChannelId: string,
  input: VerifyLeadInput,
) {
  const identities: IdentityInput[] = [
    // YouTube channel id is stored as a fingerprint-style anchor.
    { type: 'FINGERPRINT', value: `yt:${authorChannelId}` },
  ];
  // Normalize like webhook-attribution does, so "Test@Example.com" from a
  // YouTube lead and "test@example.com" from a webhook resolve to one visitor.
  if (input.email) identities.push({ type: 'EMAIL', value: input.email.trim().toLowerCase() });
  if (input.source === 'stripe' && input.externalId) {
    identities.push({ type: 'STRIPE_CUST_ID', value: input.externalId });
  }

  try {
    const visitorId = await resolveIdentity(workspaceId, identities);

    // Promote to a Customer record when we have revenue/email and it's a real sale.
    if ((input.status === 'customer' || input.status === 'verified') && (input.email || input.revenueUsd)) {
      const existing = await prisma.customer.findUnique({ where: { visitorId } });
      if (!existing) {
        await prisma.customer.create({
          data: {
            workspaceId,
            visitorId,
            email: input.email ?? null,
            ltvUsd: input.revenueUsd != null ? input.revenueUsd.toString() : '0',
          },
        });
      } else if (input.revenueUsd != null) {
        await prisma.customer.update({
          where: { id: existing.id },
          data: {
            ltvUsd: (Number(existing.ltvUsd) + input.revenueUsd).toString(),
            email: existing.email ?? input.email ?? null,
          },
        });
      }
    }

    await logActivity({
      workspaceId,
      profileId: null,
      authorChannelId,
      type: 'identity_linked',
      detail: `linked ${identities.length} identifier(s) to visitor`,
      metadata: { visitorId, identityTypes: identities.map((i) => i.type) },
    });
  } catch (error) {
    // Identity linking is best-effort; verification itself already succeeded.
    console.error('Verified identity link failed:', error);
  }
}

export async function getLeadActivity(workspaceId: string, authorChannelId: string, limit = 50) {
  const [profile, activities, verifications] = await Promise.all([
    prisma.buyerDetectionProfile.findUnique({
      where: { workspaceId_authorChannelId: { workspaceId, authorChannelId } },
    }),
    prisma.leadActivity.findMany({
      where: { workspaceId, authorChannelId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    }),
    prisma.leadVerification.findMany({
      where: { workspaceId, authorChannelId },
      orderBy: { verifiedAt: 'desc' },
    }),
  ]);

  if (!profile) return null;

  return {
    authorChannelId,
    authorDisplayName: profile.authorDisplayName,
    outreachStatus: profile.outreachStatus,
    ownerName: profile.ownerName,
    notes: profile.notes,
    reviewedAt: profile.reviewedAt?.toISOString() ?? null,
    contactedAt: profile.contactedAt?.toISOString() ?? null,
    isVerifiedCustomer: profile.isVerifiedCustomer,
    verificationSource: profile.verificationSource,
    leadScore: profile.leadScore,
    compositeScore: profile.compositeScore,
    topKeywords: asStringArray(profile.topKeywords),
    latestReasoning: asStringArray(profile.latestReasoning),
    activities: activities.map((activity) => ({
      id: activity.id,
      type: activity.type,
      detail: activity.detail,
      actor: activity.actor,
      createdAt: activity.createdAt.toISOString(),
    })),
    verifications: verifications.map((verification) => ({
      id: verification.id,
      source: verification.source,
      status: verification.status,
      externalId: verification.externalId,
      email: verification.email,
      revenueUsd: verification.revenueUsd ? Number(verification.revenueUsd) : null,
      verifiedAt: verification.verifiedAt.toISOString(),
    })),
  };
}

/* ------------------------------ Filtered export --------------------------- */

export interface LeadFilter {
  classification?: string;
  intent?: string;
  outreachStatus?: string;
  ownerName?: string;
  minScore?: number;
  verifiedOnly?: boolean;
  listId?: string;
  search?: string;
}

export async function queryLeads(workspaceId: string, filter: LeadFilter, limit = 200) {
  let profileIdsInList: string[] | null = null;
  if (filter.listId) {
    const members = await prisma.leadListMember.findMany({
      where: { listId: filter.listId, list: { workspaceId } },
      select: { profileId: true },
    });
    profileIdsInList = members.map((member) => member.profileId);
    if (profileIdsInList.length === 0) return [];
  }

  const profiles = await prisma.buyerDetectionProfile.findMany({
    where: {
      workspaceId,
      ...(filter.classification ? { bestClassification: filter.classification } : {}),
      ...(filter.intent ? { bestIntent: filter.intent } : {}),
      ...(filter.outreachStatus ? { outreachStatus: filter.outreachStatus } : {}),
      ...(filter.ownerName ? { ownerName: filter.ownerName } : {}),
      ...(filter.minScore != null ? { compositeScore: { gte: filter.minScore } } : {}),
      ...(filter.verifiedOnly ? { isVerifiedCustomer: true } : {}),
      ...(profileIdsInList ? { id: { in: profileIdsInList } } : {}),
      ...(filter.search
        ? {
            OR: [
              { authorDisplayName: { contains: filter.search, mode: 'insensitive' as const } },
              { authorChannelId: { contains: filter.search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    },
    orderBy: [{ compositeScore: 'desc' }, { leadScore: 'desc' }, { latestCommentAt: 'desc' }],
    take: limit,
  });

  return profiles;
}

/**
 * Backfill composite scores for profiles created before composite scoring
 * existed (or whose inputs changed). Recomputes purely from already-stored
 * aggregate fields without re-running the classifier.
 */
export async function backfillCompositeScores(workspaceId: string) {
  const profiles = await prisma.buyerDetectionProfile.findMany({ where: { workspaceId } });

  // Count unique videos per author in one pass.
  const comments = await prisma.youTubeComment.findMany({
    where: { workspaceId },
    select: { authorChannelId: true, contentId: true },
  });
  const videosByAuthor = new Map<string, Set<string>>();
  for (const comment of comments) {
    const set = videosByAuthor.get(comment.authorChannelId) ?? new Set<string>();
    set.add(comment.contentId);
    videosByAuthor.set(comment.authorChannelId, set);
  }

  let updated = 0;
  for (const profile of profiles) {
    const composite = computeCompositeLeadScore({
      bestLeadScore: profile.leadScore,
      bestClassification: profile.bestClassification as BuyerDetectionClassification,
      totalComments: profile.totalComments,
      buyerIntentComments: profile.buyerIntentComments,
      highIntentComments: profile.highIntentComments,
      warmLeadComments: profile.warmLeadComments,
      negativeComments: profile.negativeComments,
      uniqueVideos: videosByAuthor.get(profile.authorChannelId)?.size ?? 1,
      latestCommentAt: profile.latestCommentAt,
      isVerifiedCustomer: profile.isVerifiedCustomer,
    });

    if (composite.compositeScore !== profile.compositeScore) {
      await prisma.buyerDetectionProfile.update({
        where: { id: profile.id },
        data: { compositeScore: composite.compositeScore },
      });
      updated += 1;
    }
  }

  return { profiles: profiles.length, updated };
}

/* --------------------------- Comment drill-down --------------------------- */

/** All comments + their analysis for a single lead (drill-down view). */
export async function getLeadComments(workspaceId: string, authorChannelId: string, limit = 100) {
  const comments = await prisma.youTubeComment.findMany({
    where: { workspaceId, authorChannelId },
    include: { content: true, buyerDetectionAnalysis: true },
    orderBy: { publishedAt: 'desc' },
    take: limit,
  });

  return comments.map((comment) => ({
    id: comment.id,
    youtubeCommentId: comment.youtubeCommentId,
    videoTitle: comment.content.title,
    videoId: comment.content.externalId,
    text: comment.textOriginal,
    likeCount: comment.likeCount,
    isReply: Boolean(comment.parentCommentId),
    publishedAt: comment.publishedAt.toISOString(),
    classification: comment.buyerDetectionAnalysis?.classification ?? 'neutral',
    intent: comment.buyerDetectionAnalysis?.intent ?? 'general_discussion',
    leadScore: comment.buyerDetectionAnalysis?.leadScore ?? 0,
    confidence: comment.buyerDetectionAnalysis?.confidence ?? 0,
    buyerProbability: comment.buyerDetectionAnalysis?.buyerProbability ?? 0,
    reasoning: asStringArray(comment.buyerDetectionAnalysis?.reasoning),
    keywords: asStringArray(comment.buyerDetectionAnalysis?.keywords),
  }));
}

/* ------------------------------- CRM push --------------------------------- */

/**
 * Push selected leads to a configured generic CRM webhook. Records a `crm_push`
 * activity per lead. Returns counts; never throws on individual failures.
 */
export async function pushLeadsToCrm(
  workspaceId: string,
  authorChannelIds: string[],
  webhookUrl: string,
  actor?: string | null,
) {
  const profiles = await prisma.buyerDetectionProfile.findMany({
    where: { workspaceId, authorChannelId: { in: Array.from(new Set(authorChannelIds)) } },
  });

  let pushed = 0;
  let failed = 0;
  for (const profile of profiles) {
    const payload = {
      workspaceId,
      authorChannelId: profile.authorChannelId,
      name: profile.authorDisplayName,
      classification: profile.bestClassification,
      intent: profile.bestIntent,
      leadScore: profile.leadScore,
      compositeScore: profile.compositeScore,
      buyerProbability: profile.buyerProbability,
      outreachStatus: profile.outreachStatus,
      ownerName: profile.ownerName,
      isVerifiedCustomer: profile.isVerifiedCustomer,
      verificationSource: profile.verificationSource,
      topKeywords: asStringArray(profile.topKeywords),
      notes: profile.notes,
    };
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`CRM webhook responded ${res.status}`);
      pushed += 1;
      await logActivity({
        workspaceId,
        profileId: profile.id,
        authorChannelId: profile.authorChannelId,
        type: 'crm_push',
        detail: `pushed to CRM webhook (${res.status})`,
        actor: actor ?? null,
        metadata: { webhookUrl },
      });
    } catch (error) {
      failed += 1;
      await logActivity({
        workspaceId,
        profileId: profile.id,
        authorChannelId: profile.authorChannelId,
        type: 'crm_push',
        detail: `CRM push failed: ${error instanceof Error ? error.message : 'unknown'}`,
        actor: actor ?? null,
        metadata: { webhookUrl, failed: true },
      });
    }
  }

  return { requested: authorChannelIds.length, matched: profiles.length, pushed, failed };
}
