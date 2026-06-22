import { config } from '../config.js';
import { prisma } from 'track1on1-db';
import { classifyCommentSync } from './sync-logic.js';
import { decryptSecret, encryptSecret } from './webhook-attribution.js';

export interface YouTubeVideoMetadata {
  videoId: string;
  title: string;
  description: string;
  duration: string; // ISO 8601 duration (e.g., "PT1H2M30S")
  durationSec: number;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  publishedAt: string;
  thumbnailUrl: string;
  channelId: string;
  channelTitle: string;
}

export interface YouTubeChannelMetadata {
  channelId: string;
  title: string;
}

export interface YouTubeAudienceRetentionPoint {
  elapsedVideoTimeRatio: number;
  audienceWatchRatio: number;
  relativeRetentionPerformance: number | null;
  startedWatching: number;
  stoppedWatching: number;
  totalSegmentImpressions: number;
}

interface YouTubeChannelApiItem {
  id: string;
  snippet: {
    title: string;
  };
}

interface YouTubeChannelsApiResponse {
  items?: YouTubeChannelApiItem[];
}

interface YouTubeApiVideoItem {
  id: string;
  snippet: {
    title: string;
    description: string;
    publishedAt: string;
    channelId: string;
    channelTitle: string;
    thumbnails: {
      default?: { url: string };
      high?: { url: string };
    };
  };
  contentDetails: {
    duration: string;
  };
  statistics: {
    viewCount?: string;
    likeCount?: string;
    commentCount?: string;
  };
}

interface YouTubeVideosApiResponse {
  items?: YouTubeApiVideoItem[];
}

interface YouTubeSearchApiResponse {
  items?: Array<{
    id: {
      videoId: string;
    };
  }>;
}

interface YouTubeCommentItem {
  id: string;
  snippet: {
    authorDisplayName: string;
    authorProfileImageUrl?: string;
    authorChannelId?: {
      value: string;
    };
    textOriginal: string;
    likeCount?: number;
    publishedAt: string;
    updatedAt?: string;
    parentId?: string;
  };
}

interface YouTubeCommentThreadItem {
  id: string;
  snippet: {
    videoId: string;
    totalReplyCount?: number;
    topLevelComment: YouTubeCommentItem;
  };
  replies?: {
    comments?: YouTubeCommentItem[];
  };
}

interface YouTubeCommentThreadsApiResponse {
  items?: YouTubeCommentThreadItem[];
  nextPageToken?: string;
}

interface YouTubeCommentsApiResponse {
  items?: YouTubeCommentItem[];
  nextPageToken?: string;
}

interface YouTubeAnalyticsQueryResponse {
  columnHeaders?: Array<{ name: string }>;
  rows?: Array<Array<string | number | null>>;
}

export interface SyncYouTubeCommentsResult {
  synced: number;
  created: number;
  updated: number;
  unchanged: number;
  queuedForAnalysis: string[];
  nextPageToken?: string;
}

function firstString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

function decryptMaybeSecret(value: string) {
  try {
    return decryptSecret(value);
  } catch {
    return value;
  }
}

async function refreshGoogleAccessToken(workspaceId: string, refreshToken: string) {
  if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET) {
    throw new Error('Google OAuth credentials are not configured');
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: decryptMaybeSecret(refreshToken),
      client_id: config.GOOGLE_CLIENT_ID,
      client_secret: config.GOOGLE_CLIENT_SECRET,
    }),
  });
  const body = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(`Google token refresh failed (${res.status}): ${JSON.stringify(body)}`);
  }

  const accessToken = firstString(body.access_token);
  if (!accessToken) throw new Error('Google token refresh did not return an access token');

  await prisma.integrationConnection.update({
    where: { workspaceId_provider: { workspaceId, provider: 'youtube' } },
    data: {
      accessToken: encryptSecret(accessToken),
      tokenType: firstString(body.token_type) ?? 'Bearer',
      scope: firstString(body.scope),
    },
  });

  return accessToken;
}

async function getWorkspaceYouTubeAccessToken(workspaceId: string) {
  const connection = await prisma.integrationConnection.findUnique({
    where: { workspaceId_provider: { workspaceId, provider: 'youtube' } },
    select: { accessToken: true, refreshToken: true, status: true, scope: true },
  });

  if (!connection || connection.status !== 'connected' || !connection.accessToken) {
    return null;
  }

  const hasAnalyticsScope = (connection.scope ?? '').includes('yt-analytics.readonly');
  if (!hasAnalyticsScope) {
    throw new Error('YouTube Analytics scope missing. Reconnect YouTube to enable retention-based click estimates.');
  }

  return {
    accessToken: decryptMaybeSecret(connection.accessToken),
    refreshToken: connection.refreshToken,
  };
}

