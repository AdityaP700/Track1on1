import { Queue, Worker, type ConnectionOptions } from 'bullmq';
import { insertEvents } from 'track1on1-clickhouse';
import { ClickHouseAnalyticsEvent } from 'track1on1-types';
import { prisma } from 'track1on1-db';
import config from './config.js';
import {
  calculateMultipleAttributions,
  Touch,
} from './attribution.js';

// Define job types
export interface EventsJobData {
  events: ClickHouseAnalyticsEvent[];
}

export interface DMWebhookJobData {
  workspaceId: string;
  platform: 'instagram' | 'twitter' | 'linkedin';
  commenterId: string;
  commenterUsername: string;
  commentText: string;
  postId: string;
}

export interface AttributionRunJobData {
  workspaceId: string;
  contentId?: string;
}

export interface ContentScoringJobData {
  workspaceId: string;
  weekOf: Date;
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

// Create job queues
export const eventsQueue = new Queue<EventsJobData, unknown, string>('events', { connection });
export const dmWebhookQueue = new Queue<DMWebhookJobData, unknown, string>('dm-webhooks', { connection });
export const attributionQueue = new Queue<AttributionRunJobData, unknown, string>('attribution', { connection });
export const scoringQueue = new Queue<ContentScoringJobData, unknown, string>('scoring', { connection });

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
    const { workspaceId, platform, commenterId, commenterUsername, commentText, postId } = job.data;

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

      console.log(`✓ DM webhook processed: keyword="${keywordCampaign.keyword}" matched`);
      return {
        success: true,
        matched: true,
        message: keywordCampaign.replyMessage,
        link: keywordCampaign.linkAttached,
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

        // Convert touches to attribution format
        const touches: Touch[] = conversion.touches.map((touch) => ({
          contentId: touch.contentId!,
          touchedAt: touch.touchedAt,
          sequence: touch.touchSequence,
        }));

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

// Worker event listeners
[eventsWorker, dmWebhookWorker, attributionWorker, scoringWorker].forEach((worker) => {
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
  ]);
}
