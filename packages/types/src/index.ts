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
  | 'scroll'
  | 'video_play'
  | 'video_pause'
  | 'video_timestamp_click'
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
