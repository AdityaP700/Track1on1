import 'dotenv/config';
import { Queue, Worker, type ConnectionOptions } from 'bullmq';
import { insertEvents } from 'track1on1-clickhouse';
import { ClickHouseAnalyticsEvent } from 'track1on1-types';
import { prisma } from 'track1on1-db';
import crypto from 'crypto';
import config from './config.js';
import {
  calculateMultipleAttributions,
  Touch,
} from './attribution.js';
import { resolveIdentity, type IdentityInput } from './identity.js';
import { analyzeYouTubeCommentsBatch } from './services/buyer-detection.js';
import { syncYouTubeVideoComments } from './services/youtube.js';
import { isYouTubeQuotaError } from './services/sync-logic.js';
import { runRetentionSweep } from './services/retention.js';
import { isZernioConfigured, sendCommentPrivateReply, ZernioError } from './services/zernio.js';
import { assertWithinDmLimit, incrementDm, PlanLimitError, type DmPlatform } from './services/plans.js';
import { syncZernioAnalyticsForConnectedWorkspaces } from './services/social-analytics.js';

// Define job types
export interface EventsJobData {
  events: ClickHouseAnalyticsEvent[];
}

export interface DMWebhookJobData {
  workspaceId: string;
  platform: 'instagram' | 'twitter' | 'linkedin' | 'reddit';
  commenterId: string;
  commenterUsername: string;
  commentText: string;
  postId: string;
  // The comment that triggered this, needed for Zernio's private-reply DM
  // (DM the author of a comment). Optional for backward compatibility.
  commentId?: string;
}

export interface AttributionRunJobData {
  workspaceId: string;
  contentId?: string;
}

export interface ContentScoringJobData {
  workspaceId: string;
  weekOf: Date;
}

export interface BuyerDetectionJobData {
  workspaceId: string;
  commentIds: string[];
  source: 'comment_sync' | 'manual_reanalyze';
}

export interface YouTubeCommentSyncJobData {
  workspaceId: string;
  contentId?: string;
  videoId?: string;
  videoLimit?: number;
  maxResults?: number;
  maxPages?: number;
  maxReplyPages?: number;
  pageToken?: string;
  analyze?: boolean;
  fullSync?: boolean;
  continueUntilComplete?: boolean;
  includeReplies?: boolean;
  resetCursor?: boolean;
  realtime?: boolean;
}

export interface RetentionSweepJobData {
  trigger?: 'scheduled' | 'manual';
}

export interface ZernioAnalyticsSyncJobData {
  workspaceId?: string;
  days?: number;
  platform?: string;
  accountId?: string;
  trigger?: 'scheduled' | 'manual';
}

function getBullMQConnection(): ConnectionOptions {
  const redisUrl = new URL(config.REDIS_URL);

  return {
    host: redisUrl.hostname,
    port: redisUrl.port ? Number(redisUrl.port) : 6379,
    username: redisUrl.username || undefined,
    password: redisUrl.password || undefined,
    db: redisUrl.pathname && redisUrl.pathname !== '/' ? Number(redisUrl.pathname.slice(1)) : 0,
    maxRetriesPerRequest: null,
  };
}

const connection = getBullMQConnection();
const defaultJobOptions = {
  attempts: 5,
  backoff: {
    type: 'exponential',
    delay: 1000,
  },
  removeOnComplete: true,
  removeOnFail: 1000,
};

function isPermanentYouTubeCommentSyncError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes('YouTube comments request failed: 404') ||
    message.includes('"reason": "videoNotFound"') ||
    message.includes('"reason":"videoNotFound"') ||
    message.includes('"reason": "commentsDisabled"') ||
    message.includes('"reason":"commentsDisabled"')
  );
}

