import { createClient } from '@clickhouse/client';
import { ClickHouseAnalyticsEvent } from 'track1on1-types';

const host = process.env.CLICKHOUSE_HOST ?? 'http://localhost:8123';
const username = process.env.CLICKHOUSE_USER ?? 'default';
const password = process.env.CLICKHOUSE_PASSWORD ?? '';
const database = process.env.CLICKHOUSE_DATABASE ?? 'track1on1';

export const clickhouse = createClient({
  url: host,
  username,
  password,
  database,
  clickhouse_settings: {
    date_time_input_format: 'best_effort',
  },
});

const nullableEventFields = [
  'content_id',
  'smart_link_id',
  'video_id',
  'timestamp_sec',
  'revenue_usd',
  'currency',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'keyword',
  'subreddit',
  'user_agent',
  'country',
  'url',
  'referrer',
  'page_title',
  'device_type',
  'browser',
  'os',
  'screen',
  'element_label',
  'element_href',
  'scroll_depth',
  'watch_seconds',
  'hover_ms',
  'provider',
  'provider_event_id',
  'metadata_json',
] as const;

type NullableEventField = (typeof nullableEventFields)[number];
type ClickHouseEventRow =
  Omit<ClickHouseAnalyticsEvent, NullableEventField> &
  {
    [Field in NullableEventField]: string | number | null;
  };

const eventColumnDdl: Record<string, string> = {
  url: 'Nullable(String)',
  referrer: 'Nullable(String)',
  page_title: 'Nullable(String)',
  device_type: 'Nullable(String)',
  browser: 'Nullable(String)',
  os: 'Nullable(String)',
  screen: 'Nullable(String)',
  element_label: 'Nullable(String)',
  element_href: 'Nullable(String)',
  scroll_depth: 'Nullable(UInt8)',
  watch_seconds: 'Nullable(UInt32)',
  hover_ms: 'Nullable(UInt32)',
  provider: 'Nullable(String)',
  provider_event_id: 'Nullable(String)',
  metadata_json: 'Nullable(String)',
};

let eventsSchemaReady: Promise<void> | null = null;

export async function ensureEventsSchema() {
  if (!eventsSchemaReady) {
    eventsSchemaReady = (async () => {
      for (const [column, ddl] of Object.entries(eventColumnDdl)) {
        await clickhouse.command({
          query: `ALTER TABLE events ADD COLUMN IF NOT EXISTS ${column} ${ddl}`,
        });
      }
    })();
  }
  return eventsSchemaReady;
}

function toClickHouseEventRow(event: ClickHouseAnalyticsEvent): ClickHouseEventRow {
  const row = {
    ...event,
    currency: event.currency ?? 'USD',
    country: event.country,
  } as Record<string, unknown>;

  for (const field of nullableEventFields) {
    if (row[field] === undefined) {
      row[field] = null;
    }
  }

  return row as ClickHouseEventRow;
}

/**
 * High speed batch inserting of events.
 * ClickHouse prefers batch inserts, so in a real-world production setup,
 * this would run through a memory queue or database buffer, but this
 * provides a direct insertion function.
 */
export async function insertEvents(events: ClickHouseAnalyticsEvent[]) {
  if (events.length === 0) return;
  await ensureEventsSchema();
  await clickhouse.insert({
    table: 'events',
    values: events.map(toClickHouseEventRow),
    format: 'JSONEachRow',
  });
}

/**
 * Fetches click heatmap distribution on YouTube videos by playback timestamps
 */
export async function getYoutubeTimestampStats(workspaceId: string, videoId: string) {
  const query = `
    SELECT 
      timestamp_sec,
      count() as clicks_count,
      uniq(visitor_id) as unique_visitors,
      sum(revenue_usd) as attributed_revenue
    FROM events
    WHERE workspace_id = {workspaceId:UUID}
      AND event_type = 'video_timestamp_click'
      AND video_id = {videoId:String}
    GROUP BY timestamp_sec
    ORDER BY timestamp_sec ASC
  `;

  const resultSet = await clickhouse.query({
    query,
    query_params: {
      workspaceId,
      ...(videoId ? { videoId } : {}),
    },
    format: 'JSONEachRow',
  });

  return resultSet.json<{
    timestamp_sec: number;
    clicks_count: number;
    unique_visitors: number;
    attributed_revenue: number;
  }>();
}

