'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Filter,
  ChevronDown,
  Search,
  Calendar,
  SlidersHorizontal,
  Youtube,
  Instagram,
  Play,
  Hash,
  MousePointerClick,
  Layers,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  getFunnelContentPerformance,
  type FunnelContentResult,
  type ContentFunnelGroup,
  type ContentPerformanceItem,
  type DataStatus,
} from '@/lib/api';

/* ------------------------------ formatters ------------------------------ */

const compact = (n: number) =>
  new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const full = (n: number) => new Intl.NumberFormat('en-US').format(n);
const usd = (n: number) =>
  '$' + new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n);
const usdK = (n: number) =>
  '$' + new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n).toLowerCase();
const rate = (n: number, dp = 1) => `${n.toFixed(dp)}%`;

function fmtDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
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

function PlatformIcon({ platform, size = 14 }: { platform: string; size?: number }) {
  if (platform === 'YOUTUBE') return <Youtube size={size} />;
  if (platform === 'INSTAGRAM') return <Instagram size={size} />;
  return <Hash size={size} />;
}

/* ------------------------------ filter pill ------------------------------ */

function PillSelect({
  icon: Icon,
  value,
  onChange,
  options,
}: {
  icon: LucideIcon;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="relative">
      <Icon
        size={14}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
        style={{ color: 'var(--ef-text-faint)' }}
      />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 appearance-none rounded-lg border pl-8 pr-8 text-[13px] font-medium outline-none"
        style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={14}
        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
        style={{ color: 'var(--ef-text-faint)' }}
      />
    </div>
  );
}

/* ------------------------------ KPI card ------------------------------ */

function Kpi({ label, value, sub, subColor }: { label: string; value: string; sub: string; subColor?: string }) {
  return (
    <div className="ef-card p-4">
      <div className="text-[12.5px]" style={{ color: 'var(--ef-text-dim)' }}>
        {label}
      </div>
      <div className="mt-1.5 text-[26px] font-semibold leading-none tabular-nums" style={{ color: 'var(--ef-text)' }}>
        {value}
      </div>
      <div className="mt-2 text-[12px] font-medium" style={{ color: subColor ?? 'var(--ef-text-faint)' }}>
        {sub}
      </div>
    </div>
  );
}

/* ------------------------------ row cells ------------------------------ */

function KvLine({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>{label}</span>
      <span className="text-[13px] font-semibold tabular-nums" style={{ color: valueColor ?? 'var(--ef-text)' }}>{value}</span>
    </div>
  );
}

function DmRow({ dot, label, value, pct, pctColor }: { dot: string; label: string; value: string; pct?: string; pctColor?: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: dot }} />
      <span className="text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>{label}</span>
      <span className="ml-auto text-[13px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{value}</span>
      {pct && <span className="w-9 text-right text-[11px] font-semibold tabular-nums" style={{ color: pctColor }}>{pct}</span>}
    </div>
  );
}

function FunnelCell({ item, maxClicks }: { item: ContentPerformanceItem; maxClicks: number }) {
  const fill = Math.max(2, Math.round((item.clicks / maxClicks) * 100));
  return (
    <div className="space-y-[5px]">
      <KvLine label="link clicks" value={full(item.clicks)} />
      <div className="h-[3px] w-full overflow-hidden rounded-full" style={{ background: 'var(--ef-bar-ghost)' }}>
        <div className="h-full rounded-full" style={{ width: `${fill}%`, background: 'var(--ef-accent)' }} />
      </div>
      <KvLine label="forms" value={full(item.forms)} />
      <KvLine label="calls booked" value={full(item.calls)} />
      <KvLine label="cash collected" value={usd(item.cash)} />
    </div>
  );
}

function DmCell({ item }: { item: ContentPerformanceItem }) {
  const dm = item.dm;
  if (!dm) return <div className="text-[12px]" style={{ color: 'var(--ef-text-ghost)' }}>—</div>;
  const closedOfResponded = dm.responded > 0 ? (dm.closed / dm.responded) * 100 : 0;
  return (
    <div className="space-y-[7px]">
      <DmRow dot="var(--ef-accent)" label="DMs sent" value={full(dm.sent)} />
      <DmRow dot="#fdba74" label="responded" value={full(dm.responded)} pct={rate(dm.responseRate, 0)} pctColor="var(--ef-text-dim)" />
      <DmRow dot="var(--ef-pos)" label="closed" value={full(dm.closed)} pct={rate(closedOfResponded)} pctColor="var(--ef-pos)" />
    </div>
  );
}

