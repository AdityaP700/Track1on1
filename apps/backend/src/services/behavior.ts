import { clickhouse } from 'track1on1-clickhouse';

/**
 * Visitor-behavior + exit-intent analytics, built on the behavior events the
 * tracking script emits (`scroll`, `hover`, `watch_time`, `exit_intent`).
 */

export interface BehaviorSummary {
  sessions: number;
  pageViews: number;
  scrolls: number;
  hovers: number;
  watchEvents: number;
  exitIntents: number;
  exitIntentRate: number; // exit_intents / sessions
}

export async function getBehaviorSummary(workspaceId: string): Promise<BehaviorSummary> {
  const resultSet = await clickhouse.query({
    query: `
      SELECT
        uniqExact(session_id) AS sessions,
        countIf(event_type = 'page_view') AS page_views,
        countIf(event_type = 'scroll') AS scrolls,
        countIf(event_type = 'hover') AS hovers,
        countIf(event_type = 'watch_time') AS watch_events,
        countIf(event_type = 'exit_intent') AS exit_intents
      FROM events
      WHERE workspace_id = {workspaceId:UUID}
    `,
    query_params: { workspaceId },
    format: 'JSONEachRow',
  });
  const [row] = await resultSet.json<{
    sessions: number; page_views: number; scrolls: number; hovers: number; watch_events: number; exit_intents: number;
  }>();
  const sessions = Number(row?.sessions ?? 0);
  const exitIntents = Number(row?.exit_intents ?? 0);
  return {
    sessions,
    pageViews: Number(row?.page_views ?? 0),
    scrolls: Number(row?.scrolls ?? 0),
    hovers: Number(row?.hovers ?? 0),
    watchEvents: Number(row?.watch_events ?? 0),
    exitIntents,
    exitIntentRate: sessions > 0 ? exitIntents / sessions : 0,
  };
}

/** Where are visitors bailing? exit_intent counts per content/smart link. */
export async function getExitIntentByContent(workspaceId: string): Promise<Array<{ contentId: string | null; smartLinkId: string | null; exitIntents: number }>> {
  const resultSet = await clickhouse.query({
    query: `
      SELECT content_id, smart_link_id, count() AS exit_intents
      FROM events
      WHERE workspace_id = {workspaceId:UUID} AND event_type = 'exit_intent'
      GROUP BY content_id, smart_link_id
      ORDER BY exit_intents DESC
      LIMIT 100
    `,
    query_params: { workspaceId },
    format: 'JSONEachRow',
  });
  const rows = await resultSet.json<{ content_id: string | null; smart_link_id: string | null; exit_intents: number }>();
  return rows.map((r) => ({ contentId: r.content_id, smartLinkId: r.smart_link_id, exitIntents: Number(r.exit_intents) }));
}