/**
 * Fetches aggregated YouTube timestamp performance from the materialized view.
 * Used by the Phase 2b heatmap dashboard.
 */
export async function getYoutubeTimestampHeatmap(workspaceId: string, videoId?: string) {
  // Read directly from the events table so revenue/conversions attribute to the
  // timestamp the buyer clicked. Clicks come from video_timestamp_click events;
  // revenue + conversions come from conversion events (purchase/call/form) that
  // were stamped with the visitor's originating video_id + timestamp_sec at
  // capture time. Refunds subtract from revenue.
  const query = `
    SELECT
      video_id,
      timestamp_sec,
      intDiv(timestamp_sec, 60) as minute_bucket,
      countIf(event_type = 'video_timestamp_click') as clicks,
      countIf(event_type IN ('purchase', 'call_booked', 'form_submit')) as conversions,
      sumIf(ifNull(revenue_usd, 0), event_type IN ('purchase', 'call_booked', 'form_submit')) as revenue
    FROM events
    WHERE workspace_id = {workspaceId:UUID}
      ${videoId ? 'AND video_id = {videoId:String}' : ''}
      AND video_id IS NOT NULL
      AND timestamp_sec IS NOT NULL
      AND event_type IN ('video_timestamp_click', 'purchase', 'call_booked', 'form_submit')
    GROUP BY video_id, timestamp_sec
    ORDER BY video_id ASC, revenue DESC, timestamp_sec ASC
  `;

  const resultSet = await clickhouse.query({
    query,
    query_params: {
      workspaceId,
      ...(videoId ? { videoId } : {}),
    },
    format: 'JSONEachRow',
  });

  return resultSet.json<{
    video_id: string;
    timestamp_sec: number;
    minute_bucket: number;
    clicks: number;
    conversions: number;
    revenue: number;
  }>();
}

/**
 * Fetches revenue and conversion metrics back to auto-DM campaigns
 */
export async function getDMKeywordRevenueStats(workspaceId: string) {
  const query = `
    SELECT
      keyword,
      platform,
      count() as total_engagements,
      sum(event_type = 'dm_sent') as sents_count,
      sum(event_type IN ('dm_clicked', 'click')) as clicks_count,
      sum(event_type = 'call_booked') as bookings_count,
      sum(event_type = 'purchase') as sales_count,
      sum(coalesce(revenue_usd, 0)) as total_revenue
    FROM events
    WHERE workspace_id = {workspaceId:UUID}
      AND keyword != ''
    GROUP BY keyword, platform
    ORDER BY total_revenue DESC
  `;

  const resultSet = await clickhouse.query({
    query,
    query_params: { workspaceId },
    format: 'JSONEachRow',
  });

  return resultSet.json<{
    keyword: string;
    platform: string;
    total_engagements: number;
    sents_count: number;
    clicks_count: number;
    bookings_count: number;
    sales_count: number;
    total_revenue: number;
  }>();
}

/**
 * Fetches revenue distribution per subreddit
 */
export async function getRedditRevenueStats(workspaceId: string) {
  const query = `
    SELECT
      subreddit,
      sum(event_type = 'click') as total_clicks,
      sum(event_type = 'call_booked') as bookings_count,
      sum(event_type = 'purchase') as sales_count,
      sum(coalesce(revenue_usd, 0)) as total_revenue
    FROM events
    WHERE workspace_id = {workspaceId:UUID}
      AND platform = 'reddit'
      AND subreddit != ''
    GROUP BY subreddit
    ORDER BY total_revenue DESC
  `;

  const resultSet = await clickhouse.query({
    query,
    query_params: { workspaceId },
    format: 'JSONEachRow',
  });

  return resultSet.json<{
    subreddit: string;
    total_clicks: number;
    bookings_count: number;
    sales_count: number;
    total_revenue: number;
  }>();
}

/**
 * Reads the click and revenue trail for a single SmartLink. Revenue appears
 * here when checkout/CRM code posts a purchase/call event with the same
 * smart_link_id that was carried through the redirect URL.
 */
