import config from '../config.js';
import type { PlatformType } from 'track1on1-db';

/**
 * Zernio client — a thin wrapper over the Zernio REST API (https://docs.zernio.com).
 *
 * Why this exists: Track1on1 holds ONE platform-wide `ZERNIO_API_KEY` (our own
 * approved Zernio account). Creators connect their social accounts *through*
 * Zernio's OAuth, which means Track1on1 never has to pass Meta/X/Reddit app
 * review for posting or messaging. Each workspace becomes a Zernio "profile";
 * each connected social becomes a Zernio "account" with an `_id`.
 *
 * No SDK dependency on purpose: the published `@zernio/node` package can't be
 * verified here, and the surface we need is small, so we call the documented
 * REST endpoints directly with global fetch (Node 20+).
 */

export type ZernioPlatform =
  | 'twitter'
  | 'instagram'
  | 'facebook'
  | 'linkedin'
  | 'tiktok'
  | 'youtube'
  | 'pinterest'
  | 'reddit'
  | 'bluesky'
  | 'threads';

/** Map Track1on1's PlatformType enum to Zernio's platform key. */
const PLATFORM_MAP: Partial<Record<PlatformType, ZernioPlatform>> = {
  INSTAGRAM: 'instagram',
  TWITTER: 'twitter',
  LINKEDIN: 'linkedin',
  REDDIT: 'reddit',
  YOUTUBE: 'youtube',
  TIKTOK: 'tiktok',
  FACEBOOK: 'facebook',
};

export function toZernioPlatform(platform: PlatformType): ZernioPlatform | null {
  return PLATFORM_MAP[platform] ?? null;
}

export class ZernioError extends Error {
  constructor(message: string, readonly status?: number, readonly body?: unknown) {
    super(message);
    this.name = 'ZernioError';
  }
}

export function isZernioConfigured(): boolean {
  return Boolean(config.ZERNIO_API_KEY);
}

