import {
  BuyerDetectionClassification,
  BuyerDetectionComment,
  BuyerDetectionLeaderboardItem,
  BuyerDetectionOpportunity,
  BuyerDetectionOverviewResponse,
  BuyerDetectionTrendPoint,
  Platform,
} from 'track1on1-types';

function envUrl(value: string | undefined, fallback: string) {
  return (value?.trim() || fallback).replace(/\/+$/, '');
}

const API_BASE_URL = envUrl(
  process.env.NEXT_PUBLIC_API_BASE_URL ?? process.env.NEXT_PUBLIC_API_URL,
  'http://localhost:3001',
);
const TRACKING_BASE_URL = envUrl(process.env.NEXT_PUBLIC_TRACKING_BASE_URL, 'https://track1on1.io');

/**
 * Active workspace slug used by every `/api/workspaces/*` call below. It is seeded
 * by the WorkspaceProvider at dashboard load (from the user's memberships) via
 * `setActiveWorkspace`; the env value is only a pre-bootstrap fallback.
 *
 * INVARIANT: this module is imported exclusively by `'use client'` components, so
 * this mutable holder is per-browser and never shared across server requests. Do
 * NOT import `lib/api` from a Server Component — that would leak one user's active
 * workspace into another's request.
 */
let activeWorkspaceSlug: string | null = process.env.NEXT_PUBLIC_DEMO_WORKSPACE?.trim() || null;

export function setActiveWorkspace(slug: string): void {
  if (typeof window === 'undefined') {
    throw new Error('setActiveWorkspace must only be called on the client');
  }
  activeWorkspaceSlug = slug;
}

export function currentWorkspace(): string {
  if (!activeWorkspaceSlug) {
    throw new Error('No active workspace selected. WorkspaceProvider must bootstrap the user workspace before API calls.');
  }
  return activeWorkspaceSlug;
}

export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export interface MyWorkspace {
  id: string;
  slug: string;
  name: string;
  role: WorkspaceRole;
}

export interface MyWorkspacesResponse {
  user: { id: string; email: string; name: string | null };
  workspaces: MyWorkspace[];
}

function toPublicTrackingUrl(value: string) {
  try {
    const sourceUrl = new URL(value);
    const publicBaseUrl = new URL(TRACKING_BASE_URL);

    sourceUrl.protocol = publicBaseUrl.protocol;
    sourceUrl.host = publicBaseUrl.host;

    return sourceUrl.toString();
  } catch {
    return value.startsWith('/') ? `${TRACKING_BASE_URL}${value}` : value;
  }
}

export interface DashboardStats {
  totalRevenue: number;
  totalConversions: number;
  totalClicks: number;
  revenueByPlatform: Array<{ platform: Platform; revenue: number; conversions: number; clicks: number }>;
}

export interface CustomerJourneyInfo {
  customerId: string;
  name: string;
  email: string;
  ltv: number;
  firstTouchPlatform: Platform;
  steps: Array<{
    day: number;
    platform: Platform;
    event: string;
    details: string;
  }>;
}

export interface YouTubeTimestampInfo {
  videoId: string;
  title: string;
  durationSec: number;
  views: number;
  timestamp: string;
  timestampSec: number;
  minuteBucket: number;
  ctaLabel: string;
  momentType: string;
  clicks: number;
  leads: number;
  revenue: number;
}

export interface DMKeywordStats {
  keyword: string;
  platform: Platform;
  sents: number;
  clicks: number;
  leads: number;
  revenue: number;
}

export interface RedditCommunityStats {
  subreddit: string;
  posts: number;
  clicks: number;
  leads: number;
  revenue: number;
}

export interface CRMItem {
  type: 'customer' | 'content';
  id: string;
  title: string;
  subtitle: string;
  revenue: number;
  relations: Array<{ id: string; title: string; revenue: number }>;
}

export interface AttributionModel {
  model: string;
  data: Array<{
    contentId: string;
    revenueUsd: number;
  }>;
}

export interface ContentAttributionData {
  attributions: AttributionModel[];
  timestamp: string;
}

export interface ContentScore {
  contentId: string;
  title: string;
  platform: string;
  weekOf: string;
  revenueScore: number;
  influenceScore: number;
  leadScore: number;
  customerScore: number;
  ltvScore: number;
}

export interface IntelligenceOverview {
  workspaceId: string;
  summary: {
    videosAnalyzed: number;
    totalRevenue: number;
    totalOpportunities: number;
    buyerIntent: number;
    averageRevenuePerThousandViews: number;
    averageOpportunityDensity: number;
    channelOpportunityScore: number;
  };
  outliers: IntelligenceOutlier[];
  audienceOutliers: AudienceOpportunityProfile[];
  topics: TopicOutlier[];
  formats: ContentFormatMetric[];
  revenueDensity: RevenueDensityMetric[];
  velocity: OpportunityVelocityMetric[];
  emergingDemand: TopicOutlier[];
  channelScores: ChannelOpportunityScore[];
  creators: CreatorDiscoveryItem[];
  clusters: CommentCluster[];
  forecasts: OpportunityForecast[];
  journeys: ReconstructedJourney[];
  homepage: HomepageIntelligence;
  timestamp: string;
}

export interface IntelligenceOutlier {
  id: string;
  contentId: string;
  videoId: string;
  title: string;
  metric: string;
  value: number;
  baseline: number;
  outlierScore: number;
  comparison: {
    channelAverage: number;
    creatorAverage: number;
    topicAverage: number;
    historicalAverage: number;
  };
  severity: 'critical' | 'high' | 'watch';
  reason: string;
}

export interface AudienceOpportunityProfile {
  authorChannelId: string;
  authorDisplayName: string;
  authorProfileImageUrl: string | null;
  opportunityScore: number;
  totalComments: number;
  uniqueVideos: number;
  buyerIntentComments: number;
  highIntentComments: number;
  warmLeadComments: number;
  latestCommentAt: string | null;
  engagementVelocity: number;
  tags: string[];
  activityTimeline: Array<{
    at: string;
    videoTitle: string;
    text: string;
    classification: string;
    leadScore: number;
  }>;
}

export interface TopicOutlier {
  topic: string;
  volume: number;
  previousVolume: number;
  acceleration: number;
  opportunityValue: number;
  revenueInfluence: number;
  examples: string[];
  category: 'pain_point' | 'objection' | 'feature_request' | 'buyer_question' | 'commercial_discussion' | 'topic';
}

export interface ContentFormatMetric {
  format: string;
  videos: number;
  revenue: number;
  opportunities: number;
  buyerIntent: number;
  commentQuality: number;
  revenuePerThousandViews: number;
  opportunityDensity: number;
}

export interface RevenueDensityMetric {
  contentId: string;
  videoId: string;
  title: string;
  topic: string;
  format: string;
  channelTitle: string | null;
  views: number;
  comments: number;
  revenue: number;
  opportunities: number;
  buyerIntent: number;
  qualifiedLeads: number;
  revenuePerThousandViews: number;
  opportunitiesPerThousandViews: number;
  buyerIntentPerThousandViews: number;
  qualifiedLeadsPerThousandViews: number;
  revenuePerComment: number;
  revenuePerEngagement: number;
}

export interface OpportunityVelocityMetric {
  contentId: string;
  videoId: string;
  title: string;
  dailyVelocity: number;
  weeklyVelocity: number;
  monthlyVelocity: number;
  opportunityGrowthRate: number;
  buyerIntentGrowthRate: number;
  revenueGrowthRate: number;
  leadGrowthRate: number;
  topicGrowthRate: number;
}

export interface ChannelOpportunityScore {
  channel: string;
  videos: number;
  score: number;
  revenueDensity: number;
  opportunityDensity: number;
  buyerIntentDensity: number;
  audienceQuality: number;
  engagementQuality: number;
  conversionEfficiency: number;
}

export interface CreatorDiscoveryItem {
  creator: string;
  niche: string;
  audienceQuality: number;
  revenueDensity: number;
  opportunityDensity: number;
  buyerIntentDensity: number;
  growthVelocity: number;
  score: number;
}

export interface CommentCluster {
  id: string;
  label: string;
  size: number;
  growthRate: number;
  opportunityValue: number;
  revenueInfluence: number;
  sampleComments: Array<{
    id: string;
    authorDisplayName: string;
    text: string;
    publishedAt: string;
    videoTitle: string;
  }>;
}

export interface OpportunityForecast {
  contentId: string;
  videoId: string;
  title: string;
  forecastWindowDays: number;
  futureOpportunityVolume: number;
  futureBuyerIntentVolume: number;
  futureRevenueAttribution: number;
  futureTopicGrowth: number;
  futureContentPerformance: number;
  confidence: number;
  range: {
    low: number;
    high: number;
  };
}

export interface ReconstructedJourney {
  conversionId: string;
  customerName: string;
  revenueUsd: number;
  eventType: string;
  occurredAt: string;
  timeToConversionHours: number;
  firstTouchAttribution: JourneyTouch | null;
  lastTouchAttribution: JourneyTouch | null;
  multiTouchAttribution: JourneyTouch[];
  reconstructedTimeline: JourneyTouch[];
}

export interface JourneyTouch {
  type: string;
  contentId: string | null;
  title: string;
  occurredAt: string;
  sequence: number;
}

export interface HomepageIntelligence {
  topRevenueVideos: RevenueDensityMetric[];
  topOpportunityVideos: RevenueDensityMetric[];
  emergingTopics: TopicOutlier[];
  valuableAudienceSegments: AudienceOpportunityProfile[];
  highQualityCreators: CreatorDiscoveryItem[];
  urgentOpportunities: Array<IntelligenceOutlier | CommentCluster>;
}

export type {
  BuyerDetectionClassification,
  BuyerDetectionComment,
  BuyerDetectionLeaderboardItem,
  BuyerDetectionOpportunity,
  BuyerDetectionOverviewResponse,
  BuyerDetectionTrendPoint,
};

interface BackendTimestampRow {
  videoId: string;
  timestampSec: number;
  minuteBucket: number;
  clicks: number;
  conversions: number;
  revenue: number;
}

interface BackendTimestampResponse {
  timestamps: BackendTimestampRow[];
  estimated?: VideoTimeline | null;
}

export interface YouTubeVideoInfo {
  videoId: string;
  title: string;
  url: string | null;
  thumbnailUrl: string | null;
  durationSec: number;
  views: number;
  likeCount: number;
  commentCount: number;
  publishedAt: string | null;
  clicks: number;
  leads: number;
  revenue: number;
}

export interface YouTubeDashboardInfo {
  workspaceId: string;
  videos: YouTubeVideoInfo[];
  total: number;
  synced: boolean;
  timestamp: string;
  demo?: boolean;
}

