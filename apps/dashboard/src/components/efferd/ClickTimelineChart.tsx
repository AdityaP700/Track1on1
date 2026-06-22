'use client';

import React from 'react';

export interface TimelineBarPoint {
  /** seconds into the video */
  t: number;
  clicks: number;
  estimatedClicks?: number;
  /** revenue ($) attributed to this moment */
  sales: number;
  /** key-moment spike → rendered green */
  spike: boolean;
  confidence?: number;
  reason?: string;
}

interface ClickTimelineChartProps {
  bars: TimelineBarPoint[];
  durationSec: number;
  mode?: 'clicks' | 'sales';
  height?: number;
  onHover?: (index: number | null) => void;
}

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${m.toString().padStart(2, '0')}:${r.toString().padStart(2, '0')}`
    : `${m}:${r.toString().padStart(2, '0')}`;
}

/** Round a max value up to a clean axis ceiling (1/2/2.5/5 × 10^n). */
function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const norm = v / mag;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return step * mag;
}

const compact = (n: number) =>
  new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

function ClickTimelineChartImpl({
  bars,
  durationSec,
  mode = 'clicks',
  height = 264,
  onHover,
}: ClickTimelineChartProps) {
  const values = bars.map((b) => (mode === 'sales' ? b.sales : b.clicks + (b.estimatedClicks ?? 0)));
  const rawMax = values.reduce((m, v) => Math.max(m, v), 0);
  const max = niceCeil(rawMax);
  const plotH = height - 26; // leave room for x-axis labels

  // All-zero for the active mode (e.g. clicks exist but no attributed sales) →
  // show an honest note instead of a misleading $1-scaled empty axis.
  if (rawMax <= 0) {
    return (
      <div
        className="flex w-full items-center justify-center text-[13px]"
        style={{ height, color: 'var(--ef-text-faint)' }}
      >
        No {mode === 'sales' ? 'sales attributed to timestamps' : 'click'} data for this view yet.
      </div>
    );
  }

  const yTicks = [max, max * (2 / 3), max / 3, 0];
  const fmtY = (v: number) => (mode === 'sales' ? `$${compact(v)}` : compact(v));

  // ~6 evenly spaced time ticks across 0..duration
  const tickCount = Math.min(7, Math.max(2, bars.length));
  const xTicks = Array.from({ length: tickCount }, (_, i) =>
    Math.round((durationSec * i) / (tickCount - 1)),
  );

  return (
    <div className="flex w-full select-none" style={{ height }}>
      {/* y-axis */}
      <div
        className="flex w-12 shrink-0 flex-col justify-between pr-2 text-right text-[11px]"
        style={{ height: plotH, color: 'var(--ef-text-ghost)' }}
      >
        {yTicks.map((v, i) => (
          <span key={i} className="tabular-nums leading-none">{fmtY(v)}</span>
        ))}
      </div>

      {/* plot + x-axis */}
      <div className="min-w-0 flex-1">
        <div className="relative" style={{ height: plotH }}>
          {/* gridlines */}
          {yTicks.map((_, i) => (
            <div
              key={i}
              className="absolute inset-x-0 border-t"
              style={{ top: (plotH * i) / (yTicks.length - 1), borderColor: 'var(--ef-border)', opacity: 0.5 }}
            />
          ))}
          {/* bars */}
          <div className="group/clt absolute inset-0 flex items-end justify-between gap-[3px]">
            {bars.map((b, i) => {
              const estimated = b.estimatedClicks ?? 0;
              const v = mode === 'sales' ? b.sales : b.clicks + estimated;
              const h = max > 0 ? Math.max(v > 0 ? 3 : 0, (v / max) * plotH) : 0;
              return (
                <div
                  key={i}
                  className="group/bar relative flex-1 cursor-default rounded-t-[2px] transition-[filter,opacity] duration-150 hover:!opacity-100 group-hover/clt:opacity-40"
                  style={{
                    height: h,
                    // green "key moment" highlight only applies to the clicks view —
                    // the spike flag is computed from click concentration, not sales.
                    background: b.spike && mode === 'clicks' ? 'var(--ef-pos)' : 'var(--ef-accent)',
                  }}
                  onMouseEnter={() => onHover?.(i)}
                  onMouseLeave={() => onHover?.(null)}
                >
                  {/* tooltip */}
                  <div
                    className="pointer-events-none absolute -top-9 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] group-hover/bar:block"
                    style={{ background: 'var(--ef-card)', borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
                  >
                    <span className="tabular-nums">{fmtClock(b.t)}</span> ·{' '}
                    <span className="font-semibold tabular-nums">
                      {mode === 'sales'
                        ? `$${compact(b.sales)}`
                        : estimated > 0
                          ? `${v.toLocaleString()} intent clicks (${estimated.toLocaleString()} est.)`
                          : `${b.clicks.toLocaleString()} clicks`}
                    </span>
                    {mode === 'clicks' && b.confidence ? (
                      <span style={{ color: 'var(--ef-text-faint)' }}> · {Math.round(b.confidence * 100)}%</span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {/* x-axis */}
        <div className="mt-1.5 flex justify-between text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>
          {xTicks.map((t, i) => (
            <span key={i} className="tabular-nums">{fmtClock(t)}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

export const ClickTimelineChart = React.memo(ClickTimelineChartImpl);
export default ClickTimelineChart;
