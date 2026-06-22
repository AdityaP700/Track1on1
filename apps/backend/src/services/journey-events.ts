import crypto from 'crypto';
import type { ClickHouseAnalyticsEvent, JourneyEventType, Platform } from 'track1on1-types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function toUuid(value: string | undefined | null): string {
  if (value && UUID_RE.test(value)) return value;
  if (!value) return crypto.randomUUID();
  const h = crypto.createHash('md5').update(value).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export function toAnalyticsPlatform(value: string | null | undefined): Platform {
  const normalized = (value ?? '').toLowerCase();
  if (
    normalized === 'youtube' ||
    normalized === 'instagram' ||
    normalized === 'twitter' ||
    normalized === 'linkedin' ||
    normalized === 'reddit' ||
    normalized === 'tiktok' ||
    normalized === 'blog' ||
    normalized === 'email' ||
    normalized === 'podcast'
  ) {
    return normalized;
  }
  return 'custom';
}

export function parseUserAgentSummary(userAgent: string | null | undefined) {
  const ua = userAgent ?? '';
  const browser =
    /Edg\/([\d.]+)/.exec(ua) ? `Edge ${/Edg\/([\d.]+)/.exec(ua)?.[1]}` :
    /Chrome\/([\d.]+)/.exec(ua) ? `Chrome ${/Chrome\/([\d.]+)/.exec(ua)?.[1]}` :
    /Version\/([\d.]+).*Safari/.exec(ua) ? `Safari ${/Version\/([\d.]+).*Safari/.exec(ua)?.[1]}` :
    /Firefox\/([\d.]+)/.exec(ua) ? `Firefox ${/Firefox\/([\d.]+)/.exec(ua)?.[1]}` :
    /MSIE\s([\d.]+)/.exec(ua) ? `IE ${/MSIE\s([\d.]+)/.exec(ua)?.[1]}` :
    'Unknown browser';
  const os =
    /Windows NT/i.test(ua) ? 'Windows' :
    /Android/i.test(ua) ? 'Android' :
    /iPhone|iPad|iPod/i.test(ua) ? 'iOS' :
    /Mac OS X/i.test(ua) ? 'macOS' :
    /Linux/i.test(ua) ? 'Linux' :
    'Unknown OS';
  const device =
    /iPad|Tablet/i.test(ua) ? 'Tablet' :
    /Mobile|Android|iPhone|iPod/i.test(ua) ? 'Mobile' :
    'Desktop';
  return { browser, os, device };
}

function firstMetadataString(metadata: Record<string, unknown> | undefined, keys: string[]) {
  if (!metadata) return undefined;
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function firstMetadataNumber(metadata: Record<string, unknown> | undefined, keys: string[]) {
  if (!metadata) return undefined;
  for (const key of keys) {
    const value = metadata[key];
    if (value == null || value === '') continue;
    const number = Number(value);
    if (Number.isFinite(number)) return Math.max(0, Math.round(number));
  }
  return undefined;
}

function safeJson(value: unknown) {
  if (value == null) return undefined;
  try {
    const json = JSON.stringify(value);
    return json.length > 8000 ? json.slice(0, 8000) : json;
  } catch {
    return undefined;
  }
}

export interface CanonicalJourneyEventInput {
  workspaceId: string;
  visitorId: string;
  sessionId?: string | null;
  journeyId?: string | null;
  contentId?: string | null;
  smartLinkId?: string | null;
  eventType: JourneyEventType;
  platform: Platform | string;
  videoId?: string | null;
  timestampSec?: number | null;
  revenueUsd?: number | null;
  currency?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  keyword?: string | null;
  subreddit?: string | null;
  userAgent?: string | null;
  country?: string | null;
  url?: string | null;
  referrer?: string | null;
  pageTitle?: string | null;
  provider?: string | null;
  providerEventId?: string | null;
  metadata?: Record<string, unknown> | null;
  occurredAt?: Date | string | null;
}

export function buildCanonicalJourneyEvent(input: CanonicalJourneyEventInput): ClickHouseAnalyticsEvent {
  const ua = parseUserAgentSummary(input.userAgent);
  const metadata = input.metadata ?? undefined;
  return {
    event_id: crypto.randomUUID(),
    workspace_id: input.workspaceId,
    visitor_id: input.visitorId,
    session_id: toUuid(input.sessionId),
    journey_id: toUuid(input.journeyId),
    content_id: input.contentId ?? undefined,
    smart_link_id: input.smartLinkId ?? undefined,
    event_type: input.eventType,
    platform: toAnalyticsPlatform(input.platform),
    video_id: input.videoId ?? firstMetadataString(metadata, ['videoId', 'video_id']) ?? undefined,
    timestamp_sec: input.timestampSec ?? firstMetadataNumber(metadata, ['timestampSec', 'timestamp_sec']) ?? undefined,
    revenue_usd: input.revenueUsd ?? firstMetadataNumber(metadata, ['value', 'revenueUsd', 'revenue_usd']) ?? undefined,
    currency: input.currency ?? undefined,
    utm_source: input.utmSource ?? undefined,
    utm_medium: input.utmMedium ?? undefined,
    utm_campaign: input.utmCampaign ?? undefined,
    utm_content: input.utmContent ?? firstMetadataString(metadata, ['label', 'text', 'title']) ?? undefined,
    keyword: input.keyword ?? undefined,
    subreddit: input.subreddit ?? undefined,
    user_agent: input.userAgent ?? undefined,
    country: input.country ?? undefined,
    url: input.url ?? undefined,
    referrer: input.referrer ?? undefined,
    page_title: input.pageTitle ?? undefined,
    device_type: firstMetadataString(metadata, ['deviceType', 'device_type']) ?? ua.device,
    browser: ua.browser,
    os: ua.os,
    screen: firstMetadataString(metadata, ['screen', 'screenSize', 'viewport']) ?? undefined,
    element_label: firstMetadataString(metadata, ['label', 'text', 'title']) ?? undefined,
    element_href: firstMetadataString(metadata, ['href', 'url']) ?? undefined,
    scroll_depth: firstMetadataNumber(metadata, ['depth', 'scrollDepth', 'scroll_depth']),
    watch_seconds: firstMetadataNumber(metadata, ['seconds', 'watchSeconds', 'watch_seconds']),
    hover_ms: firstMetadataNumber(metadata, ['hoverMs', 'hover_ms', 'dwellMs']),
    provider: input.provider ?? undefined,
    provider_event_id: input.providerEventId ?? undefined,
    metadata_json: safeJson(metadata),
    occurred_at: (input.occurredAt ? new Date(input.occurredAt) : new Date()).toISOString(),
  };
}