export interface YouTubeSmartLinkInfo {
  id: string;
  slug: string;
  destination: string;
  contentId: string | null;
  videoId: string | null;
  title: string;
  trackingUrl: string;
  conversionEndpoint: string;
  webhookUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SmartLinkAnalyticsInfo {
  summary: {
    clicks: number;
    uniqueVisitors: number;
    conversions: number;
    revenue: number;
    lastEventAt: string | null;
  };
  countries: Array<{
    country: string;
    clicks: number;
    uniqueVisitors: number;
    revenue: number;
  }>;
  recentEvents: Array<{
    occurredAt: string;
    visitorId: string;
    eventType: string;
    country: string;
    userAgent: string | null;
    utmSource: string | null;
    utmMedium: string | null;
    utmCampaign: string | null;
    utmContent: string | null;
    revenueUsd: number | null;
  }>;
}

interface SmartLinkResponse {
  smartLink: YouTubeSmartLinkInfo | null;
}

interface SmartLinkAnalyticsResponse {
  clickhouseStatus: 'ok' | 'error';
  smartLink: YouTubeSmartLinkInfo;
  analytics: SmartLinkAnalyticsInfo;
}

function normalizeSmartLink(smartLink: YouTubeSmartLinkInfo | null | undefined): YouTubeSmartLinkInfo | null {
  if (!smartLink) return null;

  return {
    ...smartLink,
    trackingUrl: toPublicTrackingUrl(smartLink.trackingUrl),
  };
}

export interface YouTubeStatusInfo {
  workspaceId: string;
  backendAvailable: boolean;
  apiKeyConfigured: boolean;
  connectedSources: number;
  realConnectedSources?: number;
  placeholderSources?: number;
  plan?: {
    key: string;
    name: string;
    maxYoutube: number;
  };
  channelLimit?: number | null;
  canConnectMoreChannels?: boolean;
  youtubeOAuth?: {
    connected: boolean;
    status: string;
    hasAnalyticsScope: boolean;
    reconnectRequiredForEstimates: boolean;
    connectedAt: string | null;
    updatedAt: string | null;
    accounts?: SocialAccount[];
    availableAccounts?: SocialAccount[];
    selectedAccountIds?: string[];
    selectionRequired?: boolean;
  };
  sources: Array<{
    id: string;
    platformId: string;
    displayName: string;
    isPlaceholder?: boolean;
    disconnectedAt?: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  trackedVideos: number;
  expectedComments: number;
  syncedComments: number;
  topLevelComments?: number;
  replyComments?: number;
  pendingCommentAnalysis: number;
  analyzedComments: number;
  commentSync?: {
    queued: number;
    running: number;
    partial: number;
    completed: number;
    failed: number;
    quotaLimited: number;
    videosWithState: number;
    videosExhausted: number;
    apiCursorsExhausted?: boolean;
    commentsFullySynced: boolean;
    coveragePercent: number | null;
    reportedCoveragePercent?: number | null;
    latestError: string | null;
    queue: Record<string, number>;
    realtimeEnabled: boolean;
    repeatableJobs: number;
  };
  videoSyncStates?: Array<{
    videoId: string;
    title: string;
    reportedComments: number;
    status: string;
    syncMode: string | null;
    hasNextPage: boolean;
    pagesSynced: number;
    commentsSynced: number;
    syncAttemptsCount?: number;
    lastStartedAt: string | null;
    lastCompletedAt: string | null;
    lastPageSyncedAt: string | null;
    lastError: string | null;
    exhaustedAt: string | null;
  }>;
  latestVideoSyncedAt: string | null;
  latestCommentSyncedAt: string | null;
  clickhouseStatus: 'ok' | 'error';
  dataCompleteness?: {
    hasApiKey: boolean;
    hasRealYouTubeSource: boolean;
    hasPlaceholderSources: boolean;
    metadataSynced: boolean;
    commentsSynced: boolean;
    commentsFullySynced?: boolean;
    apiCursorsExhausted?: boolean;
    commentsAnalyzed: boolean;
    clickhouseConnected: boolean;
  };
  timestamp: string;
}

/**
 * Pull the current Clerk session token (client-side) so backend calls to
 * /api/workspaces/* authenticate as the logged-in user. The backend verifies
 * the token and enforces workspace membership. No-op during SSR or when Clerk
 * isn't loaded (e.g. local dev with the auth guard disabled).
 */
async function clerkAuthHeader(): Promise<Record<string, string>> {
  if (typeof window === 'undefined') return {};
  try {
    const clerk = (window as unknown as { Clerk?: { session?: { getToken: () => Promise<string | null> } } }).Clerk;
    const token = await clerk?.session?.getToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

/**
 * fetch() wrapper that attaches the current Clerk session token so calls to
 * /api/workspaces/* authenticate as the logged-in user (the backend enforces
 * workspace membership). Unlike fetchJson, this returns the raw Response for
 * callers that need the status/text/json themselves. Pass a fully-qualified URL.
 */
export async function authedFetch(url: string, init?: RequestInit): Promise<Response> {
  const authHeaders = await clerkAuthHeader();
  return fetch(url, {
    ...init,
    headers: {
      ...authHeaders,
      ...(init?.headers ?? {}),
    },
  });
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const authHeaders = await clerkAuthHeader();
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
        ...(init?.headers ?? {}),
      },
    });

    if (!response.ok) {
      console.warn(`Backend request failed: ${response.status} ${path}`);
      return null;
    }

    return await response.json() as T;
  } catch (error) {
    console.warn(`Backend unavailable for ${path}; returning empty data.`, error);
    return null;
  }
}

/* --------------------------- Workspace resolution -------------------------- */

/** Fetch the logged-in user + the workspaces they belong to. */
export async function getMyWorkspaces(): Promise<MyWorkspacesResponse | null> {
  return fetchJson<MyWorkspacesResponse>('/api/me/workspaces');
}

/**
 * List the user's workspaces, auto-creating one if they have none. Used on first
 * dashboard load so a brand-new user always lands on a usable workspace.
 */
export async function bootstrapWorkspaces(): Promise<(MyWorkspacesResponse & { created: boolean }) | null> {
  return fetchJson<MyWorkspacesResponse & { created: boolean }>('/api/me/bootstrap', { method: 'POST' });
}

