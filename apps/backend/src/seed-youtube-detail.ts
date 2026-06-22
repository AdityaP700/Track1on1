/**
 * YouTube video-analytics seed — lights up the per-video detail page
 * (/dashboard/funnel/[contentId]) with REAL data:
 *
 *  1. ClickHouse `video_timestamp_click` events with `timestamp_sec` clustered
 *     into 2–3 "key moment" spikes per video → the click-timestamp bar chart.
 *  2. Named-buyer PURCHASE chains (Visitor → Customer{name} → Journey →
 *     Conversion → ConversionTouch) each paired with a matching
 *     `video_timestamp_click` for the same visitor (so "recent buyers from this
 *     video" shows the moment they clicked + the delay before buying) AND a
 *     ClickHouse `purchase` event stamped with `video_id`/`timestamp_sec`/
 *     `revenue_usd` so the chart's "sales" toggle has data.
 *
 *   npm run seed:youtube            (from apps/backend, after seed:demo)
 *
 * Idempotent: clears its own ClickHouse timestamp/purchase events and its own
 * named-buyer chains (identified by the Customers it owns) before regenerating.
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { prisma } from 'track1on1-db';
import { clickhouse, insertEvents } from 'track1on1-clickhouse';
import type { ClickHouseAnalyticsEvent } from 'track1on1-types';

const WORKSPACE_SLUG = process.env.DEMO_WORKSPACE_SLUG ?? process.argv[2] ?? 'acme';
const DAY = 86_400_000;
/** Sentinel email domain so cleanup deletes ONLY this seed's customers. */
const SEED_EMAIL_DOMAIN = '@demo-creator.seed';

const FIRST = ['Alex', 'Sara', 'James', 'Ren', 'Dana', 'Maya', 'Noah', 'Ava', 'Leo', 'Ivy', 'Omar', 'Priya', 'Marcus', 'Lena', 'Diego', 'Chloe', 'Tariq', 'Nina'];
const LAST = ['M.', 'T.', 'K.', 'L.', 'W.', 'Chen', 'Patel', 'Garcia', 'Okafor', 'Rossi', 'Khan', 'Silva', 'Kim', 'Reyes', 'Dubois'];
const REVENUES = [497, 997, 1997, 2500, 3000, 4500];

