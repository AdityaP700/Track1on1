import { prisma } from 'track1on1-db';

/**
 * Video-level attribution performance metrics.
 *
 * These are the "Trakio-style" business metrics that answer:
 *   - What is the dollar-per-view on this video?
 *   - What is the dollar-per-click?
 *   - What percentage of viewers click?
 *   - What percentage of click-throughs book a call?
 *   - Is an old video still converting?
 *
 * All metrics are derived from real Conversion records in Prisma
 * (which are populated via the webhook attribution system) combined
 * with the view/click counts already stored on Content.
 */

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
  // Derived rates
  ctr: number;            // clicks / views * 100
  bookingRate: number;    // bookings / views * 100
  revenuePerView: number; // totalRevenue / views
  revenuePerClick: number;// totalRevenue / clicks
  clickToBookingRate: number; // bookings / clicks * 100
  // Ageing: days since published (long-tail indicator)
  ageDays: number | null;
  // Recent activity: conversions in the last 30 days
  recentConversions: number;
  recentRevenue: number;
  isLongTailActive: boolean; // old video still converting
}

export interface WorkspaceFunnelSummary {
  totalViews: number;
  totalClicks: number;
  totalFormSubmits: number;
  totalBookings: number;
  totalPurchases: number;
  totalRevenue: number;
  // Funnel drop-off rates
  viewToClickRate: number;   // clicks / views * 100
  clickToBookingRate: number;// bookings / clicks * 100
  clickToRevenueRate: number;// purchases / clicks * 100
  revenuePerView: number;
  revenuePerClick: number;
  // Recent 30-day window
  recentRevenue: number;
  recentBookings: number;
  recentConversions: number;
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function safeRate(numerator: number, denominator: number, scale = 100) {
  return denominator > 0 ? round2((numerator / denominator) * scale) : 0;
}

function daysSince(date: Date | null): number | null {
  if (!date) return null;
  return Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60 * 24));
}

/**
 * Compute per-video attribution performance metrics for all YouTube content
 * in a workspace. Combines view counts from Content, click counts from
 * ContentAttribution / ClickHouse fallback, and conversion counts from
 * ConversionTouch records.
 */
export async function getVideoPerformanceMetrics(
  workspaceId: string,
  clicksByContentId: Map<string, number>,
  limit = 100,
): Promise<VideoPerformanceMetric[]> {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [youtubeContent, conversionTouches] = await Promise.all([
    prisma.content.findMany({
      where: { workspaceId, platform: 'YOUTUBE' },
      orderBy: { publishedAt: 'desc' },
      take: limit,
    }),
    // Pull all conversion touches for YouTube content in this workspace.
    prisma.conversionTouch.findMany({
      where: {
        content: { workspaceId, platform: 'YOUTUBE' },
        conversion: {
          journey: { visitor: { workspaceId } },
        },
      },
      include: {
        conversion: {
          select: {
            eventType: true,
            revenueUsd: true,
            occurredAt: true,
          },
        },
      },
    }),
  ]);

  // Group touches by contentId.
  const touchesByContentId = new Map<string, typeof conversionTouches>();
  for (const touch of conversionTouches) {
    if (!touch.contentId) continue;
    const list = touchesByContentId.get(touch.contentId) ?? [];
    list.push(touch);
    touchesByContentId.set(touch.contentId, list);
  }

  return youtubeContent.map((content) => {
    const touches = touchesByContentId.get(content.id) ?? [];
    const clicks = clicksByContentId.get(content.id) ?? 0;
    const views = Number(content.viewCount);
    const ageDays = daysSince(content.publishedAt);

    const totalRevenue = touches.reduce(
      (sum, touch) => sum + Number(touch.conversion.revenueUsd ?? 0),
      0,
    );
    const totalBookings = touches.filter((touch) => touch.conversion.eventType === 'call_booked').length;
    const totalPurchases = touches.filter((touch) => touch.conversion.eventType === 'purchase').length;
    const totalFormSubmits = touches.filter((touch) => touch.conversion.eventType === 'form_submit').length;
    const totalConversions = touches.length;

    const recentTouches = touches.filter((touch) => touch.conversion.occurredAt >= thirtyDaysAgo);
    const recentConversions = recentTouches.length;
    const recentRevenue = recentTouches.reduce(
      (sum, touch) => sum + Number(touch.conversion.revenueUsd ?? 0),
      0,
    );

    const isLongTailActive = (ageDays ?? 0) > 30 && recentConversions > 0;

    return {
      contentId: content.id,
      videoId: content.externalId,
      title: content.title,
      channelTitle: content.channelTitle,
      thumbnailUrl: content.thumbnailUrl ?? `https://i.ytimg.com/vi/${content.externalId}/hqdefault.jpg`,
      publishedAt: content.publishedAt?.toISOString() ?? null,
      durationSec: content.durationSec,
      views,
      clicks,
      totalRevenue: round2(totalRevenue),
      totalBookings,
      totalPurchases,
      totalFormSubmits,
      totalConversions,
      ctr: safeRate(clicks, views),
      bookingRate: safeRate(totalBookings, views),
      revenuePerView: views > 0 ? round2(totalRevenue / views) : 0,
      revenuePerClick: clicks > 0 ? round2(totalRevenue / clicks) : 0,
      clickToBookingRate: safeRate(totalBookings, clicks),
      ageDays,
      recentConversions,
      recentRevenue: round2(recentRevenue),
      isLongTailActive,
    };
  });
}