/** Create a new workspace owned by the current user. */
export async function createWorkspace(name: string): Promise<MyWorkspace | null> {
  const res = await fetchJson<{ workspace: MyWorkspace }>('/api/me/workspaces', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
  return res?.workspace ?? null;
}

function formatTimestamp(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
}

function inferMomentType(timestampSec: number) {
  if (timestampSec < 180) return 'Hook';
  if (timestampSec < 480) return 'Proof';
  if (timestampSec < 900) return 'Offer';
  return 'Close';
}

function inferCtaLabel(momentType: string) {
  const labels: Record<string, string> = {
    Hook: 'Hook CTA: free resource',
    Proof: 'Proof CTA: template download',
    Offer: 'Offer CTA: book audit',
    Close: 'Close CTA: implementation call',
  };

  return labels[momentType] ?? 'General CTA';
}

function emptyIntelligenceOverview(): IntelligenceOverview {
  const emptyHomepage: HomepageIntelligence = {
    topRevenueVideos: [],
    topOpportunityVideos: [],
    emergingTopics: [],
    valuableAudienceSegments: [],
    highQualityCreators: [],
    urgentOpportunities: [],
  };

  return {
    workspaceId: currentWorkspace(),
    summary: {
      videosAnalyzed: 0,
      totalRevenue: 0,
      totalOpportunities: 0,
      buyerIntent: 0,
      averageRevenuePerThousandViews: 0,
      averageOpportunityDensity: 0,
      channelOpportunityScore: 0,
    },
    outliers: [],
    audienceOutliers: [],
    topics: [],
    formats: [],
    revenueDensity: [],
    velocity: [],
    emergingDemand: [],
    channelScores: [],
    creators: [],
    clusters: [],
    forecasts: [],
    journeys: [],
    homepage: emptyHomepage,
    timestamp: new Date().toISOString(),
  };
}

function emptyYouTubeDashboard(): YouTubeDashboardInfo {
  return {
    workspaceId: currentWorkspace(),
    videos: [],
    total: 0,
    synced: false,
    timestamp: new Date().toISOString(),
  };
}

function emptyYouTubeStatus(): YouTubeStatusInfo {
  return {
    workspaceId: currentWorkspace(),
    backendAvailable: false,
    apiKeyConfigured: false,
    connectedSources: 0,
    realConnectedSources: 0,
    placeholderSources: 0,
    sources: [],
    trackedVideos: 0,
    expectedComments: 0,
    syncedComments: 0,
    topLevelComments: 0,
    replyComments: 0,
    pendingCommentAnalysis: 0,
    analyzedComments: 0,
    commentSync: {
      queued: 0,
      running: 0,
      partial: 0,
      completed: 0,
      failed: 0,
      quotaLimited: 0,
      videosWithState: 0,
      videosExhausted: 0,
      commentsFullySynced: false,
      coveragePercent: null,
      latestError: null,
      queue: {},
      realtimeEnabled: false,
      repeatableJobs: 0,
    },
    videoSyncStates: [],
    latestVideoSyncedAt: null,
    latestCommentSyncedAt: null,
    clickhouseStatus: 'error',
    timestamp: new Date().toISOString(),
  };
}

function emptyBuyerDetectionOverview(): BuyerDetectionOverviewResponse {
  return {
    workspaceId: currentWorkspace(),
    totalComments: 0,
    analyzedComments: 0,
    buyerIntent: 0,
    highIntent: 0,
    warmLeads: 0,
    neutral: 0,
    negative: 0,
    averageLeadScore: 0,
    topCommenters: [],
    videoBreakdown: [],
    recentComments: [],
    timestamp: new Date().toISOString(),
  };
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const [intelligence, heatmap] = await Promise.all([
    fetchJson<IntelligenceOverview>(`/api/workspaces/${currentWorkspace()}/intelligence`),
    fetchJson<BackendTimestampResponse>(`/api/workspaces/${currentWorkspace()}/youtube/timestamps`),
  ]);
  const youtubeClicks = heatmap?.timestamps?.reduce((sum, row) => sum + row.clicks, 0) ?? 0;
  const youtubeConversions = heatmap?.timestamps?.reduce((sum, row) => sum + row.conversions, 0) ?? 0;
  const youtubeRevenue = heatmap?.timestamps?.reduce((sum, row) => sum + row.revenue, 0) ?? 0;
  const totalRevenue = intelligence?.summary.totalRevenue ?? youtubeRevenue;

  return {
    totalRevenue,
    totalConversions: youtubeConversions,
    totalClicks: youtubeClicks,
    revenueByPlatform: youtubeClicks || youtubeRevenue || youtubeConversions
      ? [{ platform: 'youtube', revenue: youtubeRevenue, conversions: youtubeConversions, clicks: youtubeClicks }]
      : [],
  };
}

export async function getAdvancedIntelligence(): Promise<IntelligenceOverview> {
  const response = await fetchJson<IntelligenceOverview>(
    `/api/workspaces/${currentWorkspace()}/intelligence`,
  );

  return response ?? emptyIntelligenceOverview();
}

export async function getHomepageIntelligence(): Promise<{
  workspaceId: string;
  homepage: HomepageIntelligence;
  summary: IntelligenceOverview['summary'];
  timestamp: string;
}> {
  const response = await fetchJson<{
    workspaceId: string;
    homepage: HomepageIntelligence;
    summary: IntelligenceOverview['summary'];
    timestamp: string;
  }>(
    `/api/workspaces/${currentWorkspace()}/intelligence/homepage`,
  );

  const empty = emptyIntelligenceOverview();
  return response ?? {
    workspaceId: empty.workspaceId,
    homepage: empty.homepage,
    summary: empty.summary,
    timestamp: empty.timestamp,
  };
}

export async function getCustomerJourneys(): Promise<CustomerJourneyInfo[]> {
  const response = await fetchJson<{
    journeys: Array<{
      customerId?: string | null;
      name?: string | null;
      email?: string | null;
      ltv?: number | string | null;
    }>;
  }>(`/api/workspaces/${currentWorkspace()}/journeys`);

  return (response?.journeys ?? [])
    .filter((journey) => Boolean(journey.customerId))
    .map((journey) => ({
      customerId: journey.customerId!,
      name: journey.name ?? journey.email ?? journey.customerId!,
      email: journey.email ?? '',
      ltv: Number(journey.ltv ?? 0),
      firstTouchPlatform: 'custom',
      steps: [],
    }));
}

export async function getYouTubeTimestampStats(): Promise<YouTubeTimestampInfo[]> {
  const [dashboard, heatmap] = await Promise.all([
    fetchJson<YouTubeDashboardInfo>(`/api/workspaces/${currentWorkspace()}/youtube/dashboard`),
    fetchJson<BackendTimestampResponse>(`/api/workspaces/${currentWorkspace()}/youtube/timestamps`),
  ]);

  if (!dashboard?.videos?.length || !heatmap?.timestamps?.length) {
    return [];
  }

  const videoById = new Map(dashboard.videos.map((video) => [video.videoId, video]));

  return heatmap.timestamps.map((row) => {
    const video = videoById.get(row.videoId);
    const momentType = inferMomentType(row.timestampSec);

    return {
      videoId: row.videoId,
      title: video?.title ?? row.videoId,
      durationSec: video?.durationSec || Math.max(row.timestampSec + 60, 900),
      views: video?.views ?? 0,
      timestamp: formatTimestamp(row.timestampSec),
      timestampSec: row.timestampSec,
      minuteBucket: row.minuteBucket,
      ctaLabel: inferCtaLabel(momentType),
      momentType,
      clicks: row.clicks,
      leads: row.conversions,
      revenue: row.revenue,
    };
  });
}

export async function getYouTubeDashboard(): Promise<YouTubeDashboardInfo> {
  const response = await fetchJson<YouTubeDashboardInfo>(
    `/api/workspaces/${currentWorkspace()}/youtube/dashboard`,
  );

  return response ?? emptyYouTubeDashboard();
}

export async function getYouTubeStatus(): Promise<YouTubeStatusInfo> {
  const response = await fetchJson<Omit<YouTubeStatusInfo, 'backendAvailable'>>(
    `/api/workspaces/${currentWorkspace()}/youtube/status`,
  );

  return response ? { ...response, backendAvailable: true } : emptyYouTubeStatus();
}

export async function getYouTubeHeatmap(): Promise<YouTubeTimestampInfo[]> {
  const [dashboard, heatmap] = await Promise.all([
    fetchJson<YouTubeDashboardInfo>(`/api/workspaces/${currentWorkspace()}/youtube/dashboard`),
    fetchJson<BackendTimestampResponse>(`/api/workspaces/${currentWorkspace()}/youtube/timestamps`),
  ]);

  if (!heatmap?.timestamps?.length) {
    return [];
  }

  const videoById = new Map((dashboard?.videos ?? []).map((video) => [video.videoId, video]));

  return heatmap.timestamps.map((row) => {
    const video = videoById.get(row.videoId);
    const momentType = inferMomentType(row.timestampSec);

    return {
      videoId: row.videoId,
      title: video?.title ?? row.videoId,
      durationSec: video?.durationSec || Math.max(row.timestampSec + 60, 900),
      views: video?.views ?? 0,
      timestamp: formatTimestamp(row.timestampSec),
      timestampSec: row.timestampSec,
      minuteBucket: row.minuteBucket,
      ctaLabel: inferCtaLabel(momentType),
      momentType,
      clicks: row.clicks,
      leads: row.conversions,
      revenue: row.revenue,
    };
  });
}

export async function syncYouTubeMetadata(): Promise<{
  success: boolean;
  synced: number;
  imported: number;
  message: string;
}> {
  const response = await fetchJson<{ success: boolean; synced: number; imported?: number; message?: string }>(
    `/api/workspaces/${currentWorkspace()}/youtube/sync?importChannel=true&maxResults=25`,
    { method: 'POST' },
  );

  if (!response) {
    return { success: false, synced: 0, imported: 0, message: 'Backend unavailable or YouTube API key missing' };
  }

  return {
    success: response.success,
    synced: response.synced ?? 0,
    imported: response.imported ?? 0,
    message: response.message ?? `Imported ${response.imported ?? 0} videos; refreshed ${response.synced ?? 0}`,
  };
}

export async function bulkReplaceYouTubeDescriptions(input: {
  videoIds: string[];
  findUrl: string;
  matchHostname?: boolean;
  preserveQuery?: boolean;
}): Promise<{
  success: boolean;
  updated: number;
  skipped: number;
  failed: number;
  message: string;
  results: Array<{ videoId: string; status: 'updated' | 'skipped' | 'failed'; smartLink?: string; reason?: string }>;
}> {
  const response = await fetchJson<{
    success: boolean;
    updated: number;
    skipped: number;
    failed: number;
    results: Array<{ videoId: string; status: 'updated' | 'skipped' | 'failed'; smartLink?: string; reason?: string }>;
    error?: string;
  }>(
    `/api/workspaces/${currentWorkspace()}/youtube/descriptions/bulk-replace`,
    { method: 'POST', body: JSON.stringify(input) },
  );

  if (!response) {
    return {
      success: false,
      updated: 0,
      skipped: 0,
      failed: input.videoIds.length,
      message: 'Bulk update failed or backend is unavailable',
      results: [],
    };
  }

  return {
    success: response.success,
    updated: response.updated ?? 0,
    skipped: response.skipped ?? 0,
    failed: response.failed ?? 0,
    message: response.error ?? `Updated ${response.updated ?? 0} videos, skipped ${response.skipped ?? 0}, failed ${response.failed ?? 0}`,
    results: response.results ?? [],
  };
}

export async function connectYouTubeChannel(input: {
  channel: string;
  displayName?: string;
  importVideos?: boolean;
  maxResults?: number;
}): Promise<{
  success: boolean;
  imported: number;
  message: string;
}> {
  try {
    const authHeaders = await clerkAuthHeader();
    const response = await fetch(`${API_BASE_URL}/api/workspaces/${currentWorkspace()}/youtube/sources`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify(input),
    });
    const body = await response.json().catch(() => ({})) as { success?: boolean; imported?: number; message?: string; error?: string };

    if (!response.ok) {
      return { success: false, imported: 0, message: body.error ?? body.message ?? 'Could not connect YouTube channel' };
    }

    return {
      success: Boolean(body.success),
      imported: body.imported ?? 0,
      message: body.message ?? `Connected channel; imported ${body.imported ?? 0} videos`,
    };
  } catch {
    return { success: false, imported: 0, message: 'Could not connect YouTube channel' };
  }
}

export async function selectYouTubeAccount(input: {
  accountId: string;
  importVideos?: boolean;
  maxResults?: number;
}): Promise<{
  success: boolean;
  imported: number;
  message: string;
}> {
  try {
    const authHeaders = await clerkAuthHeader();
    const response = await fetch(`${API_BASE_URL}/api/workspaces/${currentWorkspace()}/youtube/select-account`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify(input),
    });
    const body = await response.json().catch(() => ({})) as { success?: boolean; imported?: number; message?: string; error?: string };

    if (!response.ok) {
      return { success: false, imported: 0, message: body.error ?? body.message ?? 'Could not select YouTube account' };
    }

    return {
      success: Boolean(body.success),
      imported: body.imported ?? 0,
      message: body.message ?? `Selected YouTube account; imported ${body.imported ?? 0} videos`,
    };
  } catch {
    return { success: false, imported: 0, message: 'Could not select YouTube account' };
  }
}