async function zernioRequest<T = any>(
  path: string,
  init: { method?: string; query?: Record<string, string | undefined>; body?: unknown } = {},
): Promise<T> {
  if (!config.ZERNIO_API_KEY) {
    throw new ZernioError('ZERNIO_API_KEY is not configured');
  }

  const url = new URL(`${config.ZERNIO_BASE_URL.replace(/\/+$/, '')}${path}`);
  for (const [key, value] of Object.entries(init.query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, value);
  }

  const res = await fetch(url, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${config.ZERNIO_API_KEY}`,
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });

  const text = await res.text();
  const parsed = text ? safeJson(text) : null;
  if (!res.ok) {
    const errFromBody =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error: unknown }).error)
        : null;
    const message = errFromBody || `Zernio request failed (${res.status})`;
    throw new ZernioError(message, res.status, parsed ?? text);
  }
  return parsed as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/* --------------------------------- Profiles -------------------------------- */

export interface ZernioProfile {
  _id: string;
  name: string;
  description?: string;
}

export async function createProfile(input: { name: string; description?: string }): Promise<ZernioProfile> {
  const { profile } = await zernioRequest<{ profile: ZernioProfile }>('/profiles', {
    method: 'POST',
    body: input,
  });
  return profile;
}

/** List the Zernio profiles under this API key (used to reuse an existing one). */
export async function listProfiles(): Promise<Array<ZernioProfile & { isDefault?: boolean }>> {
  const res = await zernioRequest<{ profiles?: Array<ZernioProfile & { isDefault?: boolean }> }>('/profiles');
  return res.profiles ?? [];
}

/* ---------------------------------- Connect -------------------------------- */

/**
 * Returns the OAuth URL the creator opens to authorize a social account into a
 * Zernio profile. Redirect the user here; Zernio handles the platform OAuth.
 * `redirectUrl` is where Zernio sends the user back AFTER connecting — pass our
 * own app URL so they return to Track1on1 instead of Zernio's dashboard.
 */
export async function getConnectUrl(
  platform: ZernioPlatform,
  profileId: string,
  redirectUrl?: string,
): Promise<string> {
  const res = await zernioRequest<{ authUrl?: string; url?: string }>(`/connect/${platform}`, {
    query: { profileId, redirect_url: redirectUrl },
  });
  const authUrl = res.authUrl ?? res.url;
  if (!authUrl) throw new ZernioError('Zernio did not return an auth URL');
  return authUrl;
}

/* --------------------------------- Accounts -------------------------------- */

export interface ZernioAccount {
  _id: string;
  platform: ZernioPlatform;
  profileId?: string;
  username?: string;
  displayName?: string;
  channelId?: string;
  platformId?: string;
  externalId?: string;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export async function listAccounts(profileId?: string): Promise<ZernioAccount[]> {
  const res = await zernioRequest<{ accounts: ZernioAccount[] }>('/accounts', {
    query: { profileId },
  });
  return res.accounts ?? [];
}

export async function deleteAccount(accountId: string): Promise<void> {
  await zernioRequest(`/accounts/${encodeURIComponent(accountId)}`, { method: 'DELETE' });
}

/* ------------------------- Comment-to-DM automations ----------------------- */

/**
 * Zernio's native comment-to-DM automation (Instagram + Facebook only).
 *
 * Instead of Track1on1 receiving each comment and sending a DM itself, we
 * register the automation once with Zernio: it watches comments on the post
 * (or account-wide if `platformPostId` is omitted), and when a comment matches
 * a keyword it DMs the commenter and (optionally) posts a public reply.
 *
 * Verified against the live API: required fields are profileId, accountId,
 * name, dmMessage (keywords optional → fires on every comment).
 * Endpoint: POST /v1/comment-automations.
 */
export interface ZernioCommentAutomationInput {
  profileId: string;
  accountId: string;
  name: string;
  dmMessage: string;
  keywords?: string[];
  /** Scope to one post/reel; omit for account-wide ("any post"). */
  platformPostId?: string;
  /** Optional public reply posted under the matched comment. */
  commentReply?: string;
  /** Inline buttons (1–3) rendered in the DM bubble; URL buttons are tracked. */
  buttons?: Array<{ type: 'url' | 'postback'; text: string; url?: string; payload?: string }>;
  trigger?: 'comment' | 'story_reply';
  isActive?: boolean;
}

export interface ZernioCommentAutomation {
  _id: string;
  name: string;
  isActive?: boolean;
  keywords?: string[];
  dmMessage?: string;
  accountId?: string;
  profileId?: string;
  platformPostId?: string;
  trigger?: string;
}

export async function listCommentAutomations(query: { profileId?: string; accountId?: string } = {}): Promise<ZernioCommentAutomation[]> {
  const res = await zernioRequest<{ automations?: ZernioCommentAutomation[]; data?: ZernioCommentAutomation[] }>(
    '/comment-automations',
    { query },
  );
  return res.automations ?? res.data ?? [];
}

export async function getCommentAutomation(automationId: string): Promise<ZernioCommentAutomation | null> {
  const res = await zernioRequest<{ automation?: ZernioCommentAutomation }>(`/comment-automations/${automationId}`);
  return res.automation ?? null;
}

export async function createCommentAutomation(
  input: ZernioCommentAutomationInput,
): Promise<ZernioCommentAutomation> {
  const res = await zernioRequest<{ automation: ZernioCommentAutomation }>('/comment-automations', {
    method: 'POST',
    body: input,
  });
  return res.automation;
}

export async function updateCommentAutomation(
  automationId: string,
  patch: Partial<Pick<ZernioCommentAutomationInput, 'keywords' | 'dmMessage' | 'commentReply' | 'buttons' | 'isActive'>>,
): Promise<ZernioCommentAutomation> {
  const res = await zernioRequest<{ automation: ZernioCommentAutomation }>(`/comment-automations/${automationId}`, {
    method: 'PATCH',
    body: patch,
  });
  return res.automation;
}

export async function deleteCommentAutomation(automationId: string): Promise<void> {
  await zernioRequest(`/comment-automations/${automationId}`, { method: 'DELETE' });
}

/* --------------------------- Published metadata -------------------------- */

export async function updateYouTubeVideoMetadata(input: {
  accountId: string;
  videoId: string;
  title?: string;
  description?: string;
  tags?: string[];
  categoryId?: string;
}): Promise<Record<string, unknown>> {
  const { accountId, videoId, ...metadata } = input;
  return zernioRequest('/posts/_/update-metadata', {
    method: 'POST',
    body: {
      platform: 'youtube',
      accountId,
      videoId,
      ...metadata,
    },
  });
}

export interface ZernioAutomationLog {
  _id: string;
  status: string;
  commenterUsername?: string;
  commenterId?: string;
  commentText?: string;
  createdAt?: string;
}

export async function listAutomationLogs(automationId: string): Promise<ZernioAutomationLog[]> {
  const res = await zernioRequest<{ logs?: ZernioAutomationLog[]; data?: ZernioAutomationLog[] }>(
    `/comment-automations/${automationId}/logs`,
  );
  return res.logs ?? res.data ?? [];
}

/* ---------------------------------- Messages ------------------------------- */

/**
 * Send a private reply (DM) to the author of a comment. Instagram + Facebook
 * only; one reply per comment, within a 7-day window.
 * Endpoint: POST /v1/inbox/comments/{postId}/{commentId}/private-reply.
 *
 * Used for the manual/fallback path; the primary auto-DM flow uses
 * createCommentAutomation() so Zernio handles watching + sending.
 */
export async function sendCommentPrivateReply(input: {
  accountId: string;
  postId: string;
  commentId: string;
  text: string;
}): Promise<{ id?: string; messageId?: string }> {
  return zernioRequest(`/inbox/comments/${input.postId}/${input.commentId}/private-reply`, {
    method: 'POST',
    body: { accountId: input.accountId, message: input.text },
  });
}

/**
 * Post a public reply to a post or a specific comment.
 * Endpoint: POST /v1/inbox/comments/{postId}.
 */
export async function replyToComment(input: {
  accountId: string;
  postId: string;
  commentId?: string;
  text: string;
}): Promise<{ id?: string; commentId?: string }> {
  return zernioRequest(`/inbox/comments/${input.postId}`, {
    method: 'POST',
    body: {
      accountId: input.accountId,
      commentId: input.commentId,
      message: input.text,
    },
  });
}

/**
 * Send a message inside an existing conversation.
 * Endpoint: POST /v1/inbox/conversations/{conversationId}/messages.
 */
export async function sendConversationMessage(input: {
  accountId: string;
  conversationId: string;
  text: string;
}): Promise<{ id?: string; messageId?: string }> {
  return zernioRequest(`/inbox/conversations/${input.conversationId}/messages`, {
    method: 'POST',
    body: { accountId: input.accountId, message: input.text },
  });
}

/* ---------------------------------- Posts ---------------------------------- */

export interface ZernioPostTarget {
  platform: ZernioPlatform;
  accountId: string;
  /** Per-platform options, e.g. Reddit { subreddit, title }. */
  platformSpecificData?: Record<string, unknown>;
}

export interface ZernioPost {
  _id: string;
  content?: string;
  status?: string;
  scheduledFor?: string;
  platforms?: Array<{ platform: string; accountId: string; status?: string; platformPostId?: string }>;
  createdAt?: string;
}

export async function createPost(input: {
  content: string;
  platforms: ZernioPostTarget[];
  publishNow?: boolean;
  scheduledFor?: string;
  timezone?: string;
  mediaUrls?: string[];
}): Promise<ZernioPost> {
  const { mediaUrls, ...rest } = input;
  // Zernio expects mediaItems: [{ type, url }] (images/videos), not a URL list.
  const mediaItems = (mediaUrls ?? []).map((url) => ({
    type: /\.(mp4|mov|webm|m4v)(\?|$)/i.test(url) ? 'video' : 'image',
    url,
  }));
  const body = mediaItems.length ? { ...rest, mediaItems } : rest;
  const { post } = await zernioRequest<{ post: ZernioPost }>('/posts', {
    method: 'POST',
    body,
  });
  return post;
}

export async function listPosts(query: { status?: string; limit?: number } = {}): Promise<ZernioPost[]> {
  const res = await zernioRequest<{ posts?: ZernioPost[] }>('/posts', {
    query: { status: query.status, limit: query.limit ? String(query.limit) : undefined },
  });
  return res.posts ?? [];
}

export async function getPost(postId: string): Promise<ZernioPost | null> {
  const res = await zernioRequest<{ post?: ZernioPost }>(`/posts/${postId}`);
  return res.post ?? null;
}

export async function deletePost(postId: string): Promise<void> {
  await zernioRequest(`/posts/${postId}`, { method: 'DELETE' });
}

/** Subreddits a connected Reddit account can post to (for the composer UI). */
export async function listSubreddits(accountId: string): Promise<Array<{ name: string; title?: string }>> {
  const res = await zernioRequest<{ subreddits?: Array<{ name: string; title?: string }> }>(
    `/accounts/${accountId}/reddit-subreddits`,
  );
  return res.subreddits ?? [];
}

/* --------------------------------- Analytics ------------------------------- */

/**
 * Cross-account daily metrics (followers, reach, engagement) for the API key's
 * accounts. Verified live: GET /v1/analytics/daily-metrics returns
 * { dailyData, platformBreakdown }.
 */
export interface ZernioDailyMetrics {
  dailyData: Array<Record<string, unknown>>;
  platformBreakdown: Array<{ platform?: string; followers?: number; reach?: number; engagement?: number; posts?: number }>;
}

export async function getDailyMetrics(query: { accountId?: string; days?: number } = {}): Promise<ZernioDailyMetrics> {
  const res = await zernioRequest<ZernioDailyMetrics>('/analytics/daily-metrics', {
    query: { accountId: query.accountId, days: query.days ? String(query.days) : undefined },
  });
  return { dailyData: res.dailyData ?? [], platformBreakdown: res.platformBreakdown ?? [] };
}

/** Follower stats for a single connected account. */
export async function getFollowerStats(accountId: string): Promise<Record<string, unknown>> {
  return zernioRequest(`/accounts/${accountId}/follower-stats`).catch(() => ({}));
}

/** Instagram account-level reach/views/profile-link taps and related insight totals. */
export async function getInstagramAccountInsights(query: {
  accountId: string;
  fromDate?: string;
  toDate?: string;
}): Promise<Record<string, unknown>> {
  return zernioRequest('/analytics/instagram/account-insights', {
    query: {
      accountId: query.accountId,
      fromDate: query.fromDate,
      toDate: query.toDate,
    },
  }).catch(() => ({}));
}

/** Instagram audience demographics. Requires 100+ followers and Analytics access. */
export async function getInstagramDemographics(query: {
  accountId: string;
  breakdowns?: Array<'age' | 'city' | 'country' | 'gender'>;
}): Promise<Record<string, unknown>> {
  return zernioRequest('/analytics/instagram/demographics', {
    query: {
      accountId: query.accountId,
      breakdowns: query.breakdowns?.join(','),
    },
  }).catch(() => ({}));
}

/** Instagram daily follower history from Zernio's snapshotter. */
export async function getInstagramFollowerHistory(query: {
  accountId: string;
  fromDate?: string;
  toDate?: string;
}): Promise<Record<string, unknown>> {
  return zernioRequest('/analytics/instagram/follower-history', {
    query: {
      accountId: query.accountId,
      fromDate: query.fromDate,
      toDate: query.toDate,
    },
  }).catch(() => ({}));
}

export interface ZernioAnalyticsResponse {
  posts?: Array<Record<string, unknown>>;
  data?: Array<Record<string, unknown>>;
  overview?: Record<string, unknown>;
  pagination?: Record<string, unknown>;
  [key: string]: unknown;
}

/** Post analytics. With postId it fetches a single post; without it, a list. */
export async function getAnalytics(query: {
  platform?: ZernioPlatform;
  accountId?: string;
  profileId?: string;
  postId?: string;
  fromDate?: string;
  toDate?: string;
  limit?: number;
  cursor?: string;
} = {}): Promise<ZernioAnalyticsResponse> {
  return zernioRequest<ZernioAnalyticsResponse>('/analytics', {
    query: {
      platform: query.platform,
      accountId: query.accountId,
      profileId: query.profileId,
      postId: query.postId,
      fromDate: query.fromDate,
      toDate: query.toDate,
      limit: query.limit ? String(query.limit) : undefined,
      cursor: query.cursor,
    },
  });
}

/** YouTube Analytics API v2 channel aggregate metrics. */
export async function getYouTubeChannelInsights(query: {
  accountId: string;
  fromDate?: string;
  toDate?: string;
}): Promise<Record<string, unknown>> {
  return zernioRequest('/analytics/youtube/channel-insights', {
    query: {
      accountId: query.accountId,
      fromDate: query.fromDate,
      toDate: query.toDate,
    },
  }).catch(() => ({}));
}

/** YouTube daily view/watch-time metrics for a specific video. */
export async function getYouTubeDailyViews(query: {
  accountId: string;
  videoId: string;
  fromDate?: string;
  toDate?: string;
}): Promise<Record<string, unknown>> {
  return zernioRequest('/analytics/youtube/daily-views', {
    query: {
      accountId: query.accountId,
      videoId: query.videoId,
      fromDate: query.fromDate,
      toDate: query.toDate,
    },
  }).catch(() => ({}));
}

/** YouTube audience demographics. Country values are views; age/gender values are percentages. */
export async function getYouTubeDemographics(query: {
  accountId: string;
  fromDate?: string;
  toDate?: string;
  breakdowns?: Array<'age' | 'country' | 'gender'>;
}): Promise<Record<string, unknown>> {
  return zernioRequest('/analytics/youtube/demographics', {
    query: {
      accountId: query.accountId,
      fromDate: query.fromDate,
      toDate: query.toDate,
      breakdowns: query.breakdowns?.join(','),
    },
  }).catch(() => ({}));
}

/* ------------------------------ Webhook settings --------------------------- */

export interface ZernioWebhook {
  _id: string;
  name: string;
  url: string;
  secret?: string;
  events: string[];
  isActive?: boolean;
}

export async function listWebhooks(): Promise<ZernioWebhook[]> {
  const res = await zernioRequest<{ webhooks?: ZernioWebhook[] }>('/webhooks/settings');
  return res.webhooks ?? [];
}

export async function createWebhook(input: {
  name: string;
  url: string;
  events: string[];
  secret?: string;
}): Promise<ZernioWebhook> {
  const res = await zernioRequest<{ webhook: ZernioWebhook }>('/webhooks/settings', {
    method: 'POST',
    body: input,
  });
  return res.webhook;
}

export async function deleteWebhook(id: string): Promise<void> {
  await zernioRequest('/webhooks/settings', { method: 'DELETE', query: { id } });
}
