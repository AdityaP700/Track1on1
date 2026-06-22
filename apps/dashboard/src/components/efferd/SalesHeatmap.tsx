'use client';

import React, { useState } from 'react';

/**
 * Day × hour sales heatmap (7 rows × 24 cols). Hovering a cell reports its value
 * + a "Thu 6a–7a" style label to the parent so it can update the headline.
 */
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HOUR_TICKS = [0, 6, 12, 18, 24];

function hourLabel(h: number): string {
  if (h === 0) return '12a';
  if (h === 12) return '12p';
  if (h === 24) return '12a';
  return h < 12 ? `${h}a` : `${h - 12}p`;
}

function hourRange(h: number): string {
  return `${hourLabel(h)}–${hourLabel(h + 1)}`;
}

export interface HeatCell {
  day: number; // 0..6
  hour: number; // 0..23
  value: number;
}

export function SalesHeatmap({
  cells,
  onHover,
}: {
  cells: HeatCell[];
  onHover?: (info: { value: number; label: string } | null) => void;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(1, ...cells.map((c) => c.value));
  const grid = new Map<string, number>();
  cells.forEach((c) => grid.set(`${c.day}-${c.hour}`, c.value));

  // Every cell is orange-toned: faint/dark for low, bright for the peak — no
  // grey empties (matches the reference).
  const intensity = (v: number) => 0.06 + (v / max) * 0.94;

  return (
    <div className="select-none">
      <div className="flex gap-2">
        {/* day labels */}
        <div className="flex flex-col justify-between py-[1px] pr-1">
          {DAYS.map((d) => (
            <div key={d} className="text-[10px] leading-none" style={{ color: 'var(--ef-text-faint)', height: 12 }}>
              {d}
            </div>
          ))}
        </div>

        {/* grid */}
        <div className="flex-1">
          <div className="flex flex-col gap-[3px]">
            {DAYS.map((_, day) => (
              <div key={day} className="flex gap-[3px]">
                {Array.from({ length: 24 }).map((_, hour) => {
                  const v = grid.get(`${day}-${hour}`) ?? 0;
                  const a = intensity(v);
                  const key = `${day}-${hour}`;
                  return (
                    <div
                      key={hour}
                      className="aspect-square flex-1 rounded-[2px] transition-transform duration-100"
                      style={{
                        background: `rgba(234, 88, 12, ${a})`,
                        outline: hover === key ? '1px solid var(--ef-text)' : 'none',
                        transform: hover === key ? 'scale(1.15)' : 'none',
                      }}
                      onMouseEnter={() => {
                        setHover(key);
                        onHover?.({ value: v, label: `${DAYS[day]} · ${hourRange(hour)}` });
                      }}
                      onMouseLeave={() => {
                        setHover(null);
                        onHover?.(null);
                      }}
                    />
                  );
                })}
              </div>
            ))}
          </div>

          {/* hour ticks */}
          <div className="relative mt-1 h-3">
            {HOUR_TICKS.map((h) => (
              <span
                key={h}
                className="absolute -translate-x-1/2 text-[10px]"
                style={{ left: `${(h / 24) * 100}%`, color: 'var(--ef-text-faint)' }}
              >
                {hourLabel(h)}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* legend */}
      <div className="mt-3 flex items-center gap-1.5">
        <span className="text-[10px]" style={{ color: 'var(--ef-text-faint)' }}>Lower</span>
        {[0.1, 0.37, 0.64, 0.95].map((a) => (
          <span key={a} className="h-2.5 w-2.5 rounded-[2px]" style={{ background: `rgba(234, 88, 12, ${a})` }} />
        ))}
        <span className="text-[10px]" style={{ color: 'var(--ef-text-faint)' }}>Higher</span>
      </div>
    </div>
  );
}