export async function addYouTubeVideo(input: { video: string }): Promise<{
  success: boolean;
  message: string;
}> {
  try {
    const authHeaders = await clerkAuthHeader();
    const response = await fetch(`${API_BASE_URL}/api/workspaces/${currentWorkspace()}/youtube/videos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify(input),
    });
    const body = await response.json().catch(() => ({})) as { success?: boolean; message?: string; error?: string };

    if (!response.ok) {
      return { success: false, message: body.error ?? body.message ?? 'Could not add YouTube video' };
    }

    return {
      success: Boolean(body.success),
      message: body.message ?? 'Added YouTube video',
    };
  } catch {
    return { success: false, message: 'Could not add YouTube video' };
  }
}

export async function getYouTubeSmartLink(videoId: string): Promise<YouTubeSmartLinkInfo | null> {
  const response = await fetchJson<SmartLinkResponse>(
    `/api/workspaces/${currentWorkspace()}/youtube/videos/${encodeURIComponent(videoId)}/smart-link`,
  );

  return normalizeSmartLink(response?.smartLink);
}

export async function createYouTubeSmartLink(
  videoId: string,
  input: { destination?: string; timestampSec?: number } = {},
): Promise<YouTubeSmartLinkInfo | null> {
  const response = await fetchJson<SmartLinkResponse>(
    `/api/workspaces/${currentWorkspace()}/youtube/videos/${encodeURIComponent(videoId)}/smart-link`,
    { method: 'POST', body: JSON.stringify(input) },
  );

  return normalizeSmartLink(response?.smartLink);
}

export async function createContentSmartLink(
  contentId: string,
  input: { destination: string; timestampSec?: number; campaign?: string },
): Promise<YouTubeSmartLinkInfo | null> {
  const response = await fetchJson<SmartLinkResponse>(
    `/api/workspaces/${currentWorkspace()}/content/${encodeURIComponent(contentId)}/smart-link`,
    { method: 'POST', body: JSON.stringify(input) },
  );

  return normalizeSmartLink(response?.smartLink);
}

export async function getSmartLinkAnalytics(linkId: string): Promise<SmartLinkAnalyticsResponse | null> {
  const response = await fetchJson<SmartLinkAnalyticsResponse>(
    `/api/workspaces/${currentWorkspace()}/smart-links/${encodeURIComponent(linkId)}/analytics?limit=25`,
  );

  if (!response) return null;

  return {
    ...response,
    smartLink: normalizeSmartLink(response.smartLink) ?? response.smartLink,
  };
}

export type CustomTrackingPlatform =
  | 'EMAIL'
  | 'INSTAGRAM'
  | 'TWITTER'
  | 'TIKTOK'
  | 'YOUTUBE'
  | 'LINKEDIN'
  | 'FACEBOOK'
  | 'BLOG'
  | 'PODCAST'
  | 'CUSTOM';

export interface CustomTrackingSmartLink {
  id: string;
  slug: string;
  destination: string;
  trackingUrl: string;
  conversionEndpoint: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomTrackingContent {
  id: string;
  platform: CustomTrackingPlatform;
  externalId: string;
  title: string;
  description: string | null;
  url: string;
  thumbnailUrl: string | null;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  channelTitle: string | null;
  publishedAt: string;
  createdAt: string;
  updatedAt: string;
  smartLinks: CustomTrackingSmartLink[];
}

export async function getCustomTrackingContent(platform?: CustomTrackingPlatform): Promise<CustomTrackingContent[]> {
  const qs = platform ? `?platform=${encodeURIComponent(platform)}` : '';
  const response = await fetchJson<{ contents: CustomTrackingContent[] }>(
    `/api/workspaces/${currentWorkspace()}/custom-tracking/content${qs}`,
  );
  return response?.contents ?? [];
}

export async function createCustomTrackingContent(input: {
  platform: CustomTrackingPlatform;
  title: string;
  description?: string;
  url: string;
  externalId?: string;
  thumbnailUrl?: string;
}): Promise<CustomTrackingContent | null> {
  const response = await fetchJson<{ content: CustomTrackingContent }>(
    `/api/workspaces/${currentWorkspace()}/custom-tracking/content`,
    { method: 'POST', body: JSON.stringify(input) },
  );
  return response?.content ?? null;
}

export interface EmailTrackingLinksResult {
  workspaceId: string;
  workspaceSlug: string;
  openPixelUrl: string;
  openPixelHtml: string;
  links: Array<{
    id: string;
    text: string | null;
    destination: string;
    trackingUrl: string;
  }>;
  timestamp: string;
}

export interface EmailCampaignInfo {
  id: string;
  contentId: string | null;
  name: string;
  description: string | null;
  expectedRecipients: number | null;
  status: 'active' | 'completed' | 'archived' | string;
  messages?: number;
  completedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmailMessageInfo {
  id: string;
  campaignId: string | null;
  contentId: string | null;
  smartLinkId: string | null;
  recipientEmail: string | null;
  recipientEmailHash: string | null;
  subject: string;
  status: string;
  openCount: number;
  clickCount: number;
  trackingPixelUrl?: string;
  trackingPixelHtml?: string;
  links: Array<{
    id: string;
    linkKey: string;
    text: string | null;
    destination: string;
    smartLinkId: string | null;
    position: number;
    clickCount: number;
    uniqueClicks: number;
    trackingUrl?: string;
  }>;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmailCampaignStats {
  campaign: {
    id: string;
    name: string;
    status: string;
    expectedRecipients: number | null;
    createdAt: string;
    completedAt: string | null;
  };
  stats: {
    registered: number;
    sent: number;
    bounces: number;
    delivered: number;
    uniqueOpens: number;
    totalOpens: number;
    uniqueClickers: number;
    totalClicks: number;
    openRate: number;
    clickRate: number;
    clickToOpenRate: number;
    bounceRate: number;
    links: Array<{ linkId: string; linkText: string | null; destination: string; totalClicks: number; uniqueClicks: number }>;
  };
  timestamp: string;
}

export async function createEmailTrackingLinks(input: {
  contentId?: string;
  smartLinkId?: string;
  campaign?: string;
  recipientEmail?: string;
  recipientEmailHash?: string;
  links: Array<{ id: string; text?: string; url: string }>;
}): Promise<EmailTrackingLinksResult | null> {
  return fetchJson<EmailTrackingLinksResult>(
    `/api/workspaces/${currentWorkspace()}/email/tracking-links`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export async function createEmailCampaign(input: {
  name: string;
  description?: string;
  expectedRecipients?: number;
  contentId?: string;
}): Promise<EmailCampaignInfo | null> {
  const response = await fetchJson<{ campaign: EmailCampaignInfo }>(
    `/api/workspaces/${currentWorkspace()}/email/campaigns`,
    { method: 'POST', body: JSON.stringify(input) },
  );
  return response?.campaign ?? null;
}

export async function getEmailCampaigns(status?: string): Promise<EmailCampaignInfo[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  const response = await fetchJson<{ campaigns: EmailCampaignInfo[] }>(
    `/api/workspaces/${currentWorkspace()}/email/campaigns${qs}`,
  );
  return response?.campaigns ?? [];
}

export async function updateEmailCampaign(
  campaignId: string,
  input: Partial<Pick<EmailCampaignInfo, 'name' | 'description' | 'expectedRecipients' | 'status'>>,
): Promise<EmailCampaignInfo | null> {
  const response = await fetchJson<{ campaign: EmailCampaignInfo }>(
    `/api/workspaces/${currentWorkspace()}/email/campaigns/${encodeURIComponent(campaignId)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
  );
  return response?.campaign ?? null;
}

export async function createEmailMessage(input: {
  campaignId?: string;
  contentId?: string;
  smartLinkId?: string;
  recipientEmail?: string;
  recipientEmailHash?: string;
  subject: string;
  links: Array<{ id: string; text?: string; url: string; smartLinkId?: string }>;
  expiresInDays?: number;
}): Promise<EmailMessageInfo | null> {
  const response = await fetchJson<{ message: EmailMessageInfo }>(
    `/api/workspaces/${currentWorkspace()}/email/messages`,
    { method: 'POST', body: JSON.stringify(input) },
  );
  return response?.message ?? null;
}

export async function getEmailCampaignStats(campaignId: string): Promise<EmailCampaignStats | null> {
  return fetchJson<EmailCampaignStats>(
    `/api/workspaces/${currentWorkspace()}/email/campaigns/${encodeURIComponent(campaignId)}/stats`,
  );
}

export async function syncYouTubeComments(options: { includeReplies?: boolean } = {}): Promise<{
  success: boolean;
  synced: number;
  created: number;
  updated: number;
  unchanged: number;
  videosProcessed: number;
  message: string;
}> {
  const includeReplies = options.includeReplies ?? true;
  const response = await fetchJson<{
    success: boolean;
    synced: number;
    created: number;
    updated: number;
    unchanged: number;
    videosProcessed: number;
    errors?: Array<{ videoId: string; message: string }>;
  }>(
    `/api/workspaces/${currentWorkspace()}/youtube/comments/sync?videoLimit=25&maxResults=100&includeReplies=${includeReplies}`,
    { method: 'POST' },
  );

  if (!response) {
    return {
      success: false,
      synced: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      videosProcessed: 0,
      message: 'Backend unavailable or YouTube API key missing',
    };
  }

  const errorCount = response.errors?.length ?? 0;

  return {
    success: response.success,
    synced: response.synced ?? 0,
    created: response.created ?? 0,
    updated: response.updated ?? 0,
    unchanged: response.unchanged ?? 0,
    videosProcessed: response.videosProcessed ?? 0,
    message: `Synced ${response.synced ?? 0} comments across ${response.videosProcessed ?? 0} videos${errorCount ? `; ${errorCount} videos had errors` : ''}`,
  };
}

export async function getBuyerDetectionOverview(): Promise<BuyerDetectionOverviewResponse> {
  const response = await fetchJson<BuyerDetectionOverviewResponse>(
    `/api/workspaces/${currentWorkspace()}/buyer-detection`,
  );

  return response ?? emptyBuyerDetectionOverview();
}

export type CommentPipelineCategory = 'all' | 'buyer_intent' | 'questions' | 'objections' | 'praise' | 'spam';
export type LeadTemperature = 'hot' | 'warm' | 'cold';

export interface CommentPipelineComment extends BuyerDetectionComment {
  categories: CommentPipelineCategory[];
  temperature: LeadTemperature;
  profile: {
    totalComments: number;
    leadScore: number;
    compositeScore: number;
    bestClassification: BuyerDetectionClassification;
    bestIntent: string;
    outreachStatus: string;
  } | null;
}

export interface CommentPipelineResponse {
  workspaceId: string;
  filters: {
    category: CommentPipelineCategory;
    videoId: string;
    days: number | null;
    search: string;
    limit: number;
  };
  stats: {
    totalComments: number;
    buyerIntent: number;
    questions: number;
    objections: number;
    praise: number;
    spam: number;
    replied: number;
    estimatedPipeline: number;
  };
  counts: Record<CommentPipelineCategory, number>;
  temperatures: Record<LeadTemperature, number>;
  videos: Array<{
    videoId: string;
    title: string;
    totalComments: number;
    buyerIntent: number;
    averageLeadScore: number;
  }>;
  comments: CommentPipelineComment[];
  timestamp: string;
}

export interface CommentPipelineFilter {
  category?: CommentPipelineCategory;
  videoId?: string;
  days?: number;
  search?: string;
  limit?: number;
}

function commentPipelineQuery(filter: CommentPipelineFilter = {}) {
  const params = new URLSearchParams();
  if (filter.category) params.set('category', filter.category);
  if (filter.videoId) params.set('videoId', filter.videoId);
  if (filter.days !== undefined) params.set('days', String(filter.days));
  if (filter.search) params.set('search', filter.search);
  if (filter.limit) params.set('limit', String(filter.limit));
  const query = params.toString();
  return query ? `?${query}` : '';
}

export async function getCommentPipeline(filter: CommentPipelineFilter = {}): Promise<CommentPipelineResponse | null> {
  return fetchJson<CommentPipelineResponse>(
    `/api/workspaces/${currentWorkspace()}/comments/pipeline${commentPipelineQuery(filter)}`,
  );
}

export async function generateCommentReply(commentId: string, input: { tone?: string } = {}): Promise<{
  reply: string;
  modelName: string;
}> {
  const response = await fetchJson<{ reply: string; modelName: string }>(
    `/api/workspaces/${currentWorkspace()}/comments/${encodeURIComponent(commentId)}/reply-draft`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  return response ?? { reply: '', modelName: 'unavailable' };
}

export async function postCommentReply(commentId: string, text: string): Promise<{ success: boolean; error?: string }> {
  const res = await authedFetch(
    `${API_BASE_URL}/api/workspaces/${currentWorkspace()}/comments/${encodeURIComponent(commentId)}/reply`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    },
  );
  const body = await res.json().catch(() => ({})) as { success?: boolean; error?: string };
  if (!res.ok) return { success: false, error: body.error ?? `Reply failed (${res.status})` };
  return { success: body.success !== false };
}

export async function getBuyerDetectionOpportunities(): Promise<BuyerDetectionOpportunity[]> {
  const response = await fetchJson<{ opportunities: BuyerDetectionOpportunity[] }>(
    `/api/workspaces/${currentWorkspace()}/buyer-detection/opportunities`,
  );

  return response?.opportunities ?? [];
}

export async function getBuyerDetectionTrends(): Promise<BuyerDetectionTrendPoint[]> {
  const response = await fetchJson<{ trends: BuyerDetectionTrendPoint[] }>(
    `/api/workspaces/${currentWorkspace()}/buyer-detection/trends`,
  );

  return response?.trends ?? [];
}

export function getBuyerDetectionExportUrl() {
  return `${API_BASE_URL}/api/workspaces/${currentWorkspace()}/buyer-detection/export.csv`;
}

export async function syncYouTubeCommentsForBuyerDetection(): Promise<{
  success: boolean;
  synced: number;
  queuedForAnalysis: number;
  message: string;
}> {
  const response = await fetchJson<{ success: boolean; synced: number; queuedForAnalysis: number }>(
    `/api/workspaces/${currentWorkspace()}/youtube/comments/sync?analyze=true`,
    { method: 'POST' },
  );

  if (!response) {
    return {
      success: false,
      synced: 0,
      queuedForAnalysis: 0,
      message: 'Backend unavailable or YouTube API key missing',
    };
  }

  return {
    success: response.success,
    synced: response.synced ?? 0,
    queuedForAnalysis: response.queuedForAnalysis ?? 0,
    message: `Synced ${response.synced ?? 0} comments; queued ${response.queuedForAnalysis ?? 0} for analysis`,
  };
}

export async function reanalyzeBuyerDetection(): Promise<{
  success: boolean;
  queuedComments: number;
  jobs: number;
  message: string;
}> {
  const response = await fetchJson<{ queuedComments: number; jobs: number }>(
    `/api/workspaces/${currentWorkspace()}/buyer-detection/reanalyze`,
    {
      method: 'POST',
      body: JSON.stringify({ onlyPending: false }),
    },
  );

  if (!response) {
    return {
      success: false,
      queuedComments: 0,
      jobs: 0,
      message: 'Backend unavailable',
    };
  }

  return {
    success: true,
    queuedComments: response.queuedComments ?? 0,
    jobs: response.jobs ?? 0,
    message: `Queued ${response.queuedComments ?? 0} comments across ${response.jobs ?? 0} jobs`,
  };
}

/* ----------------------------- Lead management ---------------------------- */

export interface LeadFilterParams {
  classification?: string;
  intent?: string;
  status?: string;
  owner?: string;
  minScore?: number;
  verifiedOnly?: boolean;
  listId?: string;
  search?: string;
  limit?: number;
}

export interface UnifiedLeadData {
  visitorId: string;
  email: string | null;
  phone: string | null;
  country: string;
  firstTouchAt: string | null;
  lastTouchAt: string | null;
  firstTouch: { platform: string; label: string };
  lastTouch: { platform: string; label: string };
  clicks: number;
  pageViews: number;
  forms: number;
  bookings: number;
  purchases: number;
  revenue: number;
}

export type LeadListItem = BuyerDetectionLeaderboardItem & {
  unified?: UnifiedLeadData;
};

export interface LeadListSummary {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LeadActivityResponse {
  authorChannelId: string;
  authorDisplayName: string;
  outreachStatus: string;
  ownerName: string | null;
  notes: string | null;
  reviewedAt: string | null;
  contactedAt: string | null;
  isVerifiedCustomer: boolean;
  verificationSource: string | null;
  leadScore: number;
  compositeScore: number;
  topKeywords: string[];
  latestReasoning: string[];
  activities: Array<{ id: string; type: string; detail: string | null; actor: string | null; createdAt: string }>;
  verifications: Array<{
    id: string;
    source: string;
    status: string;
    externalId: string | null;
    email: string | null;
    revenueUsd: number | null;
    verifiedAt: string;
  }>;
}

export type LeadTransactionStatus = 'success' | 'refunded' | 'pending' | 'failed';

export interface LeadTransactionRecord {
  id: string;
  kind: 'conversion' | 'verification';
  provider: string;
  eventType: string;
  status: LeadTransactionStatus;
  amount: number;
  currency: string;
  occurredAt: string;
  email: string | null;
  externalId: string | null;
  content: {
    id: string;
    title: string;
    platform: string;
    externalId: string;
    url: string;
  } | null;
  smartLink: {
    id: string;
    slug: string;
    destination: string;
  } | null;
  matchedBy: string;
  lead?: LeadListItem;
}

export interface LeadTransactionsResponse {
  workspaceId: string;
  authorChannelId?: string;
  lead?: { authorDisplayName: string; authorProfileImageUrl: string | null };
  transactions: LeadTransactionRecord[];
  count: number;
  totalRevenue: number;
  timestamp: string;
}

export interface LeadJourneyResponse {
  workspaceId: string;
  leadId: string;
  lead: {
    id: string;
    displayName: string;
    profileImageUrl: string | null;
    email: string | null;
    phone: string | null;
    country: string;
    visitorIds: string[];
    firstTouch: { at: string; platform: string; label: string; contentId: string | null; smartLinkId: string | null } | null;
    lastTouch: { at: string; platform: string; label: string; contentId: string | null; smartLinkId: string | null } | null;
    score: number | null;
    classification: string | null;
    intent: string | null;
    notes: string | null;
    outreachStatus: string | null;
  };
  identifiers: Array<{ type: string; value: string; visitorId: string; createdAt: string }>;
  transactions: LeadTransactionRecord[];
  comments: LeadCommentDetail[];
  timeline: LeadJourneyEvent[];
  summary: {
    events: number;
    clicks: number;
    pageViews: number;
    forms: number;
    bookings: number;
    purchases: number;
    revenue: number;
  };
  timestamp: string;
}

export interface LeadJourneyEvent {
  id: string;
  source: string;
  kind?: string;
  type: string;
  title?: string;
  sourceLabel?: string;
  sourceTitle?: string;
  from?: string;
  occurredAt: string;
  platform?: string;
  provider?: string;
  visitorId?: string;
  contentId?: string | null;
  smartLinkId?: string | null;
  country?: string;
  device?: string;
  browser?: string;
  os?: string | null;
  url?: string | null;
  referrer?: string | null;
  pageTitle?: string | null;
  elementLabel?: string | null;
  elementHref?: string | null;
  scrollDepth?: number | null;
  watchSeconds?: number | null;
  hoverMs?: number | null;
  providerEventId?: string | null;
  revenueUsd?: number | null;
  body?: string;
  detail?: string | null;
  actor?: string | null;
  contentTitle?: string;
  classification?: string;
  intent?: string;
  amount?: number;
  currency?: string;
  status?: string;
  externalId?: string | null;
  content?: LeadTransactionRecord['content'];
  smartLink?: LeadTransactionRecord['smartLink'];
  metadata?: unknown;
}

function leadQueryString(filter: LeadFilterParams): string {
  const params = new URLSearchParams();
  if (filter.classification) params.set('classification', filter.classification);
  if (filter.intent) params.set('intent', filter.intent);
  if (filter.status) params.set('status', filter.status);
  if (filter.owner) params.set('owner', filter.owner);
  if (filter.minScore != null) params.set('minScore', String(filter.minScore));
  if (filter.verifiedOnly) params.set('verifiedOnly', 'true');
  if (filter.listId) params.set('listId', filter.listId);
  if (filter.search) params.set('search', filter.search);
  if (filter.limit != null) params.set('limit', String(filter.limit));
  const query = params.toString();
  return query ? `?${query}` : '';
}

export async function getLeads(filter: LeadFilterParams = {}): Promise<LeadListItem[]> {
  const response = await fetchJson<{ leads: LeadListItem[] }>(
    `/api/workspaces/${currentWorkspace()}/leads${leadQueryString(filter)}`,
  );
  return response?.leads ?? [];
}

export async function updateLead(
  authorChannelId: string,
  update: { outreachStatus?: string; ownerName?: string | null; notes?: string | null; reviewed?: boolean; actor?: string },
): Promise<boolean> {
  const response = await fetchJson<{ success: boolean }>(
    `/api/workspaces/${currentWorkspace()}/leads/${encodeURIComponent(authorChannelId)}`,
    { method: 'PATCH', body: JSON.stringify(update) },
  );
  return Boolean(response?.success);
}

export async function bulkUpdateLeads(
  authorChannelIds: string[],
  update: { outreachStatus?: string; ownerName?: string | null; notes?: string | null; reviewed?: boolean; actor?: string },
): Promise<{ updated: number }> {
  const response = await fetchJson<{ updated: number }>(
    `/api/workspaces/${currentWorkspace()}/leads/bulk-update`,
    { method: 'POST', body: JSON.stringify({ authorChannelIds, update }) },
  );
  return { updated: response?.updated ?? 0 };
}

export async function verifyLead(
  authorChannelId: string,
  input: { source: string; status?: string; externalId?: string; email?: string; revenueUsd?: number; actor?: string },
): Promise<boolean> {
  const response = await fetchJson<{ success: boolean }>(
    `/api/workspaces/${currentWorkspace()}/leads/${encodeURIComponent(authorChannelId)}/verify`,
    { method: 'POST', body: JSON.stringify(input) },
  );
  return Boolean(response?.success);
}

export async function getLeadActivity(authorChannelId: string): Promise<LeadActivityResponse | null> {
  return fetchJson<LeadActivityResponse>(
    `/api/workspaces/${currentWorkspace()}/leads/${encodeURIComponent(authorChannelId)}/activity`,
  );
}

export async function getLeadLists(): Promise<LeadListSummary[]> {
  const response = await fetchJson<{ lists: LeadListSummary[] }>(
    `/api/workspaces/${currentWorkspace()}/lead-lists`,
  );
  return response?.lists ?? [];
}

export async function createLeadList(name: string, description?: string): Promise<LeadListSummary | null> {
  const response = await fetchJson<{ list: LeadListSummary }>(
    `/api/workspaces/${currentWorkspace()}/lead-lists`,
    { method: 'POST', body: JSON.stringify({ name, description }) },
  );
  return response?.list ?? null;
}

export async function addLeadsToList(listId: string, authorChannelIds: string[]): Promise<{ added: number }> {
  const response = await fetchJson<{ added: number }>(
    `/api/workspaces/${currentWorkspace()}/lead-lists/${encodeURIComponent(listId)}/members`,
    { method: 'POST', body: JSON.stringify({ authorChannelIds }) },
  );
  return { added: response?.added ?? 0 };
}

export function getFilteredLeadsExportUrl(filter: LeadFilterParams = {}): string {
  return `${API_BASE_URL}/api/workspaces/${currentWorkspace()}/leads/export.csv${leadQueryString(filter)}`;
}

export interface LeadCommentDetail {
  id: string;
  youtubeCommentId: string;
  videoTitle: string;
  videoId: string;
  text: string;
  likeCount: number;
  isReply: boolean;
  publishedAt: string;
  classification: string;
  intent: string;
  leadScore: number;
  confidence: number;
  buyerProbability: number;
  reasoning: string[];
  keywords: string[];
}

export async function getLeadComments(authorChannelId: string): Promise<LeadCommentDetail[]> {
  const response = await fetchJson<{ comments: LeadCommentDetail[] }>(
    `/api/workspaces/${currentWorkspace()}/leads/${encodeURIComponent(authorChannelId)}/comments`,
  );
  return response?.comments ?? [];
}

export async function getLeadTransactions(authorChannelId: string, limit = 100): Promise<LeadTransactionsResponse | null> {
  return fetchJson<LeadTransactionsResponse>(
    `/api/workspaces/${currentWorkspace()}/leads/${encodeURIComponent(authorChannelId)}/transactions?limit=${limit}`,
  );
}

export async function getLeadJourney(leadId: string, limit = 200): Promise<LeadJourneyResponse | null> {
  return fetchJson<LeadJourneyResponse>(
    `/api/workspaces/${currentWorkspace()}/leads/${encodeURIComponent(leadId)}/journey?limit=${limit}`,
  );
}

export async function getAllLeadTransactions(limit = 500): Promise<LeadTransactionsResponse | null> {
  return fetchJson<LeadTransactionsResponse>(
    `/api/workspaces/${currentWorkspace()}/leads/transactions?limit=${limit}`,
  );
}

export async function pushLeadsToCrm(
  authorChannelIds: string[],
  webhookUrl?: string,
): Promise<{ pushed: number; failed: number; matched: number } | null> {
  return fetchJson<{ pushed: number; failed: number; matched: number }>(
    `/api/workspaces/${currentWorkspace()}/leads/crm-push`,
    { method: 'POST', body: JSON.stringify({ authorChannelIds, webhookUrl }) },
  );
}


export async function getDMKeywords(): Promise<DMKeywordStats[]> {
  const response = await fetchJson<{ keywords: DMKeywordStats[] }>(
    `/api/workspaces/${currentWorkspace()}/dm-attribution`,
  );
  return response?.keywords ?? [];
}

/* ------------------------------ DM campaigns ------------------------------ */

export interface DMCampaignKeyword {
  id: string;
  keyword: string;
  replyMessage: string;
  linkAttached?: string | null;
}

export interface DMCampaign {
  id: string;
  platform: string; // YOUTUBE | INSTAGRAM | TWITTER | LINKEDIN | REDDIT | TIKTOK | FACEBOOK
  name: string;
  isActive: boolean;
  socialAutomationId?: string | null;
  platformPostId?: string | null;
  createdAt: string;
  updatedAt: string;
  keywords: DMCampaignKeyword[];
}

export interface DmAutomationSyncResult {
  status: 'created' | 'updated' | 'skipped';
  automationId?: string;
  reason?: string;
}

export async function getDMCampaigns(): Promise<DMCampaign[]> {
  const response = await fetchJson<{ campaigns: Array<DMCampaign & Record<string, unknown>> } | Array<DMCampaign & Record<string, unknown>>>(
    `/api/workspaces/${currentWorkspace()}/dm-campaigns`,
  );
  if (!response) return [];
  const campaigns = Array.isArray(response) ? response : response.campaigns ?? [];
  return campaigns.map((campaign) => ({
    ...campaign,
    socialAutomationId: campaign.socialAutomationId ?? null,
  }));
}

export async function createDMCampaign(input: {
  platform: string;
  name: string;
  isActive?: boolean;
  platformPostId?: string | null;
  keywords?: Array<{
    keyword: string;
    replyMessage: string;
    linkAttached?: string | null;
    destinationUrl?: string | null;
    postUrl?: string | null;
    postTitle?: string | null;
  }>;
}): Promise<DMCampaign | null> {
  const response = await fetchJson<{ campaign: DMCampaign & Record<string, unknown> } | (DMCampaign & Record<string, unknown>)>(
    `/api/workspaces/${currentWorkspace()}/dm-campaigns`,
    { method: 'POST', body: JSON.stringify(input) },
  );
  if (!response) return null;
  const campaign = 'campaign' in (response as { campaign?: DMCampaign }) ? (response as { campaign: DMCampaign & Record<string, unknown> }).campaign : (response as DMCampaign & Record<string, unknown>);
  return {
    ...campaign,
    socialAutomationId: campaign.socialAutomationId ?? null,
  };
}

export async function updateDMCampaign(
  campaignId: string,
  patch: {
    name?: string;
    isActive?: boolean;
    platformPostId?: string | null;
    destinationUrl?: string | null;
    postUrl?: string | null;
    postTitle?: string | null;
  },
): Promise<{ ok: boolean; automation?: DmAutomationSyncResult }> {
  const res = await authedFetch(`${API_BASE_URL}/api/workspaces/${currentWorkspace()}/dm-campaigns/${campaignId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, automation: (body as { automation?: DmAutomationSyncResult }).automation };
}

export async function syncDMCampaignAutomation(campaignId: string): Promise<{ automation?: DmAutomationSyncResult; campaign?: DMCampaign | null; error?: string } | null> {
  const response = await fetchJson<{ automation?: DmAutomationSyncResult; campaign?: DMCampaign | null; error?: string }>(
    `/api/workspaces/${currentWorkspace()}/dm-campaigns/${campaignId}/sync`,
    { method: 'POST' },
  );
  return response ?? null;
}

export async function deleteDMCampaign(campaignId: string): Promise<boolean> {
  const res = await authedFetch(`${API_BASE_URL}/api/workspaces/${currentWorkspace()}/dm-campaigns/${campaignId}`, {
    method: 'DELETE',
  });
  return res.ok;
}

export async function addDMKeyword(
  campaignId: string,
  input: {
    keyword: string;
    replyMessage: string;
    linkAttached?: string | null;
    destinationUrl?: string | null;
    postUrl?: string | null;
    postTitle?: string | null;
  },
): Promise<boolean> {
  const res = await authedFetch(
    `${API_BASE_URL}/api/workspaces/${currentWorkspace()}/dm-campaigns/${campaignId}/keywords`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) },
  );
  return res.ok;
}

export async function deleteDMKeyword(campaignId: string, keywordId: string): Promise<boolean> {
  const res = await authedFetch(
    `${API_BASE_URL}/api/workspaces/${currentWorkspace()}/dm-campaigns/${campaignId}/keywords/${keywordId}`,
    { method: 'DELETE' },
  );
  return res.ok;
}

/* ----------------------- DM Closer: send via social inbox ----------------------- */

/** Send a DM reply in a connected social inbox conversation. */
export async function sendDmReply(input: { accountId: string; conversationId: string; text: string }): Promise<{ ok: boolean; error?: string }> {
  const res = await authedFetch(`${API_BASE_URL}/api/workspaces/${currentWorkspace()}/dm/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (res.ok) return { ok: true };
  const body = await res.json().catch(() => ({}));
  return { ok: false, error: (body as { error?: string }).error ?? `HTTP ${res.status}` };
}

/** Send a private DM reply to a commenter (Instagram/Facebook). */
export async function sendCommentDm(input: { accountId: string; postId: string; commentId: string; text: string }): Promise<{ ok: boolean; error?: string }> {
  const res = await authedFetch(`${API_BASE_URL}/api/workspaces/${currentWorkspace()}/dm/comment-reply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (res.ok) return { ok: true };
  const body = await res.json().catch(() => ({}));
  return { ok: false, error: (body as { error?: string }).error ?? `HTTP ${res.status}` };
}

export async function getRedditStats(): Promise<RedditCommunityStats[]> {
  const response = await fetchJson<{ communities: RedditCommunityStats[] }>(
    `/api/workspaces/${currentWorkspace()}/reddit/stats`,
  );
  return response?.communities ?? [];
}

export async function getContentCRMItems(): Promise<CRMItem[]> {
  const response = await fetchJson<{ items: CRMItem[] }>(
    `/api/workspaces/${currentWorkspace()}/crm/items`,
  );
  return response?.items ?? [];
}

export interface ExitPopup {
  id: string;
  name: string;
  isActive: boolean;
  minWatchPct: number;
  maxWatchPct: number;
  headline: string;
  body: string;
  ctaText: string;
  ctaUrl: string;
  priority: number;
}

export type ExitPopupInput = Omit<ExitPopup, 'id'>;

export async function getExitPopups(): Promise<ExitPopup[]> {
  const response = await fetchJson<{ popups: ExitPopup[] }>(
    `/api/workspaces/${currentWorkspace()}/exit-popups`,
  );
  return response?.popups ?? [];
}

export async function createExitPopup(input: ExitPopupInput) {
  return fetchJson<{ popup: ExitPopup }>(`/api/workspaces/${currentWorkspace()}/exit-popups`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateExitPopup(id: string, input: Partial<ExitPopupInput>) {
  return fetchJson<{ popup: ExitPopup }>(`/api/workspaces/${currentWorkspace()}/exit-popups/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteExitPopup(id: string) {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/exit-popups/${id}`, { method: 'DELETE' });
}

export async function getAttributionData(): Promise<ContentAttributionData> {
  const response = await fetchJson<ContentAttributionData>(
    `/api/workspaces/${currentWorkspace()}/attribution`,
  );

  return response ?? { attributions: [], timestamp: new Date().toISOString() };
}

export async function getContentScores(): Promise<ContentScore[]> {
  const response = await fetchJson<{ scores: ContentScore[] }>(
    `/api/workspaces/${currentWorkspace()}/content-scores`,
  );

  return response?.scores ?? [];
}


/* -------------------- Video performance (Trakio parity) ------------------- */

export interface VideoPerformanceMetric {
  contentId: string;
  videoId: string;
  title: string;
  channelTitle: string | null;
  thumbnailUrl: string | null;
  publishedAt: string | null;
  durationSec: number;
  views: number;
  clicks: number;
  totalRevenue: number;
  totalBookings: number;
  totalPurchases: number;
  totalFormSubmits: number;
  totalConversions: number;
  ctr: number;
  bookingRate: number;
  revenuePerView: number;
  revenuePerClick: number;
  clickToBookingRate: number;
  ageDays: number | null;
  recentConversions: number;
  recentRevenue: number;
  isLongTailActive: boolean;
}

export interface WorkspaceFunnelSummary {
  totalViews: number;
  totalClicks: number;
  totalFormSubmits: number;
  totalBookings: number;
  totalPurchases: number;
  totalRevenue: number;
  viewToClickRate: number;
  clickToBookingRate: number;
  clickToRevenueRate: number;
  revenuePerView: number;
  revenuePerClick: number;
  recentRevenue: number;
  recentBookings: number;
  recentConversions: number;
}

export interface VideoPerformanceResponse {
  workspaceId: string;
  funnel: WorkspaceFunnelSummary;
  videos: VideoPerformanceMetric[];
  total: number;
  timestamp: string;
}

export async function getVideoPerformance(): Promise<VideoPerformanceResponse | null> {
  return fetchJson<VideoPerformanceResponse>(
    `/api/workspaces/${currentWorkspace()}/youtube/video-performance`,
  );
}

/* ------------- Cross-platform content performance (Funnel page) ----------- */

export interface ContentDmFunnel {
  sent: number;
  responded: number; // dm_opened
  engaged: number;   // dm_clicked
  closed: number;    // purchases
  responseRate: number; // responded / sent
  closeRate: number;    // closed / sent
}

export type DataStatus = 'real' | 'estimated' | 'unavailable';

export interface ContentMetricDataStatus {
  views: DataStatus;
  clicks: DataStatus;
  conversions: DataStatus;
  revenue: DataStatus;
  ctr: DataStatus;
}

export interface ContentPerformanceItem {
  contentId: string;
  externalId: string;
  platform: string;
  title: string;
  url: string;
  thumbnailUrl: string | null;
  channelTitle: string | null;
  publishedAt: string | null;
  durationSec: number;
  views: number;
  clicks: number;
  forms: number;
  calls: number;
  purchases: number;
  cash: number;
  ctr: number;       // clicks / views
  formRate: number;  // forms / clicks
  closeRate: number; // purchases / calls
  convRate: number;  // purchases / clicks
  dataStatus?: ContentMetricDataStatus;
  dm: ContentDmFunnel | null;
}

export interface ContentFunnelGroup {
  platform: string;
  label: string;
  items: ContentPerformanceItem[];
  clicks: number;
  cash: number;
}

export interface FunnelContentTotals {
  clicks: number;
  forms: number;
  calls: number;
  purchases: number;
  cash: number;
  ctrAvg: number;
  convRate: number;
  formRate: number;
  callRate: number;
  priorClicks: number;
  clicksDelta: number | null;
}

export interface FunnelContentResult {
  workspaceId: string;
  rangeDays: number | null;
  totals: FunnelContentTotals;
  groups: ContentFunnelGroup[];
  dataStatus?: ContentMetricDataStatus;
  timestamp: string;
}

export async function getFunnelContentPerformance(days?: number): Promise<FunnelContentResult | null> {
  const qs = days ? `?days=${days}` : '';
  return fetchJson<FunnelContentResult>(
    `/api/workspaces/${currentWorkspace()}/funnel/content${qs}`,
  );
}

export function getContentPerformanceExportUrl(format: 'csv' | 'pdf', days?: number): string {
  const qs = days ? `?days=${days}` : '';
  return `${API_BASE_URL}/api/workspaces/${currentWorkspace()}/reports/content-performance.${format}${qs}`;
}

export type FunnelContentMetric = 'cash' | 'bookings' | 'forms' | 'deeplinkClicks' | 'nonDeeplinkVisits';

export interface FunnelContentSource {
  id: string;
  label: string;
  platform: string;
  color: string;
}

export interface FunnelContentDailyPoint {
  date: string;
  total: number;
  segments: Array<{
    sourceId: string;
    label: string;
    value: number;
    color: string;
    platform: string;
  }>;
}

export interface FunnelContentDailyResult {
  workspaceId: string;
  rangeDays: number;
  metric: FunnelContentMetric;
  sources: FunnelContentSource[];
  series: FunnelContentDailyPoint[];
  totals: Record<FunnelContentMetric, number>;
  dataStatus?: Record<FunnelContentMetric, DataStatus>;
  timestamp: string;
}

export async function getFunnelContentDailyPerformance(
  options: { days?: number; metric?: FunnelContentMetric; mode?: 'firstTouch' | 'lastTouch' } = {},
): Promise<FunnelContentDailyResult | null> {
  const params = new URLSearchParams();
  if (options.days) params.set('days', String(options.days));
  if (options.metric) params.set('metric', options.metric);
  if (options.mode) params.set('mode', options.mode);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return fetchJson<FunnelContentDailyResult>(
    `/api/workspaces/${currentWorkspace()}/funnel/content-daily${qs}`,
  );
}

export interface ContentLeadItem {
  authorChannelId: string;
  authorDisplayName: string;
  authorProfileImageUrl: string | null;
  bestClassification: string;
  bestIntent: string;
  leadScore: number;
  compositeScore: number;
  latestCommentAt: string | null;
  latestComment: string | null;
  isVerifiedCustomer: boolean;
  outreachStatus: string;
}

export async function getContentLeads(contentId: string, limit = 10): Promise<ContentLeadItem[]> {
  const response = await fetchJson<{ leads: ContentLeadItem[] }>(
    `/api/workspaces/${currentWorkspace()}/content/${encodeURIComponent(contentId)}/leads?limit=${limit}`,
  );
  return response?.leads ?? [];
}

/* --------------------- Single video analytics detail ---------------------- */

export interface VideoDetailMeta {
  contentId: string;
  externalId: string;
  platform: string;
  title: string;
  url: string;
  thumbnailUrl: string | null;
  channelTitle: string | null;
  publishedAt: string | null;
  durationSec: number;
  views: number;
  isTopPerformer: boolean;
}

export interface VideoFunnelStage {
  key: string;
  label: string;
  value: number;
  pct: number;
}

export interface TimelineBar {
  t: number;          // seconds into the video
  clicks: number;
  estimatedClicks?: number;
  sales: number;      // revenue in this bucket
  conversions: number;
  spike: boolean;     // key-moment spike
  confidence?: number;
  retention?: number | null;
  dropOff?: number;
  reason?: string;
}

export interface VideoTimeline {
  durationSec: number;
  bucketSec: number;
  bars: TimelineBar[];
  spike: { t: number; clicks: number; estimatedClicks?: number; confidence?: number } | null;
  totalClicks: number;
  totalEstimatedClicks?: number;
  totalIntentClicks?: number;
  observedTimestampClicks?: number;
  unestimatedContentClicks?: number;
  estimateStatus?: 'exact' | 'estimated' | 'mixed' | 'retention_unavailable' | 'no_clicks';
  estimateSource?: string;
  estimateConfidence?: number;
  retentionPoints?: number;
  retentionError?: string | null;
  biggestEstimatedMoment?: { t: number; estimatedClicks: number; confidence: number; reason: string } | null;
  hasExactTimestamps?: boolean;
}

export interface RecentBuyer {
  name: string;
  revenue: number;
  occurredAt: string;
  clickedAtSec: number | null;
  delaySec: number | null;
}

export interface VideoDetailResult {
  workspaceId: string;
  video: VideoDetailMeta;
  metrics: {
    clicks: number;
    forms: number;
    calls: number;
    purchases: number;
    cash: number;
    ctr: number;
    formRate: number;
    callRate: number;
    closeRate: number;
    convRate: number;
  };
  funnelStages: VideoFunnelStage[];
  timeline: VideoTimeline;
  buyers: RecentBuyer[];
  rangeDays: number | null;
  timestamp: string;
}

export async function getVideoDetail(contentId: string, days?: number): Promise<VideoDetailResult | null> {
  const qs = days ? `?days=${days}` : '';
  return fetchJson<VideoDetailResult>(
    `/api/workspaces/${currentWorkspace()}/funnel/content/${encodeURIComponent(contentId)}${qs}`,
  );
}

export interface ActivityTimelineItem {
  occurredAt: string;
  visitorId: string;
  eventType: string;
  platform: string;
  contentId: string | null;
  smartLinkId: string | null;
  linkId: string | null;
  campaign: string | null;
  source: string | null;
  medium: string | null;
  keyword: string | null;
  country: string;
  browser: string;
  device: string;
  userAgent: string | null;
  revenueUsd: number | null;
}

export interface ActivityTimelineResult {
  workspaceId: string;
  total: number;
  interactions: ActivityTimelineItem[];
  timestamp: string;
}

export interface LinkPerformanceItem {
  linkId: string;
  linkText: string;
  destinationUrl: string | null;
  smartLinkId: string | null;
  totalClicks: number;
  uniqueClicks: number;
  clickShare: number;
}

export async function getActivityTimeline(filter: { contentId?: string; smartLinkId?: string; visitorId?: string; platform?: string; limit?: number }): Promise<ActivityTimelineResult | null> {
  const params = new URLSearchParams();
  if (filter.contentId) params.set('contentId', filter.contentId);
  if (filter.smartLinkId) params.set('smartLinkId', filter.smartLinkId);
  if (filter.visitorId) params.set('visitorId', filter.visitorId);
  if (filter.platform) params.set('platform', filter.platform);
  if (filter.limit) params.set('limit', String(filter.limit));
  return fetchJson<ActivityTimelineResult>(`/api/workspaces/${currentWorkspace()}/activity-timeline?${params.toString()}`);
}

export async function getLinkPerformance(filter: { contentId?: string; smartLinkId?: string; platform?: string; limit?: number }): Promise<{ links: LinkPerformanceItem[] } | null> {
  const params = new URLSearchParams();
  if (filter.contentId) params.set('contentId', filter.contentId);
  if (filter.smartLinkId) params.set('smartLinkId', filter.smartLinkId);
  if (filter.platform) params.set('platform', filter.platform);
  if (filter.limit) params.set('limit', String(filter.limit));
  return fetchJson<{ links: LinkPerformanceItem[] }>(`/api/workspaces/${currentWorkspace()}/link-performance?${params.toString()}`);
}

/* ------------------ Attribution timeseries (Trakio chart + donut) --------- */

export interface AttributionDayBucket {
  date: string;
  cash: number;
  bookings: number;
  forms: number;
  deeplinkClicks: number;
  nonDeeplinkVisits: number;
}

export interface TrafficSourceSlice {
  label: string;
  value: number;
  percent: number;
}

export interface CountryDatum {
  /** ISO 3166-1 alpha-2 country code (e.g. "US"), or "Unknown". */
  country: string;
  clicks: number;
  uniqueVisitors: number;
  conversions: number;
  revenue: number;
}

export interface AttributionTimeseriesResult {
  attributionMode: 'firstTouch' | 'lastTouch';
  rangeDays: number;
  totals: {
    cashCollected: number;
    purchases: number;
    bookings: number;
    forms: number;
    deeplinkClicks: number;
    nonDeeplinkVisits: number;
    conversionRate: number;
  };
  series: AttributionDayBucket[];
  trafficSources: TrafficSourceSlice[];
  countries: CountryDatum[];
}

export async function getAttributionTimeseries(
  options: { days?: number; mode?: 'firstTouch' | 'lastTouch' } = {},
): Promise<AttributionTimeseriesResult | null> {
  const params = new URLSearchParams();
  if (options.days) params.set('days', String(options.days));
  if (options.mode) params.set('mode', options.mode);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return fetchJson<AttributionTimeseriesResult>(
    `/api/workspaces/${currentWorkspace()}/attribution/timeseries${qs}`,
  );
}

/* ------------------------------ Privacy & compliance ---------------------- */

export interface PrivacyStatus {
  workspaceId: string;
  optedOut: boolean;
  tracked: boolean;
  knownVisitorProfiles: number;
}

export interface PrivacyExport {
  workspaceId: string;
  subject: { visitorId: string | null; email: string | null };
  exportedAt: string;
  data: {
    found: boolean;
    visitorIds: string[];
    identities: Array<{ type: string; value: string; createdAt: string }>;
    customers: Array<Record<string, unknown>>;
    conversions: Array<Record<string, unknown>>;
    events: Array<Record<string, unknown>>;
  };
}

// The dashboard is the data-controller's tool, so it uses the authenticated,
// workspace-scoped operator endpoints (behind the API-key guard), not the
// public self-service ones.
function privacyQuery(subject: { visitorId?: string; email?: string }) {
  const params = new URLSearchParams();
  if (subject.visitorId) params.set('visitorId', subject.visitorId);
  if (subject.email) params.set('email', subject.email);
  return params.toString();
}

export async function getPrivacyStatus(subject: { visitorId?: string; email?: string }): Promise<PrivacyStatus | null> {
  return fetchJson<PrivacyStatus>(`/api/workspaces/${currentWorkspace()}/privacy/status?${privacyQuery(subject)}`);
}

export async function exportPrivacyData(subject: { visitorId?: string; email?: string }): Promise<PrivacyExport | null> {
  return fetchJson<PrivacyExport>(`/api/workspaces/${currentWorkspace()}/privacy/export?${privacyQuery(subject)}`);
}

export async function optOutSubject(subject: { visitorId?: string; email?: string }) {
  return fetchJson<{ success: boolean; optedOut: boolean }>(`/api/workspaces/${currentWorkspace()}/privacy/optout`, {
    method: 'POST',
    body: JSON.stringify(subject),
  });
}

export async function deletePrivacyData(subject: { visitorId?: string; email?: string }) {
  return fetchJson<{ success: boolean; deleted: boolean; deletedVisitors: number }>(`/api/workspaces/${currentWorkspace()}/privacy/delete`, {
    method: 'POST',
    body: JSON.stringify(subject),
  });
}

export async function disconnectYouTube(deleteNow = false) {
  return fetchJson<{
    success: boolean;
    tokenRevoked: boolean;
    sourcesMarked: number;
    socialAccountsRemoved?: number;
    socialDisconnectErrors?: Array<{ accountId: string; message: string }>;
  }>(
    `/api/workspaces/${currentWorkspace()}/youtube/disconnect`,
    { method: 'POST', body: JSON.stringify({ deleteNow }) },
  );
}

export function adAudienceCsvUrl() {
  return `${API_BASE_URL}/api/workspaces/${currentWorkspace()}/privacy/ad-audience.csv`;
}

/* --------------------------- Visitor behavior ----------------------------- */

export interface BehaviorSummary {
  sessions: number;
  pageViews: number;
  scrolls: number;
  hovers: number;
  watchEvents: number;
  exitIntents: number;
  exitIntentRate: number;
}

export interface ExitIntentByContent {
  contentId: string | null;
  smartLinkId: string | null;
  exitIntents: number;
}

export async function getBehaviorSummary(): Promise<BehaviorSummary | null> {
  const res = await fetchJson<{ summary: BehaviorSummary }>(
    `/api/workspaces/${currentWorkspace()}/behavior/summary`,
  );
  return res?.summary ?? null;
}

export async function getExitIntent(): Promise<{
  exitIntents: number;
  exitIntentRate: number;
  byContent: ExitIntentByContent[];
} | null> {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/intelligence/exit-intent`);
}

/* ----------------------------- Plan & usage ------------------------------- */

export interface PlanInfo {
  key: string;
  name: string;
  priceUsd: number;
  maxYoutube: number;
  maxInstagram: number;
  maxTwitter: number;
  maxClicksPerMonth: number;
  maxSmartLinks: number;
  maxTeamMembers: number;
  dmMonthlyLimit: number;
  whiteLabel: boolean;
  customDomains: boolean;
  multiClient: boolean;
}

export interface PlanUsage {
  plan: PlanInfo;
  period: string;
  usage: {
    clicks: number;
    dms: { instagram: number; twitter: number; reddit: number; linkedin: number };
    smartLinks: number;
    teamMembers: number;
    accountsByPlatform: Record<string, number>;
  };
}

export async function getPlanUsage(): Promise<PlanUsage | null> {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/plan`);
}

export async function setPlan(planKey: 'starter' | 'pro' | 'agency') {
  return fetchJson<{ success: boolean; planKey: string }>(
    `/api/workspaces/${currentWorkspace()}/plan`,
    { method: 'POST', body: JSON.stringify({ planKey }) },
  );
}

/* ------------------------------- Billing ---------------------------------- */

export interface BillingStatus {
  billingConfigured: boolean;
  planKey: string;
  planStatus: string;
  hasSubscription: boolean;
  hasCustomer: boolean;
}

export async function getBillingStatus(): Promise<BillingStatus | null> {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/billing`);
}

export async function startCheckout(
  planKey: 'starter' | 'pro' | 'agency',
  interval: 'monthly' | 'yearly' = 'monthly',
): Promise<{ url: string } | null> {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/billing/checkout`, {
    method: 'POST',
    body: JSON.stringify({ planKey, interval }),
  });
}

export async function openBillingPortal(): Promise<{ url: string } | null> {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/billing/portal`, { method: 'POST' });
}

export async function getAllPlans(): Promise<{ plans: PlanInfo[] } | null> {
  return fetchJson(`/api/plans`);
}

/* ------------------------------- Team ------------------------------------- */

export interface TeamMember {
  id: string;
  role: 'OWNER' | 'ADMIN' | 'MEMBER';
  email: string;
  name: string | null;
}
export interface PendingInvite {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
}

export async function getTeam(): Promise<{ members: TeamMember[]; pendingInvites: PendingInvite[] } | null> {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/members`);
}

export async function inviteMember(email: string, role: 'ADMIN' | 'MEMBER' = 'MEMBER') {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/invites`, {
    method: 'POST',
    body: JSON.stringify({ email, role }),
  });
}

export async function updateMemberRole(memberId: string, role: 'OWNER' | 'ADMIN' | 'MEMBER') {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/members/${memberId}`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export async function removeMember(memberId: string) {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/members/${memberId}`, { method: 'DELETE' });
}

/* ------------------------ Audience segmentation --------------------------- */

export interface AudienceSegments {
  segments: { buyers: number; hesitant: number; wrongFit: number; unknown: number };
  breakdown: Array<{ classification: string; count: number }>;
}

export async function getAudienceSegments(): Promise<AudienceSegments | null> {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/audience/segments`);
}

/* ----------------------------- VSL drop-off ------------------------------- */

export interface VslBucket {
  minuteBucket: number;
  viewers: number;
  conversions: number;
  revenue: number;
}

export async function getVslDropoff(videoId?: string): Promise<{ videoId: string | null; buckets: VslBucket[] } | null> {
  const q = videoId ? `?videoId=${encodeURIComponent(videoId)}` : '';
  return fetchJson(`/api/workspaces/${currentWorkspace()}/vsl/dropoff${q}`);
}

/* --------------------------- Competitors ---------------------------------- */

export interface Competitor {
  id: string;
  platform: string;
  handle: string;
  displayName: string | null;
  lastSnapshot: unknown;
  lastFetchedAt: string | null;
  createdAt: string;
}

export async function getCompetitors(): Promise<Competitor[]> {
  const res = await fetchJson<{ competitors: Competitor[] }>(`/api/workspaces/${currentWorkspace()}/competitors`);
  return res?.competitors ?? [];
}

export async function addCompetitor(input: { platform: string; handle: string; displayName?: string }) {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/competitors`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function refreshCompetitor(id: string) {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/competitors/${id}/refresh`, { method: 'POST' });
}

export async function deleteCompetitor(id: string) {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/competitors/${id}`, { method: 'DELETE' });
}

/* --------------------------- Content Outliner ----------------------------- */

export interface ContentOutline {
  id: string;
  topic: string;
  platform: string | null;
  outline: { hook?: string; sections?: string[]; cta?: string };
  model: string;
  createdAt: string;
}

export async function getOutlines(): Promise<ContentOutline[]> {
  const res = await fetchJson<{ outlines: ContentOutline[] }>(`/api/workspaces/${currentWorkspace()}/content-outlines`);
  return res?.outlines ?? [];
}

export async function generateOutline(topic: string, platform?: string) {
  return fetchJson<{ outline: ContentOutline }>(`/api/workspaces/${currentWorkspace()}/content-outlines`, {
    method: 'POST',
    body: JSON.stringify({ topic, ...(platform ? { platform } : {}) }),
  });
}

export async function deleteOutline(id: string) {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/content-outlines/${id}`, { method: 'DELETE' });
}

/* ------------------------------ Branding ---------------------------------- */

export interface Branding {
  brandName: string | null;
  brandLogoUrl: string | null;
  brandColor: string | null;
}

export async function getBranding(): Promise<{ whiteLabelEnabled: boolean; branding: Branding | null } | null> {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/branding`);
}

