import { prisma, type PlatformType } from 'track1on1-db';
import {
  getAnalytics as zernioGetAnalytics,
  getDailyMetrics as zernioGetDailyMetrics,
  getFollowerStats as zernioGetFollowerStats,
  getInstagramAccountInsights as zernioGetInstagramAccountInsights,
  getInstagramDemographics as zernioGetInstagramDemographics,
  getInstagramFollowerHistory as zernioGetInstagramFollowerHistory,
  getYouTubeChannelInsights as zernioGetYouTubeChannelInsights,
  getYouTubeDailyViews as zernioGetYouTubeDailyViews,
  getYouTubeDemographics as zernioGetYouTubeDemographics,
  isZernioConfigured,
} from './zernio.js';

type SyncedSocialAccount = {
  platform: string;
  accountId: string;
  username: string | null;
  displayName: string | null;
  channelId: string | null;
  handle: string | null;
  metadata: Record<string, unknown>;
};

const SOCIAL_PLATFORM_TO_CONTENT_PLATFORM: Record<string, PlatformType> = {
  youtube: 'YOUTUBE',
  instagram: 'INSTAGRAM',
  twitter: 'TWITTER',
  linkedin: 'LINKEDIN',
  reddit: 'REDDIT',
  tiktok: 'TIKTOK',
  facebook: 'FACEBOOK',
};

function getNestedValue(input: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((current, part) => {
    if (!current || typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[part];
  }, input);
}

function firstStringByPath(input: Record<string, unknown>, paths: string[]) {
  for (const path of paths) {
    const value = getNestedValue(input, path);
    if (typeof value === 'string' && value.trim()) return value;
    if (typeof value === 'number') return String(value);
  }
  return null;
}

function asFiniteNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function firstNumberByPath(input: Record<string, unknown>, paths: string[]) {
  for (const path of paths) {
    const number = asFiniteNumber(getNestedValue(input, path));
    if (number !== 0) return number;
  }
  return 0;
}

function firstDateByPath(input: Record<string, unknown>, paths: string[]) {
  for (const path of paths) {
    const value = getNestedValue(input, path);
    if (typeof value === 'string' || typeof value === 'number' || value instanceof Date) {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) return date;
    }
  }
  return null;
}

function dayBounds(date: Date) {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}

function dateOnly(date: Date) {
  return date.toISOString().slice(0, 10);
}

function toPrismaJson(input: unknown) {
  return JSON.parse(JSON.stringify(input)) as any;
}

function zernioPostRows(response: Record<string, unknown>) {
  const candidates = [response.posts, response.data, response.items, response.results];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
    }
  }
  return [];
}

function accountPlatform(account: SyncedSocialAccount): PlatformType | null {
  return SOCIAL_PLATFORM_TO_CONTENT_PLATFORM[account.platform.toLowerCase()] ?? null;
}

function accountPlatformId(account: SyncedSocialAccount) {
  return (
    account.channelId ||
    firstStringByPath(account.metadata, [
      'channelId',
      'platformId',
      'externalId',
      'youtubeChannelId',
      'instagramUserId',
      'igUserId',
      'pageId',
      'profileId',
    ]) ||
    account.handle?.replace(/^@/, '') ||
    account.username ||
    account.accountId
  );
}

async function getAccountsForWorkspace(workspaceId: string, platform?: string) {
  const connection = await prisma.integrationConnection.findUnique({
    where: { workspaceId_provider: { workspaceId, provider: 'zernio' } },
    select: { metadata: true, providerAccountId: true },
  });
  const metadata = connection?.metadata as { accounts?: SyncedSocialAccount[]; profileId?: string } | null;
  const accounts = Array.isArray(metadata?.accounts) ? metadata.accounts : [];
  return {
    profileId: metadata?.profileId ?? connection?.providerAccountId ?? null,
    accounts: platform ? accounts.filter((account) => account.platform.toLowerCase() === platform.toLowerCase()) : accounts,
  };
}

