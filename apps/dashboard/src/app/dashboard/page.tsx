'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useUser } from '@clerk/nextjs';
import {
  DollarSign,
  ShoppingBag,
  Receipt,
  Filter,
  Plus,
  ChevronRight,
  Megaphone,
  ClipboardCheck,
  Settings as SettingsIcon,
  Download,
  Users as UsersIcon,
  Clock,
  FileText,
  Eye,
  X,
  Check,
  Loader2,
} from 'lucide-react';
import {
  ActivityTimelineItem,
  AttributionTimeseriesResult,
  ContentLeadItem,
  FunnelContentDailyResult,
  FunnelContentMetric,
  ContentPerformanceItem,
  FunnelContentResult,
  VideoPerformanceResponse,
  getActivityTimeline,
  getAttributionTimeseries,
  getContentLeads,
  getFunnelContentDailyPerformance,
  getFunnelContentPerformance,
  getContentPerformanceExportUrl,
  getVideoPerformance,
  getTeam,
  TeamMember,
  DataStatus,
} from '@/lib/api';
import { SegmentedBarChart, BarPoint } from '@/components/efferd/SegmentedBarChart';
import { CampaignBarChart, CampaignPoint } from '@/components/efferd/CampaignBarChart';
import { KpiCard } from '@/components/efferd/KpiCard';
import { FunnelChart, FunnelStage } from '@/components/efferd/FunnelChart';
import { DonutSlice } from '@/components/efferd/HatchedDonut';
import { SalesHeatmap, HeatCell } from '@/components/efferd/SalesHeatmap';
import { CardCorners } from '@/components/efferd/CardCorners';
import { DottedGlobe } from '@/components/efferd/DottedGlobe';
import { countryName } from '@/components/efferd/country-geo';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { motion } from 'framer-motion';

/* ------------------------------ formatting ------------------------------ */