export async function updateBranding(branding: Partial<Branding>) {
  return fetchJson<{ branding: Branding }>(`/api/workspaces/${currentWorkspace()}/branding`, {
    method: 'PUT',
    body: JSON.stringify(branding),
  });
}

/* --------------------------- Custom domains ------------------------------- */

export interface CustomDomain {
  id: string;
  domain: string;
  verified: boolean;
  verificationToken: string;
  verifiedAt: string | null;
  createdAt: string;
}

export async function getDomains(): Promise<CustomDomain[]> {
  const res = await fetchJson<{ domains: CustomDomain[] }>(`/api/workspaces/${currentWorkspace()}/domains`);
  return res?.domains ?? [];
}

export async function addDomain(domain: string) {
  return fetchJson<{ domain: CustomDomain; dns: { type: string; host: string; value: string } }>(
    `/api/workspaces/${currentWorkspace()}/domains`,
    { method: 'POST', body: JSON.stringify({ domain }) },
  );
}

export async function verifyDomain(id: string) {
  return fetchJson<{ verified: boolean; error?: string }>(
    `/api/workspaces/${currentWorkspace()}/domains/${id}/verify`,
    { method: 'POST' },
  );
}

export async function deleteDomain(id: string) {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/domains/${id}`, { method: 'DELETE' });
}

/* ------------------------- Agency dashboard ------------------------------- */

export interface AgencyWorkspace {
  id: string;
  slug: string;
  name: string;
  plan: string;
  role: string;
  smartLinks: number;
  members: number;
  conversions: number;
  revenueUsd: number;
}

export async function getAgencyDashboard(): Promise<{
  workspaces: AgencyWorkspace[];
  totals: { workspaces: number; conversions?: number; revenueUsd?: number };
  error?: string;
} | null> {
  return fetchJson(`/api/me/agency`);
}

/* ---------------------------- Lead sources -------------------------------- */

export async function getLeadSources(): Promise<Array<{ source: string; conversions: number }>> {
  const res = await fetchJson<{ sources: Array<{ source: string; conversions: number }> }>(
    `/api/workspaces/${currentWorkspace()}/leads/sources`,
  );
  return res?.sources ?? [];
}

/* --------------------------- Social publishing ---------------------------- */

export interface SocialAccount {
  platform: string;
  accountId: string;
  username?: string | null;
  displayName?: string | null;
  handle?: string | null;
  channelId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface SocialPost {
  _id: string;
  content?: string;
  status?: string;
  scheduledFor?: string;
  platforms?: Array<{ platform: string; accountId: string; status?: string }>;
  createdAt?: string;
}

export async function getSocialAccounts(): Promise<{ socialConfigured: boolean; accounts: SocialAccount[] } | null> {
  const response = await fetchJson<{ socialConfigured?: boolean; accounts: SocialAccount[] } & Record<string, unknown>>(`/api/workspaces/${currentWorkspace()}/social/accounts`);
  if (!response) return null;
  return { socialConfigured: response.socialConfigured ?? false, accounts: response.accounts ?? [] };
}

/** One-click connect: returns the social authorization URL to open for a platform. */
export async function getSocialConnectUrl(
  platform: 'instagram' | 'twitter' | 'reddit' | 'linkedin' | 'facebook' | 'tiktok' | 'youtube',
  returnTo?: string,
): Promise<{ url?: string; platform?: string; error?: string; code?: string; reason?: string } | null> {
  const q = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : '';
  const authHeaders = await clerkAuthHeader();
  try {
    const response = await fetch(`${API_BASE_URL}/api/workspaces/${currentWorkspace()}/social/${platform}/connect${q}`, {
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
    });
    const body = await response.json().catch(() => ({}));
    return body as { url?: string; platform?: string; error?: string; code?: string; reason?: string };
  } catch {
    return null;
  }
}

/** Pull newly-authorized social accounts into the workspace. */
export async function syncSocialAccounts(): Promise<{ accounts: SocialAccount[]; count: number } | null> {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/social/accounts/sync`, { method: 'POST' });
}