// Create job queues
export const eventsQueue = new Queue<EventsJobData, unknown, string>('events', { connection, defaultJobOptions });
export const dmWebhookQueue = new Queue<DMWebhookJobData, unknown, string>('dm-webhooks', { connection, defaultJobOptions });
export const attributionQueue = new Queue<AttributionRunJobData, unknown, string>('attribution', { connection, defaultJobOptions });
export const scoringQueue = new Queue<ContentScoringJobData, unknown, string>('scoring', { connection, defaultJobOptions });
export const buyerDetectionQueue = new Queue<BuyerDetectionJobData, unknown, string>('buyer-detection', { connection, defaultJobOptions });
export const youtubeCommentSyncQueue = new Queue<YouTubeCommentSyncJobData, unknown, string>('youtube-comment-sync', { connection, defaultJobOptions });
export const retentionQueue = new Queue<RetentionSweepJobData, unknown, string>('retention', { connection, defaultJobOptions });
export const zernioAnalyticsSyncQueue = new Queue<ZernioAnalyticsSyncJobData, unknown, string>('zernio-analytics-sync', { connection, defaultJobOptions });

// Event ingestion worker - batches events to ClickHouse
export const eventsWorker = new Worker<EventsJobData>(
  'events',
  async (job) => {
    try {
      await insertEvents(job.data.events);
      console.log(`✓ Batch ingested: ${job.data.events.length} events to ClickHouse`);
      return { success: true, count: job.data.events.length };
    } catch (error) {
      console.error('❌ Event ingestion failed:', error);
      throw error;
    }
  },
  {
    connection,
    concurrency: 5,
    stalledInterval: 30000,
    maxStalledCount: 2,
    settings: {
      backoffStrategy: async (attemptsMade) => {
        return Math.min(1000 * Math.pow(2, attemptsMade), 30000);
      },
    },
  }
);

// DM webhook handler worker
export const dmWebhookWorker = new Worker<DMWebhookJobData>(
  'dm-webhooks',
  async (job) => {
    const { workspaceId, platform, commenterId, commenterUsername, commentText, postId, commentId } = job.data;

    try {
      // Find matching keyword campaign
      const keywordCampaign = await prisma.dMKeyword.findFirst({
        where: {
          campaign: {
            workspaceId,
            platform: platform.toUpperCase() as any,
            isActive: true,
          },
          keyword: {
            equals: commentText.trim().toLowerCase(),
            mode: 'insensitive',
          },
        },
        include: { campaign: true },
      });

      if (!keywordCampaign) {
        console.log(`No matching keyword campaign for: "${commentText}"`);
        return { success: true, matched: false };
      }

      // Compose the reply: configured message plus the tracking link, if any.
      const text = keywordCampaign.linkAttached
        ? `${keywordCampaign.replyMessage}\n\n${keywordCampaign.linkAttached}`
        : keywordCampaign.replyMessage;

      // Resolve which Zernio-connected account to send from for this
      // workspace + platform. This is how we send the DM without Track1on1
      // ever holding Meta/X messaging approval — Zernio's app does.
      const accountId = await resolveZernioAccountId(workspaceId, platform);

      if (!isZernioConfigured() || !accountId) {
        // Permanent condition (no Zernio key / account connected): don't retry.
        console.warn(
          `DM matched but not sent (keyword="${keywordCampaign.keyword}", platform=${platform}): ` +
            `${!isZernioConfigured() ? 'ZERNIO_API_KEY not configured' : 'no connected Zernio account'}`,
        );
        return { success: true, matched: true, sent: false, reason: 'zernio_unconfigured' };
      }

      // Hard-block on the monthly DM quota for this plan + platform.
      try {
        await assertWithinDmLimit(workspaceId, platform as DmPlatform);
      } catch (limitError) {
        if (limitError instanceof PlanLimitError) {
          console.warn(`DM skipped — ${limitError.message} (workspace=${workspaceId})`);
          return { success: true, matched: true, sent: false, reason: limitError.code };
        }
        throw limitError;
      }

      // Private-reply (DM the comment author) is Instagram/Facebook only and
      // needs the comment id. The primary auto-DM path is a Zernio
      // comment-automation; this manual path is a fallback.
      if (platform !== 'instagram') {
        console.warn(`DM not sent: private-reply unsupported on ${platform} (Instagram/Facebook only).`);
        return { success: true, matched: true, sent: false, reason: 'platform_unsupported' };
      }
      if (!commentId) {
        console.warn('DM not sent: no commentId on job (required for Zernio private-reply).');
        return { success: true, matched: true, sent: false, reason: 'missing_comment_id' };
      }

      let result: { id?: string; messageId?: string };
      try {
        result = await sendCommentPrivateReply({ accountId, postId, commentId, text });
      } catch (sendError) {
        // 4xx = bad recipient/scope/account → permanent, don't burn retries.
        // Everything else (5xx, network) bubbles up so BullMQ retries.
        if (
          sendError instanceof ZernioError &&
          typeof sendError.status === 'number' &&
          sendError.status >= 400 &&
          sendError.status < 500
        ) {
          console.error(
            `DM send permanently failed (keyword="${keywordCampaign.keyword}", status=${sendError.status}): ${sendError.message}`,
          );
          return { success: true, matched: true, sent: false, reason: `zernio_${sendError.status}` };
        }
        throw sendError;
      }

      // The DM is sent — from here on, nothing may throw: a thrown error makes
      // BullMQ retry the whole job, which would re-send the DM to the user.
      try {
        // Count it against the monthly quota.
        await incrementDm(workspaceId, platform as DmPlatform);

        // Record a funnel marker so DMs feed the attribution pipeline. Anchor
        // it to the commenter's identity graph (same pattern as the yt: anchor
        // in lead-management) so a later conversion by this person can be
        // attributed back to the DM instead of landing on a throwaway visitor.
        const dmIdentities: IdentityInput[] = [
          { type: 'FINGERPRINT', value: `${platform}:${commenterId}` },
        ];
        if (commenterUsername) {
          dmIdentities.push({ type: 'IG_USERNAME', value: commenterUsername.toLowerCase() });
        }
        const dmVisitorId = await resolveIdentity(workspaceId, dmIdentities);

        await eventsQueue.add(
          'ingest',
          {
            events: [
              {
                event_id: crypto.randomUUID(),
                workspace_id: workspaceId,
                visitor_id: dmVisitorId,
                session_id: crypto.randomUUID(),
                journey_id: crypto.randomUUID(),
                event_type: 'dm_sent',
                platform: platform as any,
                // Stamp the trigger keyword so getDMKeywordRevenueStats can
                // count dispatches per keyword on the DM attribution page.
                keyword: keywordCampaign.keyword,
                occurred_at: new Date().toISOString(),
              },
            ],
          },
          { removeOnComplete: true },
        );
      } catch (postSendError) {
        console.error('Post-send DM bookkeeping failed (DM was sent, not retrying):', postSendError);
      }

      console.log(`✓ DM sent via Zernio: keyword="${keywordCampaign.keyword}" → @${commenterUsername}`);
      return {
        success: true,
        matched: true,
        sent: true,
        messageId: result.messageId ?? result.id ?? null,
      };
    } catch (error) {
      console.error('❌ DM webhook processing failed:', error);
      throw error;
    }
  },
  {
    connection,
    concurrency: 3,
  }
);