export async function getSmartLinkAnalytics(workspaceId: string, smartLinkId: string, limit = 25) {
  const summaryQuery = `
    SELECT
      countIf(event_type = 'click') as clicks,
      uniqIf(visitor_id, event_type = 'click') as unique_visitors,
      countIf(event_type IN ('purchase', 'call_booked', 'form_submit')) as conversions,
      sum(ifNull(revenue_usd, 0)) as revenue,
      max(occurred_at) as last_event_at
    FROM events
    WHERE workspace_id = {workspaceId:UUID}
      AND smart_link_id = {smartLinkId:UUID}
  `;

  const countriesQuery = `
    SELECT
      ifNull(nullIf(country, ''), 'Unknown') as country,
      countIf(event_type = 'click') as clicks,
      uniqIf(visitor_id, event_type = 'click') as unique_visitors,
      sum(ifNull(revenue_usd, 0)) as revenue
    FROM events
    WHERE workspace_id = {workspaceId:UUID}
      AND smart_link_id = {smartLinkId:UUID}
    GROUP BY country
    HAVING clicks > 0 OR revenue > 0
    ORDER BY clicks DESC, revenue DESC
    LIMIT 20
  `;

  const recentQuery = `
    SELECT
      occurred_at,
      visitor_id,
      event_type,
      ifNull(nullIf(country, ''), 'Unknown') as country,
      user_agent,
      utm_source,
      utm_medium,
      utm_campaign,
      utm_content,
      revenue_usd
    FROM events
    WHERE workspace_id = {workspaceId:UUID}
      AND smart_link_id = {smartLinkId:UUID}
    ORDER BY occurred_at DESC
    LIMIT {limit:UInt32}
  `;

  const queryParams = {
    workspaceId,
    smartLinkId,
    limit: Math.min(Math.max(limit, 1), 100),
  };

  const [summarySet, countriesSet, recentSet] = await Promise.all([
    clickhouse.query({
      query: summaryQuery,
      query_params: queryParams,
      format: 'JSONEachRow',
    }),
    clickhouse.query({
      query: countriesQuery,
      query_params: queryParams,
      format: 'JSONEachRow',
    }),
    clickhouse.query({
      query: recentQuery,
      query_params: queryParams,
      format: 'JSONEachRow',
    }),
  ]);

  const summaryRows = await summarySet.json<{
    clicks: number;
    unique_visitors: number;
    conversions: number;
    revenue: number;
    last_event_at: string | null;
  }>();

  const summary = summaryRows[0] ?? {
    clicks: 0,
    unique_visitors: 0,
    conversions: 0,
    revenue: 0,
    last_event_at: null,
  };

  const countries = await countriesSet.json<{
    country: string;
    clicks: number;
    unique_visitors: number;
    revenue: number;
  }>();

  const recentEvents = await recentSet.json<{
    occurred_at: string;
    visitor_id: string;
    event_type: string;
    country: string;
    user_agent: string | null;
    utm_source: string | null;
    utm_medium: string | null;
    utm_campaign: string | null;
    utm_content: string | null;
    revenue_usd: number | null;
  }>();

  return {
    summary,
    countries,
    recentEvents,
  };
}

export async function getActivityTimeline(params: {
  workspaceId: string;
  visitorId?: string;
  contentId?: string;
  smartLinkId?: string;
  platform?: string;
  limit?: number;
}) {
  const filters = [
    'workspace_id = {workspaceId:UUID}',
    params.visitorId ? 'toString(visitor_id) = {visitorId:String}' : '',
    params.contentId ? 'toString(content_id) = {contentId:String}' : '',
    params.smartLinkId ? 'toString(smart_link_id) = {smartLinkId:String}' : '',
    params.platform ? 'platform = {platform:String}' : '',
  ].filter(Boolean).join('\n      AND ');

  const resultSet = await clickhouse.query({
    query: `
      SELECT
        formatDateTime(occurred_at, '%Y-%m-%dT%H:%i:%SZ', 'UTC') as occurred_at,
        toString(visitor_id) as visitor_id,
        event_type,
        platform,
        ifNull(toString(content_id), '') as content_id,
        ifNull(toString(smart_link_id), '') as smart_link_id,
        ifNull(video_id, '') as video_id,
        timestamp_sec,
        ifNull(utm_source, '') as utm_source,
        ifNull(utm_medium, '') as utm_medium,
        ifNull(utm_campaign, '') as utm_campaign,
        ifNull(utm_content, '') as utm_content,
        ifNull(keyword, '') as keyword,
        ifNull(country, 'Unknown') as country,
        user_agent,
        revenue_usd
      FROM events
      WHERE ${filters}
      ORDER BY occurred_at ASC
      LIMIT {limit:UInt32}
    `,
    query_params: {
      workspaceId: params.workspaceId,
      visitorId: params.visitorId ?? '',
      contentId: params.contentId ?? '',
      smartLinkId: params.smartLinkId ?? '',
      platform: params.platform ?? '',
      limit: Math.min(Math.max(params.limit ?? 100, 1), 500),
    },
    format: 'JSONEachRow',
  });

  return resultSet.json<{
    occurred_at: string;
    visitor_id: string;
    event_type: string;
    platform: string;
    content_id: string;
    smart_link_id: string;
    video_id: string;
    timestamp_sec: number | null;
    utm_source: string;
    utm_medium: string;
    utm_campaign: string;
    utm_content: string;
    keyword: string;
    country: string;
    user_agent: string | null;
    revenue_usd: number | null;
  }>();
}

