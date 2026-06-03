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

/**
 * High speed batch inserting of events.
 * ClickHouse prefers batch inserts, so in a real-world production setup, 
 * this would run through a memory queue or database buffer, but this 
 * provides a direct insertion function.
 */
export async function insertEvents(events: ClickHouseAnalyticsEvent[]) {
  if (events.length === 0) return;
  await clickhouse.insert({
    table: 'events',
    values: events,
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
  const query = `
    SELECT
      video_id,
      timestamp_sec,
      intDiv(timestamp_sec, 60) as minute_bucket,
      sum(clicks) as clicks,
      sum(conversions) as conversions,
      sum(revenue) as revenue
    FROM youtube_timestamp_revenue_mv_data
    WHERE workspace_id = {workspaceId:UUID}
      ${videoId ? 'AND video_id = {videoId:String}' : ''}
      AND video_id != ''
    GROUP BY video_id, timestamp_sec
    ORDER BY video_id ASC, revenue DESC, timestamp_sec ASC
  `;

  const resultSet = await clickhouse.query({
    query,
    query_params: { workspaceId, videoId },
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
      sum(event_type = 'dm_clicked') as clicks_count,
      sum(event_type = 'purchase') as sales_count,
      sum(revenue_usd) as total_revenue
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
    clicks_count: number;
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
      count() as total_clicks,
      sum(event_type = 'purchase') as sales_count,
      sum(revenue_usd) as total_revenue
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
    sales_count: number;
    total_revenue: number;
  }>();
}