function RatesCell({ item, dmClose }: { item: ContentPerformanceItem; dmClose: boolean }) {
  return (
    <div className="space-y-[5px]">
      <KvLine label="CTR" value={rate(item.ctr)} valueColor="var(--ef-accent)" />
      <KvLine label="form rate" value={rate(item.formRate)} valueColor="var(--ef-text)" />
      {dmClose && item.dm ? (
        <KvLine label="DM close" value={rate(item.dm.closeRate)} valueColor="var(--ef-pos)" />
      ) : (
        <KvLine label="close rate" value={rate(item.closeRate)} valueColor="var(--ef-pos)" />
      )}
      <KvLine label="conv." value={rate(item.convRate, 2)} valueColor="var(--ef-text-dim)" />
    </div>
  );
}

/* ------------------------------ platform section ------------------------------ */

function PlatformSection({ group, sortKey }: { group: ContentFunnelGroup; sortKey: SortKey }) {
  const hasDm = group.items.some((i) => i.dm);
  const items = useMemo(() => {
    const arr = [...group.items];
    arr.sort((a, b) => {
      if (sortKey === 'clicks') return b.clicks - a.clicks;
      if (sortKey === 'conv') return b.convRate - a.convRate;
      if (sortKey === 'dm') return (b.dm?.sent ?? 0) - (a.dm?.sent ?? 0);
      return b.cash - a.cash;
    });
    return arr;
  }, [group.items, sortKey]);
  const maxClicks = Math.max(1, ...items.map((i) => i.clicks));

  // Column template: content | views | funnel | (dm) | rates
  const cols = hasDm ? 'grid-cols-[1.7fr_0.55fr_1.15fr_1fr_0.95fr]' : 'grid-cols-[1.9fr_0.55fr_1.45fr_1.05fr]';

  return (
    <section className="mt-6">
      <div className="mb-2 flex items-center gap-2">
        <span
          className="flex h-6 w-6 items-center justify-center rounded-md"
          style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-accent)' }}
        >
          <PlatformIcon platform={group.platform} size={14} />
        </span>
        <h2 className="text-[14px] font-semibold lowercase" style={{ color: 'var(--ef-text)' }}>
          {group.label}
        </h2>
        <span className="ml-2 text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>
          {items.length} {items.length === 1 ? 'item' : 'items'} · {compact(group.clicks)} clicks · {usdK(group.cash)}
        </span>
      </div>

      <div className="ef-card overflow-hidden p-0">
        {/* header */}
        <div
          className={`grid ${cols} gap-4 border-b px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide`}
          style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-faint)' }}
        >
          <div>{group.platform === 'YOUTUBE' ? 'video' : 'content'}</div>
          <div>views</div>
          <div>funnel</div>
          {hasDm && <div>dm funnel</div>}
          <div>rates</div>
        </div>

        {/* rows */}
        <div className="divide-y" style={{ borderColor: 'var(--ef-border)' }}>
          {items.map((item) => (
            <Link
              key={item.contentId}
              href={`/dashboard/funnel/${item.contentId}`}
              className={`grid ${cols} items-center gap-4 px-5 py-4 transition-colors hover:bg-[var(--ef-card-hover)]`}
              style={{ borderColor: 'var(--ef-border)' }}
            >
              {/* content */}
              <div className="flex min-w-0 items-center gap-3">
                <div className="relative h-11 w-16 shrink-0 overflow-hidden rounded-md" style={{ background: 'var(--ef-bg-soft)' }}>
                  {item.thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.thumbnailUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center" style={{ color: 'var(--ef-accent)' }}>
                      <Play size={16} />
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <span
                    className="line-clamp-2 text-[13.5px] font-semibold"
                    style={{ color: 'var(--ef-text)' }}
                  >
                    {item.title}
                  </span>
                  <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--ef-text-faint)' }}>
                    {group.platform === 'INSTAGRAM' ? 'reel' : fmtDate(item.publishedAt)}
                    {group.platform === 'INSTAGRAM'
                      ? ` · ${fmtDate(item.publishedAt)}`
                      : item.durationSec > 0
                      ? ` · ${Math.round(item.durationSec / 60)} min`
                      : ''}
                  </div>
                </div>
              </div>

              {/* views */}
              <div>
                <div className="text-[15px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>
                  {compact(item.views)}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>views</div>
              </div>

              {/* funnel */}
              <FunnelCell item={item} maxClicks={maxClicks} />

              {/* dm funnel (instagram) */}
              {hasDm && <DmCell item={item} />}

              {/* rates */}
              <RatesCell item={item} dmClose={hasDm} />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------ page ------------------------------ */

type SortKey = 'cash' | 'clicks' | 'conv' | 'dm';

const RANGE_OPTIONS = [
  { value: '7', label: 'last 7 days' },
  { value: '30', label: 'last 30 days' },
  { value: '90', label: 'last 90 days' },
  { value: '365', label: 'last 12 months' },
  { value: 'all', label: 'all time' },
];

export default function FunnelAnalyticsPage() {
  const [range, setRange] = useState('30');
  const [result, setResult] = useState<FunnelContentResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [platform, setPlatform] = useState('all');
  const [sortKey, setSortKey] = useState<SortKey>('cash');
  const [query, setQuery] = useState('');

  const days = range === 'all' ? undefined : Number(range);

  useEffect(() => {
    let alive = true;
    getFunnelContentPerformance(days).then((d) => {
      if (!alive) return;
      setResult(d);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [days]);

  const stale = result != null && result.rangeDays !== (days ?? null);
  const t = result?.totals;
  const status = result?.dataStatus;

  const platformOptions = useMemo(() => {
    const opts = [{ value: 'all', label: 'all platforms' }];
    for (const g of result?.groups ?? []) opts.push({ value: g.platform, label: g.platform.toLowerCase() });
    return opts;
  }, [result]);

  const groups = useMemo(() => {
    let gs = result?.groups ?? [];
    if (platform !== 'all') gs = gs.filter((g) => g.platform === platform);
    const q = query.trim().toLowerCase();
    if (q) {
      gs = gs
        .map((g) => ({ ...g, items: g.items.filter((i) => i.title.toLowerCase().includes(q)) }))
        .filter((g) => g.items.length > 0);
    }
    return gs;
  }, [result, platform, query]);

  return (
    <div className="mx-auto max-w-[1400px] px-6 py-6">
      {/* filter bar */}
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 pr-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md" style={{ background: 'rgba(249,115,22,0.15)', color: 'var(--ef-accent)' }}>
            <Filter size={15} />
          </span>
          <span className="text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>Funnel Analytics</span>
          {stale && <span className="ml-1 text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>updating…</span>}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2.5">
          <PillSelect icon={Layers} value={platform} onChange={setPlatform} options={platformOptions} />
          <PillSelect icon={Calendar} value={range} onChange={setRange} options={RANGE_OPTIONS} />
          <PillSelect
            icon={SlidersHorizontal}
            value={sortKey}
            onChange={(v) => setSortKey(v as SortKey)}
            options={[
              { value: 'cash', label: 'sort: revenue' },
              { value: 'clicks', label: 'sort: clicks' },
              { value: 'conv', label: 'sort: conv. rate' },
              { value: 'dm', label: 'sort: DMs sent' },
            ]}
          />
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ef-text-faint)' }} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="all content"
              className="h-9 w-44 rounded-lg border pl-8 pr-3 text-[13px] outline-none"
              style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
            />
          </div>
        </div>
      </div>

      {status && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5 text-[11px]">
          {(['views', 'clicks', 'conversions', 'revenue', 'ctr'] as const).map((key) => (
            <span key={key} className="rounded-full border px-2 py-0.5 font-medium" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: statusColor(status[key]) }}>
              {key}: {statusLabel(status[key])}
            </span>
          ))}
        </div>
      )}

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        <Kpi
          label="link clicks"
          value={t ? full(t.clicks) : '—'}
          sub={
            t?.clicksDelta != null
              ? `${t.clicksDelta >= 0 ? '+' : ''}${t.clicksDelta}% vs prior`
              : 'vs prior period'
          }
          subColor={t?.clicksDelta != null ? (t.clicksDelta >= 0 ? 'var(--ef-pos)' : 'var(--ef-neg)') : undefined}
        />
        <Kpi label="forms filled" value={t ? full(t.forms) : '—'} sub={t ? `${rate(t.formRate)} of clicks` : ''} />
        <Kpi label="calls booked" value={t ? full(t.calls) : '—'} sub={t ? `${rate(t.callRate, 0)} of forms` : ''} />
        <Kpi label="cash collected" value={t ? usdK(t.cash) : '—'} sub={t ? `${full(t.purchases)} closes` : ''} />
        <Kpi label="avg conv. rate" value={t ? rate(t.convRate, 2) : '—'} sub={t ? `CTR avg ${rate(t.ctrAvg)}` : ''} subColor="var(--ef-accent)" />
      </div>

      {/* sections */}
      {loading && (
        <div className="ef-card mt-6 flex h-40 items-center justify-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
          Loading content funnels…
        </div>
      )}
      {!loading && groups.length === 0 && (
        <div className="ef-card mt-6 p-10 text-center" style={{ color: 'var(--ef-text-dim)' }}>
          <MousePointerClick size={28} className="mx-auto mb-2" style={{ color: 'var(--ef-text-ghost)' }} />
          <p className="text-[13px]">No content activity in this window.</p>
          <p className="mt-1 text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>
            Add SmartLinks to your videos &amp; reels, or widen the date range.
          </p>
        </div>
      )}
      {!loading && groups.map((g) => <PlatformSection key={g.platform} group={g} sortKey={sortKey} />)}
    </div>
  );
}
