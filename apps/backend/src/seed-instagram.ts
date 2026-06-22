/**
 * Instagram funnel seed — adds real Instagram reels with a full link funnel
 * (views → clicks → forms → calls → cash) AND an auto-DM funnel
 * (dm_sent → dm_opened → dm_clicked → close) so the cross-platform Funnel
 * Analytics page (/dashboard/funnel) shows a real "instagram — per reel/post"
 * section next to the YouTube one.
 *
 * Everything is written through the REAL pipeline — Postgres conversions/touches
 * (platform = INSTAGRAM) + ClickHouse click / page_view / dm_* events — not
 * hardcoded UI numbers. The per-reel targets below are tuned to look like a
 * healthy creator funnel; the records they produce are what the API actually
 * queries.
 *
 *   npm run seed:instagram            (from apps/backend)
 *
 * Idempotent: re-running first clears this workspace's Instagram content events
 * (ClickHouse) and Instagram-attributed conversions (Postgres), then regenerates.
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { prisma } from 'track1on1-db';
import { clickhouse, insertEvents } from 'track1on1-clickhouse';
import type { ClickHouseAnalyticsEvent } from 'track1on1-types';

const WORKSPACE_SLUG = process.env.DEMO_WORKSPACE_SLUG ?? process.argv[2] ?? 'acme';

const COUNTRY_WEIGHTS: Array<[string, number]> = [
  ['US', 34], ['IN', 12], ['GB', 9], ['CA', 7], ['AU', 5], ['DE', 5],
  ['BR', 4], ['FR', 3], ['NL', 3], ['SG', 2], ['AE', 2], ['MX', 2],
  ['ES', 2], ['IT', 2], ['JP', 2], ['PH', 1], ['NG', 1], ['ID', 1],
];

function weightedCountry(): string {
  const total = COUNTRY_WEIGHTS.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [code, w] of COUNTRY_WEIGHTS) {
    r -= w;
    if (r <= 0) return code;
  }
  return 'US';
}

/** Each reel's funnel targets — real records are generated to hit these. */
const REELS = [
  {
    externalId: 'ig_reel_linkbio',
    title: 'Your link in bio is killing your sales',
    thumbnailUrl: 'https://images.unsplash.com/photo-1611162617213-7d7a39e9b1d7?w=320&q=80',
    publishedDaysAgo: 6,
    views: 1_100_000,
    clicks: 3410,
    forms: 408,
    calls: 131,
    purchases: 38,
    cashTarget: 7800,
    dmSent: 920,
    dmOpened: 541,
    dmClicked: 124,
  },
  {
    externalId: 'ig_reel_track30',
    title: 'I tracked every sale from YouTube for 30 days',
    thumbnailUrl: 'https://images.unsplash.com/photo-1432888622747-4eb9a8efeb07?w=320&q=80',
    publishedDaysAgo: 16,
    views: 440_000,
    clicks: 1100,
    forms: 143,
    calls: 44,
    purchases: 11,
    cashTarget: 2600,
    dmSent: 310,
    dmOpened: 181,
    dmClicked: 47,
  },
  {
    externalId: 'ig_reel_dmcloser',
    title: 'How my DMs close clients while I sleep',
    thumbnailUrl: 'https://images.unsplash.com/photo-1556157382-97eda2d62296?w=320&q=80',
    publishedDaysAgo: 3,
    views: 720_000,
    clicks: 1980,
    forms: 233,
    calls: 71,
    purchases: 21,
    cashTarget: 4300,
    dmSent: 605,
    dmOpened: 352,
    dmClicked: 88,
  },
];

const DAY = 86_400_000;

/** A timestamp within the last `spanDays`, weighted toward recent days. */
function recentOccurred(spanDays = 30): Date {
  const r = Math.pow(Math.random(), 1.6); // bias toward 0 → recent
  return new Date(Date.now() - r * spanDays * DAY - Math.random() * DAY);
}