// Attribution calculation worker
export const attributionWorker = new Worker<AttributionRunJobData>(
  'attribution',
  async (job) => {
    const { workspaceId, contentId } = job.data;

    try {
      // Create attribution run record
      const attributionRun = await prisma.attributionRun.create({
        data: {
          workspaceId,
          status: 'RUNNING',
        },
      });

      // Fetch all conversions with their touches for this workspace
      const conversions = await prisma.conversion.findMany({
        where: {
          journey: {
            visitor: {
              workspaceId,
            },
          },
        },
        include: {
          journey: {
            include: {
              visitor: true,
            },
          },
          touches: {
            include: {
              content: true,
            },
            orderBy: {
              touchSequence: 'asc',
            },
          },
        },
      });

      let totalAttributions = 0;

      // Process each conversion
      for (const conversion of conversions) {
        if (!conversion.revenueUsd || conversion.touches.length === 0) {
          continue; // Skip if no revenue or no touches
        }

        const revenueUsd = parseFloat(conversion.revenueUsd.toString());

        // Convert touches to attribution format. Touches whose content was
        // deleted (FK set null) can't receive credit — ContentAttribution
        // requires a contentId — so drop them rather than crash the run.
        const touches: Touch[] = conversion.touches
          .filter((touch) => touch.contentId)
          .map((touch) => ({
            contentId: touch.contentId!,
            touchedAt: touch.touchedAt,
            sequence: touch.touchSequence,
          }));
        if (touches.length === 0) {
          continue;
        }

        // Calculate all 5 attribution models
        const attributions = calculateMultipleAttributions(touches, revenueUsd);

        // Store attribution results in database
        for (const [model, allocations] of attributions) {
          for (const [contentIdKey, amount] of allocations) {
            if (contentId && contentIdKey !== contentId) {
              continue; // Skip if filtering by specific content
            }

            // Only store if amount is significant (> $0.01)
            if (amount >= 0.01) {
              await prisma.contentAttribution.upsert({
                where: {
                  contentId_attributionRunId_modelType: {
                    contentId: contentIdKey,
                    attributionRunId: attributionRun.id,
                    modelType: model,
                  },
                },
                update: {
                  revenueUsd: amount.toString(),
                  calculatedAt: new Date(),
                },
                create: {
                  contentId: contentIdKey,
                  attributionRunId: attributionRun.id,
                  modelType: model,
                  revenueUsd: amount.toString(),
                },
              });

              totalAttributions++;
            }
          }
        }
      }

      // Mark attribution run as complete
      await prisma.attributionRun.update({
        where: { id: attributionRun.id },
        data: {
          completedAt: new Date(),
          status: 'COMPLETED',
        },
      });

      console.log(
        `✓ Attribution run completed: ${conversions.length} conversions, ${totalAttributions} allocations`,
      );
      return {
        success: true,
        workspaceId,
        conversionsProcessed: conversions.length,
        allocationsStored: totalAttributions,
      };
    } catch (error) {
      console.error('❌ Attribution calculation failed:', error);

      // Mark run as failed
      try {
        await prisma.attributionRun.updateMany({
          where: { workspaceId, status: 'RUNNING' },
          data: { status: 'FAILED' },
        });
      } catch (e) {
        console.error('Failed to mark attribution run as failed:', e);
      }

      throw error;
    }
  },
  {
    connection,
    concurrency: 1,
  }
);

