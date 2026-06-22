-- ClickHouse Schema DDL
-- Create events tracking table
CREATE TABLE IF NOT EXISTS events (
  event_id       UUID,
  workspace_id   UUID,
  visitor_id     UUID,
  session_id     UUID,
  journey_id     UUID,
  content_id     Nullable(UUID),
  smart_link_id  Nullable(UUID),
  event_type     Enum8(
    'page_view'=1, 'click'=2, 'scroll'=3, 'video_play'=4, 'video_pause'=5,
    'video_timestamp_click'=6, 'form_submit'=7, 'dm_sent'=8, 'dm_opened'=9,
    'dm_clicked'=10, 'call_booked'=11, 'purchase'=12, 'refund'=13,
    'watch_time'=14, 'hover'=15, 'exit_intent'=16,
    'exit_popup_shown'=17, 'exit_popup_dismissed'=18, 'exit_popup_clicked'=19,
    'email_open'=20, 'email_click'=21, 'email_bounce'=22
  ),
  platform       Enum8(
    'youtube'=1, 'instagram'=2, 'twitter'=3, 'linkedin'=4, 'reddit'=5,
    'tiktok'=6, 'blog'=7, 'email'=8, 'podcast'=9, 'custom'=10
  ),
  video_id       Nullable(String),
  timestamp_sec  Nullable(UInt32),
  revenue_usd    Nullable(Decimal(10,2)),
  currency       LowCardinality(String) DEFAULT 'USD',
  utm_source     Nullable(String),
  utm_medium     Nullable(String),
  utm_campaign   Nullable(String),
  utm_content    Nullable(String),
  keyword        Nullable(String),
  subreddit      Nullable(String),
  user_agent     Nullable(String),
  country        LowCardinality(String) DEFAULT 'US',
  url            Nullable(String),
  referrer       Nullable(String),
  page_title     Nullable(String),
  device_type    Nullable(String),
  browser        Nullable(String),
  os             Nullable(String),
  screen         Nullable(String),
  element_label  Nullable(String),
  element_href   Nullable(String),
  scroll_depth   Nullable(UInt8),
  watch_seconds  Nullable(UInt32),
  hover_ms       Nullable(UInt32),
  provider       Nullable(String),
  provider_event_id Nullable(String),
  metadata_json  Nullable(String),
  occurred_at    DateTime64(3)
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(occurred_at)
ORDER BY (workspace_id, occurred_at, visitor_id);

-- Create aggregated materialized views for fast dashboard loading times
-- 1. Materialized view for revenue by platform
CREATE TABLE IF NOT EXISTS platform_revenue_mv_data (
  workspace_id UUID,
  platform Enum8(
    'youtube'=1, 'instagram'=2, 'twitter'=3, 'linkedin'=4, 'reddit'=5,
    'tiktok'=6, 'blog'=7, 'email'=8, 'podcast'=9, 'custom'=10
  ),
  conversions SimpleAggregateFunction(sum, UInt64),
  clicks SimpleAggregateFunction(sum, UInt64),
  revenue SimpleAggregateFunction(sum, Decimal(12,2))
) ENGINE = SummingMergeTree()
PRIMARY KEY (workspace_id, platform);

CREATE MATERIALIZED VIEW IF NOT EXISTS platform_revenue_mv TO platform_revenue_mv_data AS
SELECT 
  workspace_id,
  platform,
  sum(event_type = 'purchase') as conversions,
  sum(event_type = 'click') as clicks,
  sum(coalesce(revenue_usd, 0)) as revenue
FROM events
GROUP BY workspace_id, platform;

-- 2. Materialized view for YouTube timestamp conversions
CREATE TABLE IF NOT EXISTS youtube_timestamp_revenue_mv_data (
  workspace_id UUID,
  video_id String,
  timestamp_sec UInt32,
  clicks SimpleAggregateFunction(sum, UInt64),
  conversions SimpleAggregateFunction(sum, UInt64),
  revenue SimpleAggregateFunction(sum, Decimal(12,2))
) ENGINE = SummingMergeTree()
PRIMARY KEY (workspace_id, video_id, timestamp_sec);

CREATE MATERIALIZED VIEW IF NOT EXISTS youtube_timestamp_revenue_mv TO youtube_timestamp_revenue_mv_data AS
SELECT 
  workspace_id,
  coalesce(video_id, '') as video_id,
  coalesce(timestamp_sec, 0) as timestamp_sec,
  sum(event_type = 'video_timestamp_click') as clicks,
  sum(event_type = 'purchase') as conversions,
  sum(coalesce(revenue_usd, 0)) as revenue
FROM events
WHERE event_type IN ('video_timestamp_click', 'purchase')
GROUP BY workspace_id, video_id, timestamp_sec;