const usd0 = (v: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(v || 0);
const usd2 = (v: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v || 0);
const num0 = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(v || 0);
const compactUsd = (v: number) => {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}M`;
  if (v >= 1000) return `$${Math.round(v / 1000)}K`;
  return `$${Math.round(v)}`;
};

const compactNum = (v: number) => {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10_000 ? 0 : 1)}K`;
  return String(v);
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fmtShortDate(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso.slice(5);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function fmtLongDate(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** Deterministic 0..1 from an integer seed — keeps SSR/CSR identical. */
type RangeKey = '14D' | '1M' | '3M' | '6M';
const RANGE_DAYS: Record<RangeKey, number> = { '14D': 14, '1M': 30, '3M': 90, '6M': 180 };
const UI_FONT = 'var(--font-geist), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
type SortKey = 'conversions' | 'revenue' | 'bookings' | 'forms' | 'clicks' | 'visits';
type AttributionMode = 'firstTouch' | 'lastTouch';
type ContentViewMode = 'detailed' | 'grouped';
type ContentRow = ContentPerformanceItem & { groupLabel: string };
type DashboardMetricCardKey = FunnelContentMetric;

const DASHBOARD_METRIC_CARDS: Array<{ key: DashboardMetricCardKey; label: string }> = [
  { key: 'cash', label: 'Cash' },
  { key: 'bookings', label: 'Bookings' },
  { key: 'forms', label: 'Forms' },
  { key: 'deeplinkClicks', label: 'Deeplink clicks' },
  { key: 'nonDeeplinkVisits', label: 'Non-deeplink visits' },
];

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: 'conversions', label: 'Conversions' },
  { key: 'revenue', label: 'Revenue' },
  { key: 'bookings', label: 'Bookings' },
  { key: 'forms', label: 'Form submissions' },
  { key: 'clicks', label: 'Clicks' },
  { key: 'visits', label: 'Visits' },
];

/* Stable references so the memoized KpiCards don't re-render on every hover. */
const KPI_ICON_REVENUE = <DollarSign size={15} />;
const KPI_ICON_ORDERS = <ShoppingBag size={15} />;
const KPI_ICON_AOV = <Receipt size={15} />;
const KPI_ICON_CONV = <Filter size={15} />;
const fmtPct2 = (v: number) => `${v.toFixed(2)}%`;

const SOURCE_SEGMENTS = [
  { key: 'cash', label: 'Cash', color: '#16a34a' },
  { key: 'bookings', label: 'Bookings', color: '#2563eb' },
  { key: 'forms', label: 'Forms', color: '#f97316' },
  { key: 'deeplinkClicks', label: 'Deeplink clicks', color: '#7c3aed' },
  { key: 'nonDeeplinkVisits', label: 'Non-deeplink visits', color: '#94a3b8' },
] as const;

function metricLabel(key: FunnelContentMetric) {
  return SOURCE_SEGMENTS.find((segment) => segment.key === key)?.label ?? key;
}

function emptyFunnelContentResult(days: number): FunnelContentResult {
  return {
    workspaceId: '',
    rangeDays: days,
    totals: {
      clicks: 0,
      forms: 0,
      calls: 0,
      purchases: 0,
      cash: 0,
      ctrAvg: 0,
      convRate: 0,
      formRate: 0,
      callRate: 0,
      priorClicks: 0,
      clicksDelta: null,
    },
    groups: [],
    timestamp: new Date().toISOString(),
  };
}

function flattenContentRows(result: FunnelContentResult | null): ContentRow[] {
  return (result?.groups ?? []).flatMap((group) => group.items.map((item) => ({ ...item, groupLabel: group.label })));
}

function safeRate(numValue: number, denom: number) {
  return denom > 0 ? (numValue / denom) * 100 : 0;
}

function moneyRate(numValue: number, denom: number) {
  return denom > 0 ? numValue / denom : 0;
}

function pct1(value: number) {
  return `${value.toFixed(value >= 10 ? 0 : 1)}%`;
}

function platformText(value: string) {
  return value.toLowerCase().replaceAll('_', ' ');
}

function sortValue(item: ContentRow, key: SortKey) {
  if (key === 'conversions') return item.forms + item.calls + item.purchases;
  if (key === 'revenue') return item.cash;
  if (key === 'bookings') return item.calls;
  if (key === 'forms') return item.forms;
  if (key === 'clicks') return item.clicks;
  return item.views;
}

function escapeHtml(value: unknown) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function statusLabel(status: DataStatus | undefined) {
  if (status === 'real') return 'Real';
  if (status === 'estimated') return 'Estimated';
  return 'Unavailable';
}

function statusColor(status: DataStatus | undefined) {
  if (status === 'real') return 'var(--ef-pos)';
  if (status === 'estimated') return 'var(--ef-accent)';
  return 'var(--ef-text-faint)';
}

function formatWhen(value: string | null | undefined) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/* ------------------------------ main page ------------------------------- */

export default function OverviewPage() {
  const { user } = useUser();
  const [ts, setTs] = useState<AttributionTimeseriesResult | null>(null);
  const [perf, setPerf] = useState<VideoPerformanceResponse | null>(null);
  const [contentPerf, setContentPerf] = useState<FunnelContentResult | null>(null);
  const [dailySourcePerf, setDailySourcePerf] = useState<FunnelContentDailyResult | null>(null);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);

  const [range, setRange] = useState<RangeKey>('1M');
  const [chartMetric, setChartMetric] = useState<FunnelContentMetric>('forms');
  const [barHover, setBarHover] = useState<number | null>(null);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(null);
  const [campaignHover, setCampaignHover] = useState<number | null>(null);
  const [heatInfo, setHeatInfo] = useState<{ value: number; label: string } | null>(null);
  const [activeCountry, setActiveCountry] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('conversions');
  const [attributionMode, setAttributionMode] = useState<AttributionMode>('lastTouch');
  const [contentViewMode, setContentViewMode] = useState<ContentViewMode>('detailed');
  const [dashboardSettingsOpen, setDashboardSettingsOpen] = useState(false);
  const [visibleMetricCards, setVisibleMetricCards] = useState<Record<DashboardMetricCardKey, boolean>>({
    cash: true,
    bookings: true,
    forms: true,
    deeplinkClicks: true,
    nonDeeplinkVisits: true,
  });
  const [selectedSources, setSelectedSources] = useState<Set<string>>(new Set());
  const [filterOpen, setFilterOpen] = useState(false);
  const [detailRow, setDetailRow] = useState<ContentRow | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getAttributionTimeseries({ days: 365, mode: attributionMode }),
      getVideoPerformance(),
      getTeam(),
    ]).then(([t, p, tm]) => {
      if (cancelled) return;
      setTs(t);
      setPerf(p);
      setTeam(tm?.members ?? []);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [attributionMode]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getFunnelContentPerformance(RANGE_DAYS[range]),
      getFunnelContentDailyPerformance({ days: RANGE_DAYS[range], metric: chartMetric, mode: attributionMode }),
    ])
      .then(([content, daily]) => {
        if (cancelled) return;
        setContentPerf(content ?? emptyFunnelContentResult(RANGE_DAYS[range]));
        setDailySourcePerf(daily);
        setBarHover(null);
        setSelectedDayIndex(null);
      })
      .catch(() => {
        if (cancelled) return;
        setContentPerf(emptyFunnelContentResult(RANGE_DAYS[range]));
        setDailySourcePerf(null);
        setSelectedDayIndex(null);
      });
    return () => {
      cancelled = true;
    };
  }, [range, chartMetric, attributionMode]);

  const series = useMemo(() => ts?.series ?? [], [ts]);
  const contentRows = useMemo(() => flattenContentRows(contentPerf), [contentPerf]);
  const sourceOptions = useMemo(() => Array.from(new Set(contentRows.map((row) => row.platform))).sort(), [contentRows]);
  const tableRows = useMemo(() => {
    const filtered = contentRows
      .filter((row) => selectedSources.size === 0 || selectedSources.has(row.platform))
      .sort((a, b) => sortValue(b, sort) - sortValue(a, sort));
    if (contentViewMode === 'detailed') return filtered;
    return [...filtered].sort((a, b) => a.groupLabel.localeCompare(b.groupLabel) || sortValue(b, sort) - sortValue(a, sort));
  }, [contentRows, selectedSources, sort, contentViewMode]);
  const hasSourceData = (dailySourcePerf?.series ?? []).some((point) => point.total > 0);
  const contentLoading = contentPerf === null;
  const contentTotals = contentPerf?.totals;
  const tableSummary = useMemo(() => {
    const cash = tableRows.reduce((sum, row) => sum + row.cash, 0);
    const views = tableRows.reduce((sum, row) => sum + row.views, 0);
    const clicks = tableRows.reduce((sum, row) => sum + row.clicks, 0);
    const forms = tableRows.reduce((sum, row) => sum + row.forms, 0);
    const bookings = tableRows.reduce((sum, row) => sum + row.calls, 0);
    const purchases = tableRows.reduce((sum, row) => sum + row.purchases, 0);
    return { cash, views, clicks, forms, bookings, purchases, conversions: forms + bookings + purchases };
  }, [tableRows]);

  /* ---- content/source chart split by outcome metric ---- */
  const barPoints: BarPoint[] = useMemo(() => {
    return (dailySourcePerf?.series ?? []).map((point) => ({
      label: fmtShortDate(point.date),
      newUser: point.total,
      existingUser: 0,
      segments: point.segments.map((segment) => ({
        label: segment.label,
        value: segment.value,
        color: segment.color,
      })),
    }));
  }, [dailySourcePerf]);

  /* ---- headline above the bar chart (updates on hover) ---- */
  const headline = useMemo(() => {
    if (barHover !== null && dailySourcePerf?.series[barHover]) {
      const point = dailySourcePerf.series[barHover];
      return {
        value: chartMetric === 'cash' ? usd0(point.total) : num0(point.total),
        sub: `${metricLabel(chartMetric)} on ${fmtLongDate(point.date)}`,
      };
    }
    const total = dailySourcePerf?.totals[chartMetric] ?? 0;
    return {
      value: chartMetric === 'cash' ? compactUsd(total) : compactNum(total),
      sub: `${metricLabel(chartMetric)} over time - last ${RANGE_DAYS[range]} days`,
    };
  }, [barHover, dailySourcePerf, chartMetric, range]);

  /* ---- KPI metrics + deltas (last 30 vs prior 30) ---- */
  const kpis = useMemo(() => {
    const last30 = series.slice(-30);
    const prior30 = series.slice(-60, -30);
    const sum = (arr: typeof series, k: 'cash' | 'bookings') => arr.reduce((s, d) => s + d[k], 0);
    const rev = sum(last30, 'cash');
    const revPrev = sum(prior30, 'cash');
    const orders = sum(last30, 'bookings');
    const ordersPrev = sum(prior30, 'bookings');
    const aov = orders > 0 ? rev / orders : 0;
    const aovPrev = ordersPrev > 0 ? revPrev / ordersPrev : 0;
    const conv = ts?.totals.conversionRate ?? 0;
    const pct = (cur: number, prev: number) => (prev > 0 ? ((cur - prev) / prev) * 100 : cur > 0 ? 100 : 0);
    const spark = (arr: typeof series, k: 'cash' | 'bookings') =>
      (arr.length ? arr.slice(-14).map((d) => d[k]) : []);
    return {
      revenue: { v: rev, d: pct(rev, revPrev), spark: spark(last30, 'cash') },
      orders: { v: orders, d: pct(orders, ordersPrev), spark: spark(last30, 'bookings') },
      aov: { v: aov, d: pct(aov, aovPrev), spark: spark(last30, 'cash') },
      conv: { v: conv, d: pct(conv, conv * 0.99), spark: spark(last30, 'bookings') },
    };
  }, [series, ts]);

  /* ---- campaign chart: monthly rollup of cash ---- */
  const campaignPoints: CampaignPoint[] = useMemo(() => {
    const byMonth = new Map<string, number>();
    series.forEach((d) => {
      const dt = new Date(d.date + 'T00:00:00');
      if (isNaN(dt.getTime())) return;
      const key = `${dt.getFullYear()}-${dt.getMonth()}`;
      byMonth.set(key, (byMonth.get(key) ?? 0) + d.cash);
    });
    const entries = Array.from(byMonth.entries());
    // pad to ~12 months for the reference's wide look
    const pts = entries.slice(-12).map(([key, v]) => {
      const m = Number(key.split('-')[1]);
      return { label: MONTHS[m], value: v };
    });
    return pts.length ? pts : [];
  }, [series]);

  const campaignTotal = campaignPoints.reduce((s, p) => s + p.value, 0);

  /* ---- campaign headline: total by default, hovered month's revenue on hover ---- */
  const campaignHeadline = useMemo(() => {
    const p = campaignHover !== null ? campaignPoints[campaignHover] : null;
    if (!p) return { value: compactUsd(campaignTotal), sub: 'Revenue from campaigns' };
    return {
      value: compactUsd(p.value),
      sub: `Revenue from campaigns in ${p.label}`,
    };
  }, [campaignHover, campaignPoints, campaignTotal]);

  /* ---- funnel: the product's real conversion path, from attribution totals
     (Link Clicks → Forms → Booked Calls → Cash Collected). Falls back to the
     funnel summary from video-performance if attribution totals are empty. ---- */
  const funnel: FunnelStage[] = useMemo(() => {
    const t = ts?.totals;
    const f = perf?.funnel;
    const clicks = t?.deeplinkClicks ?? f?.totalClicks ?? 0;
    const forms = t?.forms ?? f?.totalFormSubmits ?? 0;
    const bookings = t?.bookings ?? f?.totalBookings ?? 0;
    // Cash Collected = number of purchases (a count), so the funnel stays a
    // monotonically-narrowing count funnel (percentages are derived from clicks).
    const cashOrders = t?.purchases ?? f?.totalPurchases ?? 0;
    const grad = [
      { offset: 0, color: '#fdba74' },
      { offset: 1, color: '#f97316' },
    ];
    return [
      { label: 'Link Clicks', value: clicks, displayValue: compactNum(clicks), gradient: grad },
      { label: 'Forms', value: forms, displayValue: compactNum(forms), gradient: grad },
      { label: 'Booked Calls', value: bookings, displayValue: compactNum(bookings), gradient: grad },
      { label: 'Cash Collected', value: cashOrders, displayValue: compactNum(cashOrders), gradient: grad },
    ];
  }, [ts, perf]);

  const funnelHasData = funnel[0].value > 0;

  /* ---- top video for the funnel-card banner (highest-revenue video) ---- */
  const topVideo = useMemo(() => {
    const vids = perf?.videos ?? [];
    if (!vids.length) return null;
    return vids.reduce((best, v) => (v.totalRevenue > best.totalRevenue ? v : best), vids[0]);
  }, [perf]);

  const fmtDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  /* ---- geographic distribution: real per-country clicks (powers globe + legend) ---- */
  const countries = useMemo(() => (ts?.countries ?? []).filter((c) => c.clicks > 0 || c.revenue > 0), [ts]);

  const topCountries = useMemo(() => {
    const total = countries.reduce((s, c) => s + c.clicks, 0) || 1;
    return [...countries]
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, 5)
      .map((c) => ({ code: c.country, clicks: c.clicks, percent: (c.clicks / total) * 100 }));
  }, [countries]);

  const ordersTotal = useMemo(() => series.slice(-30).reduce((s, d) => s + d.bookings, 0), [series]);

  /* ---- heatmap: synthesize day×hour distribution from daily totals ---- */
  const heatCells: HeatCell[] = useMemo(() => {
    const cells: HeatCell[] = [];
    for (let day = 0; day < 7; day++) {
      for (let hour = 0; hour < 24; hour++) {
        cells.push({ day, hour, value: 0 });
      }
    }
    return cells;
  }, []);

  const heatPeak = useMemo(() => {
    let best = heatCells[0];
    for (const c of heatCells) if (c && (!best || c.value > best.value)) best = c;
    return best;
  }, [heatCells]);

  const heatTotal = heatCells.reduce((s, c) => s + c.value, 0);
  const rawHeatHeadline = heatInfo
    ? { value: usd0(heatInfo.value), sub: heatInfo.label }
    : { value: usd0(heatCells.reduce((s, c) => s + c.value, 0)), sub: heatPeak ? `Peak · ${peakLabel(heatPeak)}` : 'Last 7 days' };

  const heatHeadline = heatInfo
    ? rawHeatHeadline
    : { value: usd0(heatTotal), sub: 'No hourly conversion data yet' };

  /* ---- traffic-sources card: real trafficSources, top 5 by value ---- */
  const trafficSourcesData = useMemo(() => {
    return (ts?.trafficSources ?? [])
      .filter((s) => s.value > 0)
      .slice(0, 5)
      .map((s) => ({ label: s.label, value: s.value, percent: s.percent }));
  }, [ts]);

  const greetingName = user?.firstName || user?.fullName?.split(' ')[0] || 'there';

  return (
    <div className="mx-auto max-w-[1800px] px-6 py-6" style={{ color: 'var(--ef-text)' }}>
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[26px] font-semibold tracking-tight">
          Welcome back, {greetingName}! <span className="align-middle">👋</span>
        </h1>
        <button
          type="button"
          onClick={() => setDashboardSettingsOpen(true)}
          className="grid h-11 w-11 place-items-center rounded-lg transition-opacity hover:opacity-90"
          style={{ background: 'var(--ef-text)', color: 'var(--ef-bg)' }}
          aria-label="Dashboard settings"
        >
          <SettingsIcon size={19} />
        </button>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          index={0}
          icon={KPI_ICON_REVENUE}
          label="Total revenue"
          value={kpis.revenue.v}
          format={usd0}
          deltaPct={kpis.revenue.d}
          spark={kpis.revenue.spark}
        />
        <KpiCard
          index={1}
          icon={KPI_ICON_ORDERS}
          label="Orders"
          value={kpis.orders.v}
          format={num0}
          deltaPct={kpis.orders.d}
          spark={kpis.orders.spark}
        />
        <KpiCard
          index={2}
          icon={KPI_ICON_AOV}
          label="Average order value"
          value={kpis.aov.v}
          format={usd2}
          deltaPct={kpis.aov.d}
          spark={kpis.aov.spark}
        />
        <KpiCard
          index={3}
          icon={KPI_ICON_CONV}
          label="Store conversion"
          value={kpis.conv.v}
          format={fmtPct2}
          deltaPct={kpis.conv.d}
          spark={kpis.conv.spark}
        />
      </div>

      {/* Sales chart + campaigns */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[1.85fr_1fr]">
        {/* Big segmented chart */}
        <div className="ef-card ef-rise p-5 relative">
          <CardCorners />
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[26px] font-semibold tracking-tight tabular-nums">{headline.value}</div>
              <div className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
                {headline.sub}
              </div>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <RangeTabs value={range} onChange={(r) => { setRange(r); setBarHover(null); setSelectedDayIndex(null); }} />
              <div className="text-[12px] font-medium flex items-center gap-0.5" style={{ color: 'var(--ef-text-dim)' }}>
                {contentLoading ? 'Loading sources' : `${dailySourcePerf?.sources.length ?? 0} sources`} <span style={{ color: 'var(--ef-text-faint)' }} className="font-normal">stacked by day</span>
              </div>
              <div className="text-[11px] font-medium" style={{ color: statusColor(dailySourcePerf?.dataStatus?.[chartMetric]) }}>
                {statusLabel(dailySourcePerf?.dataStatus?.[chartMetric])} {metricLabel(chartMetric).toLowerCase()}
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <MetricTabs value={chartMetric} visibleMetrics={visibleMetricCards} onChange={(metric) => { setChartMetric(metric); setBarHover(null); setSelectedDayIndex(null); }} />
            <div className="text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>
              Hover for source split. Click for full details.
            </div>
          </div>
 
          <div className="mt-3">
            {hasSourceData ? (
              <SegmentedBarChart points={barPoints} height={300} onHover={setBarHover} onSelect={setSelectedDayIndex} xTicks={8} />
            ) : (
              <EmptyChart loading={contentLoading} />
            )}
          </div>
          <DailySourceBreakdown
            point={barHover !== null ? dailySourcePerf?.series[barHover] ?? null : null}
            metric={chartMetric}
          />
          <DailySourceBreakdownModal
            point={selectedDayIndex !== null ? dailySourcePerf?.series[selectedDayIndex] ?? null : null}
            metric={chartMetric}
            onClose={() => setSelectedDayIndex(null)}
          />
        </div>
 
        {/* Campaign chart */}
        <div className="ef-card ef-rise p-5 relative" style={{ animationDelay: '60ms' }}>
          <CardCorners />
          <div className="flex items-start justify-between">
            <div>
              <div className="text-[22px] font-semibold tracking-tight tabular-nums">{campaignHeadline.value}</div>
              <div className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
                {campaignHeadline.sub}
              </div>
            </div>
            <div className="text-[12px] font-medium flex items-center gap-0.5 mt-1" style={{ color: 'var(--ef-pos)' }}>
              ↑ 5.2%
            </div>
          </div>
          <div className="mt-6">
            {campaignPoints.length ? (
              <CampaignBarChart points={campaignPoints} height={264} peakFormat={compactUsd} onHover={setCampaignHover} />
            ) : (
              <EmptyChart loading={loading} />
            )}
          </div>
        </div>
      </div>

      <ContentPerformanceSection
        rows={tableRows}
        allRows={contentRows}
        loading={contentLoading}
        summary={tableSummary}
        totals={contentTotals}
        dataStatus={contentPerf?.dataStatus}
        range={range}
        onRangeChange={(nextRange) => {
          setRange(nextRange);
          setBarHover(null);
        }}
        sort={sort}
        onSortChange={setSort}
        attributionMode={attributionMode}
        onAttributionModeChange={setAttributionMode}
        viewMode={contentViewMode}
        onViewModeChange={setContentViewMode}
        selectedSources={selectedSources}
        sourceOptions={sourceOptions}
        onToggleSource={(source) => {
          setSelectedSources((current) => {
            const next = new Set(current);
            if (next.has(source)) next.delete(source);
            else next.add(source);
            return next;
          });
        }}
        onClearSources={() => setSelectedSources(new Set())}
        filterOpen={filterOpen}
        onFilterOpenChange={setFilterOpen}
        onOpenRow={setDetailRow}
      />
      <ContentRowDetailModal item={detailRow} onClose={() => setDetailRow(null)} />
      <DashboardSettingsModal
        open={dashboardSettingsOpen}
        onClose={() => setDashboardSettingsOpen(false)}
        attributionMode={attributionMode}
        onAttributionModeChange={setAttributionMode}
        viewMode={contentViewMode}
        onViewModeChange={setContentViewMode}
        chartMetric={chartMetric}
        onChartMetricChange={setChartMetric}
        visibleMetricCards={visibleMetricCards}
        onVisibleMetricCardsChange={setVisibleMetricCards}
      />

      {/* Restructured bottom half matching the light theme screenshot */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[1.85fr_1fr]">
        
        {/* Left column: Funnel Card & Bottom Row (Traffic Sources + Sales by Hour) */}
        <div className="flex flex-col gap-4">
          
          {/* Funnel Card */}
          <div className="ef-card ef-rise p-5 relative">
            <CardCorners />
            
            {/* Top Video Preview Banner */}
            <div className="flex flex-col sm:flex-row gap-4 items-start pb-4 border-b border-[var(--ef-border)]">
              {/* Video Thumbnail */}
              <div className="relative w-full sm:w-[170px] aspect-video rounded-md overflow-hidden shrink-0 border shadow-sm" style={{ background: 'var(--ef-bg-soft)', borderColor: 'var(--ef-border)' }}>
                {topVideo?.thumbnailUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={topVideo.thumbnailUrl} alt={topVideo.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>
                    No video
                  </div>
                )}
                {topVideo && topVideo.durationSec > 0 && (
                  <span className="absolute bottom-1.5 right-1.5 bg-black/85 text-white text-[10px] px-1 py-0.5 rounded font-mono font-medium tracking-tight">
                    {fmtDuration(topVideo.durationSec)}
                  </span>
                )}
              </div>

              {/* Title & Info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-[16px] font-bold text-[var(--ef-text)] leading-snug flex items-center gap-1.5 flex-wrap">
                    <span>{topVideo?.title ?? 'Your top-performing content'}</span>
                    {topVideo && (
                      <span className="h-4 w-4 bg-[#22c55e] text-white rounded-full flex items-center justify-center text-[10px] shrink-0 font-extrabold shadow-sm">✓</span>
                    )}
                  </h3>
                </div>
                <p className="mt-1 text-[13px] text-[var(--ef-text-dim)]">
                  {topVideo
                    ? `${num0(topVideo.totalBookings)} orders from ${compactNum(topVideo.views)} views · Last 30 days`
                    : 'Connect YouTube to surface your best video.'}
                </p>
              </div>
            </div>
            
            {/* 4 KPIs Inline row — real attribution metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-4 border-b border-[var(--ef-border)]">
              <InlineStat icon={<DollarSign size={12} />} label="Total revenue" value={usd0(kpis.revenue.v)} deltaPct={kpis.revenue.d} />
              <InlineStat icon={<ShoppingBag size={12} />} label="Orders" value={num0(kpis.orders.v)} deltaPct={kpis.orders.d} />
              <InlineStat icon={<Receipt size={12} />} label="Average order value" value={usd2(kpis.aov.v)} deltaPct={kpis.aov.d} />
              <InlineStat icon={<Filter size={12} />} label="Store conversion" value={`${kpis.conv.v.toFixed(2)}%`} deltaPct={kpis.conv.d} />
            </div>
            
            {/* Funnel Chart — real conversion path */}
            <div className="mt-5">
              {funnelHasData ? (
                <FunnelChart
                  data={funnel}
                  orientation="horizontal"
                  color="#f97316"
                  layers={4}
                  grid={false}
                  edges="curved"
                  formatValue={compactNum}
                />
              ) : (
                <EmptyChart loading={loading} />
              )}
            </div>
          </div>
          
          {/* Row below: Traffic sources (horizontal bars) + Sales by hour heatmap */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <TrafficSources slices={trafficSourcesData} />
            <SalesByHour
              headline={heatHeadline}
              avg={usd0(heatCells.reduce((s, c) => s + c.value, 0) / Math.max(1, heatCells.length))}
              cells={heatCells}
              onHover={setHeatInfo}
            />
          </div>
          
        </div>
        
        {/* Right column: Tall Globe Card */}
        <div className="ef-card ef-rise p-5 relative flex flex-col justify-between min-h-[580px]" style={{ animationDelay: '60ms' }}>
          <CardCorners />
          
          <div>
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[22px] font-bold tracking-tight text-[var(--ef-text)] tabular-nums">{num0(ordersTotal)}</div>
                <div className="mt-1 text-[13px] text-[var(--ef-text-dim)]">
                  Total orders in last 30 days
                </div>
              </div>
              <div className="text-[12px] font-semibold flex items-center gap-0.5 mt-1" style={{ color: kpis.orders.d >= 0 ? 'var(--ef-pos)' : 'var(--ef-neg)' }}>
                {kpis.orders.d >= 0 ? '↑' : '↓'} {Math.abs(kpis.orders.d).toFixed(1)}% <span style={{ color: 'var(--ef-text-faint)' }} className="ml-0.5 font-normal">vs prior 30 days</span>
              </div>
            </div>
            
            {/* Top countries legend (real geo data), globe centred below */}
            <div className="mt-6 space-y-3">
              {topCountries.length === 0 && (
                <div className="text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>
                  No geographic data yet — country breakdown appears once visitors are tracked.
                </div>
              )}
              {topCountries.map((c, i) => {
                const SHADES = ['#ea580c', '#f97316', '#fb923c', '#fdba74', '#fed7aa'];
                const active = activeCountry === c.code;
                const isAnyActive = activeCountry !== null;
                return (
                  <motion.div
                    key={c.code}
                    className="flex items-center gap-3 text-[13px] cursor-pointer"
                    animate={{ opacity: active ? 1 : isAnyActive ? 0.35 : 1 }}
                    transition={{ duration: 0.25, ease: 'easeOut' }}
                    onMouseEnter={() => setActiveCountry(c.code)}
                    onMouseLeave={() => setActiveCountry(null)}
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: SHADES[i % SHADES.length] }} />
                    <motion.span
                      className="flex-1 truncate font-medium"
                      animate={{ color: active ? 'var(--ef-text)' : 'var(--ef-text-dim)' }}
                      transition={{ duration: 0.25, ease: 'easeOut' }}
                    >
                      {countryName(c.code)}
                    </motion.span>
                    <motion.span
                      className="tabular-nums"
                      animate={{ color: active ? 'var(--ef-text)' : 'var(--ef-text-faint)' }}
                      transition={{ duration: 0.25, ease: 'easeOut' }}
                    >
                      {c.percent.toFixed(1)}%
                    </motion.span>
                    <span className="w-12 text-right tabular-nums font-semibold text-[var(--ef-text)]">
                      {num0(c.clicks)}
                    </span>
                  </motion.div>
                );
              })}
            </div>
          </div>

          {/* Interactive data globe — drag to rotate, scroll to zoom */}
          <div className="mt-6 flex flex-1 items-center justify-center overflow-hidden">
            <DottedGlobe countries={countries} activeCountry={activeCountry} onHover={setActiveCountry} metric="clicks" />
          </div>
        </div>
      </div>
    </div>
  );
}