export async function getLinkPerformance(params: {
  workspaceId: string;
  contentId?: string;
  smartLinkId?: string;
  platform?: string;
  limit?: number;
}) {
  const filters = [
    'workspace_id = {workspaceId:UUID}',
    "event_type = 'click'",
    params.contentId ? 'toString(content_id) = {contentId:String}' : '',
    params.smartLinkId ? 'toString(smart_link_id) = {smartLinkId:String}' : '',
    params.platform ? 'platform = {platform:String}' : '',
  ].filter(Boolean).join('\n      AND ');

  const resultSet = await clickhouse.query({
    query: `
      SELECT
        ifNull(nullIf(utm_content, ''), ifNull(toString(smart_link_id), 'unknown')) as link_id,
        anyIf(utm_content, utm_content != '') as link_text,
        anyIf(toString(smart_link_id), smart_link_id IS NOT NULL) as smart_link_id,
        count() as total_clicks,
        uniq(visitor_id) as unique_clicks,
        round(total_clicks / greatest(sum(total_clicks) OVER (), 1), 4) as click_share
      FROM events
      WHERE ${filters}
      GROUP BY link_id
      ORDER BY total_clicks DESC, unique_clicks DESC
      LIMIT {limit:UInt32}
    `,
    query_params: {
      workspaceId: params.workspaceId,
      contentId: params.contentId ?? '',
      smartLinkId: params.smartLinkId ?? '',
      platform: params.platform ?? '',
      limit: Math.min(Math.max(params.limit ?? 50, 1), 200),
    },
    format: 'JSONEachRow',
  });

  return resultSet.json<{
    link_id: string;
    link_text: string | null;
    smart_link_id: string | null;
    total_clicks: number;
    unique_clicks: number;
    click_share: number;
  }>();
}

/**
 * Workspace-wide country distribution (all smart links + page views) over the
 * last `sinceDays`. Powers the overview globe's geographic markers. Mirrors the
 * per-smart-link country query but is scoped to the whole workspace.
 */
export async function getWorkspaceCountryBreakdown(workspaceId: string, sinceDays = 30, limit = 60) {
  const query = `
    SELECT
      ifNull(nullIf(country, ''), 'Unknown') as country,
      countIf(event_type = 'click') as clicks,
      uniqIf(visitor_id, event_type = 'click') as unique_visitors,
      countIf(event_type IN ('purchase', 'call_booked', 'form_submit')) as conversions,
      sum(ifNull(revenue_usd, 0)) as revenue
    FROM events
    WHERE workspace_id = {workspaceId:UUID}
      AND occurred_at >= now() - INTERVAL {sinceDays:UInt32} DAY
    GROUP BY country
    HAVING (clicks > 0 OR revenue > 0 OR conversions > 0) AND country != 'Unknown'
    ORDER BY clicks DESC, revenue DESC
    LIMIT {limit:UInt32}
  `;

  const resultSet = await clickhouse.query({
    query,
    query_params: {
      workspaceId,
      sinceDays: Math.min(Math.max(sinceDays, 1), 365),
      limit: Math.min(Math.max(limit, 1), 200),
    },
    format: 'JSONEachRow',
  });

  return resultSet.json<{
    country: string;
    clicks: number;
    unique_visitors: number;
    conversions: number;
    revenue: number;
  }>();
}