function parseISO8601Duration(duration: string): number {
  const match = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;

  const hours = parseInt(match[1] || '0', 10);
  const minutes = parseInt(match[2] || '0', 10);
  const seconds = parseInt(match[3] || '0', 10);

  return hours * 3600 + minutes * 60 + seconds;
}

export async function fetchYouTubeVideoMetadata(videoIds: string[]): Promise<YouTubeVideoMetadata[]> {
  if (!config.YOUTUBE_API_KEY) {
    throw new Error('YOUTUBE_API_KEY not configured');
  }

  const uniqueVideoIds = Array.from(new Set(videoIds.filter(Boolean)));
  if (uniqueVideoIds.length === 0) {
    return [];
  }

  // YouTube API allows up to 50 videos per request
  const batchSize = 50;
  const results: YouTubeVideoMetadata[] = [];

  for (let i = 0; i < uniqueVideoIds.length; i += batchSize) {
    const batch = uniqueVideoIds.slice(i, i + batchSize);
    const params = new URLSearchParams({
      part: 'snippet,contentDetails,statistics',
      id: batch.join(','),
      key: config.YOUTUBE_API_KEY,
    });

    const url = `https://www.googleapis.com/youtube/v3/videos?${params.toString()}`;

    try {
      const response = await fetch(url);

      if (!response.ok) {
        const error = await response.json();
        console.error('YouTube API error:', error);
        throw new Error(`YouTube API request failed: ${response.statusText}`);
      }

      const data = await response.json() as YouTubeVideosApiResponse;

      for (const item of data.items || []) {
        const metadata: YouTubeVideoMetadata = {
          videoId: item.id,
          title: item.snippet.title,
          description: item.snippet.description,
          duration: item.contentDetails.duration,
          durationSec: parseISO8601Duration(item.contentDetails.duration),
          viewCount: parseInt(item.statistics.viewCount || '0', 10),
          likeCount: parseInt(item.statistics.likeCount || '0', 10),
          commentCount: parseInt(item.statistics.commentCount || '0', 10),
          publishedAt: item.snippet.publishedAt,
          thumbnailUrl: item.snippet.thumbnails.high?.url || item.snippet.thumbnails.default?.url || '',
          channelId: item.snippet.channelId,
          channelTitle: item.snippet.channelTitle,
        };

        results.push(metadata);
      }
    } catch (error) {
      console.error('Failed to fetch YouTube metadata:', error);
      throw error;
    }
  }

  return results;
}

/**
 * Reads the creator's audience-retention curve from the YouTube Analytics API.
 * This uses OAuth (`yt-analytics.readonly`), not the public Data API key.
 */
