'use client';

import React from 'react';

/**
 * The right-hand "$92.5K · Revenue from campaigns" chart. Thin vertical LED-block
 * bars, one per month. Hover is fully CSS-driven (thicken + highlight + label +
 * dim siblings) so it never re-renders React — only `onHover` fires for the
 * card headline. The whole column grows in once on mount.
 */
export interface CampaignPoint {
  label: string; // e.g. "Jan"
  value: number;
}

function CampaignBarChartImpl({
  points,
  height = 300,
  segHeight = 4,
  segGap = 3,
  peakFormat,
  onHover,
}: {
  points: CampaignPoint[];
  height?: number;
  segHeight?: number;
  segGap?: number;
  peakFormat: (v: number) => string;
  onHover?: (index: number | null) => void;
}) {
  const max = Math.max(1, ...points.map((p) => p.value));
  const unit = segHeight + segGap;
  const rowsCap = Math.floor((height - 24) / unit);
  const showLabel = (i: number) => i % 2 === 0;

  return (
    <div className="group/chart w-full select-none" onMouseLeave={() => onHover?.(null)}>
      <div className="relative flex items-end justify-between gap-[3px]" style={{ height }}>
        {points.map((p, i) => {
          const rows = Math.max(p.value > 0 ? 1 : 0, Math.round((p.value / max) * rowsCap));
          return (
            <div
              key={i}
              className="group/col relative flex flex-1 flex-col-reverse items-center opacity-100 transition-opacity duration-150 group-hover/chart:opacity-45 hover:!opacity-100"
              style={{ transformOrigin: 'bottom', animation: `ef-rise 460ms cubic-bezier(0.22,1,0.36,1) ${i * 26}ms both` }}
              onMouseEnter={() => onHover?.(i)}
            >
              {/* floating value label — appears on hover (pure CSS) */}
              <div
                className="absolute -top-5 whitespace-nowrap px-1 text-[11px] font-semibold tabular-nums opacity-0 transition-opacity duration-150 group-hover/col:opacity-100"
                style={{ color: 'var(--ef-text)' }}
              >
                {peakFormat(p.value)}
              </div>
              {Array.from({ length: rows }).map((_, r) => (
                <div
                  key={r}
                  className="w-full max-w-[5px] bg-[#c2410c] group-hover/col:max-w-[26px] group-hover/col:bg-[var(--ef-bar-top)]"
                  style={{
                    height: segHeight,
                    marginTop: segGap,
                    borderRadius: 1.5,
                    transition: 'max-width 180ms cubic-bezier(0.22,1,0.36,1), background 180ms ease',
                  }}
                />
              ))}
            </div>
          );
        })}
      </div>

      {/* x labels */}
      <div className="mt-2 flex justify-between">
        {points.map((p, i) => (
          <div key={i} className="flex-1 text-center text-[10px]" style={{ color: 'var(--ef-text-faint)' }}>
            {showLabel(i) ? p.label : ''}
          </div>
        ))}
      </div>
    </div>
  );
}

export const CampaignBarChart = React.memo(CampaignBarChartImpl);
