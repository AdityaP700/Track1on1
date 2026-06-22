'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Receipt } from 'lucide-react';
import { getAttributionTimeseries, type AttributionTimeseriesResult } from '@/lib/api';
import { SectionHeader } from '@/components/efferd/SectionScaffold';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const usd0 = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(v || 0);
const num0 = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(v || 0);

interface MonthRow {
  key: string;
  label: string;
  clicks: number;
  forms: number;
  bookings: number;
  cash: number;
}

export default function ConversionReportsPage() {
  const [ts, setTs] = useState<AttributionTimeseriesResult | null>(null);

  useEffect(() => {
    let alive = true;
    getAttributionTimeseries({ days: 365 }).then((d) => {
      if (alive) setTs(d);
    });
    return () => {
      alive = false;
    };
  }, []);

  const rows = useMemo<MonthRow[]>(() => {
    const series = ts?.series ?? [];
    const byMonth = new Map<string, MonthRow>();
    for (const d of series) {
      const dt = new Date(d.date + 'T00:00:00');
      if (isNaN(dt.getTime())) continue;
      const key = `${dt.getFullYear()}-${String(dt.getMonth()).padStart(2, '0')}`;
      const row = byMonth.get(key) ?? { key, label: `${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`, clicks: 0, forms: 0, bookings: 0, cash: 0 };
      row.clicks += d.deeplinkClicks || 0;
      row.forms += d.forms || 0;
      row.bookings += d.bookings || 0;
      row.cash += d.cash || 0;
      byMonth.set(key, row);
    }
    return Array.from(byMonth.values()).sort((a, b) => b.key.localeCompare(a.key)).slice(0, 12);
  }, [ts]);

  const rate = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '—');

  return (
    <div className="mx-auto max-w-[1200px] px-6 py-6">
      <SectionHeader
        icon={Receipt}
        title="Conversion Reports"
        description="Month-by-month funnel performance — clicks through to cash, with stage conversion rates."
      />

      {!ts ? (
        <div className="ef-card flex h-40 items-center justify-center text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>
          Loading report…
        </div>
      ) : rows.length === 0 ? (
        <div className="ef-card p-10 text-center text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
          No conversion data yet.
        </div>
      ) : (
        <div className="ef-card overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr style={{ color: 'var(--ef-text-faint)' }} className="text-left text-[10px] font-semibold uppercase tracking-wider">
                <th className="px-4 py-3">Month</th>
                <th className="px-4 py-3 text-right">Link Clicks</th>
                <th className="px-4 py-3 text-right">Forms</th>
                <th className="px-4 py-3 text-right">Booked</th>
                <th className="px-4 py-3 text-right">Cash</th>
                <th className="px-4 py-3 text-right">Click→Form</th>
                <th className="px-4 py-3 text-right">Click→Booked</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-t" style={{ borderColor: 'var(--ef-border)' }}>
                  <td className="px-4 py-3 font-medium" style={{ color: 'var(--ef-text)' }}>{r.label}</td>
                  <td className="px-4 py-3 text-right tabular-nums" style={{ color: 'var(--ef-text-dim)' }}>{num0(r.clicks)}</td>
                  <td className="px-4 py-3 text-right tabular-nums" style={{ color: 'var(--ef-text-dim)' }}>{num0(r.forms)}</td>
                  <td className="px-4 py-3 text-right tabular-nums" style={{ color: 'var(--ef-text-dim)' }}>{num0(r.bookings)}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{usd0(r.cash)}</td>
                  <td className="px-4 py-3 text-right tabular-nums" style={{ color: 'var(--ef-accent)' }}>{rate(r.forms, r.clicks)}</td>
                  <td className="px-4 py-3 text-right tabular-nums" style={{ color: 'var(--ef-accent)' }}>{rate(r.bookings, r.clicks)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