async function ensureContentSource(workspaceId: string, profileId: string | null, account: SyncedSocialAccount) {
  const platform = accountPlatform(account);
  const platformId = accountPlatformId(account);
  if (!platform || !platformId) return null;

  const displayName = account.displayName || account.username || account.handle || platformId;
  return prisma.contentSource.upsert({
    where: { workspaceId_platform_platformId: { workspaceId, platform, platformId } },
    update: {
      displayName,
      provider: 'zernio',
      providerAccountId: account.accountId,
      providerProfileId: profileId,
      providerUsername: account.username ?? account.handle,
      metadata: toPrismaJson({ ...account.metadata, accountId: account.accountId }),
      credentialsJson: account.accountId,
      disconnectedAt: null,
    },
    create: {
      workspaceId,
      platform,
      platformId,
      displayName,
      provider: 'zernio',
      providerAccountId: account.accountId,
      providerProfileId: profileId,
      providerUsername: account.username ?? account.handle,
      metadata: toPrismaJson({ ...account.metadata, accountId: account.accountId }),
      credentialsJson: account.accountId,
    },
    select: { id: true },
  });
}

async function findContentByExternalCandidate(workspaceId: string, platform: PlatformType, row: Record<string, unknown>) {
  const externalId = firstStringByPath(row, ['externalId', 'externalPostId', 'platformPostId', 'postId', 'videoId', 'id']);
  if (!externalId) return { externalId: null, contentId: null };

  const content = await prisma.content.findFirst({
    where: { workspaceId, platform, externalId },
    select: { id: true },
  });
  return { externalId, contentId: content?.id ?? null };
}

async function upsertAnalyticsSnapshot(input: {
  workspaceId: string;
  contentId?: string | null;
  contentSourceId?: string | null;
  providerAccountId?: string | null;
  platform: PlatformType;
  externalContentId?: string | null;
  periodStart: Date;
  periodEnd: Date;
  raw: Record<string, unknown>;
}) {
  const metric = (paths: string[], multiplier = 1) => BigInt(Math.trunc(firstNumberByPath(input.raw, paths) * multiplier));
  const data = {
    contentId: input.contentId ?? undefined,
    contentSourceId: input.contentSourceId ?? undefined,
    views: metric(['views', 'viewCount', 'metrics.views', 'analytics.views', 'videoViews']),
    impressions: metric(['impressions', 'metrics.impressions', 'analytics.impressions']),
    reach: metric(['reach', 'metrics.reach', 'analytics.reach']),
    watchTimeSeconds: metric(['watchTimeSeconds', 'watchTime', 'metrics.watchTimeSeconds']) || metric(['estimatedMinutesWatched'], 60),
    likes: metric(['likes', 'likeCount', 'metrics.likes', 'analytics.likes']),
    comments: metric(['comments', 'commentCount', 'metrics.comments', 'analytics.comments']),
    shares: metric(['shares', 'shareCount', 'metrics.shares', 'analytics.shares']),
    followers: metric(['followers', 'followerCount', 'subscriberCount', 'metrics.followers']),
    profileLinkTaps: metric(['profileLinkTaps', 'profile_links_taps', 'websiteClicks', 'metrics.profileLinkTaps']),
    raw: toPrismaJson(input.raw),
    syncedAt: new Date(),
  };

  return prisma.contentAnalyticsSnapshot.upsert({
    where: {
      workspaceId_provider_providerAccountId_externalContentId_periodStart_periodEnd: {
        workspaceId: input.workspaceId,
        provider: 'zernio',
        providerAccountId: input.providerAccountId ?? '',
        externalContentId: input.externalContentId ?? '',
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
      },
    },
    update: data,
    create: {
      workspaceId: input.workspaceId,
      provider: 'zernio',
      providerAccountId: input.providerAccountId ?? '',
      platform: input.platform,
      externalContentId: input.externalContentId ?? '',
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      ...data,
    },
  });
}

async function upsertAccountSnapshot(input: {
  workspaceId: string;
  contentSourceId?: string | null;
  providerAccountId?: string | null;
  platform: PlatformType;
  externalContentId: string;
  periodStart: Date;
  periodEnd: Date;
  raw: Record<string, unknown>;
}) {
  return upsertAnalyticsSnapshot({
    ...input,
    raw: {
      ...input.raw,
      snapshotKind: input.externalContentId.replace(/^__|__$/g, ''),
      dataStatus: Object.keys(input.raw).length > 0 ? 'available' : 'unavailable',
    },
  });
}