export async function getLatestVisitorAttributionTouch(workspaceId: string, visitorId: string, lookbackDays = 30) {
  const query = `
    SELECT
      content_id,
      smart_link_id,
      platform,
      video_id,
      timestamp_sec,
      occurred_at
    FROM events
    WHERE workspace_id = {workspaceId:UUID}
      AND visitor_id = {visitorId:UUID}
      AND occurred_at >= now() - INTERVAL {lookbackDays:UInt32} DAY
      AND (smart_link_id IS NOT NULL OR content_id IS NOT NULL)
      AND event_type IN ('click', 'page_view', 'form_submit', 'video_timestamp_click')
    ORDER BY occurred_at DESC
    LIMIT 1
  `;

  const resultSet = await clickhouse.query({
    query,
    query_params: {
      workspaceId,
      visitorId,
      lookbackDays: Math.min(Math.max(lookbackDays, 1), 365),
    },
    format: 'JSONEachRow',
  });

  const rows = await resultSet.json<{
    content_id: string | null;
    smart_link_id: string | null;
    platform: string;
    video_id: string | null;
    timestamp_sec: number | null;
    occurred_at: string;
  }>();

  return rows[0] ?? null;
}

export interface VisitorAttributionTouch {
  content_id: string | null;
  smart_link_id: string | null;
  platform: string;
  event_type: string;
  keyword: string | null;
  video_id: string | null;
  timestamp_sec: number | null;
  occurred_at: string;
}

/**
 * Reads the ordered pre-conversion touch trail for a visitor. This is the
 * durable multi-touch source used to snapshot ConversionTouch rows at purchase
 * time, so reports can replay the journey even if event retention later purges
 * raw ClickHouse events.
 */
export async function getVisitorAttributionTouches(params: {
  workspaceId: string;
  visitorId: string;
  visitorIds?: string[];
  occurredBefore?: Date | string;
  lookbackDays?: number;
  limit?: number;
}) {
  const lookbackDays = Math.min(Math.max(params.lookbackDays ?? 90, 1), 365);
  const limit = Math.min(Math.max(params.limit ?? 100, 1), 500);
  const visitorIds = Array.from(new Set([params.visitorId, ...(params.visitorIds ?? [])].filter(Boolean)));
  const occurredBefore = params.occurredBefore
    ? new Date(params.occurredBefore).toISOString()
    : new Date().toISOString();

  const resultSet = await clickhouse.query({
    query: `
      SELECT
        ifNull(toString(content_id), '') as content_id,
        ifNull(toString(smart_link_id), '') as smart_link_id,
        platform,
        event_type,
        ifNull(keyword, '') as keyword,
        ifNull(video_id, '') as video_id,
        timestamp_sec,
        formatDateTime(occurred_at, '%Y-%m-%dT%H:%i:%SZ', 'UTC') as occurred_at
      FROM events
      WHERE workspace_id = {workspaceId:UUID}
        AND toString(visitor_id) IN {visitorIds:Array(String)}
        AND occurred_at <= parseDateTimeBestEffort({occurredBefore:String})
        AND occurred_at >= parseDateTimeBestEffort({occurredBefore:String}) - INTERVAL {lookbackDays:UInt32} DAY
        AND (
          content_id IS NOT NULL
          OR smart_link_id IS NOT NULL
          OR keyword IS NOT NULL
        )
        AND event_type IN (
          'click',
          'email_click',
          'dm_clicked',
          'dm_sent',
          'page_view',
          'form_submit',
          'video_timestamp_click',
          'exit_popup_clicked'
        )
      ORDER BY occurred_at ASC, event_id ASC
      LIMIT {limit:UInt32}
    `,
    query_params: {
      workspaceId: params.workspaceId,
      visitorIds,
      occurredBefore,
      lookbackDays,
      limit,
    },
    format: 'JSONEachRow',
  });

  const rows = await resultSet.json<{
    content_id: string;
    smart_link_id: string;
    platform: string;
    event_type: string;
    keyword: string;
    video_id: string;
    timestamp_sec: number | null;
    occurred_at: string;
  }>();

  return rows.map((row): VisitorAttributionTouch => ({
    content_id: row.content_id || null,
    smart_link_id: row.smart_link_id || null,
    platform: row.platform,
    event_type: row.event_type,
    keyword: row.keyword || null,
    video_id: row.video_id || null,
    timestamp_sec: row.timestamp_sec,
    occurred_at: row.occurred_at,
  }));
}