export async function fetchYouTubeAudienceRetention(
  workspaceId: string,
  videoId: string,
): Promise<YouTubeAudienceRetentionPoint[]> {
  const token = await getWorkspaceYouTubeAccessToken(workspaceId);
  if (!token) return [];

  const read = async (accessToken: string, rich = true) => {
    const params = new URLSearchParams({
      ids: 'channel==MINE',
      startDate: '2005-01-01',
      endDate: new Date().toISOString().slice(0, 10),
      metrics: rich
        ? 'audienceWatchRatio,relativeRetentionPerformance,startedWatching,stoppedWatching,totalSegmentImpressions'
        : 'audienceWatchRatio,relativeRetentionPerformance',
      dimensions: 'elapsedVideoTimeRatio',
      filters: `video==${videoId}`,
      sort: 'elapsedVideoTimeRatio',
    });
    return fetch(`https://youtubeanalytics.googleapis.com/v2/reports?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  };

  let rich = true;
  let res = await read(token.accessToken, rich);
  if (res.status === 401 && token.refreshToken) {
    const refreshed = await refreshGoogleAccessToken(workspaceId, token.refreshToken);
    res = await read(refreshed, rich);
  }
  if (res.status === 400) {
    rich = false;
    res = await read(token.accessToken, rich);
  }

  const body = await res.json().catch(() => ({})) as YouTubeAnalyticsQueryResponse & Record<string, unknown>;
  if (!res.ok) {
    throw new Error(`YouTube Analytics retention request failed (${res.status}): ${JSON.stringify(body)}`);
  }

  const headers = (body.columnHeaders ?? []).map((h) => h.name);
  const idx = (name: string) => headers.indexOf(name);
  const elapsedIdx = idx('elapsedVideoTimeRatio');
  const watchIdx = idx('audienceWatchRatio');
  const relativeIdx = idx('relativeRetentionPerformance');
  const startedIdx = idx('startedWatching');
  const stoppedIdx = idx('stoppedWatching');
  const impressionsIdx = idx('totalSegmentImpressions');

  return (body.rows ?? [])
    .map((row) => ({
      elapsedVideoTimeRatio: Number(row[elapsedIdx] ?? 0),
      audienceWatchRatio: Number(row[watchIdx] ?? 0),
      relativeRetentionPerformance: relativeIdx >= 0 && row[relativeIdx] != null ? Number(row[relativeIdx]) : null,
      startedWatching: Number(row[startedIdx] ?? 0),
      stoppedWatching: Number(row[stoppedIdx] ?? 0),
      totalSegmentImpressions: Number(row[impressionsIdx] ?? 0),
    }))
    .filter((row) => Number.isFinite(row.elapsedVideoTimeRatio) && Number.isFinite(row.audienceWatchRatio))
    .sort((a, b) => a.elapsedVideoTimeRatio - b.elapsedVideoTimeRatio);
}

export async function fetchYouTubeChannelMetadata(input: {
  channelId?: string;
  handle?: string;
}): Promise<YouTubeChannelMetadata | null> {
  if (!config.YOUTUBE_API_KEY) {
    throw new Error('YOUTUBE_API_KEY not configured');
  }

  const params = new URLSearchParams({
    part: 'snippet',
    key: config.YOUTUBE_API_KEY,
  });

  if (input.channelId) {
    params.set('id', input.channelId);
  } else if (input.handle) {
    const handle = input.handle.startsWith('@') ? input.handle : `@${input.handle}`;
    params.set('forHandle', handle);
  } else {
    return null;
  }

  const response = await fetch(`https://www.googleapis.com/youtube/v3/channels?${params.toString()}`);
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`YouTube channel request failed: ${response.status} ${body}`);
  }

  const data = await response.json() as YouTubeChannelsApiResponse;
  const channel = data.items?.[0];
  if (!channel) {
    return null;
  }

  return {
    channelId: channel.id,
    title: channel.snippet.title,
  };
}

export async function fetchYouTubeChannelVideos(channelId: string, maxResults: number = 10): Promise<YouTubeVideoMetadata[]> {
  if (!config.YOUTUBE_API_KEY) {
    throw new Error('YOUTUBE_API_KEY not configured');
  }

  try {
    // First, get the video IDs from the channel
    const params = new URLSearchParams({
      part: 'id',
      type: 'video',
      channelId,
      maxResults: Math.min(Math.max(maxResults, 1), 50).toString(),
      order: 'date',
      key: config.YOUTUBE_API_KEY,
    });
    const searchUrl = `https://www.googleapis.com/youtube/v3/search?${params.toString()}`;

    const searchResponse = await fetch(searchUrl);

    if (!searchResponse.ok) {
      const error = await searchResponse.json();
      console.error('YouTube Search API error:', error);
      throw new Error(`YouTube Search API request failed: ${searchResponse.statusText}`);
    }

    const searchData = await searchResponse.json() as YouTubeSearchApiResponse;
    const videoIds = (searchData.items || []).map((item) => item.id.videoId);

    if (videoIds.length === 0) {
      return [];
    }

    // Then fetch full metadata for those videos
    return await fetchYouTubeVideoMetadata(videoIds);
  } catch (error) {
    console.error('Failed to fetch channel videos:', error);
    throw error;
  }
}

