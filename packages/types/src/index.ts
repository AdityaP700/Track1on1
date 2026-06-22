export type Platform =
  | 'youtube'
  | 'instagram'
  | 'twitter'
  | 'linkedin'
  | 'reddit'
  | 'tiktok'
  | 'blog'
  | 'email'
  | 'podcast'
  | 'custom';

export type JourneyEventType =
  | 'page_view'
  | 'click'
  | 'email_open'
  | 'email_click'
  | 'email_bounce'
  | 'scroll'
  | 'video_play'
  | 'video_pause'
  | 'video_timestamp_click'
  | 'watch_time'
  | 'hover'
  | 'exit_intent'
  | 'exit_popup_shown'
  | 'exit_popup_dismissed'
  | 'exit_popup_clicked'
  | 'form_submit'
  | 'dm_sent'
  | 'dm_opened'
  | 'dm_clicked'
  | 'call_booked'
  | 'purchase'
  | 'refund';

export interface ClickHouseAnalyticsEvent {
  event_id: string;
  workspace_id: string;
  visitor_id: string;
  session_id: string;
  journey_id: string;
  content_id?: string;
  smart_link_id?: string;
  event_type: JourneyEventType;
  platform: Platform;
  
  // YouTube timestamp mapping
  video_id?: string;
  timestamp_sec?: number;

  // Revenue attributes
  revenue_usd?: number;
  currency?: string;

  // Traffic source UTMs
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  keyword?: string;
  subreddit?: string;

  // Device & location metadata
  user_agent?: string;
  country?: string;
  url?: string;
  referrer?: string;
  page_title?: string;
  device_type?: string;
  browser?: string;
  os?: string;
  screen?: string;
  element_label?: string;
  element_href?: string;
  scroll_depth?: number;
  watch_seconds?: number;
  hover_ms?: number;
  provider?: string;
  provider_event_id?: string;
  metadata_json?: string;
  occurred_at: string; // ISO 8601 string or Date
}

export interface VisitorJourney {
  journeyId: string;
  visitorId: string;
  createdAt: string;
  events: ClickHouseAnalyticsEvent[];
  conversions: Array<{
    conversionId: string;
    eventType: JourneyEventType;
    revenueUsd?: number;
    occurredAt: string;
  }>;
}

export type AttributionModel =
  | 'first_touch'
  | 'last_touch'
  | 'linear'
  | 'time_decay'
  | 'position_based'
  | 'custom';

export interface AttributionScore {
  contentId: string;
  revenueUsd: number;
  fraction: number;
  touchesCount: number;
}

/**
 * Card-ready YouTube video metadata + engagement metrics.
 * This is the single contract shared between the backend dashboard
 * endpoint and the dashboard UI so both stay in sync.
 */
export interface YouTubeVideoCard {
  videoId: string;
  title: string;
  url: string | null;
  thumbnailUrl: string | null;
  durationSec: number;
  views: number;
  likeCount: number;
  commentCount: number;
  publishedAt: string | null;

  // Engagement + revenue (real where available, otherwise 0)
  clicks: number;
  leads: number;
  revenue: number;
}

export interface YouTubeDashboardResponse {
  workspaceId: string;
  videos: YouTubeVideoCard[];
  total: number;
  synced: boolean;
  timestamp: string;
}

export type BuyerDetectionClassification =
  | 'buyer_intent'
  | 'high_intent'
  | 'warm_lead'
  | 'neutral'
  | 'negative';

export type BuyerDetectionSentiment = 'positive' | 'neutral' | 'negative';

export type BuyerDetectionIntent =
  | 'purchased'
  | 'wants_to_buy'
  | 'asking_price'
  | 'looking_for_alternative'
  | 'complaint'
  | 'general_discussion'
  | 'spam';

export interface BuyerDetectionAnalysisResult {
  classification: BuyerDetectionClassification;
  intent: BuyerDetectionIntent;
  leadScore: number;
  confidence: number;
  buyerProbability: number;
  keywords: string[];
  reasoning: string[];
  sentiment: BuyerDetectionSentiment;
  urgency: number;
  commercialInterest: number;
  likelihood: number;
}

export interface BuyerDetectionComment {
  id: string;
  youtubeCommentId: string;
  videoId: string;
  videoTitle: string;
  authorChannelId: string;
  authorDisplayName: string;
  authorProfileImageUrl: string | null;
  text: string;
  likeCount: number;
  publishedAt: string;
  classification: BuyerDetectionClassification;
  intent: BuyerDetectionIntent;
  leadScore: number;
  confidence: number;
  buyerProbability: number;
  sentiment: BuyerDetectionSentiment;
  keywords: string[];
  reasoning: string[];
  isVerifiedCustomer: boolean;
  verificationSource: string | null;
}

export interface BuyerDetectionLeaderboardItem {
  authorChannelId: string;
  authorDisplayName: string;
  authorProfileImageUrl: string | null;
  bestClassification: BuyerDetectionClassification;
  bestIntent: BuyerDetectionIntent;
  leadScore: number;
  compositeScore?: number;
  confidence: number;
  buyerProbability: number;
  totalComments: number;
  buyerIntentComments: number;
  highIntentComments: number;
  warmLeadComments: number;
  negativeComments: number;
  latestCommentAt: string | null;
  topKeywords: string[];
  latestReasoning: string[];
  isVerifiedCustomer: boolean;
  verificationSource?: string | null;
  outreachStatus?: string;
  ownerName?: string | null;
  notes?: string | null;
  reviewedAt?: string | null;
}

export interface BuyerDetectionOverviewResponse {
  workspaceId: string;
  totalComments: number;
  analyzedComments: number;
  buyerIntent: number;
  highIntent: number;
  warmLeads: number;
  neutral: number;
  negative: number;
  averageLeadScore: number;
  topCommenters: BuyerDetectionLeaderboardItem[];
  videoBreakdown: Array<{
    contentId: string;
    videoId: string;
    title: string;
    totalComments: number;
    buyerIntent: number;
    highIntent: number;
    warmLeads: number;
    negative: number;
    averageLeadScore: number;
    conversionPotential: number;
  }>;
  recentComments: BuyerDetectionComment[];
  timestamp: string;
}

export interface BuyerDetectionOpportunity {
  id: string;
  type: 'purchased' | 'pricing_question' | 'purchase_link_request' | 'booking_request' | 'join_request' | 'course_interest' | 'alternative_request' | 'service_inquiry' | 'negative_save' | 'spam';
  title: string;
  intent: BuyerDetectionIntent;
  authorDisplayName: string;
  authorChannelId: string;
  videoTitle: string;
  commentText: string;
  leadScore: number;
  confidence: number;
  buyerProbability: number;
  publishedAt: string;
  keywords: string[];
  reasoning: string[];
}

export interface BuyerDetectionTrendPoint {
  date: string;
  totalComments: number;
  buyerIntent: number;
  highIntent: number;
  warmLeads: number;
  negative: number;
  averageLeadScore: number;
}
