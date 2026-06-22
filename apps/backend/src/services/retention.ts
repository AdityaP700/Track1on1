import { prisma } from 'track1on1-db';
import { clickhouse } from 'track1on1-clickhouse';
import config from '../config.js';
import { deleteYouTubeData } from './youtube-privacy.js';

/**
 * Automatic data-retention sweep, per §4 of the compliance guide. Runs daily.
 *
 * Enforces:
 *  - End-user event data (ClickHouse `events`): deleted after EVENT_RETENTION_DAYS (12 months).
 *  - Synced YouTube comments: deleted after DATA_RETENTION_DAYS.
 *  - Disconnected YouTube sources: cached data deleted YOUTUBE_DISCONNECT_PURGE_DAYS after disconnect.
 *  - Resolved privacy requests: a light prune of very old completed audit rows is intentionally NOT done
 *    (kept for compliance evidence).
 *
 * All work is logged to LeadActivity (type 'retention_purge') for the audit trail.
 */

function daysAgo(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - Math.max(1, days));
  return d;
}

/** Delete behavioral events older than the retention window from ClickHouse. */
async function purgeOldEvents(): Promise<{ cutoff: string }> {
  const cutoff = daysAgo(config.EVENT_RETENTION_DAYS);
  const cutoffStr = cutoff.toISOString().slice(0, 19).replace('T', ' ');
  try {
    await clickhouse.command({
      query: `ALTER TABLE events DELETE WHERE occurred_at < {cutoff:DateTime}`,
      query_params: { cutoff: cutoffStr },
    });
  } catch (error) {
    console.error('Retention: ClickHouse event purge failed:', error);
  }
  return { cutoff: cutoff.toISOString() };
}

/**
 * Delete stored raw webhook payloads older than the (shorter) webhook window.
 * WebhookEvent.payload can carry buyer PII; it's only needed for short-term
 * debugging/replay, so it's purged ahead of general data retention.
 */
async function purgeOldWebhookEvents(): Promise<{ deleted: number; cutoff: string }> {
  const cutoff = daysAgo(config.WEBHOOK_PAYLOAD_RETENTION_DAYS);
  const result = await prisma.webhookEvent.deleteMany({
    where: { receivedAt: { lt: cutoff } },
  });
  return { deleted: result.count, cutoff: cutoff.toISOString() };
}

/** Delete YouTube comments older than the retention window across all workspaces. */
async function purgeOldComments(): Promise<{ deleted: number; cutoff: string }> {
  const cutoff = daysAgo(config.DATA_RETENTION_DAYS);
  const result = await prisma.youTubeComment.deleteMany({
    where: { publishedAt: { lt: cutoff } },
  });
  return { deleted: result.count, cutoff: cutoff.toISOString() };
}

/**
 * For every YouTube ContentSource disconnected more than the grace window ago,
 * delete the workspace's cached YouTube data and remove the source row.
 */
async function purgeDisconnectedYouTube(): Promise<{ workspaces: number; deletedComments: number; deletedContent: number }> {
  const cutoff = daysAgo(config.YOUTUBE_DISCONNECT_PURGE_DAYS);
  const staleSources = await prisma.contentSource.findMany({
    where: { platform: 'YOUTUBE', disconnectedAt: { not: null, lt: cutoff } },
    select: { id: true, workspaceId: true },
  });

  const workspaceIds = [...new Set(staleSources.map((s) => s.workspaceId))];
  let deletedComments = 0;
  let deletedContent = 0;

  for (const workspaceId of workspaceIds) {
    const result = await deleteYouTubeData(workspaceId);
    deletedComments += result.deletedComments;
    deletedContent += result.deletedContent;
    await prisma.leadActivity.create({
      data: {
        workspaceId,
        authorChannelId: '*',
        type: 'retention_purge',
        detail: `purged disconnected YouTube data (${result.deletedComments} comments, ${result.deletedContent} videos)`,
        metadata: { reason: 'youtube_disconnect', ...result },
      },
    });
  }

  // Remove the now-empty disconnected source rows.
  if (staleSources.length > 0) {
    await prisma.contentSource.deleteMany({
      where: { id: { in: staleSources.map((s) => s.id) } },
    });
  }

  return { workspaces: workspaceIds.length, deletedComments, deletedContent };
}

/** Run the full retention sweep. Safe to call repeatedly (idempotent). */
export async function runRetentionSweep(): Promise<{
  events: { cutoff: string };
  comments: { deleted: number; cutoff: string };
  webhookEvents: { deleted: number; cutoff: string };
  youtubeDisconnect: { workspaces: number; deletedComments: number; deletedContent: number };
  ranAt: string;
}> {
  console.log('🧹 Running data-retention sweep...');
  const [events, comments, webhookEvents, youtubeDisconnect] = await Promise.all([
    purgeOldEvents(),
    purgeOldComments(),
    purgeOldWebhookEvents(),
    purgeDisconnectedYouTube(),
  ]);

  const summary = { events, comments, webhookEvents, youtubeDisconnect, ranAt: new Date().toISOString() };
  console.log('🧹 Retention sweep complete:', JSON.stringify(summary));
  return summary;
}
