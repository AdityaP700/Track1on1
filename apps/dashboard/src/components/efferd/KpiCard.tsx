'use client';

import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { MiniBars } from './MiniBars';
import { CardCorners } from './CardCorners';

/**
 * KPI stat card matching Efferd's top row: small icon + label, a large value
 * that counts up on mount, a coloured delta vs prior period, and a compact
 * LED-block sparkline pinned to the right.
 */
function KpiCardImpl({
  icon,
  label,
  value,
  format,
  deltaPct,
  spark,
  index = 0,
}: {
  icon: React.ReactNode;
  label: string;
  /** raw numeric value for the count-up */
  value: number;
  /** how to render the (animated) numeric value */
  format: (v: number) => string;
  deltaPct: number;
  spark: number[];
  index?: number;
}) {
  const display = useFormattedCountUp(value, format, 900, index * 80);
  const positive = deltaPct >= 0;

  return (
    <div
      className="ef-card ef-rise flex flex-col justify-between p-4 relative"
      style={{ animationDelay: `${index * 70}ms` }}
    >
      <CardCorners />
      <div className="flex items-center gap-1.5 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
        <span className="opacity-70">{icon}</span>
        <span>{label}</span>
      </div>

      <div className="mt-2 flex items-end justify-between gap-2">
        <div>
          <div
            className="text-[26px] font-semibold leading-none tracking-tight tabular-nums"
            style={{ color: 'var(--ef-text)' }}
          >
            {display}
          </div>
          <div className="mt-2 flex items-center gap-1 text-[12px]">
            <span
              className="inline-flex items-center gap-0.5 font-medium"
              style={{ color: positive ? 'var(--ef-pos)' : 'var(--ef-neg)' }}
            >
              {positive ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
              {Math.abs(deltaPct).toFixed(1)}%
            </span>
            <span style={{ color: 'var(--ef-text-faint)' }}>vs prior 30 days</span>
          </div>
        </div>
        <MiniBars data={spark} />
      </div>
    </div>
  );
}

export const KpiCard = React.memo(KpiCardImpl);

/** Count up to `target` on mount, formatting each frame with `format`. */
export function useFormattedCountUp(
  target: number,
  format: (v: number) => string,
  duration = 900,
  delay = 0,
): string {
  const [val, setVal] = useState(0);
  useEffect(() => {
    let start: number | null = null;
    let id = 0;
    const tick = (t: number) => {
      if (start === null) start = t;
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3); // easeOutCubic
      setVal(target * eased);
      if (p < 1) id = requestAnimationFrame(tick);
    };
    const timeout = setTimeout(() => {
      id = requestAnimationFrame(tick);
    }, delay);
    return () => {
      clearTimeout(timeout);
      cancelAnimationFrame(id);
    };
  }, [target, duration, delay]);
  return format(val);
}
