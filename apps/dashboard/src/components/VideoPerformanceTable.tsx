'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BookOpen,
  CalendarCheck,
  Clock,
  DollarSign,
  ExternalLink,
  MousePointerClick,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import {
  VideoPerformanceMetric,
  VideoPerformanceResponse,
  WorkspaceFunnelSummary,
  getVideoPerformance,
} from '../lib/api';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type SortKey = keyof Pick<
  VideoPerformanceMetric,
  | 'views'
  | 'clicks'
  | 'totalRevenue'
  | 'totalBookings'
  | 'totalPurchases'
  | 'ctr'
  | 'bookingRate'
  | 'revenuePerView'
  | 'revenuePerClick'
  | 'recentConversions'
>;

const formatUsd = (value: number) =>
  value === 0
    ? '—'
    : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value);

const formatPct = (value: number) => (value === 0 ? '—' : `${value.toFixed(2)}%`);

const formatCompact = (value: number) =>
  new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);

function FunnelBar({ funnel }: { funnel: WorkspaceFunnelSummary }) {
  const steps = [
    { label: 'Views', value: funnel.totalViews, sub: null, color: 'bg-muted' },
    {
      label: 'Clicks',
      value: funnel.totalClicks,
      sub: `${funnel.viewToClickRate}% CTR`,
      color: 'bg-sky-500',
    },
    {
      label: 'Bookings',
      value: funnel.totalBookings,
      sub: `${funnel.clickToBookingRate}% of clicks`,
      color: 'bg-amber-500',
    },
    {
      label: 'Purchases',
      value: funnel.totalPurchases,
      sub: `${funnel.clickToRevenueRate}% of clicks`,
      color: 'bg-emerald-500',
    },
  ];

  const max = Math.max(funnel.totalViews, 1);

  return (
    <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
      <CardContent className="p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
            <TrendingUp size={18} className="text-[var(--primary)]" />
            Click-to-Cash Funnel
          </h3>
          <div className="flex flex-wrap gap-4 text-sm">
            <span className="font-bold text-[var(--foreground)]">
              {formatUsd(funnel.revenuePerView)} <span className="font-normal text-[var(--foreground)]/50">per view</span>
            </span>
            <span className="font-bold text-[var(--foreground)]">
              {formatUsd(funnel.revenuePerClick)} <span className="font-normal text-[var(--foreground)]/50">per click</span>
            </span>
            <span className="font-bold text-emerald-600">
              {formatUsd(funnel.totalRevenue)} <span className="font-normal text-[var(--foreground)]/50">total revenue</span>
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          {steps.map((step) => (
            <div key={step.label} className="flex items-center gap-3">
              <div className="w-24 shrink-0 text-right text-sm font-bold text-[var(--foreground)]">{step.label}</div>
              <div className="flex flex-1 items-center gap-2">
                <div className="relative h-6 w-full overflow-hidden rounded-full bg-[var(--background)] border border-[var(--border)]/50">
                  <div
                    className={`h-full rounded-full ${step.color} transition-all`}
                    style={{ width: `${Math.max(2, (step.value / max) * 100)}%` }}
                  />
                </div>
                <span className="w-20 shrink-0 text-right text-sm font-black text-[var(--foreground)]">{formatCompact(step.value)}</span>
              </div>
              {step.sub && <span className="w-28 shrink-0 text-xs text-[var(--foreground)]/50">{step.sub}</span>}
            </div>
          ))}
        </div>
        {funnel.recentBookings > 0 && (
          <div className="mt-3 rounded-lg bg-amber-500/10 border border-amber-500/20 px-4 py-2 text-sm text-[var(--foreground)]/70">
            <span className="font-bold text-amber-600">{funnel.recentBookings}</span> bookings and{' '}
            <span className="font-bold text-emerald-600">{formatUsd(funnel.recentRevenue)}</span> revenue in the last 30 days.
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function MetricPill({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`flex flex-col items-center rounded-lg border border-[var(--border)] px-2 py-1 min-w-[70px] ${highlight ? 'bg-[var(--primary)]/10 text-[var(--primary)] border-[var(--primary)]/30' : 'bg-[var(--background)] text-[var(--foreground)]'}`}>
      <span className="text-sm font-black tabular-nums">{value}</span>
      <span className="text-[9px] text-[var(--foreground)]/50 font-bold uppercase tracking-wider">{label}</span>
    </div>
  );
}

const SORT_LABELS: Partial<Record<SortKey, string>> = {
  views: 'Views',
  clicks: 'Clicks',
  totalRevenue: 'Revenue',
  totalBookings: 'Bookings',
  totalPurchases: 'Purchases',
  ctr: 'CTR',
  bookingRate: 'Booking %',
  revenuePerView: '$/View',
  revenuePerClick: '$/Click',
  recentConversions: 'Recent',
};

export default function VideoPerformanceTable() {
  const [data, setData] = useState<VideoPerformanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>('totalRevenue');
  const [showLongTailOnly, setShowLongTailOnly] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getVideoPerformance().then((result) => {
      if (!cancelled) {
        setData(result);
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, []);

  const sorted = useMemo(() => {
    if (!data) return [];
    const list = showLongTailOnly ? data.videos.filter((v) => v.isLongTailActive) : data.videos;
    return [...list].sort((a, b) => (b[sortKey] as number) - (a[sortKey] as number));
  }, [data, sortKey, showLongTailOnly]);

  const channelAvgRevenuePerView = useMemo(() => {
    if (!data?.videos.length) return 0;
    const withRevenue = data.videos.filter((v) => v.views > 0);
    return withRevenue.reduce((sum, v) => sum + v.revenuePerView, 0) / (withRevenue.length || 1);
  }, [data]);

  if (loading) {
    return (
      <div className="flex h-32 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--card)]">
        <span className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--primary)]" />
      </div>
    );
  }

  if (!data || data.videos.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--border)] p-8 text-center bg-[var(--card)]">
        <DollarSign size={32} className="mx-auto mb-2 text-[var(--foreground)]/20" />
        <p className="text-sm text-[var(--foreground)]/50">No performance data yet.</p>
        <p className="mt-1 text-xs text-[var(--foreground)]/40">
          Set up calendar + payment webhooks and add SmartLinks to your videos to capture bookings and revenue.
        </p>
      </div>
    );
  }

  const longTailCount = data.videos.filter((v) => v.isLongTailActive).length;

  return (
    <div className="space-y-4">
      <FunnelBar funnel={data.funnel} />

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)]/60 px-6 py-4">
          <div>
            <h3 className="flex items-center gap-2 font-bold text-[var(--foreground)]">
              <DollarSign size={18} className="text-emerald-600" />
              Video Performance
              <Badge variant="secondary" className="border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-xs">
                {data.total} videos
              </Badge>
            </h3>
            <p className="text-sm text-[var(--foreground)]/60 mt-1">
              Dollar-per-view, CTR, booking rate, and conversion breakdown per video.
              Channel avg $/view: <span className="font-bold text-[var(--foreground)]">{formatUsd(channelAvgRevenuePerView)}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {longTailCount > 0 && (
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  className="rounded border-[var(--border)] bg-[var(--background)] text-[var(--primary)] focus:ring-[var(--primary)] h-4 w-4"
                  checked={showLongTailOnly}
                  onChange={(e) => setShowLongTailOnly(e.target.checked)}
                />
                <span className="text-amber-600 flex items-center gap-1">
                  <Clock size={12} /> {longTailCount} long-tail active
                </span>
              </label>
            )}
            <div className="flex items-center gap-2">
              <span className="text-xs text-[var(--foreground)]/60 font-medium">Sort by:</span>
              <Select value={sortKey} onValueChange={(val) => setSortKey(val as SortKey)}>
                <SelectTrigger className="w-[140px] h-8 text-xs border border-[var(--border)] bg-[var(--background)]">
                  <SelectValue placeholder="Sort by" />
                </SelectTrigger>
                <SelectContent className="border border-[var(--border)] bg-[var(--card)]">
                  {(Object.entries(SORT_LABELS) as Array<[SortKey, string]>).map(([key, label]) => (
                    <SelectItem key={key} value={key} className="text-xs">{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        <div className="divide-y divide-[var(--border)]/40">
          {sorted.map((video) => {
            const isAboveAvg = video.revenuePerView > channelAvgRevenuePerView && channelAvgRevenuePerView > 0;
            return (
              <div
                key={video.contentId}
                className={`flex flex-col gap-3 px-6 py-4 lg:flex-row lg:items-center transition-colors ${isAboveAvg ? 'bg-emerald-500/5' : ''}`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {video.thumbnailUrl && (
                    <img
                      src={video.thumbnailUrl}
                      alt=""
                      className="h-10 w-16 shrink-0 rounded object-cover border border-[var(--border)]/50"
                      loading="lazy"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`https://youtube.com/watch?v=${video.videoId}`}
                        target="_blank"
                        rel="noreferrer"
                        className="line-clamp-1 font-bold text-[var(--foreground)] hover:text-[var(--primary)] hover:underline flex items-center gap-1"
                      >
                        {video.title}
                        <ExternalLink size={12} className="shrink-0 opacity-40" />
                      </a>
                      {video.isLongTailActive && (
                        <Badge variant="secondary" className="bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 text-[10px] gap-1">
                          <Clock size={10} /> long tail
                        </Badge>
                      )}
                      {isAboveAvg && (
                        <Badge variant="secondary" className="bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 text-[10px]">
                          above avg
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--foreground)]/50">
                      {video.channelTitle && <span>{video.channelTitle}</span>}
                      {video.ageDays != null && <span>{video.ageDays}d old</span>}
                      <span>{formatCompact(video.views)} views</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <MetricPill label="$/view" value={formatUsd(video.revenuePerView)} highlight={isAboveAvg} />
                  <MetricPill label="$/click" value={formatUsd(video.revenuePerClick)} />
                  <MetricPill label="CTR" value={formatPct(video.ctr)} />
                  <MetricPill label="Booking%" value={formatPct(video.bookingRate)} />
                  <MetricPill label="Revenue" value={formatUsd(video.totalRevenue)} />
                  <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1">
                    <span className="flex items-center gap-1 text-xs text-[var(--foreground)]/70">
                      <CalendarCheck size={12} className="text-amber-500" />
                      <span className="font-bold tabular-nums">{video.totalBookings}</span>
                    </span>
                    <span className="flex items-center gap-1 text-xs text-[var(--foreground)]/70">
                      <ShoppingCart size={12} className="text-emerald-500" />
                      <span className="font-bold tabular-nums">{video.totalPurchases}</span>
                    </span>
                    <span className="flex items-center gap-1 text-xs text-[var(--foreground)]/70">
                      <BookOpen size={12} className="text-sky-500" />
                      <span className="font-bold tabular-nums">{video.totalFormSubmits}</span>
                    </span>
                    <span className="flex items-center gap-1 text-xs text-[var(--foreground)]/70">
                      <MousePointerClick size={12} className="text-[var(--foreground)]/50" />
                      <span className="font-bold tabular-nums">{video.clicks}</span>
                    </span>
                  </div>
                  {video.isLongTailActive && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900">
                      +{video.recentConversions} conv (30d)
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

