CREATE DATABASE IF NOT EXISTS track1on1;

USE track1on1;

CREATE TABLE IF NOT EXISTS events (
  event_id           String,
  workspace_id       UUID,
  visitor_id         UUID,
  session_id         UUID,
  journey_id         UUID,
  content_id         Nullable(UUID),
  smart_link_id      Nullable(UUID),
  event_type         String,
  platform           String,
  video_id           Nullable(String),
  timestamp_sec      Nullable(UInt32),
  revenue_usd        Nullable(Decimal(10,2)),
  currency           Nullable(String),
  utm_source         Nullable(String),
  utm_medium         Nullable(String),
  utm_campaign       Nullable(String),
  utm_content        Nullable(String),
  keyword            Nullable(String),
  subreddit          Nullable(String),
  user_agent         Nullable(String),
  country            Nullable(String),
  url                Nullable(String),
  referrer           Nullable(String),
  page_title         Nullable(String),
  device_type        Nullable(String),
  browser            Nullable(String),
  os                 Nullable(String),
  screen             Nullable(String),
  element_label      Nullable(String),
  element_href       Nullable(String),
  scroll_depth       Nullable(UInt8),
  watch_seconds      Nullable(UInt32),
  hover_ms           Nullable(UInt32),
  provider           Nullable(String),
  provider_event_id  Nullable(String),
  metadata_json      Nullable(String),
  occurred_at        DateTime64(3)
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(occurred_at)
ORDER BY (workspace_id, occurred_at, visitor_id)
TTL toDateTime(occurred_at) + INTERVAL 12 MONTH
SETTINGS index_granularity = 8192;

-- Pre-aggregated revenue by content
CREATE MATERIALIZED VIEW IF NOT EXISTS content_revenue_mv
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(event_date)
ORDER BY (workspace_id, content_id)
POPULATE
AS SELECT
  workspace_id,
  assumeNotNull(content_id) as content_id,
  toDate(occurred_at) as event_date,
  count() as clicks,
  uniq(visitor_id) as unique_visitors,
  sum(ifNull(revenue_usd, 0)) as total_revenue
FROM events
WHERE isNotNull(content_id) AND event_type = 'click'
GROUP BY workspace_id, content_id, event_date;

-- Pre-aggregated revenue by YouTube timestamp
CREATE MATERIALIZED VIEW IF NOT EXISTS youtube_timestamp_revenue_mv
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(event_date)
ORDER BY (workspace_id, video_id, timestamp_sec)
POPULATE
AS SELECT
  workspace_id,
  assumeNotNull(video_id) as video_id,
  assumeNotNull(timestamp_sec) as timestamp_sec,
  toDate(occurred_at) as event_date,
  count() as clicks,
  uniq(visitor_id) as unique_visitors,
  sum(ifNull(revenue_usd, 0)) as total_revenue
FROM events
WHERE isNotNull(video_id) AND isNotNull(timestamp_sec) AND event_type = 'video_timestamp_click'
GROUP BY workspace_id, video_id, timestamp_sec, event_date;

-- Pre-aggregated revenue by DM keyword
CREATE MATERIALIZED VIEW IF NOT EXISTS dm_keyword_revenue_mv
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(event_date)
ORDER BY (workspace_id, keyword)
POPULATE
AS SELECT
  workspace_id,
  assumeNotNull(keyword) as keyword,
  toDate(occurred_at) as event_date,
  count() as events,
  uniq(visitor_id) as unique_visitors,
  sum(ifNull(revenue_usd, 0)) as total_revenue
FROM events
WHERE isNotNull(keyword) AND event_type IN ('dm_sent', 'dm_clicked', 'dm_opened')
GROUP BY workspace_id, keyword, event_date;

-- Pre-aggregated revenue by subreddit
CREATE MATERIALIZED VIEW IF NOT EXISTS reddit_revenue_mv
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(event_date)
ORDER BY (workspace_id, subreddit)
POPULATE
AS SELECT
  workspace_id,
  assumeNotNull(subreddit) as subreddit,
  toDate(occurred_at) as event_date,
  count() as clicks,
  uniq(visitor_id) as unique_visitors,
  sum(ifNull(revenue_usd, 0)) as total_revenue
FROM events
WHERE isNotNull(subreddit) AND event_type = 'click'
GROUP BY workspace_id, subreddit, event_date;
