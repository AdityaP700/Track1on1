'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { FileBarChart, DollarSign, ShoppingBag, Receipt, Filter as FilterIcon, ArrowUp, ArrowDown } from 'lucide-react';
import { getAttributionTimeseries, type AttributionTimeseriesResult } from '@/lib/api';
import { SectionHeader } from '@/components/efferd/SectionScaffold';
import { countryName } from '@/components/efferd/country-geo';

const usd0 = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(v || 0);
const usd2 = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v || 0);
const num0 = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(v || 0);

type Period = 30 | 90 | 180;

function Delta({ pct }: { pct: number }) {
  const positive = pct >= 0;
  return (
    <span className="inline-flex items-center gap-0.5 text-[12px] font-medium" style={{ color: positive ? 'var(--ef-pos)' : 'var(--ef-neg)' }}>
      {positive ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
      {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

function Kpi({ icon, label, value, delta }: { icon: React.ReactNode; label: string; value: string; delta: number }) {
  return (
    <div className="ef-card p-4">
      <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>
        <span style={{ color: 'var(--ef-accent)' }}>{icon}</span>
        {label}
      </div>
      <div className="mt-2 text-[26px] font-semibold leading-none tabular-nums" style={{ color: 'var(--ef-text)' }}>
        {value}
      </div>
      <div className="mt-2 flex items-center gap-1 text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>
        <Delta pct={delta} /> vs prior period
      </div>
    </div>
  );
}

function BarRow({ label, value, pct, max }: { label: string; value: string; pct: number; max: number }) {
  return (
    <div>
      <div className="flex items-center justify-between text-[13px]">
        <span style={{ color: 'var(--ef-text)' }}>{label}</span>
        <span className="tabular-nums" style={{ color: 'var(--ef-text-dim)' }}>{value}</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--ef-bg-soft)' }}>
        <div className="h-full rounded-full" style={{ width: `${Math.max(2, (pct / max) * 100)}%`, background: 'var(--ef-accent)' }} />
      </div>
    </div>
  );
}

export default function ReportsPage() {
  const [ts, setTs] = useState<AttributionTimeseriesResult | null>(null);
  const [period, setPeriod] = useState<Period>(30);

  useEffect(() => {
    let alive = true;
    getAttributionTimeseries({ days: 365 }).then((d) => {
      if (alive) setTs(d);
    });
    return () => {
      alive = false;
    };
  }, []);

  const report = useMemo(() => {
    const series = ts?.series ?? [];
    const cur = series.slice(-period);
    const prev = series.slice(-2 * period, -period);
    const sum = (arr: typeof series, k: 'cash' | 'bookings' | 'forms' | 'deeplinkClicks') => arr.reduce((s, d) => s + (d[k] || 0), 0);
    const rev = sum(cur, 'cash');
    const revPrev = sum(prev, 'cash');
    const orders = sum(cur, 'bookings');
    const ordersPrev = sum(prev, 'bookings');
    const clicks = sum(cur, 'deeplinkClicks');
    const forms = sum(cur, 'forms');
    const aov = orders > 0 ? rev / orders : 0;
    const aovPrev = ordersPrev > 0 ? revPrev / ordersPrev : 0;
    const conv = clicks > 0 ? ((orders + forms) / clicks) * 100 : 0;
    const clicksPrev = sum(prev, 'deeplinkClicks');
    const convPrev = clicksPrev > 0 ? ((ordersPrev + sum(prev, 'forms')) / clicksPrev) * 100 : 0;
    const pct = (a: number, b: number) => (b > 0 ? ((a - b) / b) * 100 : a > 0 ? 100 : 0);
    // purchases count in window — approximate from totals proportion isn't available per-day, so use bookings as orders
    return {
      rev, orders, aov, conv,
      dRev: pct(rev, revPrev), dOrders: pct(orders, ordersPrev), dAov: pct(aov, aovPrev), dConv: pct(conv, convPrev),
      funnel: [
        { label: 'Link Clicks', value: clicks },
        { label: 'Forms', value: forms },
        { label: 'Booked Calls', value: orders },
        { label: 'Cash Collected', value: ts?.totals.purchases ?? 0 },
      ],
    };
  }, [ts, period]);

  const channels = (ts?.trafficSources ?? []).filter((s) => s.value > 0).slice(0, 6);
  const channelMax = Math.max(1, ...channels.map((c) => c.value));
  const countries = (ts?.countries ?? []).filter((c) => c.clicks > 0).slice(0, 6);
  const countryMax = Math.max(1, ...countries.map((c) => c.clicks));
  const funnelBase = Math.max(1, report.funnel[0].value);

  return (
    <div className="mx-auto max-w-[1200px] px-6 py-6">
      <SectionHeader
        icon={FileBarChart}
        title="Executive Reports"
        description="A high-level revenue & growth summary across the funnel. Pick a window to compare against the prior period."
        action={
          <div className="flex items-center gap-0.5 rounded-lg border p-0.5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
            {([30, 90, 180] as Period[]).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className="rounded-md px-3 py-1 text-[12px] font-medium transition-colors"
                style={{ background: period === p ? 'var(--ef-card-hover)' : 'transparent', color: period === p ? 'var(--ef-text)' : 'var(--ef-text-faint)' }}
              >
                {p}d
              </button>
            ))}
          </div>
        }
      />

      {!ts ? (
        <div className="ef-card flex h-40 items-center justify-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
          Loading report…
        </div>
      ) : (
        <div className="space-y-4">
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Kpi icon={<DollarSign size={14} />} label="Revenue" value={usd0(report.rev)} delta={report.dRev} />
            <Kpi icon={<ShoppingBag size={14} />} label="Orders" value={num0(report.orders)} delta={report.dOrders} />
            <Kpi icon={<Receipt size={14} />} label="Avg order value" value={usd2(report.aov)} delta={report.dAov} />
            <Kpi icon={<FilterIcon size={14} />} label="Conversion" value={`${report.conv.toFixed(2)}%`} delta={report.dConv} />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.3fr_1fr]">
            {/* Funnel */}
            <div className="ef-card p-5">
              <div className="mb-4 text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>Conversion funnel</div>
              <div className="space-y-3">
                {report.funnel.map((stage, i) => {
                  const pctOfTop = (stage.value / funnelBase) * 100;
                  const stepConv = i === 0 ? 100 : report.funnel[i - 1].value > 0 ? (stage.value / report.funnel[i - 1].value) * 100 : 0;
                  return (
                    <div key={stage.label}>
                      <div className="flex items-center justify-between text-[13px]">
                        <span style={{ color: 'var(--ef-text)' }}>{stage.label}</span>
                        <span className="tabular-nums" style={{ color: 'var(--ef-text-dim)' }}>
                          {num0(stage.value)} · {pctOfTop.toFixed(1)}%
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-2 flex-1 overflow-hidden rounded" style={{ background: 'var(--ef-bg-soft)' }}>
                          <div className="h-full rounded" style={{ width: `${Math.max(2, pctOfTop)}%`, background: i === 0 ? 'var(--ef-accent)' : '#fb923c' }} />
                        </div>
                        {i > 0 && (
                          <span className="w-12 text-right text-[11px] tabular-nums" style={{ color: 'var(--ef-text-faint)' }}>
                            {stepConv.toFixed(0)}%
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Channel mix */}
            <div className="ef-card p-5">
              <div className="mb-4 text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>Top channels</div>
              <div className="space-y-3">
                {channels.length === 0 && <div className="text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>No channel data yet.</div>}
                {channels.map((c) => (
                  <BarRow key={c.label} label={c.label} value={`${c.percent.toFixed(1)}%`} pct={c.value} max={channelMax} />
                ))}
              </div>
            </div>
          </div>

          {/* Geography */}
          <div className="ef-card p-5">
            <div className="mb-4 text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>Top geographies</div>
            <div className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
              {countries.length === 0 && <div className="text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>No geographic data yet.</div>}
              {countries.map((c) => (
                <BarRow key={c.country} label={countryName(c.country)} value={num0(c.clicks)} pct={c.clicks} max={countryMax} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
