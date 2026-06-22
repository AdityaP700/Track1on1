'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Play, Clock, Users, Lightbulb, Eye, MousePointerClick, Activity, BarChart3 } from 'lucide-react';
import { getActivityTimeline, getLinkPerformance, getVideoDetail, type ActivityTimelineItem, type LinkPerformanceItem, type VideoDetailResult } from '@/lib/api';
import { FunnelChart, type FunnelStage } from '@/components/efferd/FunnelChart';
import { SegmentedBarChart, type BarPoint } from '@/components/efferd/SegmentedBarChart';
import { ClickTimelineChart } from '@/components/efferd/ClickTimelineChart';

/* ------------------------------ formatters ------------------------------ */

const compactNum = (n: number) =>
  new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const full = (n: number) => new Intl.NumberFormat('en-US').format(n);
const usd = (n: number) => '$' + new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n);
const usdK = (n: number) =>
  '$' + new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n).toLowerCase();
const pct = (n: number, dp = 1) => `${n.toFixed(dp)}%`;

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${m.toString().padStart(2, '0')}:${r.toString().padStart(2, '0')}`
    : `${m}:${r.toString().padStart(2, '0')}`;
}
/** Percent for a ratio, but '-' when the denominator is 0 yet the numerator isn't. */
function ratePct(value: number, num: number, denom: number, dp = 1): string {
  if (denom <= 0 && num > 0) return '-';
  return `${value.toFixed(dp)}%`;
}
function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  return `${m}:${(s % 60).toString().padStart(2, '0')} min`;
}
function fmtDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) +
    ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
}
function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}
function eventLabel(eventType: string) {
  const labels: Record<string, string> = {
    page_view: 'Open',
    click: 'Click',
    scroll: 'Scroll',
    hover: 'Hover',
    video_play: 'Video play',
    video_pause: 'Video pause',
    watch_time: 'Watch time',
    form_submit: 'Form submit',
    call_booked: 'Call booked',
    purchase: 'Purchase',
    refund: 'Refund',
    dm_sent: 'DM sent',
    dm_opened: 'DM opened',
    dm_clicked: 'DM clicked',
  };
  return labels[eventType] ?? eventType.replace(/_/g, ' ');
}
function delayLabel(delaySec: number | null): string {
  if (delaySec == null) return '';
  if (delaySec < 3600) return `${Math.max(1, Math.round(delaySec / 60))}m later`;
  if (delaySec < 2 * 86400) return `${Math.round(delaySec / 3600)}h later`;
  return `${Math.round(delaySec / 86400)}-day delay`;
}
const initials = (n: string) =>
  n.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';

const FUNNEL_GRAD = [{ offset: 0, color: '#fdba74' }, { offset: 1, color: '#f97316' }];
// Module-level so FunnelChart's React.memo isn't defeated by a new object each render.
const FUNNEL_STYLE = { height: 300, aspectRatio: 'auto' } as const;

/* ------------------------------ small UI ------------------------------ */

const KPI_TINTS: Record<string, { bg: string; border: string; value: string; sub: string }> = {
  clicks: { bg: 'rgba(249,115,22,0.10)', border: 'rgba(249,115,22,0.25)', value: 'var(--ef-text)', sub: 'var(--ef-accent)' },
  forms: { bg: 'rgba(20,184,166,0.10)', border: 'rgba(20,184,166,0.22)', value: 'var(--ef-text)', sub: '#14b8a6' },
  calls: { bg: 'rgba(245,158,11,0.10)', border: 'rgba(245,158,11,0.22)', value: 'var(--ef-text)', sub: '#f59e0b' },
  cash: { bg: 'rgba(22,163,74,0.12)', border: 'rgba(22,163,74,0.25)', value: '#16a34a', sub: '#16a34a' },
};

function Kpi({ tint, label, value, sub }: { tint: keyof typeof KPI_TINTS; label: string; value: string; sub: string }) {
  const t = KPI_TINTS[tint];
  return (
    <div className="rounded-xl border p-4" style={{ background: t.bg, borderColor: t.border }}>
      <div className="text-[12.5px]" style={{ color: 'var(--ef-text-dim)' }}>{label}</div>
      <div className="mt-1.5 text-[28px] font-semibold leading-none tabular-nums" style={{ color: t.value }}>{value}</div>
      <div className="mt-2 text-[12px] font-medium" style={{ color: t.sub }}>{sub}</div>
    </div>
  );
}

function Toggle<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            onClick={() => onChange(o.value)}
            className="rounded-md px-3 py-1 text-[12.5px] font-semibold transition-colors"
            style={{ background: active ? 'var(--ef-card-hover)' : 'transparent', color: active ? 'var(--ef-text)' : 'var(--ef-text-faint)' }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function ActivityIcon({ type }: { type: string }) {
  const common = { size: 15 };
  if (type === 'page_view') return <Eye {...common} />;
  if (type === 'click') return <MousePointerClick {...common} />;
  return <Activity {...common} />;
}

function ActivityTimelinePanel({ interactions }: { interactions: ActivityTimelineItem[] }) {
  return (
    <div className="ef-card ef-rise mt-4 p-5">
      <h2 className="text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>Visitor activity timeline</h2>
      <p className="mt-1 text-[12.5px]" style={{ color: 'var(--ef-text-faint)' }}>
        Opens, clicks, scrolls, hovers, watch time, and conversion activity for this content
      </p>
      {interactions.length === 0 ? (
        <div className="py-8 text-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
          No tracked visitor activity yet. Install the tracking script on the destination page to capture opens, scrolls, hovers, and page behavior.
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {interactions.slice(0, 40).map((item, index) => (
            <div key={`${item.occurredAt}-${index}`} className="grid grid-cols-[78px_26px_minmax(0,1fr)] gap-3">
              <div className="pt-0.5 text-right">
                <div className="text-[13px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{fmtTime(item.occurredAt)}</div>
                <div className="mt-1 text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{fmtDate(item.occurredAt)}</div>
              </div>
              <div className="relative flex justify-center">
                <span className="absolute top-6 bottom-[-18px] w-px" style={{ background: 'var(--ef-border)' }} />
                <span className="relative z-10 flex h-6 w-6 items-center justify-center rounded-full border bg-white" style={{ borderColor: item.eventType === 'click' ? '#22c55e' : 'var(--ef-border)', color: item.eventType === 'click' ? '#22c55e' : 'var(--ef-accent)' }}>
                  <ActivityIcon type={item.eventType} />
                </span>
              </div>
              <div className="min-w-0 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-semibold capitalize" style={{ color: 'var(--ef-text)' }}>{eventLabel(item.eventType)}</span>
                  {item.campaign && <span className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{item.campaign}</span>}
                </div>
                <div className="mt-1 text-[12.5px]" style={{ color: 'var(--ef-text-dim)' }}>
                  {item.browser} <span className="mx-1">-</span> {item.device} <span className="mx-1">-</span> {item.country}
                </div>
                {(item.eventType === 'click' || item.eventType === 'scroll' || item.eventType === 'hover' || item.eventType === 'watch_time' || item.eventType.startsWith('video_')) && (
                  <div className="mt-2 rounded-lg border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                    <div className="truncate text-[13px] font-semibold" style={{ color: 'var(--ef-text)' }}>
                      {item.linkId ?? item.smartLinkId ?? eventLabel(item.eventType)}
                    </div>
                    <div className="mt-1 truncate text-[12.5px]" style={{ color: '#00b850' }}>
                      {item.medium ?? (item.source === 'email' ? 'email tracked link' : item.platform)}
                    </div>
                    {(item.smartLinkId || item.contentId) && (
                      <div className="mt-2 border-t pt-2 text-[11.5px]" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-faint)' }}>
                        {item.smartLinkId ? <>SmartLink: <span className="rounded bg-white px-1.5 py-0.5 font-semibold" style={{ color: 'var(--ef-text)' }}>{item.smartLinkId}</span></> : null}
                        {!item.smartLinkId && item.contentId ? <>Content: <span className="rounded bg-white px-1.5 py-0.5 font-semibold" style={{ color: 'var(--ef-text)' }}>{item.contentId}</span></> : null}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LinkPerformancePanel({ links }: { links: LinkPerformanceItem[] }) {
  const total = links.reduce((sum, link) => sum + link.totalClicks, 0);
  return (
    <div className="ef-card ef-rise mt-4 p-5">
      <h2 className="flex items-center gap-2 text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>
        <BarChart3 size={15} style={{ color: 'var(--ef-accent)' }} /> Link performance analysis
      </h2>
      <p className="mt-1 text-[12.5px]" style={{ color: 'var(--ef-text-faint)' }}>{links.length} tracked links</p>
      {links.length === 0 ? (
        <div className="py-8 text-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>No tracked links yet.</div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead style={{ color: 'var(--ef-text-faint)' }}>
              <tr className="border-b" style={{ borderColor: 'var(--ef-border)' }}>
                <th className="py-2 font-semibold">Link text</th>
                <th className="py-2 font-semibold">Total clicks</th>
                <th className="py-2 font-semibold">Unique clicks</th>
                <th className="py-2 font-semibold">Click share</th>
              </tr>
            </thead>
            <tbody>
              {links.map((link) => {
                const share = total > 0 ? link.totalClicks / total : link.clickShare;
                return (
                  <tr key={link.linkId} className="border-b last:border-0" style={{ borderColor: 'var(--ef-border)' }}>
                    <td className="py-3">
                      <div className="font-semibold" style={{ color: 'var(--ef-text)' }}>{link.linkText}</div>
                      <div className="max-w-[420px] truncate text-[11.5px]" style={{ color: 'var(--ef-text-faint)' }}>
                        {link.destinationUrl ?? link.linkId}
                      </div>
                    </td>
                    <td className="py-3 font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{link.totalClicks}</td>
                    <td className="py-3 tabular-nums" style={{ color: 'var(--ef-text-dim)' }}>{link.uniqueClicks}</td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <span className="h-1.5 w-28 overflow-hidden rounded-full" style={{ background: 'var(--ef-bg-soft)' }}>
                          <span className="block h-full rounded-full" style={{ width: `${Math.min(100, share * 100)}%`, background: 'var(--ef-accent)' }} />
                        </span>
                        <span className="w-10 text-right tabular-nums" style={{ color: 'var(--ef-text-dim)' }}>{Math.round(share * 100)}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ page ------------------------------ */

type FunnelMode = 'funnel' | 'column';
type TimelineMode = 'clicks' | 'sales';

export default function VideoDetailPage() {
  const params = useParams<{ contentId: string }>();
  const contentId = params?.contentId;
  const [data, setData] = useState<VideoDetailResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [errored, setErrored] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [funnelMode, setFunnelMode] = useState<FunnelMode>('funnel');
  const [timelineMode, setTimelineMode] = useState<TimelineMode>('clicks');
  const [activity, setActivity] = useState<ActivityTimelineItem[]>([]);
  const [linkPerformance, setLinkPerformance] = useState<LinkPerformanceItem[]>([]);

  useEffect(() => {
    if (!contentId) return;
    let alive = true;
    getVideoDetail(contentId).then((d) => {
      if (!alive) return;
      setData(d);
      setErrored(d === null);
      setLoading(false);
    });
    Promise.all([
      getActivityTimeline({ contentId, limit: 120 }),
      getLinkPerformance({ contentId, limit: 50 }),
    ]).then(([timelineData, linkData]) => {
      if (!alive) return;
      setActivity(timelineData?.interactions ?? []);
      setLinkPerformance(linkData?.links ?? []);
    });
    return () => { alive = false; };
  }, [contentId, reloadKey]);

  const retry = () => {
    setErrored(false);
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  const funnelData: FunnelStage[] = useMemo(
    () =>
      (data?.funnelStages ?? []).map((s) => ({
        label: s.label,
        value: s.value,
        displayValue: compactNum(s.value),
        gradient: FUNNEL_GRAD,
      })),
    [data],
  );

  const columnPoints: BarPoint[] = useMemo(
    () => (data?.funnelStages ?? []).map((s) => ({ label: s.label, newUser: s.value, existingUser: 0 })),
    [data],
  );

  const v = data?.video;
  const m = data?.metrics;
  const timeline = data?.timeline;
  const isYT = v?.platform === 'YOUTUBE';
  const backLabel = v ? (isYT ? 'all videos' : 'all content') : 'all videos';
  const hasTimeline = !!timeline && timeline.bars.some((b) => b.clicks > 0 || (b.estimatedClicks ?? 0) > 0 || b.sales > 0);
  const hasEstimatedTimeline = !!timeline && (timeline.totalEstimatedClicks ?? 0) > 0;
  const hasExactTimeline = !!timeline && (timeline.observedTimestampClicks ?? timeline.totalClicks) > 0;
  const confidencePct = timeline?.estimateConfidence ? Math.round(timeline.estimateConfidence * 100) : 0;

  return (
    <div className="mx-auto max-w-[1200px] px-6 py-6">
      {/* top bar */}
      <div className="mb-5 flex items-center justify-between">
        <Link
          href="/dashboard/funnel"
          className="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[13px] font-semibold transition-colors hover:bg-[var(--ef-card-hover)]"
          style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
        >
          <ArrowLeft size={15} /> {backLabel}
        </Link>
        <span className="text-[14px] font-semibold" style={{ color: 'var(--ef-accent)' }}>track1on1</span>
      </div>

      {loading && (
        <div className="ef-card flex h-40 items-center justify-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
          Loading analytics...
        </div>
      )}

      {!loading && errored && (
        <div className="ef-card p-10 text-center text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
          <p>We couldn&rsquo;t load this content&rsquo;s analytics. It may have been removed, or the server is unavailable.</p>
          <div className="mt-3 flex items-center justify-center gap-2">
            <button
              onClick={retry}
              className="rounded-lg border px-3 py-1.5 text-[13px] font-semibold transition-colors hover:bg-[var(--ef-card-hover)]"
              style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
            >
              Retry
            </button>
            <Link href="/dashboard/funnel" className="underline" style={{ color: 'var(--ef-accent)' }}>
              Back to {backLabel}
            </Link>
          </div>
        </div>
      )}

      {!loading && v && m && (
        <>
          {/* video header */}
          <div className="mb-4 flex items-center gap-4 rounded-xl border p-4" style={{ background: 'rgba(249,115,22,0.06)', borderColor: 'rgba(249,115,22,0.18)' }}>
            <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-lg" style={{ background: 'var(--ef-bg-soft)' }}>
              {v.thumbnailUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={v.thumbnailUrl} alt="" className="h-full w-full object-cover" />
              ) : null}
              {isYT && (
                <span className="absolute inset-0 grid place-items-center" style={{ color: '#fff' }}>
                  <span className="grid h-9 w-9 place-items-center rounded-full" style={{ background: 'rgba(249,115,22,0.85)' }}>
                    <Play size={16} fill="#fff" />
                  </span>
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[20px] font-semibold" style={{ color: 'var(--ef-text)' }}>{v.title}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px]" style={{ color: 'var(--ef-text-dim)' }}>
                {v.publishedAt && <span>posted {fmtDate(v.publishedAt)}</span>}
                {v.durationSec > 0 && <span>{fmtDuration(v.durationSec)}</span>}
                <span>{compactNum(v.views)} views</span>
                {v.channelTitle && <span>{v.channelTitle}</span>}
              </div>
            </div>
            {v.isTopPerformer && (
              <span className="shrink-0 rounded-md px-2.5 py-1 text-[11px] font-bold text-white" style={{ background: 'var(--ef-accent)' }}>
                top performer
              </span>
            )}
          </div>

          {/* KPI row */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi tint="clicks" label="link clicks" value={full(m.clicks)} sub={`CTR ${pct(m.ctr, m.ctr < 10 ? 1 : 0)}`} />
            <Kpi tint="forms" label="forms filled" value={full(m.forms)} sub={`${ratePct(m.formRate, m.forms, m.clicks)} of clicks`} />
            <Kpi tint="calls" label="calls booked" value={full(m.calls)} sub={`${ratePct(m.callRate, m.calls, m.forms, 0)} of forms`} />
            <Kpi tint="cash" label="cash collected" value={usdK(m.cash)} sub={`${full(m.purchases)} closes - ${ratePct(m.closeRate, m.purchases, m.calls, 0)}`} />
          </div>

          {/* funnel viz */}
          <div className="ef-card ef-rise mt-4 p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>Conversion funnel</h2>
              <Toggle<FunnelMode>
                value={funnelMode}
                onChange={setFunnelMode}
                options={[{ value: 'funnel', label: 'Descending' }, { value: 'column', label: 'Column Graph' }]}
              />
            </div>
            {m.clicks === 0 ? (
              <div className="flex h-40 items-center justify-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
                No funnel activity for this content yet.
              </div>
            ) : funnelMode === 'funnel' ? (
              <div style={{ height: 300 }}>
                <FunnelChart
                  data={funnelData}
                  orientation="horizontal"
                  color="#f97316"
                  layers={4}
                  grid={false}
                  edges="curved"
                  formatValue={compactNum}
                  style={FUNNEL_STYLE}
                />
              </div>
            ) : (
              <SegmentedBarChart points={columnPoints} height={300} xTicks={4} />
            )}
          </div>

          {/* click-intent moments */}
          <div className="ef-card ef-rise mt-4 p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>
                <Clock size={15} style={{ color: 'var(--ef-accent)' }} />
                {hasEstimatedTimeline ? 'estimated click-intent moments' : 'click timestamps'} - what made viewers click
              </h2>
              <Toggle<TimelineMode>
                value={timelineMode}
                onChange={setTimelineMode}
                options={[{ value: 'clicks', label: 'clicks' }, { value: 'sales', label: 'sales' }]}
              />
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-4 text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--ef-accent)' }} /> {timelineMode === 'sales' ? 'sales by moment' : hasEstimatedTimeline ? 'click intent by moment' : 'click volume by timestamp'}</span>
              {hasExactTimeline && (
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border" style={{ borderColor: 'var(--ef-accent)' }} /> exact timestamp clicks</span>
              )}
              {hasEstimatedTimeline && (
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'rgba(249,115,22,0.35)' }} /> retention estimate · {confidencePct}% confidence</span>
              )}
              {timelineMode === 'clicks' && (
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--ef-pos)' }} /> key moment spike</span>
              )}
            </div>
            {hasTimeline ? (
              <>
                <ClickTimelineChart bars={timeline!.bars} durationSec={timeline!.durationSec} mode={timelineMode} height={264} />
                {timeline!.spike && (
                  <div className="mt-3 flex items-start gap-2 rounded-lg px-3 py-2.5 text-[12.5px]" style={{ background: 'rgba(249,115,22,0.08)', color: 'var(--ef-text-dim)' }}>
                    <Lightbulb size={15} className="mt-0.5 shrink-0" style={{ color: 'var(--ef-accent)' }} />
                    <span>
                      biggest spike at <span className="font-semibold" style={{ color: 'var(--ef-text)' }}>{fmtClock(timeline!.spike.t)}</span> - {(timeline!.spike.clicks + (timeline!.spike.estimatedClicks ?? 0)).toLocaleString()} {hasEstimatedTimeline ? 'intent clicks' : 'clicks'} concentrated in this window. consider repeating the CTA, proof, or objection handling near this moment.
                    </span>
                  </div>
                )}
                {hasEstimatedTimeline && (
                  <div className="mt-3 rounded-lg border px-3 py-2.5 text-[12.5px]" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>
                    Estimated from YouTube audience-retention shape plus Track1on1 smartlink clicks. Normal YouTube description links do not expose exact playback time, so exact moments appear only when the click came from a WatchLink/player CTA.
                  </div>
                )}
                {timeline?.retentionError && !hasEstimatedTimeline && (
                  <div className="mt-3 rounded-lg border px-3 py-2.5 text-[12.5px]" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>
                    Reconnect YouTube to enable retention-based click estimates for normal description links.
                  </div>
                )}
              </>
            ) : (
              <div className="flex h-40 items-center justify-center text-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
                No {isYT ? 'video click-intent' : 'content click'} data yet.
              </div>
            )}
          </div>

          {/* recent buyers */}
          <ActivityTimelinePanel interactions={activity} />
          <LinkPerformancePanel links={linkPerformance} />

          {/* recent buyers */}
          <div className="ef-card ef-rise mt-4 p-5">
            <h2 className="mb-3 flex items-center gap-2 text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>
              <Users size={15} style={{ color: 'var(--ef-accent)' }} /> recent buyers from this video
            </h2>
            {(data?.buyers ?? []).length === 0 ? (
              <div className="py-8 text-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
                No attributed buyers yet.
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--ef-border)' }}>
                {data!.buyers.map((b, i) => (
                  <div key={i} className="flex items-center gap-3 py-3" style={{ borderColor: 'var(--ef-border)' }}>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold" style={{ background: 'rgba(249,115,22,0.15)', color: 'var(--ef-accent)' }}>
                      {initials(b.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-semibold" style={{ color: 'var(--ef-text)' }}>{b.name}</div>
                      <div className="text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>
                        {b.clickedAtSec != null ? `clicked at ${fmtClock(b.clickedAtSec)}` : 'clicked'}
                        {b.delaySec != null ? ` - ${delayLabel(b.delaySec)}` : ''}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-[14px] font-bold tabular-nums" style={{ color: '#16a34a' }}>{usd(b.revenue)}</div>
                      <div className="text-[11.5px]" style={{ color: 'var(--ef-accent)' }}>{fmtDateTime(b.occurredAt)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
