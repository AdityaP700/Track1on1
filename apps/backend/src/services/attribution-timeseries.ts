import { prisma } from 'track1on1-db';

/**
 * Attribution time-series + traffic-source breakdown for the overview dashboard.
 *
 * Powers:
 *  - the four top-line stat cards (cash collected, bookings, deeplink clicks, non-deeplink visits)
 *  - the radial traffic-source donut (deeplink vs non-deeplink split)
 *  - the tabbed stacked time-series (cash / bookings / forms / deeplink clicks / non-deeplink visits)
 *
 * Attribution mode (firstTouch / lastTouch) decides which content touch on a
 * conversion's journey gets credit. All values are derived from real Conversion
 * + ConversionTouch records and ClickHouse click events.
 */

export type AttributionMode = 'firstTouch' | 'lastTouch';

export interface AttributionDayBucket {
  date: string;
  cash: number;
  bookings: number;
  forms: number;
  deeplinkClicks: number;
  nonDeeplinkVisits: number;
}

export interface TrafficSourceSlice {
  label: string;
  value: number;
  percent: number;
}

export interface CountryDatum {
  /** ISO 3166-1 alpha-2 country code (e.g. "US"), or "Unknown". */
  country: string;
  clicks: number;
  uniqueVisitors: number;
  conversions: number;
  revenue: number;
}

export interface AttributionTotals {
  cashCollected: number;
  purchases: number; // count of purchase conversions (for the funnel's Cash Collected stage)
  bookings: number;
  forms: number;
  deeplinkClicks: number;
  nonDeeplinkVisits: number;
  conversionRate: number; // conversions / clicks * 100
}

export interface AttributionTimeseriesResult {
  attributionMode: AttributionMode;
  rangeDays: number;
  totals: AttributionTotals;
  series: AttributionDayBucket[];
  trafficSources: TrafficSourceSlice[];
  countries: CountryDatum[];
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function dayKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function emptyBucket(date: string): AttributionDayBucket {
  return { date, cash: 0, bookings: 0, forms: 0, deeplinkClicks: 0, nonDeeplinkVisits: 0 };
}

/**
 * Build the attribution time-series for a workspace over the last `rangeDays`.
 * `clickEvents` is a pre-fetched list of click events (from ClickHouse) so this
 * service stays free of ClickHouse coupling and is unit-testable.
 */
export async function getAttributionTimeseries(
  workspaceId: string,
  options: {
    rangeDays?: number;
    attributionMode?: AttributionMode;
    clickEvents?: Array<{ occurredAt: Date; isDeeplink: boolean }>;
    countries?: CountryDatum[];
  } = {},
): Promise<AttributionTimeseriesResult> {
  const rangeDays = Math.min(Math.max(options.rangeDays ?? 30, 1), 365);
  const attributionMode = options.attributionMode ?? 'lastTouch';
  const clickEvents = options.clickEvents ?? [];
  const countries = options.countries ?? [];

  const start = new Date();
  start.setDate(start.getDate() - rangeDays + 1);
  start.setHours(0, 0, 0, 0);

  // Pull conversions in range with their ordered touches.
  const conversions = await prisma.conversion.findMany({
    where: {
      journey: { visitor: { workspaceId } },
      occurredAt: { gte: start },
    },
    select: {
      eventType: true,
      revenueUsd: true,
      occurredAt: true,
      touches: {
        select: {
          touchSequence: true,
          content: { select: { title: true, channelTitle: true, platform: true } },
        },
        orderBy: { touchSequence: 'asc' },
      },
    },
    orderBy: { occurredAt: 'asc' },
  });

  // Seed every day in range so the chart has no gaps.
  const buckets = new Map<string, AttributionDayBucket>();
  for (let i = 0; i < rangeDays; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    buckets.set(dayKey(d), emptyBucket(dayKey(d)));
  }

  const sourceTotals = new Map<string, number>();
  let purchaseCount = 0;

  for (const conv of conversions) {
    const key = dayKey(conv.occurredAt);
    const bucket = buckets.get(key) ?? emptyBucket(key);
    const revenue = Number(conv.revenueUsd ?? 0);

    if (conv.eventType === 'purchase') {
      bucket.cash += revenue;
      purchaseCount += 1;
    } else if (conv.eventType === 'call_booked') {
      bucket.bookings += 1;
    } else if (conv.eventType === 'form_submit') {
      bucket.forms += 1;
    }
    buckets.set(key, bucket);

    // Attribution: pick first or last content touch for the source breakdown.
    const touch =
      attributionMode === 'firstTouch'
        ? conv.touches[0]
        : conv.touches[conv.touches.length - 1];
    const sourceLabel =
      touch?.content?.title ??
      touch?.content?.channelTitle ??
      'Direct / untracked';
    // Source breakdown is weighted by cash where present, else by conversion count.
    const weight = revenue > 0 ? revenue : 1;
    sourceTotals.set(sourceLabel, (sourceTotals.get(sourceLabel) ?? 0) + weight);
  }

  // Fold click events into daily buckets (deeplink vs non-deeplink).
  for (const event of clickEvents) {
    if (event.occurredAt < start) continue;
    const key = dayKey(event.occurredAt);
    const bucket = buckets.get(key) ?? emptyBucket(key);
    if (event.isDeeplink) bucket.deeplinkClicks += 1;
    else bucket.nonDeeplinkVisits += 1;
    buckets.set(key, bucket);
  }

  const series = Array.from(buckets.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((b) => ({ ...b, cash: round2(b.cash) }));

  const totals: AttributionTotals = series.reduce(
    (acc, b) => ({
      cashCollected: round2(acc.cashCollected + b.cash),
      purchases: acc.purchases,
      bookings: acc.bookings + b.bookings,
      forms: acc.forms + b.forms,
      deeplinkClicks: acc.deeplinkClicks + b.deeplinkClicks,
      nonDeeplinkVisits: acc.nonDeeplinkVisits + b.nonDeeplinkVisits,
      conversionRate: 0,
    }),
    { cashCollected: 0, purchases: 0, bookings: 0, forms: 0, deeplinkClicks: 0, nonDeeplinkVisits: 0, conversionRate: 0 },
  );
  totals.purchases = purchaseCount;

  const totalConversions = totals.bookings + totals.forms;
  totals.conversionRate = totals.deeplinkClicks > 0
    ? round2((totalConversions / totals.deeplinkClicks) * 100)
    : 0;

  // Build the traffic-source donut (top 6 + "Other").
  const sortedSources = Array.from(sourceTotals.entries())
    .map(([label, value]) => ({ label, value: round2(value) }))
    .sort((a, b) => b.value - a.value);
  const sourceSum = sortedSources.reduce((sum, s) => sum + s.value, 0);
  const topSources = sortedSources.slice(0, 6);
  const otherValue = sortedSources.slice(6).reduce((sum, s) => sum + s.value, 0);
  const trafficSources: TrafficSourceSlice[] = [
    ...topSources,
    ...(otherValue > 0 ? [{ label: 'Other', value: round2(otherValue) }] : []),
  ].map((s) => ({
    ...s,
    percent: sourceSum > 0 ? round2((s.value / sourceSum) * 100) : 0,
  }));

  return { attributionMode, rangeDays, totals, series, trafficSources, countries };
}