/**
 * Compute workspace-level funnel summary: views → clicks → bookings → revenue.
 * This is the "click-to-cash" top-line view.
 */
export async function getWorkspaceFunnelSummary(
  workspaceId: string,
  clicksByContentId: Map<string, number>,
): Promise<WorkspaceFunnelSummary> {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [contentStats, conversions, recentConversions] = await Promise.all([
    prisma.content.aggregate({
      where: { workspaceId, platform: 'YOUTUBE' },
      _sum: { viewCount: true },
    }),
    prisma.conversion.findMany({
      where: {
        journey: { visitor: { workspaceId } },
        touches: { some: { content: { workspaceId, platform: 'YOUTUBE' } } },
      },
      select: { eventType: true, revenueUsd: true },
    }),
    prisma.conversion.findMany({
      where: {
        journey: { visitor: { workspaceId } },
        touches: { some: { content: { workspaceId, platform: 'YOUTUBE' } } },
        occurredAt: { gte: thirtyDaysAgo },
      },
      select: { eventType: true, revenueUsd: true },
    }),
  ]);

  const totalViews = Number(contentStats._sum.viewCount ?? 0);
  const totalClicks = Array.from(clicksByContentId.values()).reduce((sum, c) => sum + c, 0);
  const totalBookings = conversions.filter((c) => c.eventType === 'call_booked').length;
  const totalPurchases = conversions.filter((c) => c.eventType === 'purchase').length;
  const totalFormSubmits = conversions.filter((c) => c.eventType === 'form_submit').length;
  const totalRevenue = conversions.reduce((sum, c) => sum + Number(c.revenueUsd ?? 0), 0);

  const recentRev = recentConversions.reduce((sum, c) => sum + Number(c.revenueUsd ?? 0), 0);

  return {
    totalViews,
    totalClicks,
    totalFormSubmits,
    totalBookings,
    totalPurchases,
    totalRevenue: round2(totalRevenue),
    viewToClickRate: safeRate(totalClicks, totalViews),
    clickToBookingRate: safeRate(totalBookings, totalClicks),
    clickToRevenueRate: safeRate(totalPurchases, totalClicks),
    revenuePerView: totalViews > 0 ? round2(totalRevenue / totalViews) : 0,
    revenuePerClick: totalClicks > 0 ? round2(totalRevenue / totalClicks) : 0,
    recentRevenue: round2(recentRev),
    recentBookings: recentConversions.filter((c) => c.eventType === 'call_booked').length,
    recentConversions: recentConversions.length,
  };
}

/* ---------------------------------------------------------------------------
 * Cross-platform content performance (Funnel Analytics page)
 *
 * Generalises the YouTube-only metrics above to ALL platforms and adds the
 * Instagram-style auto-DM funnel. Each content item gets:
 *   - a link funnel    (views → clicks → forms → calls → cash)
 *   - a DM funnel       (dm_sent → dm_opened → dm_clicked → close), if present
 *   - per-content rates (CTR, form rate, close rate, conv. rate)
 * All conversion counts honour the [sinceDays-ago, now] window so the page's
 * date-range filter is reflected end-to-end.
 * ------------------------------------------------------------------------- */

export interface ContentFunnelEventCounts {
  clicks: number;
  dmSent: number;
  dmOpened: number;
  dmClicked: number;
}

export interface ContentDmFunnel {
  sent: number;
  responded: number; // dm_opened
  engaged: number;   // dm_clicked
  closed: number;    // purchases attributed to this content in-window
  responseRate: number; // responded / sent * 100
  closeRate: number;    // closed / sent * 100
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
  // Derived rates (percent)
  ctr: number;       // clicks / views
  formRate: number;  // forms / clicks
  closeRate: number; // purchases / calls
  convRate: number;  // purchases / clicks
  dataStatus: {
    views: 'real' | 'estimated' | 'unavailable';
    clicks: 'real' | 'estimated' | 'unavailable';
    conversions: 'real' | 'estimated' | 'unavailable';
    revenue: 'real' | 'estimated' | 'unavailable';
    ctr: 'real' | 'estimated' | 'unavailable';
  };
  dm: ContentDmFunnel | null;
}

export interface ContentFunnelTotals {
  clicks: number;
  forms: number;
  calls: number;
  purchases: number;
  cash: number;
  ctrAvg: number;      // avg CTR across content with views
  convRate: number;    // purchases / clicks
  formRate: number;    // forms / clicks
  callRate: number;    // calls / forms
}