export async function getPosts(): Promise<{ posts: SocialPost[]; socialConfigured: boolean } | null> {
  const response = await fetchJson<{ posts: SocialPost[]; socialConfigured?: boolean } & Record<string, unknown>>(`/api/workspaces/${currentWorkspace()}/posts`);
  if (!response) return null;
  return { posts: response.posts ?? [], socialConfigured: response.socialConfigured ?? false };
}

export async function createPost(input: {
  content: string;
  accountIds: string[];
  publishNow?: boolean;
  scheduledFor?: string;
  timezone?: string;
  mediaUrls?: string[];
  title?: string;
  subreddit?: string;
}): Promise<{ post?: SocialPost; error?: string } | null> {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/posts`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deletePost(postId: string) {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/posts/${postId}`, { method: 'DELETE' });
}

export async function getSubreddits(accountId: string): Promise<Array<{ name: string; title?: string }>> {
  const res = await fetchJson<{ subreddits: Array<{ name: string; title?: string }> }>(
    `/api/workspaces/${currentWorkspace()}/social/reddit-subreddits?accountId=${encodeURIComponent(accountId)}`,
  );
  return res?.subreddits ?? [];
}

/* --------------------------- Social analytics ----------------------------- */

export interface SocialAnalytics {
  socialConfigured: boolean;
  platformBreakdown: Array<{ platform?: string; followers?: number; reach?: number; engagement?: number; posts?: number }>;
  dailyData: Array<Record<string, unknown>>;
}

export async function getSocialAnalytics(days = 30): Promise<SocialAnalytics | null> {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/social-analytics?days=${days}`);
}

/* --------------------- Attribution by source (providers) ------------------ */

export interface AttributionSource {
  provider: string;
  conversions: number;
  revenueUsd: number;
  lastEventAt: string | null;
  byEventType: Record<string, number>;
  webhookEvents: number;
}

export async function getAttributionBySource(): Promise<{
  sources: AttributionSource[];
  totals: { providers: number; conversions: number; revenueUsd: number };
} | null> {
  return fetchJson(`/api/workspaces/${currentWorkspace()}/attribution/by-source`);
}
