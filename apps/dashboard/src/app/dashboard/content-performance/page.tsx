'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  BarChart3,
  Check,
  Clock,
  Download,
  Eye,
  FileText,
  Filter,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import {
  createContentSmartLink,
  getActivityTimeline,
  getAttributionTimeseries,
  getContentLeads,
  getFunnelContentPerformance,
  getLeadActivity,
  getLinkPerformance,
  type ActivityTimelineItem,
  type AttributionTimeseriesResult,
  type ContentLeadItem,
  type ContentPerformanceItem,
  type FunnelContentResult,
  type LeadActivityResponse,
  type LinkPerformanceItem,
  type YouTubeSmartLinkInfo,
} from '@/lib/api';
import { SectionHeader } from '@/components/efferd/SectionScaffold';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type MetricKey = 'cash' | 'bookings' | 'forms' | 'clicks' | 'visits';
type SortKey = 'cash' | 'bookings' | 'forms' | 'clicks' | 'visits' | 'ctr' | 'optin' | 'book' | 'revenuePerView';
type AttributionMode = 'firstTouch' | 'lastTouch';
type ViewMode = 'detailed' | 'grouped';
type ContentRow = ContentPerformanceItem & { groupLabel: string };

const RANGE_OPTIONS = [
  { label: '7D', days: 7 },
  { label: '30D', days: 30 },
  { label: '90D', days: 90 },
  { label: 'All', days: undefined },
];

const METRICS: Array<{ key: MetricKey; label: string }> = [
  { key: 'cash', label: 'Cash' },
  { key: 'bookings', label: 'Bookings' },
  { key: 'forms', label: 'Forms' },
  { key: 'clicks', label: 'Clicks' },
  { key: 'visits', label: 'Visits' },
];

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'cash', label: 'Revenue' },
  { key: 'bookings', label: 'Bookings' },
  { key: 'forms', label: 'Form submits' },
  { key: 'clicks', label: 'Clicks' },
  { key: 'visits', label: 'Visits' },
  { key: 'ctr', label: 'CTR%' },
  { key: 'optin', label: 'OPTIN%' },
  { key: 'book', label: 'BOOK%' },
  { key: 'revenuePerView', label: '$/VIEW' },
];

const usd = (n: number, digits = 0) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: digits }).format(n);
const num = (n: number) => new Intl.NumberFormat('en-US').format(Math.round(n));
const compact = (n: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const pct = (n: number) => `${n.toFixed(n >= 10 ? 0 : 1)}%`;
const safeRate = (numValue: number, denom: number) => (denom > 0 ? (numValue / denom) * 100 : 0);
const moneyRate = (numValue: number, denom: number) => (denom > 0 ? numValue / denom : 0);

function flatten(result: FunnelContentResult | null): ContentRow[] {
  return (result?.groups ?? []).flatMap((group) => group.items.map((item) => ({ ...item, groupLabel: group.label })));
}

function metricLabel(key: MetricKey) {
  if (key === 'cash') return 'Cash';
  if (key === 'bookings') return 'Bookings';
  if (key === 'forms') return 'Forms';
  if (key === 'clicks') return 'Deeplink clicks';
  return 'Non-deeplink visits';
}

function seriesValue(bucket: AttributionTimeseriesResult['series'][number], key: MetricKey) {
  if (key === 'cash') return bucket.cash;
  if (key === 'bookings') return bucket.bookings;
  if (key === 'forms') return bucket.forms;
  if (key === 'visits') return bucket.nonDeeplinkVisits;
  return bucket.deeplinkClicks;
}

function sortValue(item: ContentPerformanceItem, key: SortKey) {
  if (key === 'cash') return item.cash;
  if (key === 'bookings') return item.calls;
  if (key === 'forms') return item.forms;
  if (key === 'clicks') return item.clicks;
  if (key === 'visits') return item.views;
  if (key === 'ctr') return item.ctr;
  if (key === 'optin') return safeRate(item.forms, item.clicks);
  if (key === 'book') return safeRate(item.calls, item.clicks);
  return moneyRate(item.cash, item.views);
}

function platformText(value: string) {
  return value.toLowerCase().replaceAll('_', ' ');
}

function pretty(value: string | null | undefined) {
  return (value ?? '').replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase()) || '-';
}