const PLATFORM_LABELS: Record<string, string> = {
  YOUTUBE: 'youtube — per video',
  INSTAGRAM: 'instagram — per reel / post',
  TIKTOK: 'tiktok — per video',
  TWITTER: 'twitter / x — per post',
  LINKEDIN: 'linkedin — per post',
  REDDIT: 'reddit — per post',
};

export async function getContentPerformanceMetrics(
  workspaceId: string,
  funnelByContent: Map<string, ContentFunnelEventCounts>,
  options: { platforms?: string[]; sinceDays?: number; limit?: number } = {},
): Promise<ContentPerformanceItem[]> {
  const { platforms, sinceDays, limit = 200 } = options;
  const sinceDate = sinceDays ? new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000) : null;

  const [content, conversionTouches] = await Promise.all([
    prisma.content.findMany({
      where: {
        workspaceId,
        ...(platforms && platforms.length ? { platform: { in: platforms as never } } : {}),
      },
      orderBy: { publishedAt: 'desc' },
      take: limit,
    }),
    prisma.conversionTouch.findMany({
      where: {
        content: {
          workspaceId,
          ...(platforms && platforms.length ? { platform: { in: platforms as never } } : {}),
        },
        conversion: {
          journey: { visitor: { workspaceId } },
          ...(sinceDate ? { occurredAt: { gte: sinceDate } } : {}),
        },
      },
      include: {
        conversion: { select: { eventType: true, revenueUsd: true } },
      },
    }),
  ]);

  const touchesByContentId = new Map<string, typeof conversionTouches>();
  for (const touch of conversionTouches) {
    if (!touch.contentId) continue;
    const list = touchesByContentId.get(touch.contentId) ?? [];
    list.push(touch);
    touchesByContentId.set(touch.contentId, list);
  }

  return content.map((c) => {
    const touches = touchesByContentId.get(c.id) ?? [];
    const ev = funnelByContent.get(c.id) ?? { clicks: 0, dmSent: 0, dmOpened: 0, dmClicked: 0 };
    const views = Number(c.viewCount);
    const clicks = ev.clicks;

    const cash = touches.reduce((s, t) => s + Number(t.conversion.revenueUsd ?? 0), 0);
    const calls = touches.filter((t) => t.conversion.eventType === 'call_booked').length;
    const purchases = touches.filter((t) => t.conversion.eventType === 'purchase').length;
    const forms = touches.filter((t) => t.conversion.eventType === 'form_submit').length;

    const isYouTube = c.platform === 'YOUTUBE';
    const dm: ContentDmFunnel | null =
      !isYouTube && ev.dmSent > 0
        ? {
            sent: ev.dmSent,
            responded: ev.dmOpened,
            engaged: ev.dmClicked,
            closed: purchases,
            responseRate: safeRate(ev.dmOpened, ev.dmSent),
            closeRate: safeRate(purchases, ev.dmSent),
          }
        : null;

    return {
      contentId: c.id,
      externalId: c.externalId,
      platform: c.platform,
      title: c.title,
      url: c.url,
      thumbnailUrl:
        c.thumbnailUrl ?? (isYouTube ? `https://i.ytimg.com/vi/${c.externalId}/hqdefault.jpg` : null),
      channelTitle: c.channelTitle,
      publishedAt: c.publishedAt?.toISOString() ?? null,
      durationSec: c.durationSec,
      views,
      clicks,
      forms,
      calls,
      purchases,
      cash: round2(cash),
      ctr: safeRate(clicks, views),
      formRate: safeRate(forms, clicks),
      closeRate: safeRate(purchases, calls),
      convRate: safeRate(purchases, clicks),
      dataStatus: {
        views: views > 0 ? 'real' : 'unavailable',
        clicks: clicks > 0 ? 'real' : 'unavailable',
        conversions: touches.length > 0 ? 'real' : 'unavailable',
        revenue: cash > 0 ? 'real' : touches.length > 0 ? 'real' : 'unavailable',
        ctr: views > 0 && clicks > 0 ? 'real' : clicks > 0 ? 'estimated' : 'unavailable',
      },
      dm,
    };
  });
}

export function summarizeContentFunnel(items: ContentPerformanceItem[]): ContentFunnelTotals {
  const clicks = items.reduce((s, i) => s + i.clicks, 0);
  const forms = items.reduce((s, i) => s + i.forms, 0);
  const calls = items.reduce((s, i) => s + i.calls, 0);
  const purchases = items.reduce((s, i) => s + i.purchases, 0);
  const cash = items.reduce((s, i) => s + i.cash, 0);
  const withViews = items.filter((i) => i.views > 0);
  const ctrAvg =
    withViews.length > 0 ? round2(withViews.reduce((s, i) => s + i.ctr, 0) / withViews.length) : 0;
  return {
    clicks,
    forms,
    calls,
    purchases,
    cash: round2(cash),
    ctrAvg,
    convRate: safeRate(purchases, clicks),
    formRate: safeRate(forms, clicks),
    callRate: safeRate(calls, forms),
  };
}

export function platformLabel(platform: string): string {
  return PLATFORM_LABELS[platform] ?? `${platform.toLowerCase()} — per post`;
}