// Content scoring worker - calculates content value metrics weekly
export const scoringWorker = new Worker<ContentScoringJobData>(
  'scoring',
  async (job) => {
    const { workspaceId, weekOf } = job.data;
    const weekStart = new Date(weekOf);
    const weekEnd = new Date(weekStart.getTime() + 7 * 24 * 60 * 60 * 1000);

    try {
      // Fetch all content for this workspace
      const contents = await prisma.content.findMany({
        where: { workspaceId },
      });

      let scoredContents = 0;

      for (const content of contents) {
        // Calculate revenue score (from latest attribution run)
        const latestAttribution = await prisma.contentAttribution.findFirst({
          where: {
            contentId: content.id,
            attributionRun: {
              status: 'COMPLETED',
            },
          },
          orderBy: {
            calculatedAt: 'desc',
          },
        });

        const revenueScore = latestAttribution
          ? parseFloat(latestAttribution.revenueUsd.toString())
          : 0;

        // Calculate lead score (count of new leads attributed)
        const leadScore = await prisma.conversion.count({
          where: {
            journey: {
              visitor: { workspaceId },
            },
            touches: {
              some: {
                contentId: content.id,
                touchedAt: {
                  gte: weekStart,
                  lt: weekEnd,
                },
              },
            },
          },
        });

        // Calculate customer score (count of customers from this content)
        const customerScore = await prisma.customer.count({
          where: {
            workspaceId,
            visitor: {
              journeys: {
                some: {
                  conversions: {
                    some: {
                      touches: {
                        some: {
                          contentId: content.id,
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        });

        // Influence score (in Phase 2+, this comes from YouTube API views, IG followers, etc.)
        const influenceScore = 0; // TODO: Integrate with platform APIs

        // LTV score (weighted combination)
        const ltvScore = (revenueScore * 0.5) + (leadScore * 100) + (customerScore * 500);

        // Upsert score record
        await prisma.contentScore.upsert({
          where: {
            contentId_weekOf: {
              contentId: content.id,
              weekOf: weekStart,
            },
          },
          update: {
            revenueScore: revenueScore.toString(),
            influenceScore,
            leadScore,
            customerScore: customerScore.toString(),
            ltvScore: ltvScore.toString(),
            calculatedAt: new Date(),
          },
          create: {
            contentId: content.id,
            weekOf: weekStart,
            revenueScore: revenueScore.toString(),
            influenceScore,
            leadScore,
            customerScore: customerScore.toString(),
            ltvScore: ltvScore.toString(),
          },
        });

        scoredContents++;
      }

      console.log(`✓ Content scoring completed: ${scoredContents} content items scored for week ${weekStart.toISOString()}`);
      return {
        success: true,
        workspaceId,
        contentsScored: scoredContents,
        week: weekStart.toISOString(),
      };
    } catch (error) {
      console.error('❌ Content scoring failed:', error);
      throw error;
    }
  },
  {
    connection,
    concurrency: 1,
  }
);

// Buyer Detection worker - analyzes YouTube comments in bounded batches.
export const buyerDetectionWorker = new Worker<BuyerDetectionJobData>(
  'buyer-detection',
  async (job) => {
    const commentIds = Array.from(new Set(job.data.commentIds)).filter(Boolean);

    if (commentIds.length === 0) {
      return { success: true, analyzed: 0, failed: 0 };
    }

    const result = await analyzeYouTubeCommentsBatch(commentIds);
    console.log(
      `Buyer Detection analyzed ${result.analyzed}/${commentIds.length} comments for workspace ${job.data.workspaceId}`,
    );

    return {
      success: true,
      ...result,
      source: job.data.source,
    };
  },
  {
    connection,
    concurrency: 3,
  },
);

function getYouTubeSyncJobId(workspaceId: string, videoId: string | undefined, fullSync: boolean, realtime = false) {
  const scope = videoId ?? 'workspace';
  const mode = realtime ? 'realtime' : fullSync ? 'full' : 'incremental';
  return `youtube-comments-${workspaceId}-${scope}-${mode}`;
}

function getYouTubeInitialSyncJobId(
  workspaceId: string,
  videoId: string | undefined,
  fullSync: boolean,
  realtime = false,
  resetCursor = false,
) {
  const baseId = getYouTubeSyncJobId(workspaceId, videoId, fullSync, realtime);
  return resetCursor ? `${baseId}-reset-${Date.now()}` : baseId;
}

function hashJobPart(value: string) {
  return crypto.createHash('sha1').update(value).digest('hex').slice(0, 16);
}

async function markYouTubeSyncStateQueued(content: {
  id: string;
  workspaceId: string;
  externalId: string;
  commentCount: bigint | number;
}, syncMode: 'full' | 'incremental', resetCursor: boolean) {
  await prisma.youTubeSyncState.upsert({
    where: { contentId: content.id },
    update: {
      status: 'queued',
      syncMode,
      totalReportedComments: content.commentCount,
      lastError: null,
      ...(resetCursor ? { nextPageToken: null, exhaustedAt: null } : {}),
    },
    create: {
      workspaceId: content.workspaceId,
      contentId: content.id,
      externalVideoId: content.externalId,
      status: 'queued',
      syncMode,
      totalReportedComments: content.commentCount,
    },
  });
}

// YouTube comment sync worker - resumable, paginated, and safe for large channels.
export const youtubeCommentSyncWorker = new Worker<YouTubeCommentSyncJobData>(
  'youtube-comment-sync',
  async (job) => {
    const {
      workspaceId,
      contentId,
      videoId,
      analyze = false,
      fullSync = false,
      continueUntilComplete = false,
      includeReplies = true,
      resetCursor = false,
      realtime = false,
    } = job.data;
    const maxResults = Math.min(Math.max(job.data.maxResults ?? 100, 1), 100);
    const maxPages = Math.min(Math.max(job.data.maxPages ?? (fullSync ? 10 : 1), 1), 100);
    const maxReplyPages = Math.min(Math.max(job.data.maxReplyPages ?? 100, 1), 500);
    const videoLimit = Math.min(Math.max(job.data.videoLimit ?? 25, 1), 200);

    const videos = await prisma.content.findMany({
    where: {
      workspaceId,
      platform: 'YOUTUBE',
      ...(contentId ? { id: contentId } : {}),
      ...(videoId ? { externalId: videoId } : {}),
      youtubeSyncState: { isNot: { status: 'failed', exhaustedAt: { not: null } } },
    },
      orderBy: [
        { publishedAt: 'desc' },
      ],
      take: contentId || videoId ? 1 : videoLimit,
    });

    const summary = {
      videosProcessed: 0,
      pagesSynced: 0,
      synced: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      queuedForAnalysis: 0,
      continued: 0,
      quotaLimited: false,
      errors: [] as Array<{ videoId: string; message: string }>,
    };

    for (const video of videos) {
      summary.videosProcessed++;

      let state = await prisma.youTubeSyncState.upsert({
        where: { contentId: video.id },
        update: {
          status: 'running',
          syncMode: fullSync ? 'full' : 'incremental',
          lastStartedAt: new Date(),
          lastError: null,
          totalReportedComments: video.commentCount,
          ...(resetCursor ? { nextPageToken: null, exhaustedAt: null } : {}),
        },
        create: {
          workspaceId,
          contentId: video.id,
          externalVideoId: video.externalId,
          status: 'running',
          syncMode: fullSync ? 'full' : 'incremental',
          lastStartedAt: new Date(),
          totalReportedComments: video.commentCount,
        },
      });

      let pageToken = job.data.pageToken ?? (resetCursor ? undefined : state.nextPageToken ?? undefined);
      if (!fullSync && !job.data.pageToken) {
        pageToken = undefined;
      }

      let lastNextPageToken: string | undefined;
      let pagesSyncedForVideo = 0;

      try {
        do {
          const result = await syncYouTubeVideoComments(workspaceId, video.id, video.externalId, {
            maxResults,
            pageToken,
            includeReplies,
            maxReplyPages,
          });

          pagesSyncedForVideo++;
          summary.pagesSynced++;
          summary.synced += result.synced;
          summary.created += result.created;
          summary.updated += result.updated;
          summary.unchanged += result.unchanged;

          if (analyze && result.queuedForAnalysis.length > 0) {
            const jobs = await queueBuyerDetectionAnalysis(workspaceId, result.queuedForAnalysis, 'comment_sync');
            summary.queuedForAnalysis += result.queuedForAnalysis.length;
            console.log(`Queued ${jobs.length} Buyer Detection jobs from YouTube comment sync`);
          }

          lastNextPageToken = result.nextPageToken;
          pageToken = result.nextPageToken;

          state = await prisma.youTubeSyncState.update({
            where: { contentId: video.id },
            data: {
              status: result.nextPageToken ? (fullSync ? 'partial' : 'completed') : 'completed',
              nextPageToken: result.nextPageToken ?? null,
              lastPageSyncedAt: new Date(),
              lastCompletedAt: result.nextPageToken && fullSync ? null : new Date(),
              lastError: null,
              pagesSynced: { increment: 1 },
              commentsSynced: { increment: result.synced },
              createdComments: { increment: result.created },
              updatedComments: { increment: result.updated },
              unchangedComments: { increment: result.unchanged },
              totalReportedComments: video.commentCount,
              exhaustedAt: result.nextPageToken ? null : new Date(),
            },
          });
        } while (fullSync && pageToken && pagesSyncedForVideo < maxPages);

        if (fullSync && lastNextPageToken && continueUntilComplete) {
          await prisma.youTubeSyncState.update({
            where: { contentId: video.id },
            data: {
              status: 'partial',
              nextPageToken: lastNextPageToken,
              lastCompletedAt: null,
            },
          });

          await youtubeCommentSyncQueue.add(
            'sync',
            {
              workspaceId,
              contentId: video.id,
              videoId: video.externalId,
              maxResults,
              maxPages,
              maxReplyPages,
              analyze,
              fullSync,
              continueUntilComplete,
              includeReplies,
              pageToken: lastNextPageToken,
            },
            {
              jobId: `${getYouTubeSyncJobId(workspaceId, video.externalId, fullSync)}-${hashJobPart(lastNextPageToken)}`,
              delay: realtime ? 15000 : 1000,
              removeOnComplete: true,
            },
          );
          summary.continued++;
        } else if (fullSync && lastNextPageToken) {
          await prisma.youTubeSyncState.update({
            where: { contentId: video.id },
            data: {
              status: 'partial',
              nextPageToken: lastNextPageToken,
              lastCompletedAt: new Date(),
            },
          });
        } else if (state.status !== 'completed') {
          await prisma.youTubeSyncState.update({
            where: { contentId: video.id },
            data: { status: 'completed', lastCompletedAt: new Date(), exhaustedAt: new Date() },
          });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown YouTube comments sync error';
        const quotaLimited = isYouTubeQuotaError(error);
        const permanent = isPermanentYouTubeCommentSyncError(error);
        summary.quotaLimited = summary.quotaLimited || quotaLimited;
        summary.errors.push({ videoId: video.externalId, message });

        await prisma.youTubeSyncState.update({
          where: { contentId: video.id },
          data: {
            status: quotaLimited ? 'quota_limited' : 'failed',
            lastError: message,
            lastCompletedAt: new Date(),
            nextPageToken: permanent ? null : pageToken ?? state.nextPageToken,
            exhaustedAt: permanent ? new Date() : undefined,
          },
        });

        if (!quotaLimited && !permanent) {
          throw error;
        }
      }
    }

    return summary;
  },
  {
    connection,
    concurrency: 2,
  },
);

// Retention sweep worker — daily data-governance enforcement.
export const retentionWorker = new Worker<RetentionSweepJobData>(
  'retention',
  async () => {
    return runRetentionSweep();
  },
  {
    connection,
    concurrency: 1,
  },
);

export const zernioAnalyticsSyncWorker = new Worker<ZernioAnalyticsSyncJobData>(
  'zernio-analytics-sync',
  async (job) => {
    if (!isZernioConfigured()) {
      return { success: true, skipped: true, reason: 'social_gateway_unconfigured' };
    }

    return syncZernioAnalyticsForConnectedWorkspaces(job.data);
  },
  {
    connection,
    concurrency: 1,
  },
);

// Worker event listeners
[eventsWorker, dmWebhookWorker, attributionWorker, scoringWorker, buyerDetectionWorker, youtubeCommentSyncWorker, retentionWorker, zernioAnalyticsSyncWorker].forEach((worker) => {
  worker.on('completed', (job) => {
    console.log(`✓ Job ${job.id} completed`);
  });

  worker.on('failed', (job, err) => {
    console.error(`❌ Job ${job?.id} failed:`, err.message);
  });
});

export async function closeWorkers() {
  await Promise.all([
    eventsWorker.close(),
    dmWebhookWorker.close(),
    attributionWorker.close(),
    scoringWorker.close(),
    buyerDetectionWorker.close(),
    youtubeCommentSyncWorker.close(),
    retentionWorker.close(),
    zernioAnalyticsSyncWorker.close(),
  ]);
}

/**
 * Register the daily retention sweep as a repeatable job. Idempotent: BullMQ
 * dedupes on the repeat key, so calling this on every boot is safe.
 */
export async function scheduleRetentionSweep() {
  if (!config.RETENTION_SWEEP_ENABLED) return null;
  return retentionQueue.add(
    'sweep',
    { trigger: 'scheduled' },
    {
      jobId: 'retention-sweep-daily',
      repeat: { pattern: '17 3 * * *' }, // 03:17 daily, off the top of the hour
      removeOnComplete: true,
    },
  );
}

export async function queueZernioAnalyticsSync(data: ZernioAnalyticsSyncJobData = {}) {
  return zernioAnalyticsSyncQueue.add(
    'sync',
    {
      days: data.days ?? 30,
      trigger: data.trigger ?? 'manual',
      workspaceId: data.workspaceId,
      platform: data.platform,
      accountId: data.accountId,
    },
    {
      jobId: data.workspaceId
        ? `zernio-analytics-${data.workspaceId}-${data.accountId ?? data.platform ?? 'all'}-${Date.now()}`
        : `zernio-analytics-all-${Date.now()}`,
      removeOnComplete: true,
    },
  );
}

export async function scheduleZernioAnalyticsSync() {
  if (!isZernioConfigured()) return null;
  const everyMinutes = Math.trunc(config.ZERNIO_ANALYTICS_SYNC_EVERY_MINUTES);
  if (!Number.isFinite(everyMinutes) || everyMinutes <= 0) return null;
  const everyMs = Math.max(everyMinutes, 15) * 60 * 1000;
  return zernioAnalyticsSyncQueue.add(
    'scheduled-sync',
    { days: 30, trigger: 'scheduled' },
    {
      jobId: 'zernio-analytics-sync-6h',
      repeat: { every: everyMs },
      removeOnComplete: true,
    },
  );
}

/**
 * Find the Zernio account id to send from for a workspace + platform.
 * Accounts are stored on the `zernio` IntegrationConnection's metadata,
 * shape: { accounts: [{ platform, accountId, username }] }.
 */
async function resolveZernioAccountId(
  workspaceId: string,
  platform: DMWebhookJobData['platform'],
): Promise<string | null> {
  const connection = await prisma.integrationConnection.findFirst({
    where: { workspaceId, provider: 'zernio', status: 'connected' },
    select: { metadata: true },
  });
  const accounts = (connection?.metadata as { accounts?: Array<{ platform: string; accountId: string }> } | null)
    ?.accounts;
  if (!Array.isArray(accounts)) return null;
  const match = accounts.find((a) => a.platform === platform && a.accountId);
  return match?.accountId ?? null;
}

export async function queueBuyerDetectionAnalysis(
  workspaceId: string,
  commentIds: string[],
  source: BuyerDetectionJobData['source'] = 'comment_sync',
) {
  const uniqueCommentIds = Array.from(new Set(commentIds)).filter(Boolean);
  const batchSize = 100;
  const jobs = [];

  for (let i = 0; i < uniqueCommentIds.length; i += batchSize) {
    const batch = uniqueCommentIds.slice(i, i + batchSize);
    const batchHash = batch.join(':');
    jobs.push(
      buyerDetectionQueue.add(
        'analyze',
        { workspaceId, commentIds: batch, source },
        {
          jobId: `buyer-detection-${workspaceId}-${source}-${hashJobPart(batchHash)}`,
          // Fresh comment-sync analysis outranks bulk manual reanalysis so an
          // interactive sync isn't starved behind a large backfill.
          priority: source === 'manual_reanalyze' ? 10 : 1,
          removeOnComplete: true,
        },
      ),
    );
  }

  return Promise.all(jobs);
}

export async function queueYouTubeCommentSync(
  workspaceId: string,
  options: Omit<YouTubeCommentSyncJobData, 'workspaceId'> = {},
) {
  const fullSync = options.fullSync ?? true;
  const realtime = options.realtime ?? false;
  const videoLimit = Math.min(Math.max(options.videoLimit ?? 25, 1), 200);
  const videos = await prisma.content.findMany({
    where: {
      workspaceId,
      platform: 'YOUTUBE',
      ...(options.contentId ? { id: options.contentId } : {}),
      ...(options.videoId ? { externalId: options.videoId } : {}),
      youtubeSyncState: { isNot: { status: 'failed', exhaustedAt: { not: null } } },
    },
    orderBy: { publishedAt: 'desc' },
    take: options.contentId || options.videoId ? 1 : videoLimit,
    select: {
      id: true,
      workspaceId: true,
      externalId: true,
      commentCount: true,
    },
  });

  const jobs = [];
  for (const video of videos) {
    await markYouTubeSyncStateQueued(video, fullSync ? 'full' : 'incremental', options.resetCursor ?? false);
    jobs.push(
      youtubeCommentSyncQueue.add(
        'sync',
        {
          workspaceId,
          ...options,
          contentId: video.id,
          videoId: video.externalId,
          videoLimit: 1,
          fullSync,
          realtime,
        },
        {
          jobId: getYouTubeInitialSyncJobId(workspaceId, video.externalId, fullSync, realtime, options.resetCursor ?? false),
          removeOnComplete: true,
        },
      ),
    );
  }

  return Promise.all(jobs);
}

export async function scheduleYouTubeRealtimeCommentSync(
  workspaceId: string,
  options: Omit<YouTubeCommentSyncJobData, 'workspaceId' | 'fullSync' | 'realtime'> & { everyMs?: number } = {},
) {
  const every = Math.min(Math.max(options.everyMs ?? 15 * 60 * 1000, 60 * 1000), 24 * 60 * 60 * 1000);

  return youtubeCommentSyncQueue.add(
    'realtime-sync',
    {
      workspaceId,
      ...options,
      fullSync: false,
      realtime: true,
      maxPages: 1,
    },
    {
      jobId: getYouTubeSyncJobId(workspaceId, undefined, false, true),
      repeat: { every },
      removeOnComplete: true,
    },
  );
}