function formatWhen(value: string | null | undefined) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';
}

function csvCell(value: unknown) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

function escapeHtml(value: unknown) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function exportRows(rows: ContentRow[]) {
  const header = ['title', 'platform', 'views', 'clicks', 'conversions', 'ctr_pct', 'optin_pct', 'book_pct', 'revenue', 'revenue_per_view', 'revenue_per_click', 'url'];
  const body = rows.map((item) => [
    item.title,
    item.platform,
    item.views,
    item.clicks,
    item.forms + item.calls + item.purchases,
    item.ctr,
    safeRate(item.forms, item.clicks),
    safeRate(item.calls, item.clicks),
    item.cash,
    moneyRate(item.cash, item.views),
    moneyRate(item.cash, item.clicks),
    item.url,
  ]);
  const csv = [header, ...body].map((row) => row.map(csvCell).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `content-performance-${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function exportPdfReport(rows: ContentRow[], attribution: AttributionTimeseriesResult | null, metric: MetricKey) {
  const reportWindow = window.open('', '_blank', 'noopener,noreferrer');
  if (!reportWindow) return;
  const topRows = rows.slice(0, 25);
  const html = `<!doctype html>
    <html>
      <head>
        <title>Content Performance Report</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 32px; color: #111827; }
          h1 { font-size: 22px; margin: 0 0 8px; }
          p { color: #4b5563; margin: 0 0 20px; }
          .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px; }
          .stat { border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px; }
          .label { font-size: 11px; color: #6b7280; text-transform: uppercase; }
          .value { font-size: 20px; font-weight: 700; margin-top: 4px; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; }
          th, td { border-bottom: 1px solid #e5e7eb; padding: 8px; text-align: left; }
          th { color: #6b7280; font-size: 10px; text-transform: uppercase; }
          .right { text-align: right; }
        </style>
      </head>
      <body>
        <h1>Content Performance Report</h1>
        <p>${escapeHtml(metricLabel(metric))} view - generated ${escapeHtml(new Date().toLocaleString())}</p>
        <div class="stats">
          <div class="stat"><div class="label">Cash</div><div class="value">${escapeHtml(usd(attribution?.totals.cashCollected ?? rows.reduce((sum, row) => sum + row.cash, 0)))}</div></div>
          <div class="stat"><div class="label">Bookings</div><div class="value">${escapeHtml(num(attribution?.totals.bookings ?? rows.reduce((sum, row) => sum + row.calls, 0)))}</div></div>
          <div class="stat"><div class="label">Forms</div><div class="value">${escapeHtml(num(attribution?.totals.forms ?? rows.reduce((sum, row) => sum + row.forms, 0)))}</div></div>
          <div class="stat"><div class="label">Rows</div><div class="value">${escapeHtml(num(rows.length))}</div></div>
        </div>
        <table>
          <thead>
            <tr><th>Content</th><th>Source</th><th class="right">Views</th><th class="right">Clicks</th><th class="right">Bookings</th><th class="right">Forms</th><th class="right">Cash</th></tr>
          </thead>
          <tbody>
            ${topRows.map((row) => `<tr>
              <td>${escapeHtml(row.title)}</td>
              <td>${escapeHtml(platformText(row.platform))}</td>
              <td class="right">${escapeHtml(num(row.views))}</td>
              <td class="right">${escapeHtml(num(row.clicks))}</td>
              <td class="right">${escapeHtml(num(row.calls))}</td>
              <td class="right">${escapeHtml(num(row.forms))}</td>
              <td class="right">${escapeHtml(usd(row.cash))}</td>
            </tr>`).join('')}
          </tbody>
        </table>
        <script>window.print();</script>
      </body>
    </html>`;
  reportWindow.document.write(html);
  reportWindow.document.close();
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="ef-card p-4">
      <div className="text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>{label}</div>
      <div className="mt-1 text-[24px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{value}</div>
      <div className="mt-1 text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>{sub}</div>
    </div>
  );
}

function TimelineChart({
  attribution,
  metric,
  attributionMode,
}: {
  attribution: AttributionTimeseriesResult | null;
  metric: MetricKey;
  attributionMode: AttributionMode;
}) {
  const series = attribution?.series.slice(-45) ?? [];
  const values = series.map((bucket) => seriesValue(bucket, metric));
  const max = Math.max(1, ...values);
  const total = values.reduce((sum, value) => sum + value, 0);

  return (
    <div className="ef-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>{metricLabel(metric)}</div>
          <div className="text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>
            {attributionMode === 'firstTouch' ? 'First touch' : 'Last touch'} attribution
          </div>
        </div>
        <div className="text-right">
          <div className="text-[20px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>
            {metric === 'cash' ? usd(total) : num(total)}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>selected range</div>
        </div>
      </div>

      <div className="mt-5 flex h-44 items-end gap-1 overflow-hidden rounded-lg border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
        {series.map((bucket) => {
          const value = seriesValue(bucket, metric);
          const height = Math.max(3, Math.round((value / max) * 100));
          return (
            <div key={bucket.date} className="flex min-w-[8px] flex-1 items-end">
              <div
                title={`${bucket.date}: ${metric === 'cash' ? usd(value) : num(value)}`}
                className="w-full rounded-t-sm"
                style={{ height: `${height}%`, background: value > 0 ? 'var(--ef-accent)' : 'var(--ef-border)' }}
              />
            </div>
          );
        })}
        {series.length === 0 && (
          <div className="grid h-full w-full place-items-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
            No attribution events yet.
          </div>
        )}
      </div>

      <div className="mt-4">
        <div className="mb-2 text-[12px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ef-text-faint)' }}>Top credited content</div>
        <div className="space-y-2">
          {(attribution?.trafficSources ?? []).slice(0, 5).map((source) => (
            <div key={source.label} className="flex items-center gap-3 text-[12px]">
              <span className="min-w-0 flex-1 truncate" style={{ color: 'var(--ef-text-dim)' }}>{source.label}</span>
              <span className="shrink-0 tabular-nums" style={{ color: 'var(--ef-text)' }}>{metric === 'cash' ? usd(source.value) : num(source.value)}</span>
              <span className="w-12 shrink-0 text-right tabular-nums" style={{ color: 'var(--ef-text-faint)' }}>{pct(source.percent)}</span>
            </div>
          ))}
          {(!attribution || attribution.trafficSources.length === 0) && (
            <div className="text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>No credited sources yet.</div>
          )}
        </div>
      </div>
    </div>
  );
}

function LeadAvatar({ lead }: { lead: ContentLeadItem }) {
  if (lead.authorProfileImageUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={lead.authorProfileImageUrl} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />;
  }
  return (
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold text-white" style={{ background: 'var(--ef-accent)' }}>
      {initials(lead.authorDisplayName)}
    </span>
  );
}

function DetailModal({
  item,
  onClose,
  onSmartLink,
}: {
  item: ContentRow | null;
  onClose: () => void;
  onSmartLink: (item: ContentRow) => void;
}) {
  const [links, setLinks] = useState<LinkPerformanceItem[]>([]);
  const [timeline, setTimeline] = useState<ActivityTimelineItem[]>([]);
  const [leads, setLeads] = useState<ContentLeadItem[]>([]);
  const [leadActivity, setLeadActivity] = useState<LeadActivityResponse | null>(null);
  const [leadLoading, setLeadLoading] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    let alive = true;
    Promise.all([
      getLinkPerformance({ contentId: item.contentId, limit: 20 }).catch(() => null),
      getActivityTimeline({ contentId: item.contentId, limit: 40 }).catch(() => null),
      getContentLeads(item.contentId, 8).catch(() => []),
    ]).then(([linkRes, timelineRes, leadRows]) => {
      if (!alive) return;
      setLinks(linkRes?.links ?? []);
      setTimeline(timelineRes?.interactions ?? []);
      setLeads(leadRows);
    });
    return () => { alive = false; };
  }, [item]);

  if (!item) return null;
  const conversions = item.forms + item.calls + item.purchases;

  async function openLeadJourney(authorChannelId: string) {
    setLeadLoading(authorChannelId);
    const activity = await getLeadActivity(authorChannelId).catch(() => null);
    setLeadActivity(activity);
    setLeadLoading(null);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-6xl overflow-y-auto border bg-[var(--ef-card)] text-[var(--ef-text)]" style={{ borderColor: 'var(--ef-border)' }}>
        <DialogHeader>
          <DialogTitle>{item.title}</DialogTitle>
          <DialogDescription>{platformText(item.platform)} content performance</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi label="Cash" value={usd(item.cash)} sub={`${item.purchases} purchases`} />
          <Kpi label="Bookings" value={num(item.calls)} sub={`${pct(safeRate(item.calls, item.clicks))} of clicks`} />
          <Kpi label="Forms" value={num(item.forms)} sub={`${pct(safeRate(item.forms, item.clicks))} opt-in`} />
          <Kpi label="Clicks" value={num(item.clicks)} sub={`${pct(item.ctr)} CTR`} />
        </div>

        <div className="grid gap-4 lg:grid-cols-[0.9fr_1.1fr_1fr]">
          <div className="rounded-lg border p-4" style={{ borderColor: 'var(--ef-border)' }}>
            <div className="text-[12px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ef-text-faint)' }}>Rates</div>
            <div className="mt-3 space-y-2 text-[13px]">
              <div className="flex justify-between"><span>Conversions</span><b>{num(conversions)}</b></div>
              <div className="flex justify-between"><span>OPTIN%</span><b>{pct(safeRate(item.forms, item.clicks))}</b></div>
              <div className="flex justify-between"><span>BOOK%</span><b>{pct(safeRate(item.calls, item.clicks))}</b></div>
              <div className="flex justify-between"><span>$/VIEW</span><b>{usd(moneyRate(item.cash, item.views), 2)}</b></div>
              <div className="flex justify-between"><span>$/TRAFFIC</span><b>{usd(moneyRate(item.cash, item.clicks), 2)}</b></div>
            </div>
          </div>

          <div className="rounded-lg border p-4" style={{ borderColor: 'var(--ef-border)' }}>
            <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ef-text-faint)' }}>
              <Link2 size={14} /> Tracked links
            </div>
            <div className="mt-3 space-y-2">
              {links.slice(0, 6).map((link) => (
                <div key={link.linkId} className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="truncate" style={{ color: 'var(--ef-text-dim)' }}>{link.linkText}</span>
                  <b>{num(link.totalClicks)}</b>
                </div>
              ))}
              {links.length === 0 && <div className="text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>No tracked link clicks yet.</div>}
            </div>
          </div>

          <div className="rounded-lg border p-4" style={{ borderColor: 'var(--ef-border)' }}>
            <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ef-text-faint)' }}>
              <Clock size={14} /> Recent events
            </div>
            <div className="mt-3 max-h-48 space-y-2 overflow-y-auto pr-1">
              {timeline.slice(0, 8).map((event, index) => (
                <div key={`${event.occurredAt}-${event.visitorId}-${index}`} className="rounded-md border p-2 text-[12px]" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold" style={{ color: 'var(--ef-text)' }}>{pretty(event.eventType)}</span>
                    <span className="tabular-nums" style={{ color: 'var(--ef-text-faint)' }}>{formatWhen(event.occurredAt)}</span>
                  </div>
                  <div className="mt-1 truncate" style={{ color: 'var(--ef-text-dim)' }}>
                    {event.country || 'Unknown'} - {event.browser || 'browser'} - {event.revenueUsd ? usd(event.revenueUsd, 2) : event.visitorId}
                  </div>
                </div>
              ))}
              {timeline.length === 0 && <div className="text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>No click or conversion events yet.</div>}
            </div>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
          <div className="rounded-lg border p-4" style={{ borderColor: 'var(--ef-border)' }}>
            <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ef-text-faint)' }}>
              <Users size={14} /> Recent leads from this content
            </div>
            <div className="space-y-2">
              {leads.map((lead) => (
                <button
                  key={lead.authorChannelId}
                  onClick={() => openLeadJourney(lead.authorChannelId)}
                  className="flex w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors hover:bg-[var(--ef-bg-soft)]"
                  style={{ borderColor: 'var(--ef-border)' }}
                >
                  <LeadAvatar lead={lead} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 truncate text-[13px] font-semibold" style={{ color: 'var(--ef-text)' }}>
                      {lead.authorDisplayName}
                      {lead.isVerifiedCustomer && <BadgeCheck size={13} style={{ color: 'var(--ef-pos)' }} />}
                    </span>
                    <span className="block truncate text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{pretty(lead.bestIntent)} - {formatWhen(lead.latestCommentAt)}</span>
                  </span>
                  <span className="rounded-full px-2 py-1 text-[11px] font-semibold tabular-nums" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text)' }}>
                    {lead.compositeScore || lead.leadScore}
                  </span>
                </button>
              ))}
              {leads.length === 0 && <div className="text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>No analyzed leads yet for this content.</div>}
            </div>
          </div>

          <div className="rounded-lg border p-4" style={{ borderColor: 'var(--ef-border)' }}>
            <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ef-text-faint)' }}>
              <UserRound size={14} /> Lead journey
            </div>
            {leadLoading && (
              <div className="flex h-40 items-center justify-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
                <Loader2 size={16} className="mr-2 animate-spin" /> Loading journey
              </div>
            )}
            {!leadLoading && leadActivity && (
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold" style={{ color: 'var(--ef-text)' }}>{leadActivity.authorDisplayName}</div>
                    <div className="text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>
                      Score {leadActivity.compositeScore} - {pretty(leadActivity.outreachStatus)}
                    </div>
                  </div>
                  {leadActivity.isVerifiedCustomer && (
                    <span className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold" style={{ background: 'rgba(22,163,74,0.12)', color: '#16a34a' }}>
                      <BadgeCheck size={12} /> Verified
                    </span>
                  )}
                </div>
                <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {leadActivity.verifications.map((verification) => (
                    <div key={verification.id} className="rounded-md border p-2 text-[12px]" style={{ borderColor: 'rgba(22,163,74,0.25)', background: 'rgba(22,163,74,0.08)' }}>
                      <div className="font-semibold" style={{ color: 'var(--ef-text)' }}>{pretty(verification.source)} {pretty(verification.status)}</div>
                      <div style={{ color: 'var(--ef-text-dim)' }}>{verification.email ?? verification.externalId ?? 'verified'} - {verification.revenueUsd ? usd(verification.revenueUsd, 2) : formatWhen(verification.verifiedAt)}</div>
                    </div>
                  ))}
                  {leadActivity.activities.map((activity) => (
                    <div key={activity.id} className="rounded-md border p-2 text-[12px]" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold" style={{ color: 'var(--ef-text)' }}>{pretty(activity.type)}</span>
                        <span style={{ color: 'var(--ef-text-faint)' }}>{formatWhen(activity.createdAt)}</span>
                      </div>
                      <div className="mt-1" style={{ color: 'var(--ef-text-dim)' }}>{activity.detail ?? activity.actor ?? 'Activity recorded'}</div>
                    </div>
                  ))}
                  {leadActivity.activities.length === 0 && leadActivity.verifications.length === 0 && (
                    <div className="text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>No lead activity has been recorded yet.</div>
                  )}
                </div>
              </div>
            )}
            {!leadLoading && !leadActivity && (
              <div className="grid h-40 place-items-center text-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
                Select a lead to see status changes, verification, and revenue context.
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button onClick={() => onSmartLink(item)} className="gap-2"><Link2 size={15} /> Create SmartLink</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SmartLinkModal({
  item,
  onClose,
}: {
  item: ContentRow | null;
  onClose: () => void;
}) {
  const [destination, setDestination] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<YouTubeSmartLinkInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!item) return null;

  async function submit() {
    if (!item || !destination.trim()) return;
    setBusy(true);
    setError(null);
    const link = await createContentSmartLink(item.contentId, { destination: destination.trim() }).catch(() => null);
    setBusy(false);
    if (!link) {
      setError('Could not create the SmartLink.');
      return;
    }
    setCreated(link);
    try {
      await navigator.clipboard.writeText(link.trackingUrl);
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl border bg-[var(--ef-card)] text-[var(--ef-text)]" style={{ borderColor: 'var(--ef-border)' }}>
        <DialogHeader>
          <DialogTitle>Create SmartLink</DialogTitle>
          <DialogDescription>{item.title}</DialogDescription>
        </DialogHeader>
        <div>
          <label className="text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>Destination URL</label>
          <input
            value={destination}
            onChange={(event) => setDestination(event.target.value)}
            placeholder="https://cal.com/you/intro-call"
            className="mt-1 h-10 w-full rounded-lg border px-3 text-[13px] outline-none"
            style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text)' }}
          />
        </div>
        {created && (
          <div className="rounded-lg border p-3" style={{ borderColor: 'rgba(22,163,74,0.25)', background: 'rgba(22,163,74,0.08)' }}>
            <div className="mb-1 flex items-center gap-2 text-[13px] font-semibold" style={{ color: '#16a34a' }}><Check size={14} /> SmartLink copied</div>
            <div className="break-all text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>{created.trackingUrl}</div>
          </div>
        )}
        {error && <div className="text-[13px]" style={{ color: 'var(--ef-neg)' }}>{error}</div>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button onClick={submit} disabled={busy || !destination.trim()} className="gap-2">
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Link2 size={15} />}
            Create
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function ContentPerformancePage() {
  const [rangeDays, setRangeDays] = useState<number | undefined>(30);
  const [result, setResult] = useState<FunnelContentResult | null>(null);
  const [attribution, setAttribution] = useState<AttributionTimeseriesResult | null>(null);
  const [metric, setMetric] = useState<MetricKey>('cash');
  const [sort, setSort] = useState<SortKey>('cash');
  const [attributionMode, setAttributionMode] = useState<AttributionMode>('lastTouch');
  const [viewMode, setViewMode] = useState<ViewMode>('detailed');
  const [query, setQuery] = useState('');
  const [platforms, setPlatforms] = useState<Set<string>>(new Set());
  const [filterOpen, setFilterOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [detail, setDetail] = useState<ContentRow | null>(null);
  const [smartLinkItem, setSmartLinkItem] = useState<ContentRow | null>(null);

  useEffect(() => {
    let alive = true;
    getFunnelContentPerformance(rangeDays).then((data) => {
      if (alive) setResult(data);
    });
    return () => { alive = false; };
  }, [rangeDays, refreshKey]);

  useEffect(() => {
    let alive = true;
    getAttributionTimeseries({ days: rangeDays ?? 365, mode: attributionMode }).then((data) => {
      if (alive) setAttribution(data);
    });
    return () => { alive = false; };
  }, [rangeDays, attributionMode, refreshKey]);

  const rows = useMemo(() => flatten(result), [result]);
  const loading = result === null;
  const platformOptions = useMemo(() => Array.from(new Set(rows.map((row) => row.platform))).sort(), [rows]);
  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((item) => platforms.size === 0 || platforms.has(item.platform))
      .filter((item) => !q || item.title.toLowerCase().includes(q) || item.platform.toLowerCase().includes(q) || item.groupLabel.toLowerCase().includes(q))
      .sort((a, b) => sortValue(b, sort) - sortValue(a, sort));
  }, [rows, platforms, query, sort]);
  const tableRows = useMemo(() => {
    if (viewMode === 'detailed') return visibleRows;
    return [...visibleRows].sort((a, b) => a.groupLabel.localeCompare(b.groupLabel) || sortValue(b, sort) - sortValue(a, sort));
  }, [visibleRows, viewMode, sort]);

  const totals = result?.totals;
  const cashTotal = attribution?.totals.cashCollected ?? totals?.cash ?? 0;
  const formsTotal = attribution?.totals.forms ?? totals?.forms ?? 0;
  const bookingsTotal = attribution?.totals.bookings ?? totals?.calls ?? 0;
  const clicksTotal = attribution?.totals.deeplinkClicks ?? totals?.clicks ?? 0;
  const conversions = formsTotal + bookingsTotal + (attribution?.totals.purchases ?? totals?.purchases ?? 0);

  function togglePlatform(platform: string) {
    setPlatforms((current) => {
      const next = new Set(current);
      if (next.has(platform)) next.delete(platform);
      else next.add(platform);
      return next;
    });
  }

  function refreshData() {
    setResult(null);
    setAttribution(null);
    setRefreshKey((value) => value + 1);
  }

  function changeRange(days: number | undefined) {
    setResult(null);
    setAttribution(null);
    setRangeDays(days);
  }

  return (
    <div className="mx-auto max-w-[1500px] px-6 py-6">
      <SectionHeader
        icon={BarChart3}
        title="Content Performance"
        description="Rank videos, reels, emails, links, and posts by the outcomes they create."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={refreshData} className="gap-2">
              <RefreshCw size={15} /> Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={() => exportRows(tableRows)} className="gap-2">
              <Download size={15} /> CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => exportPdfReport(tableRows, attribution, metric)} className="gap-2">
              <FileText size={15} /> PDF
            </Button>
            <Button variant="outline" size="sm" onClick={() => setFilterOpen(true)} className="gap-2">
              <Filter size={15} /> Filter
            </Button>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border p-1" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
          {METRICS.map((option) => (
            <button
              key={option.key}
              onClick={() => setMetric(option.key)}
              className="rounded-md px-3 py-1.5 text-[12px] font-semibold"
              style={{ background: metric === option.key ? 'var(--ef-card-hover)' : 'transparent', color: metric === option.key ? 'var(--ef-text)' : 'var(--ef-text-faint)' }}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="flex rounded-lg border p-1" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
          {([
            { key: 'lastTouch', label: 'Last touch' },
            { key: 'firstTouch', label: 'First touch' },
          ] as const).map((option) => (
            <button
              key={option.key}
              onClick={() => setAttributionMode(option.key)}
              className="rounded-md px-3 py-1.5 text-[12px] font-semibold"
              style={{ background: attributionMode === option.key ? 'var(--ef-card-hover)' : 'transparent', color: attributionMode === option.key ? 'var(--ef-text)' : 'var(--ef-text-faint)' }}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="flex rounded-lg border p-1" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
          {([
            { key: 'detailed', label: 'Detailed' },
            { key: 'grouped', label: 'Grouped' },
          ] as const).map((option) => (
            <button
              key={option.key}
              onClick={() => setViewMode(option.key)}
              className="rounded-md px-3 py-1.5 text-[12px] font-semibold"
              style={{ background: viewMode === option.key ? 'var(--ef-card-hover)' : 'transparent', color: viewMode === option.key ? 'var(--ef-text)' : 'var(--ef-text-faint)' }}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ef-text-faint)' }} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search content"
              className="h-9 w-52 rounded-lg border pl-8 pr-3 text-[13px] outline-none"
              style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
            />
          </div>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
            className="h-9 rounded-lg border px-3 text-[13px] font-medium outline-none"
            style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
          >
            {SORTS.map((option) => <option key={option.key} value={option.key}>Sort: {option.label}</option>)}
          </select>
          <select
            value={String(rangeDays ?? 'all')}
            onChange={(event) => changeRange(event.target.value === 'all' ? undefined : Number(event.target.value))}
            className="h-9 rounded-lg border px-3 text-[13px] font-medium outline-none"
            style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
          >
            {RANGE_OPTIONS.map((option) => <option key={option.label} value={String(option.days ?? 'all')}>{option.label}</option>)}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Revenue" value={usd(cashTotal)} sub={`${num(attribution?.totals.purchases ?? totals?.purchases ?? 0)} purchases`} />
        <Kpi label="Conversions" value={num(conversions)} sub={`${num(formsTotal)} forms, ${num(bookingsTotal)} calls`} />
        <Kpi label="CTR%" value={pct(totals?.ctrAvg ?? 0)} sub={`${num(clicksTotal)} tracked clicks`} />
        <Kpi label="OPTIN%" value={pct(totals?.formRate ?? 0)} sub="forms per click" />
        <Kpi label="$/TRAFFIC" value={usd(moneyRate(cashTotal, clicksTotal), 2)} sub="revenue per click" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[0.85fr_1.4fr]">
        <TimelineChart attribution={attribution} metric={metric} attributionMode={attributionMode} />

        <div className="ef-card overflow-hidden">
          <div className="grid grid-cols-[minmax(260px,1fr)_88px_92px_84px_84px_84px_88px_88px_88px_96px_92px] gap-3 border-b px-4 py-3 text-[11px] font-semibold uppercase tracking-wide" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-faint)' }}>
            <div>Content</div>
            <div>Views</div>
            <div>Conv.</div>
            <div>CTR%</div>
            <div>OPTIN%</div>
            <div>BOOK%</div>
            <div>Revenue</div>
            <div>$/VIEW</div>
            <div>$/TRAFFIC</div>
            <div>Source</div>
            <div className="text-right">Action</div>
          </div>
          <div className="max-h-[640px] overflow-auto">
            {loading && (
              <div className="flex h-44 items-center justify-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
                <Loader2 size={18} className="mr-2 animate-spin" /> Loading content
              </div>
            )}
            {!loading && tableRows.length === 0 && (
              <div className="flex h-44 items-center justify-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>No content matches the current filters.</div>
            )}
            {!loading && tableRows.map((item, index) => {
              const conversionsForRow = item.forms + item.calls + item.purchases;
              const showGroup = viewMode === 'grouped' && (index === 0 || tableRows[index - 1]?.groupLabel !== item.groupLabel);
              return (
                <React.Fragment key={item.contentId}>
                  {showGroup && (
                    <div className="border-b px-4 py-2 text-[12px] font-semibold uppercase tracking-wide" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text-faint)' }}>
                      {item.groupLabel}
                    </div>
                  )}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setDetail(item)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setDetail(item);
                      }
                    }}
                    className="grid w-full grid-cols-[minmax(260px,1fr)_88px_92px_84px_84px_84px_88px_88px_88px_96px_92px] items-center gap-3 border-b px-4 py-3 text-left text-[13px] transition-colors hover:bg-[var(--ef-card-hover)]"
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
                        <div className="truncate text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{item.url}</div>
                      </div>
                    </div>
                    <div className="tabular-nums">{compact(item.views)}</div>
                    <div className="tabular-nums">{num(conversionsForRow)}</div>
                    <div className="tabular-nums">{pct(item.ctr)}</div>
                    <div className="tabular-nums">{pct(safeRate(item.forms, item.clicks))}</div>
                    <div className="tabular-nums">{pct(safeRate(item.calls, item.clicks))}</div>
                    <div className="font-semibold tabular-nums">{usd(item.cash)}</div>
                    <div className="tabular-nums">{usd(moneyRate(item.cash, item.views), 2)}</div>
                    <div className="tabular-nums">{usd(moneyRate(item.cash, item.clicks), 2)}</div>
                    <div className="truncate">{platformText(item.platform)}</div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        aria-label={`Create SmartLink for ${item.title}`}
                        onClick={(event) => { event.stopPropagation(); setSmartLinkItem(item); }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            event.stopPropagation();
                            setSmartLinkItem(item);
                          }
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border"
                        style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-accent)' }}
                      >
                        <Link2 size={15} />
                      </button>
                    </div>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </div>

      {filterOpen && (
        <Dialog open onOpenChange={(open) => !open && setFilterOpen(false)}>
          <DialogContent className="max-w-md border bg-[var(--ef-card)] text-[var(--ef-text)]" style={{ borderColor: 'var(--ef-border)' }}>
            <DialogHeader>
              <DialogTitle>Filters</DialogTitle>
              <DialogDescription>Choose source platforms and date window.</DialogDescription>
            </DialogHeader>
            <div>
              <div className="mb-2 text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>Date range</div>
              <div className="grid grid-cols-4 gap-2">
                {RANGE_OPTIONS.map((option) => (
                  <button
                    key={option.label}
                    onClick={() => changeRange(option.days)}
                    className="rounded-lg border px-3 py-2 text-[12px] font-semibold"
                    style={{
                      borderColor: 'var(--ef-border)',
                      background: rangeDays === option.days ? 'var(--ef-card-hover)' : 'transparent',
                      color: rangeDays === option.days ? 'var(--ef-text)' : 'var(--ef-text-faint)',
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-3">
              <div className="text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>Sources</div>
              {platformOptions.map((platform) => (
                <label key={platform} className="flex items-center justify-between rounded-lg border p-3 text-[13px]" style={{ borderColor: 'var(--ef-border)' }}>
                  <span>{platformText(platform)}</span>
                  <input type="checkbox" checked={platforms.has(platform)} onChange={() => togglePlatform(platform)} />
                </label>
              ))}
              {platformOptions.length === 0 && <div className="text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>No platforms found.</div>}
            </div>
            <div className="flex justify-between">
              <Button variant="outline" onClick={() => setPlatforms(new Set())} className="gap-2"><X size={15} /> Clear</Button>
              <Button onClick={() => setFilterOpen(false)} className="gap-2"><Check size={15} /> Apply</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      <DetailModal
        key={detail?.contentId ?? 'closed'}
        item={detail}
        onClose={() => setDetail(null)}
        onSmartLink={(item) => {
          setDetail(null);
          setSmartLinkItem(item);
        }}
      />
      <SmartLinkModal key={smartLinkItem?.contentId ?? 'closed'} item={smartLinkItem} onClose={() => setSmartLinkItem(null)} />
    </div>
  );
}
