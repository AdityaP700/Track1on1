import { clickhouse } from 'track1on1-clickhouse';

/**
 * VSL (video sales letter) drop-off map.
 *
 * Built on existing events only — no ClickHouse schema change. We treat
 * `video_pause` (and `video_timestamp_click`) positions as "furthest point a
 * viewer reached" and bucket them by minute to show where attention falls off.
 * The frontend tracking script should emit `video_pause` with `timestamp_sec`
 * set to the current playback position for this to populate.
 */
export interface VslDropoffBucket {
  minuteBucket: number;
  viewers: number;
  conversions: number;
  revenue: number;
}

export async function getVslDropoff(workspaceId: string, videoId?: string): Promise<VslDropoffBucket[]> {
  const query = `
    SELECT
      intDiv(timestamp_sec, 60) AS minute_bucket,
      countIf(event_type IN ('video_pause', 'video_timestamp_click')) AS viewers,
      countIf(event_type IN ('purchase', 'call_booked', 'form_submit')) AS conversions,
      sumIf(ifNull(revenue_usd, 0), event_type IN ('purchase', 'call_booked', 'form_submit')) AS revenue
    FROM events
    WHERE workspace_id = {workspaceId:UUID}
      ${videoId ? 'AND video_id = {videoId:String}' : ''}
      AND timestamp_sec IS NOT NULL
      AND event_type IN ('video_pause', 'video_timestamp_click', 'purchase', 'call_booked', 'form_submit')
    GROUP BY minute_bucket
    ORDER BY minute_bucket ASC
  `;

  const resultSet = await clickhouse.query({
    query,
    query_params: { workspaceId, ...(videoId ? { videoId } : {}) },
    format: 'JSONEachRow',
  });

  const rows = await resultSet.json<{
    minute_bucket: number;
    viewers: number;
    conversions: number;
    revenue: number;
  }>();

  return rows.map((r) => ({
    minuteBucket: Number(r.minute_bucket),
    viewers: Number(r.viewers),
    conversions: Number(r.conversions),
    revenue: Number(r.revenue),
  }));
}