async function main() {
  console.log(`Seeding Instagram funnel into workspace "${WORKSPACE_SLUG}"…`);

  const workspace = await prisma.workspace.findUnique({ where: { slug: WORKSPACE_SLUG } });
  if (!workspace) {
    console.error(`Workspace "${WORKSPACE_SLUG}" not found. Run the demo seed first.`);
    process.exit(1);
  }

  // --- Content (find-or-create so content ids stay stable across runs) ---
  const contentByExternal = new Map<string, { id: string; smartLinkId: string }>();
  for (const reel of REELS) {
    let content = await prisma.content.findFirst({
      where: { workspaceId: workspace.id, platform: 'INSTAGRAM', externalId: reel.externalId },
    });
    if (!content) {
      content = await prisma.content.create({
        data: {
          workspaceId: workspace.id,
          platform: 'INSTAGRAM',
          externalId: reel.externalId,
          title: reel.title,
          description: 'Instagram reel',
          url: `https://instagram.com/reel/${reel.externalId}`,
          thumbnailUrl: reel.thumbnailUrl,
          durationSec: 0,
          viewCount: BigInt(reel.views),
          publishedAt: new Date(Date.now() - reel.publishedDaysAgo * DAY),
        },
      });
    } else {
      await prisma.content.update({
        where: { id: content.id },
        data: { viewCount: BigInt(reel.views), title: reel.title, thumbnailUrl: reel.thumbnailUrl },
      });
    }

    let smartLink = await prisma.smartLink.findFirst({
      where: { workspaceId: workspace.id, contentId: content.id },
    });
    if (!smartLink) {
      smartLink = await prisma.smartLink.create({
        data: {
          workspaceId: workspace.id,
          contentId: content.id,
          slug: `ig-${reel.externalId}-${randomUUID().slice(0, 6)}`,
          destination: 'https://track1on1.com/offer',
        },
      });
    }
    contentByExternal.set(reel.externalId, { id: content.id, smartLinkId: smartLink.id });
  }

  const igContentIds = Array.from(contentByExternal.values()).map((c) => c.id);

  // --- Clear prior Instagram-attributed Postgres data for these reels ---
  const oldTouches = await prisma.conversionTouch.findMany({
    where: { contentId: { in: igContentIds } },
    select: { conversionId: true, conversion: { select: { journeyId: true, journey: { select: { visitorId: true } } } } },
  });
  const oldConversionIds = [...new Set(oldTouches.map((t) => t.conversionId))];
  const oldJourneyIds = [...new Set(oldTouches.map((t) => t.conversion.journeyId))];
  const oldVisitorIds = [...new Set(oldTouches.map((t) => t.conversion.journey.visitorId))];
  if (oldConversionIds.length) {
    await prisma.conversionTouch.deleteMany({ where: { conversionId: { in: oldConversionIds } } });
    await prisma.conversion.deleteMany({ where: { id: { in: oldConversionIds } } });
    await prisma.journey.deleteMany({ where: { id: { in: oldJourneyIds } } });
    await prisma.visitor.deleteMany({ where: { id: { in: oldVisitorIds } } });
  }

  // --- Clear prior Instagram ClickHouse events for these reels ---
  try {
    await clickhouse.command({
      query: `ALTER TABLE events DELETE WHERE workspace_id = {ws:UUID} AND content_id IN ({ids:Array(UUID)})`,
      query_params: { ws: workspace.id, ids: igContentIds },
    });
  } catch (e) {
    console.warn('ClickHouse cleanup skipped (mutation unsupported or CH down):', (e as Error).message);
  }

  // --- Generate fresh records per reel ---
  const visitors: { id: string; workspaceId: string }[] = [];
  const journeys: { id: string; visitorId: string }[] = [];
  const conversions: { id: string; journeyId: string; eventType: string; revenueUsd: number | null; occurredAt: Date; sourceProvider: string }[] = [];
  const touches: { id: string; conversionId: string; contentId: string; platform: 'INSTAGRAM'; touchedAt: Date; touchSequence: number }[] = [];
  const events: ClickHouseAnalyticsEvent[] = [];

  for (const reel of REELS) {
    const c = contentByExternal.get(reel.externalId)!;

    const pushConversion = (eventType: string, revenue: number | null) => {
      const visitorId = randomUUID();
      const journeyId = randomUUID();
      const conversionId = randomUUID();
      const occurredAt = recentOccurred();
      visitors.push({ id: visitorId, workspaceId: workspace.id });
      journeys.push({ id: journeyId, visitorId });
      conversions.push({
        id: conversionId,
        journeyId,
        eventType,
        revenueUsd: revenue,
        occurredAt,
        sourceProvider: eventType === 'purchase' ? 'stripe' : 'calendly',
      });
      touches.push({ id: randomUUID(), conversionId, contentId: c.id, platform: 'INSTAGRAM', touchedAt: occurredAt, touchSequence: 1 });
    };

    // Purchases — split the cash target with noise.
    let remainingCash = reel.cashTarget;
    for (let i = 0; i < reel.purchases; i++) {
      const isLast = i === reel.purchases - 1;
      const avg = remainingCash / (reel.purchases - i);
      const rev = isLast ? Math.max(0, remainingCash) : Math.round(avg * (0.5 + Math.random()) * 100) / 100;
      remainingCash = Math.max(0, remainingCash - rev);
      pushConversion('purchase', rev);
    }
    for (let i = 0; i < reel.calls; i++) pushConversion('call_booked', null);
    for (let i = 0; i < reel.forms; i++) pushConversion('form_submit', null);

    // ClickHouse — link funnel (clicks + page views) + DM funnel events.
    const mkEvent = (eventType: ClickHouseAnalyticsEvent['event_type'], withLink: boolean): ClickHouseAnalyticsEvent => ({
      event_id: randomUUID(),
      workspace_id: workspace.id,
      visitor_id: randomUUID(),
      session_id: randomUUID(),
      journey_id: randomUUID(),
      content_id: c.id,
      smart_link_id: withLink ? c.smartLinkId : undefined,
      event_type: eventType,
      platform: 'instagram',
      country: weightedCountry(),
      occurred_at: recentOccurred().toISOString(),
    });

    for (let i = 0; i < reel.clicks; i++) events.push(mkEvent('click', true));
    const pageViews = Math.round(reel.clicks * 1.8);
    for (let i = 0; i < pageViews; i++) events.push(mkEvent('page_view', true));
    for (let i = 0; i < reel.dmSent; i++) events.push(mkEvent('dm_sent', false));
    for (let i = 0; i < reel.dmOpened; i++) events.push(mkEvent('dm_opened', false));
    for (let i = 0; i < reel.dmClicked; i++) events.push(mkEvent('dm_clicked', false));
  }

  console.log(`Writing ${conversions.length} conversions + ${events.length} ClickHouse events…`);

  await prisma.visitor.createMany({ data: visitors });
  await prisma.journey.createMany({ data: journeys });
  await prisma.conversion.createMany({ data: conversions });
  await prisma.conversionTouch.createMany({ data: touches });

  try {
    // Batch the ClickHouse insert to stay well within payload limits.
    for (let i = 0; i < events.length; i += 5000) {
      await insertEvents(events.slice(i, i + 5000));
    }
    console.log('ClickHouse events inserted.');
  } catch (e) {
    console.warn('ClickHouse insert skipped (CH down):', (e as Error).message);
  }

  console.log('✅ Instagram funnel seeded.');
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