export async function syncYouTubeVideoComments(
  workspaceId: string,
  contentId: string,
  videoId: string,
  options: { maxResults?: number; pageToken?: string; includeReplies?: boolean; maxReplyPages?: number } = {},
): Promise<SyncYouTubeCommentsResult> {
  if (!config.YOUTUBE_API_KEY) {
    throw new Error('YOUTUBE_API_KEY not configured');
  }

  const maxResults = Math.min(Math.max(options.maxResults ?? 100, 1), 100);
  const includeReplies = options.includeReplies ?? true;
  const maxReplyPages = Math.min(Math.max(options.maxReplyPages ?? 100, 1), 500);
  const params = new URLSearchParams({
    part: includeReplies ? 'snippet,replies' : 'snippet',
    videoId,
    maxResults: maxResults.toString(),
    order: 'time',
    textFormat: 'plainText',
    key: config.YOUTUBE_API_KEY,
  });

  if (options.pageToken) {
    params.set('pageToken', options.pageToken);
  }

  const response = await fetch(`https://www.googleapis.com/youtube/v3/commentThreads?${params.toString()}`);
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`YouTube comments request failed: ${response.status} ${body}`);
  }

  const data = await response.json() as YouTubeCommentThreadsApiResponse;
  const queuedForAnalysis: string[] = [];
  let synced = 0;
  let created = 0;
  let updated = 0;
  let unchanged = 0;

  async function upsertComment(commentItem: YouTubeCommentItem, parentCommentId: string | null) {
    const snippet = commentItem.snippet;
    const authorChannelId = snippet.authorChannelId?.value;

    if (!authorChannelId || !snippet.textOriginal.trim()) {
      return;
    }

    const existing = await prisma.youTubeComment.findUnique({
      where: {
        workspaceId_youtubeCommentId: {
          workspaceId,
          youtubeCommentId: commentItem.id,
        },
      },
      select: {
        id: true,
        textOriginal: true,
        analysisTextHash: true,
        analysisStatus: true,
      },
    });
    const { textChanged, needsAnalysis } = classifyCommentSync(snippet.textOriginal, existing);

    const comment = await prisma.youTubeComment.upsert({
      where: {
        workspaceId_youtubeCommentId: {
          workspaceId,
          youtubeCommentId: commentItem.id,
        },
      },
      update: {
        contentId,
        parentCommentId,
        authorChannelId,
        authorDisplayName: snippet.authorDisplayName,
        authorProfileImageUrl: snippet.authorProfileImageUrl,
        textOriginal: snippet.textOriginal,
        likeCount: snippet.likeCount ?? 0,
        publishedAt: new Date(snippet.publishedAt),
        updatedAt: snippet.updatedAt ? new Date(snippet.updatedAt) : null,
        syncedAt: new Date(),
        ...(needsAnalysis ? { analysisStatus: 'pending', analysisError: null } : {}),
      },
      create: {
        workspaceId,
        contentId,
        youtubeCommentId: commentItem.id,
        parentCommentId,
        authorChannelId,
        authorDisplayName: snippet.authorDisplayName,
        authorProfileImageUrl: snippet.authorProfileImageUrl,
        textOriginal: snippet.textOriginal,
        likeCount: snippet.likeCount ?? 0,
        publishedAt: new Date(snippet.publishedAt),
        updatedAt: snippet.updatedAt ? new Date(snippet.updatedAt) : null,
        analysisStatus: 'pending',
      },
    });

    synced++;

    if (!existing) {
      created++;
    } else if (textChanged) {
      updated++;
    } else {
      unchanged++;
    }

    if (needsAnalysis) {
      queuedForAnalysis.push(comment.id);
    }
  }

  async function fetchAndUpsertReplies(parentCommentId: string) {
    let replyPageToken: string | undefined;
    let pagesFetched = 0;

    do {
      const replyParams = new URLSearchParams({
        part: 'snippet',
        parentId: parentCommentId,
        maxResults: '100',
        textFormat: 'plainText',
        key: config.YOUTUBE_API_KEY!,
      });

      if (replyPageToken) {
        replyParams.set('pageToken', replyPageToken);
      }

      const replyResponse = await fetch(`https://www.googleapis.com/youtube/v3/comments?${replyParams.toString()}`);
      if (!replyResponse.ok) {
        const body = await replyResponse.text();
        throw new Error(`YouTube replies request failed: ${replyResponse.status} ${body}`);
      }

      const replyData = await replyResponse.json() as YouTubeCommentsApiResponse;
      for (const reply of replyData.items ?? []) {
        await upsertComment(reply, reply.snippet.parentId ?? parentCommentId);
      }

      replyPageToken = replyData.nextPageToken;
      pagesFetched++;
    } while (replyPageToken && pagesFetched < maxReplyPages);
  }

  for (const item of data.items ?? []) {
    const topLevelCommentId = item.snippet.topLevelComment.id;
    await upsertComment(item.snippet.topLevelComment, null);

    if (!includeReplies || !item.snippet.totalReplyCount) {
      continue;
    }

    await fetchAndUpsertReplies(topLevelCommentId);
  }

  return {
    synced,
    created,
    updated,
    unchanged,
    queuedForAnalysis,
    nextPageToken: data.nextPageToken,
  };
}