export async function syncZernioAnalyticsForWorkspace(
  workspaceId: string,
  params: { days?: number; platform?: string; accountId?: string } = {},
) {
  if (!isZernioConfigured()) throw new Error('Social analytics is not configured.');

  const days = params.days ?? 30;
  const toDate = new Date();
  const fromDate = new Date(toDate);
  fromDate.setUTCDate(fromDate.getUTCDate() - days);

  const { profileId, accounts } = await getAccountsForWorkspace(workspaceId, params.platform);
  const selected = accounts.filter((account) => !params.accountId || account.accountId === params.accountId);
  let snapshots = 0;
  const errors: Array<{ accountId: string; platform: string; message: string }> = [];

  for (const account of selected) {
    const platform = accountPlatform(account);
    if (!platform) continue;

    let source = await prisma.contentSource.findFirst({
      where: { workspaceId, provider: 'zernio', providerAccountId: account.accountId, platform },
      select: { id: true },
    });
    if (!source) source = await ensureContentSource(workspaceId, profileId, account);

    try {
      const analytics = await zernioGetAnalytics({
        platform: account.platform as any,
        accountId: account.accountId,
        fromDate: dateOnly(fromDate),
        toDate: dateOnly(toDate),
        limit: 100,
      });
      for (const row of zernioPostRows(analytics as Record<string, unknown>)) {
        const { externalId, contentId } = await findContentByExternalCandidate(workspaceId, platform, row);
        const period = dayBounds(firstDateByPath(row, ['date', 'day', 'publishedAt', 'createdAt', 'timestamp']) ?? toDate);
        await upsertAnalyticsSnapshot({
          workspaceId,
          contentId,
          contentSourceId: source?.id ?? null,
          providerAccountId: account.accountId,
          platform,
          externalContentId: externalId,
          periodStart: period.start,
          periodEnd: period.end,
          raw: row,
        });
        snapshots += 1;
      }

      const daily = await zernioGetDailyMetrics({ accountId: account.accountId, days });
      for (const row of daily.dailyData) {
        const period = dayBounds(firstDateByPath(row, ['date', 'day', 'timestamp']) ?? toDate);
        await upsertAccountSnapshot({
          workspaceId,
          contentSourceId: source?.id ?? null,
          providerAccountId: account.accountId,
          platform,
          externalContentId: '__account_daily__',
          periodStart: period.start,
          periodEnd: period.end,
          raw: row,
        });
        snapshots += 1;
      }

      const followerStats = await zernioGetFollowerStats(account.accountId);
      if (Object.keys(followerStats).length > 0) {
        const period = dayBounds(toDate);
        await upsertAccountSnapshot({
          workspaceId,
          contentSourceId: source?.id ?? null,
          providerAccountId: account.accountId,
          platform,
          externalContentId: '__followers__',
          periodStart: period.start,
          periodEnd: period.end,
          raw: followerStats,
        });
        snapshots += 1;
      }

      if (account.platform === 'instagram') {
        const insights = await zernioGetInstagramAccountInsights({
          accountId: account.accountId,
          fromDate: dateOnly(fromDate),
          toDate: dateOnly(toDate),
        });
        if (Object.keys(insights).length > 0) {
          await upsertAccountSnapshot({
            workspaceId,
            contentSourceId: source?.id ?? null,
            providerAccountId: account.accountId,
            platform,
            externalContentId: '__instagram_account_insights__',
            periodStart: dayBounds(fromDate).start,
            periodEnd: dayBounds(toDate).end,
            raw: insights,
          });
          snapshots += 1;
        }

        const demographics = await zernioGetInstagramDemographics({
          accountId: account.accountId,
          breakdowns: ['age', 'city', 'country', 'gender'],
        });
        if (Object.keys(demographics).length > 0) {
          await upsertAccountSnapshot({
            workspaceId,
            contentSourceId: source?.id ?? null,
            providerAccountId: account.accountId,
            platform,
            externalContentId: '__instagram_demographics__',
            periodStart: dayBounds(toDate).start,
            periodEnd: dayBounds(toDate).end,
            raw: demographics,
          });
          snapshots += 1;
        }

        const followerHistory = await zernioGetInstagramFollowerHistory({
          accountId: account.accountId,
          fromDate: dateOnly(fromDate),
          toDate: dateOnly(toDate),
        });
        const followerRows = zernioPostRows(followerHistory);
        const rows = followerRows.length
          ? followerRows
          : (Array.isArray(followerHistory.dailyData) ? followerHistory.dailyData as Array<Record<string, unknown>> : []);
        for (const row of rows) {
          const period = dayBounds(firstDateByPath(row, ['date', 'day', 'timestamp']) ?? toDate);
          await upsertAccountSnapshot({
            workspaceId,
            contentSourceId: source?.id ?? null,
            providerAccountId: account.accountId,
            platform,
            externalContentId: '__instagram_follower_history__',
            periodStart: period.start,
            periodEnd: period.end,
            raw: row,
          });
          snapshots += 1;
        }
      }

      if (account.platform === 'youtube') {
        const channelInsights = await zernioGetYouTubeChannelInsights({
          accountId: account.accountId,
          fromDate: dateOnly(fromDate),
          toDate: dateOnly(toDate),
        });
        if (Object.keys(channelInsights).length > 0) {
          await upsertAccountSnapshot({
            workspaceId,
            contentSourceId: source?.id ?? null,
            providerAccountId: account.accountId,
            platform,
            externalContentId: '__youtube_channel__',
            periodStart: dayBounds(fromDate).start,
            periodEnd: dayBounds(toDate).end,
            raw: channelInsights,
          });
          snapshots += 1;
        }

        const demographics = await zernioGetYouTubeDemographics({
          accountId: account.accountId,
          fromDate: dateOnly(fromDate),
          toDate: dateOnly(toDate),
          breakdowns: ['age', 'country', 'gender'],
        });
        if (Object.keys(demographics).length > 0) {
          await upsertAccountSnapshot({
            workspaceId,
            contentSourceId: source?.id ?? null,
            providerAccountId: account.accountId,
            platform,
            externalContentId: '__youtube_demographics__',
            periodStart: dayBounds(fromDate).start,
            periodEnd: dayBounds(toDate).end,
            raw: demographics,
          });
          snapshots += 1;
        }

        const videos = await prisma.content.findMany({
          where: { workspaceId, platform: 'YOUTUBE', contentSourceId: source?.id },
          select: { id: true, externalId: true },
          orderBy: { publishedAt: 'desc' },
          take: 50,
        });
        for (const video of videos) {
          const dailyViews = await zernioGetYouTubeDailyViews({
            accountId: account.accountId,
            videoId: video.externalId,
            fromDate: dateOnly(fromDate),
            toDate: dateOnly(toDate),
          });
          const rows = zernioPostRows(dailyViews).length
            ? zernioPostRows(dailyViews)
            : (Array.isArray(dailyViews.dailyData) ? dailyViews.dailyData as Array<Record<string, unknown>> : []);
          for (const row of rows) {
            const period = dayBounds(firstDateByPath(row, ['date', 'day', 'timestamp']) ?? toDate);
            await upsertAnalyticsSnapshot({
              workspaceId,
              contentId: video.id,
              contentSourceId: source?.id ?? null,
              providerAccountId: account.accountId,
              platform,
              externalContentId: video.externalId,
              periodStart: period.start,
              periodEnd: period.end,
              raw: row,
            });
            snapshots += 1;
          }
        }
      }
    } catch (error) {
      errors.push({
        accountId: account.accountId,
        platform: account.platform,
        message: error instanceof Error ? error.message : 'analytics_sync_failed',
      });
    }
  }

  return { profileId, accounts: selected.length, snapshots, errors };
}

