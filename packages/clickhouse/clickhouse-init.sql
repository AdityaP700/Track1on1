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
  occurred_at        DateTime64(3)
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(occurred_at)
ORDER BY (workspace_id, occurred_at, visitor_id)
SETTINGS index_granularity = 8192;

-- Pre-aggregated revenue by content
CREATE MATERIALIZED VIEW IF NOT EXISTS content_revenue_mv
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(event_date)
ORDER BY (workspace_id, content_id)
POPULATE
AS SELECT
  workspace_id,
  content_id,
  toDate(occurred_at) as event_date,
  count() as clicks,
  uniq(visitor_id) as unique_visitors,
  sum(revenue_usd) as total_revenue
FROM events
WHERE content_id IS NOT NULL AND event_type = 'click'
GROUP BY workspace_id, content_id, event_date;

-- Pre-aggregated revenue by YouTube timestamp
CREATE MATERIALIZED VIEW IF NOT EXISTS youtube_timestamp_revenue_mv
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(event_date)
ORDER BY (workspace_id, video_id, timestamp_sec)
POPULATE
AS SELECT
  workspace_id,
  video_id,
  timestamp_sec,
  toDate(occurred_at) as event_date,
  count() as clicks,
  uniq(visitor_id) as unique_visitors,
  sum(revenue_usd) as total_revenue
FROM events
WHERE video_id IS NOT NULL AND timestamp_sec IS NOT NULL AND event_type = 'video_timestamp_click'
GROUP BY workspace_id, video_id, timestamp_sec, event_date;

-- Pre-aggregated revenue by DM keyword
CREATE MATERIALIZED VIEW IF NOT EXISTS dm_keyword_revenue_mv
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(event_date)
ORDER BY (workspace_id, keyword)
POPULATE
AS SELECT
  workspace_id,
  keyword,
  toDate(occurred_at) as event_date,
  count() as events,
  uniq(visitor_id) as unique_visitors,
  sum(revenue_usd) as total_revenue
FROM events
WHERE keyword IS NOT NULL AND event_type IN ('dm_sent', 'dm_clicked', 'dm_opened')
GROUP BY workspace_id, keyword, event_date;

-- Pre-aggregated revenue by subreddit
CREATE MATERIALIZED VIEW IF NOT EXISTS reddit_revenue_mv
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(event_date)
ORDER BY (workspace_id, subreddit)
POPULATE
AS SELECT
  workspace_id,
  subreddit,
  toDate(occurred_at) as event_date,
  count() as clicks,
  uniq(visitor_id) as unique_visitors,
  sum(revenue_usd) as total_revenue
FROM events
WHERE subreddit IS NOT NULL AND event_type = 'click'
GROUP BY workspace_id, subreddit, event_date;