const COUNTRY_WEIGHTS: Array<[string, number]> = [
  ['US', 34], ['IN', 12], ['GB', 9], ['CA', 7], ['AU', 5], ['DE', 5],
  ['BR', 4], ['FR', 3], ['NL', 3], ['SG', 2], ['MX', 2], ['ES', 2],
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

const randInt = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** 2–3 key-moment spike centers (as fractions of duration) + weights. */
function keyMoments(durationSec: number) {
  return [
    { center: Math.round(durationSec * 0.12), spread: 4, weight: 0.42 },
    { center: Math.round(durationSec * 0.55), spread: 5, weight: 0.33 },
    { center: Math.round(durationSec * 0.88), spread: 4, weight: 0.18 },
  ];
}
/** Sample a timestamp near a center (~N(center, spread)), clamped to the video. */
function sampleNear(center: number, spread: number, durationSec: number): number {
  const g = (Math.random() + Math.random() + Math.random() - 1.5) * spread;
  return clamp(Math.round(center + g), 0, durationSec);
}

async function main() {
  console.log(`Seeding YouTube video-analytics into workspace "${WORKSPACE_SLUG}"…`);

  const workspace = await prisma.workspace.findUnique({ where: { slug: WORKSPACE_SLUG } });
  if (!workspace) {
    console.error(`Workspace "${WORKSPACE_SLUG}" not found. Run the demo seed first.`);
    process.exit(1);
  }

  const videos = await prisma.content.findMany({
    where: { workspaceId: workspace.id, platform: 'YOUTUBE' },
  });
  if (videos.length === 0) {
    console.error('No YouTube content found. Run `npm run seed:demo` first.');
    process.exit(1);
  }

  // ---- Idempotent cleanup (scoped to ONLY what this seed creates) ----
  const ytContentIds = videos.map((v) => v.id);
  // ClickHouse: drop only this seed's events — the demo YouTube content ids and
  // the two event types it inserts. Never touches real webhook-captured events
  // for other content.
  try {
    await clickhouse.command({
      query: `ALTER TABLE events DELETE WHERE workspace_id = {ws:UUID} AND event_type IN ('video_timestamp_click', 'purchase') AND toString(content_id) IN {ids:Array(String)}`,
      query_params: { ws: workspace.id, ids: ytContentIds },
    });
  } catch (e) {
    console.warn('ClickHouse cleanup skipped:', (e as Error).message);
  }
  // Postgres: delete only the named-buyer chains this seed owns. Seed-created
  // customers are tagged by the SEED_EMAIL_DOMAIN sentinel so real/CRM customers
  // (created by the webhook/verification path) are never matched.
  const ownedCustomers = await prisma.customer.findMany({
    where: { workspaceId: workspace.id, email: { endsWith: SEED_EMAIL_DOMAIN } },
    select: { visitorId: true },
  });
  const ownedVisitorIds = ownedCustomers.map((c) => c.visitorId);
  if (ownedVisitorIds.length) {
    const journeys = await prisma.journey.findMany({
      where: { visitorId: { in: ownedVisitorIds } },
      select: { conversions: { select: { id: true } } },
    });
    const convIds = journeys.flatMap((j) => j.conversions.map((c) => c.id));
    if (convIds.length) {
      await prisma.conversionTouch.deleteMany({ where: { conversionId: { in: convIds } } });
      await prisma.conversion.deleteMany({ where: { id: { in: convIds } } });
    }
    await prisma.customer.deleteMany({ where: { visitorId: { in: ownedVisitorIds } } });
    await prisma.journey.deleteMany({ where: { visitorId: { in: ownedVisitorIds } } });
    await prisma.visitor.deleteMany({ where: { id: { in: ownedVisitorIds } } });
  }

  // ---- Generate ----
  const events: ClickHouseAnalyticsEvent[] = [];
  const visitors: { id: string; workspaceId: string }[] = [];
  const customers: { id: string; workspaceId: string; visitorId: string; email: string; name: string; ltvUsd: number; firstSeenAt: Date }[] = [];
  const journeys: { id: string; visitorId: string }[] = [];
  const conversions: { id: string; journeyId: string; eventType: string; revenueUsd: number; occurredAt: Date; sourceProvider: string }[] = [];
  const touches: { id: string; conversionId: string; contentId: string; platform: 'YOUTUBE'; touchedAt: Date; touchSequence: number }[] = [];

  let buyerCount = 0;

  for (const video of videos) {
    const dur = video.durationSec || 600;
    const moments = keyMoments(dur);

    // (1) Anonymous in-video timestamp clicks, clustered into spikes.
    const clickCount = randInt(2500, 6500);
    for (let k = 0; k < clickCount; k++) {
      const r = Math.random();
      let tsSec: number;
      if (r < moments[0].weight) tsSec = sampleNear(moments[0].center, moments[0].spread, dur);
      else if (r < moments[0].weight + moments[1].weight) tsSec = sampleNear(moments[1].center, moments[1].spread, dur);
      else if (r < moments[0].weight + moments[1].weight + moments[2].weight) tsSec = sampleNear(moments[2].center, moments[2].spread, dur);
      else tsSec = Math.floor(Math.random() * dur); // low-weight background bar
      events.push({
        event_id: randomUUID(),
        workspace_id: workspace.id,
        visitor_id: randomUUID(),
        session_id: randomUUID(),
        journey_id: randomUUID(),
        content_id: video.id,
        event_type: 'video_timestamp_click',
        platform: 'youtube',
        video_id: video.externalId,
        timestamp_sec: tsSec,
        country: weightedCountry(),
        occurred_at: new Date(Date.now() - Math.random() * 30 * DAY).toISOString(),
      });
    }

    // (2) Named-buyer purchase chains tied to this video.
    const numBuyers = randInt(5, 8);
    for (let b = 0; b < numBuyers; b++) {
      const visitorId = randomUUID();
      const journeyId = randomUUID();
      const conversionId = randomUUID();
      const rev = pick(REVENUES);
      const occurredAt = new Date(Date.now() - randInt(1, 28) * DAY - Math.random() * DAY);
      // Buyer clicked at a key moment, then bought after a delay.
      const moment = pick(moments);
      const clickTsSec = sampleNear(moment.center, moment.spread, dur);
      const delayMs = randInt(1, 6) * 3600_000 + randInt(0, 5) * DAY; // hours..days
      const clickedAt = new Date(occurredAt.getTime() - delayMs);
      const first = pick(FIRST);
      const last = pick(LAST);
      const name = `${first} ${last}`;
      const email = `${first}.${last}`.replace(/[^a-z.]/gi, '').toLowerCase() + SEED_EMAIL_DOMAIN;

      visitors.push({ id: visitorId, workspaceId: workspace.id });
      customers.push({ id: randomUUID(), workspaceId: workspace.id, visitorId, email, name, ltvUsd: rev, firstSeenAt: clickedAt });
      journeys.push({ id: journeyId, visitorId });
      conversions.push({ id: conversionId, journeyId, eventType: 'purchase', revenueUsd: rev, occurredAt, sourceProvider: pick(['stripe', 'kajabi']) });
      touches.push({ id: randomUUID(), conversionId, contentId: video.id, platform: 'YOUTUBE', touchedAt: occurredAt, touchSequence: 1 });

      // matching in-video click for this buyer's visitor
      events.push({
        event_id: randomUUID(),
        workspace_id: workspace.id,
        visitor_id: visitorId,
        session_id: randomUUID(),
        journey_id: journeyId,
        content_id: video.id,
        event_type: 'video_timestamp_click',
        platform: 'youtube',
        video_id: video.externalId,
        timestamp_sec: clickTsSec,
        country: weightedCountry(),
        occurred_at: clickedAt.toISOString(),
      });
      // stamped purchase event for the chart's "sales" toggle
      events.push({
        event_id: randomUUID(),
        workspace_id: workspace.id,
        visitor_id: visitorId,
        session_id: randomUUID(),
        journey_id: journeyId,
        content_id: video.id,
        event_type: 'purchase',
        platform: 'youtube',
        video_id: video.externalId,
        timestamp_sec: clickTsSec,
        revenue_usd: rev,
        country: weightedCountry(),
        occurred_at: occurredAt.toISOString(),
      });
      buyerCount++;
    }
  }

  console.log(`Writing ${customers.length} buyers + ${conversions.length} purchases + ${events.length} ClickHouse events across ${videos.length} videos…`);

  await prisma.visitor.createMany({ data: visitors });
  await prisma.customer.createMany({ data: customers });
  await prisma.journey.createMany({ data: journeys });
  await prisma.conversion.createMany({ data: conversions });
  await prisma.conversionTouch.createMany({ data: touches });

  try {
    for (let i = 0; i < events.length; i += 5000) {
      await insertEvents(events.slice(i, i + 5000));
    }
    console.log('ClickHouse events inserted.');
  } catch (e) {
    console.warn('ClickHouse insert skipped (CH down):', (e as Error).message);
  }

  console.log(`✅ YouTube video-analytics seeded (${buyerCount} named buyers).`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