/** Daily click events for attribution time-series. */
export async function getDailyClickEvents(workspaceId: string, sinceDays: number) {
  const resultSet = await clickhouse.query({
    query: `
      SELECT
        toDate(occurred_at) as date,
        countIf(event_type = 'click') as clicks,
        countIf(event_type = 'click' AND smart_link_id IS NOT NULL) as deeplink_clicks,
        countIf(event_type = 'click' AND smart_link_id IS NULL) as non_deeplink_clicks
      FROM events
      WHERE workspace_id = {workspaceId:UUID}
        AND occurred_at >= now() - INTERVAL {sinceDays:UInt32} DAY
      GROUP BY date
      ORDER BY date ASC
    `,
    query_params: { workspaceId, sinceDays: Math.min(sinceDays, 365) },
    format: 'JSONEachRow',
  });
  return resultSet.json<{
    date: string;
    clicks: number;
    deeplink_clicks: number;
    non_deeplink_clicks: number;
  }>();
}

/**
 * Per-content funnel + DM-funnel event counts, grouped by content_id.
 *
 * Powers the cross-platform Funnel Analytics page: link clicks drive the
 * link funnel (views → clicks → forms → calls → cash), while the dm_sent /
 * dm_opened / dm_clicked events drive the Instagram-style auto-DM funnel
 * (DMs sent → responded → engaged). All counts are scoped to the window
 * [sinceDays ago, untilDays ago) so the page's date-range filter is honoured.
 */
export async function getContentFunnelEvents(
  workspaceId: string,
  sinceDays = 365,
  untilDays = 0,
) {
  const since = Math.min(Math.max(sinceDays, 1), 3650);
  const until = Math.max(Math.min(untilDays, since - 1), 0);
  const resultSet = await clickhouse.query({
    query: `
      SELECT
        toString(content_id) as content_id,
        countIf(event_type = 'click') as clicks,
        countIf(event_type = 'page_view') as page_views,
        countIf(event_type = 'dm_sent') as dm_sent,
        countIf(event_type = 'dm_opened') as dm_opened,
        countIf(event_type = 'dm_clicked') as dm_clicked
      FROM events
      WHERE workspace_id = {workspaceId:UUID}
        AND content_id IS NOT NULL
        AND occurred_at >= now() - INTERVAL {since:UInt32} DAY
        ${until > 0 ? 'AND occurred_at < now() - INTERVAL {until:UInt32} DAY' : ''}
      GROUP BY content_id
    `,
    query_params: { workspaceId, since, until },
    format: 'JSONEachRow',
  });
  return resultSet.json<{
    content_id: string;
    clicks: number;
    page_views: number;
    dm_sent: number;
    dm_opened: number;
    dm_clicked: number;
  }>();
}

/**
 * Per-visitor in-video click timestamps for ONE video — powers the
 * "recent buyers from this video" list, where each buyer's purchase is joined
 * back to the moment in the video they originally clicked the link.
 * Returns rows newest-first per visitor so the caller can pick the click
 * nearest before the purchase.
 */
export async function getVisitorVideoClicks(
  workspaceId: string,
  videoId: string,
  visitorIds: string[],
) {
  if (visitorIds.length === 0) return [];
  const resultSet = await clickhouse.query({
    query: `
      SELECT
        toString(visitor_id) as visitor_id,
        timestamp_sec,
        formatDateTime(occurred_at, '%Y-%m-%dT%H:%i:%SZ', 'UTC') as occurred_at
      FROM events
      WHERE workspace_id = {workspaceId:UUID}
        AND video_id = {videoId:String}
        AND event_type = 'video_timestamp_click'
        AND timestamp_sec IS NOT NULL
        AND toString(visitor_id) IN {visitorIds:Array(String)}
      ORDER BY visitor_id, occurred_at DESC
    `,
    query_params: { workspaceId, videoId, visitorIds },
    format: 'JSONEachRow',
  });
  return resultSet.json<{ visitor_id: string; timestamp_sec: number; occurred_at: string }>();
}