export async function syncZernioAnalyticsForConnectedWorkspaces(params: { days?: number; workspaceId?: string; platform?: string; accountId?: string } = {}) {
  if (!isZernioConfigured()) return { skipped: true, reason: 'social_gateway_unconfigured', workspaces: 0, snapshots: 0, errors: [] };

  const connections = await prisma.integrationConnection.findMany({
    where: {
      provider: 'zernio',
      status: 'connected',
      ...(params.workspaceId ? { workspaceId: params.workspaceId } : {}),
    },
    select: { workspaceId: true, metadata: true },
  });

  let snapshots = 0;
  const results = [];
  const errors: Array<{ workspaceId: string; message: string }> = [];

  for (const connection of connections) {
    const metadata = connection.metadata as { accounts?: unknown[] } | null;
    if (!Array.isArray(metadata?.accounts) || metadata.accounts.length === 0) continue;
    try {
      const result = await syncZernioAnalyticsForWorkspace(connection.workspaceId, params);
      snapshots += result.snapshots;
      results.push({ workspaceId: connection.workspaceId, ...result });
    } catch (error) {
      errors.push({
        workspaceId: connection.workspaceId,
        message: error instanceof Error ? error.message : 'analytics_sync_failed',
      });
    }
  }

  return { skipped: false, workspaces: results.length, snapshots, results, errors };
}
