'use client';

import React from 'react';

/**
 * Compact LED-block sparkline pinned to the right of each KPI card. A row of
 * short orange columns (dim) with the peak column highlighted bright — the same
 * equalizer language as the big SegmentedBarChart, miniaturised.
 */
function MiniBarsImpl({
  data,
  width = 96,
  height = 42,
  segHeight = 2.5,
  segGap = 1.6,
}: {
  data: number[];
  width?: number;
  height?: number;
  segHeight?: number;
  segGap?: number;
}) {
  // Cap to a tidy column count for a dense, even look.
  const cols = data.length > 14 ? data.slice(-14) : data;
  const max = Math.max(1, ...cols);
  const peak = cols.reduce((best, v, i, arr) => (v > arr[best] ? i : best), 0);
  const unit = segHeight + segGap;
  const rowsCap = Math.max(3, Math.floor(height / unit));

  return (
    <div className="flex items-end justify-end gap-[2px]" style={{ width, height }}>
      {cols.map((v, i) => {
        // at least 2 rows so the sparkline never looks empty
        const rows = Math.max(2, Math.round((v / max) * rowsCap));
        const isPeak = i === peak;
        return (
          <div key={i} className="flex flex-col-reverse" style={{ flex: '0 0 auto', width: 4 }}>
            {Array.from({ length: rows }).map((_, r) => (
              <div
                key={r}
                style={{
                  height: segHeight,
                  marginTop: segGap,
                  width: 4,
                  borderRadius: 1.5,
                  background: isPeak ? 'var(--ef-bar-top)' : '#9a3412',
                  animation: `ef-grow 320ms cubic-bezier(0.22,1,0.36,1) ${i * 12 + r * 5}ms both`,
                  transformOrigin: 'bottom',
                }}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}

export const MiniBars = React.memo(MiniBarsImpl);