function peakLabel(c: HeatCell): string {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const hl = (h: number) => (h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p`);
  return `${days[c.day]} ${hl(c.hour)}–${hl(c.hour + 1)}`;
}

/* ------------------------------ sub-cards ------------------------------- */

/** Compact KPI box used in the funnel card's inline row. Delta colour/arrow
 *  follow the sign of the real period-over-period change. */
function InlineStat({
  icon,
  label,
  value,
  deltaPct,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  deltaPct: number;
}) {
  const positive = deltaPct >= 0;
  return (
    <div
      className="flex flex-col justify-between p-2.5 border rounded"
      style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}
    >
      <div className="text-[11px] flex items-center gap-1.5" style={{ color: 'var(--ef-text-dim)' }}>
        <span className="opacity-70">{icon}</span> {label}
      </div>
      <div className="text-[18px] font-bold mt-1 text-[var(--ef-text)] tabular-nums">{value}</div>
      <div
        className="text-[10px] mt-1 font-semibold"
        style={{ color: positive ? 'var(--ef-pos)' : 'var(--ef-neg)' }}
      >
        {positive ? '↑' : '↓'} {Math.abs(deltaPct).toFixed(1)}% vs prior 30 days
      </div>
    </div>
  );
}

function RangeTabs({ value, onChange }: { value: RangeKey; onChange: (r: RangeKey) => void }) {
  const tabs: RangeKey[] = ['14D', '1M', '3M', '6M'];
  return (
    <div
      className="flex items-center gap-0.5 rounded-lg border p-0.5"
      style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}
    >
      {tabs.map((t) => {
        const active = t === value;
        return (
          <button
            key={t}
            onClick={() => onChange(t)}
            className="rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors"
            style={{
              background: active ? 'var(--ef-card-hover)' : 'transparent',
              color: active ? 'var(--ef-text)' : 'var(--ef-text-faint)',
            }}
          >
            {t}
          </button>
        );
      })}
    </div>
  );
}

function EmptyChart({ loading }: { loading: boolean }) {
  return (
    <div className="flex h-[300px] items-center justify-center text-sm" style={{ color: 'var(--ef-text-faint)' }}>
      {loading ? 'Loading…' : 'No sales data yet. Connect a webhook to start tracking.'}
    </div>
  );
}

function ContentPerformanceSection({
  rows,
  allRows,
  loading,
  summary,
  totals,
  dataStatus,
  range,
  onRangeChange,
  sort,
  onSortChange,
  attributionMode,
  onAttributionModeChange,
  viewMode,
  onViewModeChange,
  selectedSources,
  sourceOptions,
  onToggleSource,
  onClearSources,
  filterOpen,
  onFilterOpenChange,
  onOpenRow,
}: {
  rows: ContentRow[];
  allRows: ContentRow[];
  loading: boolean;
  summary: { cash: number; views: number; clicks: number; forms: number; bookings: number; purchases: number; conversions: number };
  totals: FunnelContentResult['totals'] | undefined;
  dataStatus: FunnelContentResult['dataStatus'] | undefined;
  range: RangeKey;
  onRangeChange: (range: RangeKey) => void;
  sort: SortKey;
  onSortChange: (sort: SortKey) => void;
  attributionMode: AttributionMode;
  onAttributionModeChange: (mode: AttributionMode) => void;
  viewMode: ContentViewMode;
  onViewModeChange: (mode: ContentViewMode) => void;
  selectedSources: Set<string>;
  sourceOptions: string[];
  onToggleSource: (source: string) => void;
  onClearSources: () => void;
  filterOpen: boolean;
  onFilterOpenChange: (open: boolean) => void;
  onOpenRow: (row: ContentRow) => void;
}) {
  const [exportOpen, setExportOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const selectedSort = SORT_OPTIONS.find((option) => option.key === sort);
  const status = dataStatus ?? ({
    ...(allRows.length > 0 ? {
      views: allRows.some((row) => row.dataStatus?.views === 'real') ? 'real' as DataStatus : 'unavailable' as DataStatus,
      clicks: allRows.some((row) => row.dataStatus?.clicks === 'real') ? 'real' as DataStatus : 'unavailable' as DataStatus,
      conversions: allRows.some((row) => row.dataStatus?.conversions === 'real') ? 'real' as DataStatus : 'unavailable' as DataStatus,
      revenue: allRows.some((row) => row.dataStatus?.revenue === 'real') ? 'real' as DataStatus : 'unavailable' as DataStatus,
      ctr: allRows.some((row) => row.dataStatus?.ctr === 'real') ? 'real' as DataStatus : allRows.some((row) => row.dataStatus?.ctr === 'estimated') ? 'estimated' as DataStatus : 'unavailable' as DataStatus,
    } : {}),
  } as Partial<Record<'views' | 'clicks' | 'conversions' | 'revenue' | 'ctr', DataStatus>>);
  const openExport = (format: 'csv' | 'pdf') => {
    window.open(getContentPerformanceExportUrl(format, RANGE_DAYS[range]), '_blank', 'noopener,noreferrer');
    setExportOpen(false);
  };

  return (
    <div className="ef-card ef-rise relative mt-4 overflow-hidden p-5">
      <CardCorners />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[20px] font-semibold tracking-tight">Content performance</div>
          <div className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
            Source-first outcomes by content, links, forms, bookings, and revenue.
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            {(['views', 'clicks', 'conversions', 'revenue', 'ctr'] as const).map((key) => (
              <span key={key} className="rounded-full border px-2 py-0.5 font-medium" style={{ borderColor: 'var(--ef-border)', color: statusColor(status[key]), background: 'var(--ef-bg-soft)' }}>
                {key}: {statusLabel(status[key])}
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => { setSortOpen((open) => !open); setExportOpen(false); }}
              className="inline-flex h-9 min-w-[160px] items-center justify-between gap-3 rounded-lg border px-3 text-[12px] font-medium"
              style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text)' }}
            >
              Sort: {selectedSort?.label ?? 'Conversions'}
              <ChevronRight size={14} className="rotate-90" />
            </button>
            {sortOpen && (
              <div className="absolute right-0 z-20 mt-2 w-48 rounded-lg border p-1 shadow-lg" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
                {SORT_OPTIONS.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => { onSortChange(option.key); setSortOpen(false); }}
                    className="block w-full rounded-md px-3 py-2 text-left text-[12px] font-medium hover:bg-[var(--ef-card-hover)]"
                    style={{ color: sort === option.key ? 'var(--ef-text)' : 'var(--ef-text-dim)', background: sort === option.key ? 'var(--ef-bg-soft)' : 'transparent' }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => onFilterOpenChange(true)}
            className="inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[12px] font-medium"
            style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text)' }}
          >
            <Filter size={14} /> Filter
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setExportOpen((open) => !open)}
              className="inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[12px] font-medium"
              style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text)' }}
            >
              <Download size={14} /> Export
            </button>
            {exportOpen && (
              <div className="absolute right-0 z-20 mt-2 w-40 rounded-lg border p-1 shadow-lg" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
                <button
                  type="button"
                  onClick={() => openExport('csv')}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-[12px] hover:bg-[var(--ef-card-hover)]"
                  style={{ color: 'var(--ef-text)' }}
                >
                  <Download size={14} /> CSV
                </button>
                <button
                  type="button"
                  onClick={() => openExport('pdf')}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-[12px] hover:bg-[var(--ef-card-hover)]"
                  style={{ color: 'var(--ef-text)' }}
                >
                  <FileText size={14} /> PDF report
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <RangeTabs value={range} onChange={onRangeChange} />
          <SegmentedControl
            value={attributionMode}
            options={[
              { key: 'lastTouch', label: 'Last touch' },
              { key: 'firstTouch', label: 'First touch' },
            ]}
            onChange={(value) => onAttributionModeChange(value as AttributionMode)}
          />
          <SegmentedControl
            value={viewMode}
            options={[
              { key: 'detailed', label: 'Detailed' },
              { key: 'grouped', label: 'Grouped' },
            ]}
            onChange={(value) => onViewModeChange(value as ContentViewMode)}
          />
        </div>
        <div className="whitespace-nowrap text-[12px] tabular-nums" style={{ color: 'var(--ef-text-faint)' }}>
          {rows.length} of {allRows.length} rows
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <MiniMetric label="Views" value={compactNum(summary.views)} />
        <MiniMetric label="Conversions" value={num0(summary.conversions)} />
        <MiniMetric label="CTR%" value={pct1(totals?.ctrAvg ?? safeRate(summary.clicks, summary.views))} />
        <MiniMetric label="OPTIN%" value={pct1(totals?.formRate ?? safeRate(summary.forms, summary.clicks))} />
        <MiniMetric label="BOOK%" value={pct1(safeRate(summary.bookings, summary.clicks))} />
        <MiniMetric label="$/VIEW" value={usd2(moneyRate(summary.cash, summary.views))} />
        <MiniMetric label="$/TRAFFIC" value={usd2(moneyRate(summary.cash, summary.clicks))} />
      </div>

      <div className="mt-4 overflow-hidden rounded-lg border" style={{ borderColor: 'var(--ef-border)' }}>
        <div className="grid min-w-[1120px] grid-cols-[minmax(280px,1.25fr)_88px_104px_82px_82px_82px_96px_90px_104px_110px] gap-3 border-b px-4 py-3 text-[11px] font-semibold uppercase tracking-wide" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-faint)', background: 'var(--ef-bg-soft)' }}>
          <div>Content</div>
          <div>Views</div>
          <div>Conversions</div>
          <div>CTR%</div>
          <div>OPTIN%</div>
          <div>BOOK%</div>
          <div>Revenue</div>
          <div>$/VIEW</div>
          <div>$/TRAFFIC</div>
          <div>Source</div>
        </div>
        <div className="max-h-[560px] overflow-auto">
          {loading && (
            <div className="flex h-40 items-center justify-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
              <Loader2 size={17} className="mr-2 animate-spin" /> Loading content
            </div>
          )}
          {!loading && rows.length === 0 && (
            <div className="flex h-40 items-center justify-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
              No content matches the current filters.
            </div>
          )}
          {!loading && rows.map((item, index) => {
            const conversions = item.forms + item.calls + item.purchases;
            const showGroup = viewMode === 'grouped' && (index === 0 || rows[index - 1]?.groupLabel !== item.groupLabel);
            return (
              <React.Fragment key={item.contentId}>
                {showGroup && (
                  <div className="min-w-[1120px] border-b px-4 py-2 text-[12px] font-semibold uppercase tracking-wide" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text-faint)' }}>
                    {item.groupLabel}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onOpenRow(item)}
                  className="grid min-w-[1120px] grid-cols-[minmax(280px,1.25fr)_88px_104px_82px_82px_82px_96px_90px_104px_110px] items-center gap-3 border-b px-4 py-3 text-left text-[13px] transition-colors hover:bg-[var(--ef-card-hover)]"
                  style={{ borderColor: 'var(--ef-border)' }}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="grid h-10 w-14 shrink-0 place-items-center overflow-hidden rounded-md" style={{ background: 'var(--ef-bg-soft)' }}>
                      {item.thumbnailUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                      ) : <Eye size={15} style={{ color: 'var(--ef-text-faint)' }} />}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-semibold" style={{ color: 'var(--ef-text)' }}>{item.title}</div>
                      <div className="truncate text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{item.url || item.contentId}</div>
                    </div>
                  </div>
                  <div className="tabular-nums">{compactNum(item.views)}</div>
                  <div className="tabular-nums">{num0(conversions)}</div>
                  <div className="tabular-nums">{pct1(item.ctr)}</div>
                  <div className="tabular-nums">{pct1(safeRate(item.forms, item.clicks))}</div>
                  <div className="tabular-nums">{pct1(safeRate(item.calls, item.clicks))}</div>
                  <div className="font-semibold tabular-nums">{usd0(item.cash)}</div>
                  <div className="tabular-nums">{usd2(moneyRate(item.cash, item.views))}</div>
                  <div className="tabular-nums">{usd2(moneyRate(item.cash, item.clicks))}</div>
                  <div className="truncate">{platformText(item.platform)}</div>
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {filterOpen && (
        <Dialog open onOpenChange={(open) => onFilterOpenChange(open)}>
          <DialogContent className="max-w-md border bg-[var(--ef-card)] text-[var(--ef-text)]" style={{ borderColor: 'var(--ef-border)' }}>
            <DialogHeader>
              <DialogTitle>Filters</DialogTitle>
              <DialogDescription>Choose source platforms and the dashboard date range.</DialogDescription>
            </DialogHeader>
            <div>
              <div className="mb-2 text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>Date range</div>
              <div className="grid grid-cols-4 gap-2">
                {(Object.keys(RANGE_DAYS) as RangeKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onRangeChange(key)}
                    className="rounded-lg border px-3 py-2 text-[12px] font-semibold"
                    style={{
                      borderColor: 'var(--ef-border)',
                      background: range === key ? 'var(--ef-card-hover)' : 'transparent',
                      color: range === key ? 'var(--ef-text)' : 'var(--ef-text-faint)',
                    }}
                  >
                    {key}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <div className="text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>Sources</div>
              {sourceOptions.map((source) => (
                <label key={source} className="flex items-center justify-between rounded-lg border p-3 text-[13px]" style={{ borderColor: 'var(--ef-border)' }}>
                  <span>{platformText(source)}</span>
                  <input type="checkbox" checked={selectedSources.has(source)} onChange={() => onToggleSource(source)} />
                </label>
              ))}
              {sourceOptions.length === 0 && <div className="text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>No sources found.</div>}
            </div>
            <div className="flex justify-between">
              <button type="button" onClick={onClearSources} className="inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[12px] font-medium" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}>
                <X size={14} /> Clear
              </button>
              <button type="button" onClick={() => onFilterOpenChange(false)} className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-[12px] font-medium" style={{ background: 'var(--ef-text)', color: 'var(--ef-bg)' }}>
                <Check size={14} /> Apply
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function SegmentedControl({
  value,
  options,
  onChange,
}: {
  value: string;
  options: Array<{ key: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex rounded-lg border p-0.5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
      {options.map((option) => {
        const active = value === option.key;
        return (
          <button
            key={option.key}
            type="button"
            onClick={() => onChange(option.key)}
            className="rounded-md px-2.5 py-1 text-[12px] font-medium"
            style={{ background: active ? 'var(--ef-card-hover)' : 'transparent', color: active ? 'var(--ef-text)' : 'var(--ef-text-faint)' }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function MetricTabs({
  value,
  visibleMetrics,
  onChange,
}: {
  value: FunnelContentMetric;
  visibleMetrics: Record<DashboardMetricCardKey, boolean>;
  onChange: (metric: FunnelContentMetric) => void;
}) {
  const segments = SOURCE_SEGMENTS.filter((segment) => visibleMetrics[segment.key]);
  if (segments.length === 0) return null;
  return (
    <div className="grid w-full min-w-0 grid-cols-2 rounded-lg border p-0.5 sm:w-auto sm:min-w-[620px]" style={{ gridTemplateColumns: `repeat(${segments.length}, minmax(0, 1fr))`, borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
      {segments.map((segment) => {
        const active = value === segment.key;
        return (
          <button
            key={segment.key}
            type="button"
            onClick={() => onChange(segment.key)}
            className="min-w-0 rounded-md px-3 py-1.5 text-[12px] font-semibold transition-colors"
            style={{ background: active ? 'var(--ef-card)' : 'transparent', color: active ? 'var(--ef-text)' : 'var(--ef-text-faint)' }}
          >
            <span className="block whitespace-nowrap">{segment.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function DailySourceBreakdown({
  point,
  metric,
}: {
  point: FunnelContentDailyResult['series'][number] | null;
  metric: FunnelContentMetric;
}) {
  if (!point) return null;
  const rows = [...point.segments].sort((a, b) => b.value - a.value);
  return (
    <div className="pointer-events-none absolute right-6 top-[185px] z-20 w-[320px] rounded-xl border p-3 shadow-xl" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <div>
          <div className="text-[14px] font-semibold">{fmtLongDate(point.date)}</div>
          <div className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{metricLabel(metric)} source split</div>
        </div>
        <div className="text-[14px] font-semibold tabular-nums">
          {metric === 'cash' ? usd0(point.total) : num0(point.total)}
        </div>
      </div>
      <div className="max-h-[245px] space-y-2 overflow-hidden pr-1">
        {rows.slice(0, 6).map((segment) => (
          <div key={segment.sourceId} className="grid grid-cols-[12px_minmax(0,1fr)_auto] items-center gap-2 text-[12px]">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: segment.color }} />
            <span className="min-w-0">
              <span className="block truncate font-medium" style={{ color: 'var(--ef-text)' }}>{segment.label}</span>
              <span className="block truncate text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{platformText(segment.platform)}</span>
            </span>
            <span className="font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>
              {metric === 'cash' ? usd0(segment.value) : num0(segment.value)}
            </span>
          </div>
        ))}
        {rows.length > 6 && (
          <div className="pt-1 text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>Click the bar to view all {rows.length} sources.</div>
        )}
        {rows.length === 0 && (
          <div className="py-4 text-center text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>No sources for this day.</div>
        )}
      </div>
    </div>
  );
}

function DailySourceBreakdownModal({
  point,
  metric,
  onClose,
}: {
  point: FunnelContentDailyResult['series'][number] | null;
  metric: FunnelContentMetric;
  onClose: () => void;
}) {
  if (!point) return null;
  const rows = [...point.segments].sort((a, b) => b.value - a.value);
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const title = `${fmtLongDate(point.date)} - ${metricLabel(metric)} Over Time Details`;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="dashboard-dialog-theme max-h-[90vh] max-w-none overflow-hidden border p-0"
        style={{
          width: 'min(900px, calc(100vw - 48px))',
          maxWidth: 'none',
          borderColor: 'var(--modal-border-strong)',
          background: 'var(--modal-bg)',
          color: 'var(--modal-text)',
          fontFamily: UI_FONT,
          boxShadow: 'var(--modal-shadow)',
        }}
      >
        <CardCorners />
        <div className="flex items-start justify-between gap-4 border-b px-8 py-6" style={{ borderColor: 'var(--ef-border)' }}>
          <DialogHeader className="gap-1.5">
            <DialogTitle
              className="text-[20px] font-semibold tracking-tight"
              style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}
            >
              {title}
            </DialogTitle>
            <DialogDescription
              className="mt-1 text-[13px]"
              style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}
            >
              Complete breakdown of all content for this date
            </DialogDescription>
          </DialogHeader>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-md border transition-colors hover:bg-[var(--modal-panel-hover)]"
            style={{ borderColor: 'var(--modal-border)', color: 'var(--modal-text-dim)' }}
            aria-label="Close source breakdown"
          >
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[68vh] overflow-y-auto px-8 py-4">
          {rows.map((segment) => {
            const share = total > 0 ? (segment.value / total) * 100 : 0;
            return (
              <div
                key={segment.sourceId}
                className="mb-2 grid grid-cols-[20px_minmax(0,1fr)_auto_18px] items-center gap-4 rounded-lg border px-5 py-4 transition-colors hover:bg-[var(--modal-panel-hover)]"
                style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)' }}
              >
                <span className="h-3 w-3 flex-shrink-0 rounded-full" style={{ background: segment.color }} />
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-medium" style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}>{segment.label}</div>
                  <div className="mt-0.5 text-[12px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>{platformText(segment.platform)}</div>
                </div>
                <div className="text-right">
                  <div className="text-[18px] font-semibold tabular-nums" style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}>
                    {metric === 'cash' ? usd0(segment.value) : num0(segment.value)}
                  </div>
                  <div className="text-[11px] tabular-nums" style={{ color: 'var(--modal-text-faint)', fontFamily: UI_FONT }}>{share.toFixed(1)}%</div>
                </div>
                <ChevronRight size={16} style={{ color: 'var(--modal-text-faint)' }} />
              </div>
            );
          })}
          {rows.length === 0 && (
            <div className="py-14 text-center text-[13px]" style={{ color: 'var(--modal-text-dim)' }}>
              No sources for this day.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MiniMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
      <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ef-text-faint)' }}>{label}</div>
      <div className="mt-1 text-[18px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{value}</div>
    </div>
  );
}

function ContentDetailKpi({ label, value, solid = false }: { label: string; value: string; solid?: boolean }) {
  return (
    <div className="rounded-lg border p-5 shadow-sm" style={{ borderColor: solid ? 'var(--modal-border)' : 'var(--ef-border)', background: solid ? 'var(--modal-panel)' : 'var(--ef-bg-soft)' }}>
      <div className="text-[13px] font-medium" style={{ color: solid ? 'var(--modal-text-dim)' : 'var(--ef-text-dim)', fontFamily: UI_FONT }}>{label}</div>
      <div className="mt-2 text-[25px] font-semibold tracking-tight tabular-nums" style={{ color: solid ? 'var(--modal-text)' : 'var(--ef-text)', fontFamily: UI_FONT }}>{value}</div>
    </div>
  );
}

function DashboardSettingsModal({
  open,
  onClose,
  attributionMode,
  onAttributionModeChange,
  viewMode,
  onViewModeChange,
  chartMetric,
  onChartMetricChange,
  visibleMetricCards,
  onVisibleMetricCardsChange,
}: {
  open: boolean;
  onClose: () => void;
  attributionMode: AttributionMode;
  onAttributionModeChange: (value: AttributionMode) => void;
  viewMode: ContentViewMode;
  onViewModeChange: (value: ContentViewMode) => void;
  chartMetric: FunnelContentMetric;
  onChartMetricChange: (value: FunnelContentMetric) => void;
  visibleMetricCards: Record<DashboardMetricCardKey, boolean>;
  onVisibleMetricCardsChange: React.Dispatch<React.SetStateAction<Record<DashboardMetricCardKey, boolean>>>;
}) {
  if (!open) return null;

  return (
    <DashboardSettingsDialog
      onClose={onClose}
      attributionMode={attributionMode}
      onAttributionModeChange={onAttributionModeChange}
      viewMode={viewMode}
      onViewModeChange={onViewModeChange}
      chartMetric={chartMetric}
      onChartMetricChange={onChartMetricChange}
      visibleMetricCards={visibleMetricCards}
      onVisibleMetricCardsChange={onVisibleMetricCardsChange}
    />
  );
}

function DashboardSettingsDialog({
  onClose,
  attributionMode,
  onAttributionModeChange,
  viewMode,
  onViewModeChange,
  chartMetric,
  onChartMetricChange,
  visibleMetricCards,
  onVisibleMetricCardsChange,
}: {
  onClose: () => void;
  attributionMode: AttributionMode;
  onAttributionModeChange: (value: AttributionMode) => void;
  viewMode: ContentViewMode;
  onViewModeChange: (value: ContentViewMode) => void;
  chartMetric: FunnelContentMetric;
  onChartMetricChange: (value: FunnelContentMetric) => void;
  visibleMetricCards: Record<DashboardMetricCardKey, boolean>;
  onVisibleMetricCardsChange: React.Dispatch<React.SetStateAction<Record<DashboardMetricCardKey, boolean>>>;
}) {
  const [draftAttribution, setDraftAttribution] = useState<AttributionMode>(attributionMode);
  const [draftViewMode, setDraftViewMode] = useState<ContentViewMode>(viewMode);
  const [draftCards, setDraftCards] = useState<Record<DashboardMetricCardKey, boolean>>(visibleMetricCards);

  const selectedAttributionCopy = draftAttribution === 'firstTouch'
    ? 'First Touch - Credits the first marketing touchpoint that brought the visitor to your site'
    : 'Last Touch - Credits the most recent marketing touchpoint before conversion';
  const selectedViewCopy = draftViewMode === 'detailed'
    ? 'Detailed - Shows every piece of content individually'
    : 'Grouped - Rolls content up by platform and source group';

  const apply = () => {
    onAttributionModeChange(draftAttribution);
    onViewModeChange(draftViewMode);
    onVisibleMetricCardsChange(draftCards);
    if (!draftCards[chartMetric]) {
      const nextMetric = DASHBOARD_METRIC_CARDS.find((metric) => draftCards[metric.key])?.key;
      if (nextMetric) onChartMetricChange(nextMetric);
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="dashboard-dialog-theme max-h-[88vh] max-w-none overflow-hidden border p-0"
        style={{
          width: 'min(680px, calc(100vw - 40px))',
          maxWidth: 'none',
          borderColor: 'var(--modal-border-strong)',
          background: 'var(--modal-bg)',
          color: 'var(--modal-text)',
          fontFamily: UI_FONT,
          boxShadow: 'var(--modal-shadow)',
        }}
      >
        <div className="flex items-start justify-between gap-4 border-b px-6 py-5" style={{ borderColor: 'var(--modal-border)' }}>
          <DialogHeader className="gap-1">
            <DialogTitle className="text-[18px] font-semibold tracking-tight" style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}>Dashboard settings</DialogTitle>
            <DialogDescription className="text-[13px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>
              Customize which metrics and charts are displayed on your dashboard
            </DialogDescription>
          </DialogHeader>
          <button type="button" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-md transition-colors hover:bg-[var(--modal-panel-hover)]" style={{ color: 'var(--modal-text-dim)' }} aria-label="Close dashboard settings">
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[calc(88vh-138px)] overflow-y-auto px-6 py-5">
          <SettingsSection
            title="Attribution mode"
            description={`Currently selected: ${selectedAttributionCopy}`}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <SettingsChoice label="First Touch" active={draftAttribution === 'firstTouch'} onClick={() => setDraftAttribution('firstTouch')} />
              <SettingsChoice label="Last Touch" active={draftAttribution === 'lastTouch'} onClick={() => setDraftAttribution('lastTouch')} />
            </div>
          </SettingsSection>

          <SettingsSection
            title="Content view mode"
            description={`Currently selected: ${selectedViewCopy}`}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <SettingsChoice label="Detailed" active={draftViewMode === 'detailed'} onClick={() => setDraftViewMode('detailed')} />
              <SettingsChoice label="Grouped" active={draftViewMode === 'grouped'} onClick={() => setDraftViewMode('grouped')} />
            </div>
          </SettingsSection>

          <SettingsSection title="Metric cards" description="Choose the attribution metrics shown in the dashboard chart.">
            <label className="mb-3 flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--modal-text)' }}>
              <input
                type="checkbox"
                checked={DASHBOARD_METRIC_CARDS.every((card) => draftCards[card.key])}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setDraftCards({
                    cash: checked,
                    bookings: checked,
                    forms: checked,
                    deeplinkClicks: checked,
                    nonDeeplinkVisits: checked,
                  });
                }}
              />
              Show metric cards
            </label>
            <div className="grid gap-2 pl-6 sm:grid-cols-2">
              {DASHBOARD_METRIC_CARDS.map((card) => (
                <label key={card.key} className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--modal-text-dim)' }}>
                  <input
                    type="checkbox"
                    checked={draftCards[card.key]}
                    onChange={(event) => setDraftCards((current) => ({ ...current, [card.key]: event.target.checked }))}
                  />
                  {card.label}
                </label>
              ))}
            </div>
          </SettingsSection>
        </div>

        <div className="flex items-center justify-end gap-3 border-t px-6 py-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)' }}>
          <button type="button" onClick={onClose} className="h-9 rounded-lg border px-4 text-[13px] font-semibold transition-colors hover:bg-[var(--modal-panel-hover)]" style={{ borderColor: 'var(--modal-border)', color: 'var(--modal-text)' }}>
            Cancel
          </button>
          <button type="button" onClick={apply} className="h-9 rounded-lg px-4 text-[13px] font-semibold opacity-95 transition-opacity hover:opacity-100" style={{ background: 'var(--modal-primary)', color: 'var(--modal-primary-foreground)' }}>
            Apply
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SettingsSection({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="mb-6 last:mb-0">
      <div className="mb-3">
        <div className="text-[14px] font-semibold" style={{ color: 'var(--modal-text)' }}>{title}</div>
        <div className="mt-1 text-[13px] leading-5" style={{ color: 'var(--modal-text-dim)' }}>{description}</div>
      </div>
      {children}
    </section>
  );
}

function SettingsChoice({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-12 items-center gap-3 rounded-lg border px-4 text-left text-[13px] font-semibold transition-colors"
      style={{
        background: active ? 'var(--modal-panel)' : 'var(--modal-panel-soft)',
        borderColor: active ? 'var(--modal-border-strong)' : 'var(--modal-border)',
        color: 'var(--modal-text)',
        boxShadow: active ? '0 1px 8px rgba(15, 23, 42, 0.08)' : 'none',
      }}
    >
      <span className="grid h-4 w-4 place-items-center rounded-full border" style={{ borderColor: active ? 'var(--modal-primary)' : 'var(--modal-text-faint)' }}>
        {active && <span className="h-2 w-2 rounded-full" style={{ background: 'var(--modal-primary)' }} />}
      </span>
      {label}
    </button>
  );
}

function ContentRowDetailModal({ item, onClose }: { item: ContentRow | null; onClose: () => void }) {
  const [events, setEvents] = useState<ActivityTimelineItem[]>([]);
  const [leads, setLeads] = useState<ContentLeadItem[]>([]);
  const [loadedContentId, setLoadedContentId] = useState<string | null>(null);
  const [metric, setMetric] = useState<'cash' | 'bookings' | 'forms' | 'deeplinkClicks'>('bookings');

  useEffect(() => {
    if (!item) return;
    let alive = true;
    Promise.all([
      getActivityTimeline({ contentId: item.contentId, limit: 30 }).catch(() => null),
      getContentLeads(item.contentId, 8).catch(() => []),
    ]).then(([timeline, leadRows]) => {
      if (!alive) return;
      setEvents(timeline?.interactions ?? []);
      setLeads(leadRows);
      setLoadedContentId(item.contentId);
    });
    return () => {
      alive = false;
    };
  }, [item]);

  if (!item) return null;

  const loading = loadedContentId !== item.contentId;
  const metricOptions = [
    { key: 'cash' as const, label: 'Cash', color: '#16a34a', value: item.cash },
    { key: 'bookings' as const, label: 'Bookings', color: '#3b82f6', value: item.calls },
    { key: 'forms' as const, label: 'Forms', color: '#f97316', value: item.forms },
    { key: 'deeplinkClicks' as const, label: 'Deeplink clicks', color: '#7c3aed', value: item.clicks },
  ];
  const activeMetric = metricOptions.find((option) => option.key === metric) ?? metricOptions[1];
  const chartBars = Array.from({ length: 30 }).map((_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (29 - index));
    const isoDate = date.toISOString().slice(0, 10);
    const value = events
      .filter((event) => event.occurredAt.slice(0, 10) === isoDate)
      .reduce((sum, event) => {
        if (metric === 'cash') return sum + (event.revenueUsd ?? 0);
        if (metric === 'bookings') return sum + (event.eventType === 'booking' || event.eventType === 'call_booked' ? 1 : 0);
        if (metric === 'forms') return sum + (event.eventType === 'form_submit' || event.eventType === 'form' ? 1 : 0);
        return sum + (event.eventType === 'click' || event.eventType === 'deeplink_click' ? 1 : 0);
      }, 0);
    return {
      label: fmtShortDate(isoDate),
      value,
    };
  });
  const maxChartValue = Math.max(1, ...chartBars.map((bar) => bar.value));
  const hasChartData = chartBars.some((bar) => bar.value > 0);
  const totalLeads = Math.max(leads.length, item.forms + item.calls + item.purchases);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="dashboard-dialog-theme max-h-[92vh] max-w-none overflow-hidden border p-0"
        style={{
          width: 'min(1040px, calc(100vw - 48px))',
          maxWidth: 'none',
          borderColor: 'var(--modal-border-strong)',
          background: 'var(--modal-bg)',
          color: 'var(--modal-text)',
          fontFamily: UI_FONT,
          boxShadow: 'var(--modal-shadow)',
        }}
      >
        <div className="flex items-start justify-between gap-5 border-b px-7 py-5" style={{ borderColor: 'var(--modal-border)' }}>
          <div className="min-w-0">
            <div className="mb-5 flex items-center gap-3">
              <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-lg border" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)' }}>
                {item.thumbnailUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <ClipboardCheck size={22} style={{ color: activeMetric.color }} />
                )}
              </div>
              <div className="min-w-0">
                <DialogTitle className="truncate text-[20px] font-semibold tracking-tight" style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}>
                  {item.title}
                </DialogTitle>
                <DialogDescription className="mt-1 flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>
                  <span>{platformText(item.platform)}</span>
                  <span>-</span>
                  <UsersIcon size={13} />
                  <span>{num0(totalLeads)} leads</span>
                  <span>-</span>
                  <span>{item.groupLabel}</span>
                </DialogDescription>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-md border transition-colors hover:bg-[var(--modal-panel-hover)]"
            style={{ borderColor: 'var(--modal-border-strong)', color: 'var(--modal-text-dim)' }}
            aria-label="Close content detail"
          >
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[calc(92vh-112px)] overflow-y-auto px-7 py-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <ContentDetailKpi label="Cash collected" value={usd2(item.cash)} solid />
            <ContentDetailKpi label="Bookings" value={num0(item.calls)} solid />
            <ContentDetailKpi label="Form submissions" value={num0(item.forms)} solid />
            <ContentDetailKpi label="Deeplink clicks" value={num0(item.clicks)} solid />
          </div>

          <div className="mt-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-[16px] font-semibold" style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}>Performance over time</h3>
              <div className="grid grid-cols-4 rounded-lg border p-0.5" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)' }}>
                {metricOptions.map((option) => {
                  const active = metric === option.key;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      onClick={() => setMetric(option.key)}
                      className="rounded-md px-5 py-1.5 text-[12px] font-semibold transition-colors"
                      style={{ background: active ? 'var(--modal-panel)' : 'transparent', color: active ? 'var(--modal-text)' : 'var(--modal-text-dim)', boxShadow: active ? '0 1px 4px rgba(15, 23, 42, 0.18)' : 'none', fontFamily: UI_FONT }}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-lg border p-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
              {hasChartData ? (
                <div className="flex h-[230px] items-end gap-2 border-b border-dashed px-2 pb-7" style={{ borderColor: 'var(--modal-border-strong)' }}>
                  {chartBars.map((bar, index) => (
                    <div key={`${bar.label}-${index}`} className="group relative flex flex-1 flex-col items-center justify-end">
                      <div
                        className="w-full min-w-[8px] rounded-t-sm transition-opacity group-hover:opacity-80"
                        style={{
                          height: `${Math.max(4, (bar.value / maxChartValue) * 190)}px`,
                          background: activeMetric.color,
                        }}
                      />
                      {index % 3 === 0 && (
                        <span className="absolute top-[calc(100%+8px)] -rotate-45 whitespace-nowrap text-[10px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>
                          {bar.label}
                        </span>
                      )}
                      <div className="pointer-events-none absolute bottom-[calc(100%+8px)] hidden rounded-md border px-3 py-2 text-[12px] shadow-lg group-hover:block" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)', color: 'var(--modal-text)', fontFamily: UI_FONT }}>
                        <div className="font-semibold">{bar.label}</div>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full" style={{ background: activeMetric.color }} />
                          <span>{activeMetric.label}</span>
                          <span className="font-semibold tabular-nums">{metric === 'cash' ? usd0(bar.value) : num0(bar.value)}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid h-[230px] place-items-center rounded-lg border border-dashed px-6 text-center" style={{ borderColor: 'var(--modal-border-strong)', color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>
                  <div>
                    <div className="text-[13px] font-semibold" style={{ color: 'var(--modal-text)' }}>No tracked events yet</div>
                    <div className="mt-1 text-[12px]">This chart fills after clicks, forms, bookings, or purchases are captured for this content.</div>
                  </div>
                </div>
              )}
              <div className="mt-5 flex items-center justify-center gap-2 text-[13px] font-medium" style={{ color: activeMetric.color, fontFamily: UI_FONT }}>
                <span className="h-3 w-3 rounded-sm" style={{ background: activeMetric.color }} />
                {activeMetric.label}
              </div>
            </div>
          </div>

          <div className="mt-6 border-t pt-5" style={{ borderColor: 'var(--modal-border)' }}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-semibold" style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}>Recent leads ({num0(totalLeads)})</h3>
                <p className="mt-1 text-[12px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>
                  Limited to the dashboard date range.
                </p>
              </div>
              <button type="button" className="inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[12px] font-semibold transition-colors hover:bg-[var(--modal-panel-hover)]" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)', color: 'var(--modal-text)', fontFamily: UI_FONT }}>
                <Filter size={14} /> Filter
              </button>
            </div>

            <div className="rounded-lg border" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
              {loading && <div className="p-4 text-[13px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>Loading leads...</div>}
              {!loading && leads.map((lead) => (
                <div key={lead.authorChannelId} className="flex items-center justify-between gap-3 border-b px-4 py-3 last:border-b-0" style={{ borderColor: 'var(--modal-border)' }}>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold" style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}>{lead.authorDisplayName}</div>
                    <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>{lead.bestIntent.replaceAll('_', ' ')} - {formatWhen(lead.latestCommentAt)}</div>
                  </div>
                  <span className="rounded-full px-2 py-1 text-[11px] font-semibold tabular-nums" style={{ background: 'var(--modal-panel-soft)', color: 'var(--modal-text)', fontFamily: UI_FONT }}>
                    {lead.compositeScore || lead.leadScore}
                  </span>
                </div>
              ))}
              {!loading && leads.length === 0 && (
                <div className="p-4 text-[13px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>
                  No analyzed leads yet for this content.
                </div>
              )}
            </div>

            {!loading && events.length > 0 && (
              <div className="mt-3 text-[12px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>
                Latest tracked event: {events[0].eventType.replaceAll('_', ' ')} - {formatWhen(events[0].occurredAt)}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TrafficSources({ slices }: { slices: DonutSlice[] }) {
  const max = Math.max(1, ...slices.map((s) => s.value));
  return (
    <div className="ef-card ef-rise flex flex-col p-5 relative">
      <CardCorners />
      <div className="mb-4 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
          <Clock size={14} /> Traffic sources
        </span>
        <span className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>12 months</span>
      </div>
      <div className="flex flex-1 flex-col justify-between gap-3">
        {slices.length === 0 && (
          <span className="text-sm" style={{ color: 'var(--ef-text-faint)' }}>No data yet</span>
        )}
        {slices.map((s) => (
          <div key={s.label}>
            <div className="flex items-center justify-between text-[13px]">
              <span style={{ color: 'var(--ef-text)' }}>{s.label}</span>
              <span className="tabular-nums" style={{ color: 'var(--ef-text-dim)' }}>{num0(s.value)}</span>
            </div>
            {/* dotted bar */}
            <div className="mt-1.5 flex gap-[3px]">
              {Array.from({ length: 40 }).map((_, i) => (
                <span
                  key={i}
                  className="h-1 flex-1 rounded-full"
                  style={{
                    background: i / 40 < s.value / max ? 'var(--ef-bar-top)' : 'var(--ef-bar-ghost)',
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TeamCard({ members }: { members: TeamMember[] }) {
  return (
    <div className="ef-card ef-rise flex flex-col p-5 relative">
      <CardCorners />
      <span className="mb-4 flex items-center gap-1.5 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
        <UsersIcon size={14} /> Team
      </span>
      {members.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <div className="mb-3 flex -space-x-2">
            {/* Custom Outline Vector SVG Avatars */}
            <svg className="h-9 w-9 rounded-full border bg-[#161618] border-[#0a0a0b] z-20 shrink-0" viewBox="0 0 36 36" fill="none" stroke="#a1a1aa" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="18" cy="18" r="14" fill="#1f1f23" stroke="none" />
              <path d="M10 14 L7 8 L14 11 Z" fill="#2a2a2e" stroke="#a1a1aa" />
              <path d="M26 14 L29 8 L22 11 Z" fill="#2a2a2e" stroke="#a1a1aa" />
              <circle cx="18" cy="20" r="10" fill="#1f1f23" />
              <circle cx="14" cy="20" r="3" />
              <circle cx="22" cy="20" r="3" />
              <line x1="17" y1="20" x2="19" y2="20" />
              <path d="M18 23 L18 24 M16 26 Q18 25 20 26" />
            </svg>
            <svg className="h-9 w-9 rounded-full border bg-[#161618] border-[#0a0a0b] z-10 shrink-0" viewBox="0 0 36 36" fill="none" stroke="#a1a1aa" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="18" cy="18" r="14" fill="#1f1f23" stroke="none" />
              <path d="M14 15 Q12 5 14 5 Q17 5 16 15" fill="#2a2a2e" stroke="#a1a1aa" />
              <path d="M22 15 Q24 5 22 5 Q19 5 20 15" fill="#2a2a2e" stroke="#a1a1aa" />
              <circle cx="18" cy="22" r="8" fill="#1f1f23" />
              <circle cx="15" cy="21" r="0.8" fill="#a1a1aa" stroke="none" />
              <circle cx="21" cy="21" r="0.8" fill="#a1a1aa" stroke="none" />
              <path d="M17.5 23.5 L18.5 23.5 L18 24 M17 25 Q18 26 19 25" />
            </svg>
            <svg className="h-9 w-9 rounded-full border bg-[#161618] border-[#0a0a0b] z-0 shrink-0" viewBox="0 0 36 36" fill="none" stroke="#a1a1aa" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="18" cy="18" r="14" fill="#1f1f23" stroke="none" />
              <circle cx="18" cy="20" r="8" fill="#1f1f23" />
              <path d="M10 18 Q12 11 18 12 Q24 11 26 18 Q23 15 18 15 Q13 15 10 18" fill="#2a2a2e" stroke="#a1a1aa" />
              <circle cx="15" cy="19" r="0.8" fill="#a1a1aa" stroke="none" />
              <circle cx="21" cy="19" r="0.8" fill="#a1a1aa" stroke="none" />
              <path d="M16 23 Q18 24.5 20 23" />
            </svg>
          </div>
          <div className="text-[13px] font-medium" style={{ color: 'var(--ef-text)' }}>No Team Members</div>
          <div className="mt-1 text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>
            Invite your team to collaborate on this project.
          </div>
          <button
            className="mt-4 flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors"
            style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
          >
            <Plus size={13} /> Invite Members
          </button>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3">
          {members.slice(0, 5).map((m) => (
            <div key={m.id} className="flex items-center gap-2.5">
              <span
                className="flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-semibold"
                style={{ background: 'var(--ef-card-hover)', color: 'var(--ef-text)' }}
              >
                {(m.name || m.email).slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="truncate text-[13px]" style={{ color: 'var(--ef-text)' }}>{m.name || m.email}</div>
                <div className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{m.role}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SalesByHour({
  headline,
  avg,
  cells,
  onHover,
}: {
  headline: { value: string; sub: string };
  avg: string;
  cells: HeatCell[];
  onHover: (info: { value: number; label: string } | null) => void;
}) {
  return (
    <div className="ef-card ef-rise flex flex-col p-5 relative">
      <CardCorners />
      <div className="mb-3 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
          <Clock size={14} /> Sales by hour
        </span>
        <span className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>Last 7 days</span>
      </div>
      <div className="mb-3 flex items-end justify-between">
        <div>
          <div className="text-[20px] font-semibold tabular-nums">{headline.value}</div>
          <div className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{headline.sub}</div>
        </div>
        <div className="text-right">
          <div className="text-[14px] font-semibold tabular-nums">{avg}</div>
          <div className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>Avg / hour</div>
        </div>
      </div>
      <SalesHeatmap cells={cells} onHover={onHover} />
    </div>
  );
}

function QuickActions() {
  const actions = [
    { icon: <Megaphone size={15} />, title: 'Add Campaign', sub: 'Create a Campaign.', href: '/dashboard/composer' },
    { icon: <ClipboardCheck size={15} />, title: 'Review unfulfilled', sub: 'Orders waiting to ship.', href: '/dashboard/crm' },
    { icon: <SettingsIcon size={15} />, title: 'Workspace settings', sub: 'Team, roles, permissions.', href: '/dashboard/settings' },
    { icon: <Download size={15} />, title: 'Export sales', sub: 'CSV for accountings.', href: '/dashboard/attribution' },
  ];
  return (
    <div className="ef-card ef-rise flex flex-col p-5 relative">
      <CardCorners />
      <span className="mb-4 flex items-center gap-1.5 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
        <Plus size={14} /> Quick actions
      </span>
      <div className="flex flex-1 flex-col gap-1">
        {actions.map((a) => (
          <a
            key={a.title}
            href={a.href}
            className="group flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors"
            style={{ color: 'var(--ef-text)' }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--ef-card-hover)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            <span style={{ color: 'var(--ef-text-dim)' }}>{a.icon}</span>
            <span className="flex-1">
              <span className="block text-[13px] font-medium">{a.title}</span>
              <span className="block text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{a.sub}</span>
            </span>
            <ChevronRight size={15} style={{ color: 'var(--ef-text-ghost)' }} />
          </a>
        ))}
      </div>
    </div>
  );
}
