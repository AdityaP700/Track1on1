'use client';

import React, { useMemo } from 'react';

/**
 * The signature Efferd "Dashboard 9" bar chart. Each bar is a vertical stack of
 * short horizontal LED-style segments (with gaps), drawn in two shades: a lighter
 * top portion ("New user") stacked over a darker portion ("Existing user").
 *
 * Hovering a bar reports its index so the parent can swap the headline value
 * (e.g. "$14K · Sales on Mar 22"). Bars grow up on mount, staggered left→right.
 */

export interface BarSegment {
  label: string;
  value: number;
  color: string;
}

export interface BarPoint {
  /** Short axis label, e.g. "Mar 22" */
  label: string;
  /** New-user portion of the value */
  newUser: number;
  /** Existing-user portion of the value */
  existingUser: number;
  /** Optional multi-segment stack. Falls back to new/existing when omitted. */
  segments?: BarSegment[];
}

interface SegmentedBarChartProps {
  points: BarPoint[];
  height?: number;
  /** segment pixel height */
  segHeight?: number;
  /** gap between segments */
  segGap?: number;
  onHover?: (index: number | null) => void;
  onSelect?: (index: number) => void;
  /** index of the currently-active (hovered) bar, for external control */
  activeIndex?: number | null;
  /** how many x-axis tick labels to show (evenly spaced) */
  xTicks?: number;
  animate?: boolean;
}

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(value)));
  const n = value / pow;
  let nice;
  if (n <= 1) nice = 1;
  else if (n <= 2) nice = 2;
  else if (n <= 2.5) nice = 2.5;
  else if (n <= 5) nice = 5;
  else nice = 10;
  return nice * pow;
}

function formatAxis(v: number): string {
  if (v === 0) return '0k';
  if (v >= 1000) return `${Math.round(v / 1000)}k`;
  return String(Math.round(v));
}

function SegmentedBarChartImpl({
  points,
  height = 300,
  segHeight = 5,
  segGap = 3,
  onHover,
  onSelect,
  xTicks = 8,
  animate = true,
}: SegmentedBarChartProps) {
  const stackFor = (p: BarPoint): BarSegment[] => (
    p.segments?.length
      ? p.segments
      : [
        { label: 'Existing user', value: p.existingUser, color: 'var(--ef-bar-bottom)' },
        { label: 'New user', value: p.newUser, color: 'var(--ef-bar-top)' },
      ]
  );
  const totals = points.map((p) => stackFor(p).reduce((sum, segment) => sum + segment.value, 0));
  const dataMax = Math.max(1, ...totals);
  const yMax = niceMax(dataMax);
  const unit = segHeight + segGap; // px per LED row

  // Inter-bar gap shrinks as the range widens so 3M/6M pack tightly (square LED
  // blocks) while 14D/1M keep airy spacing.
  const n = points.length;
  const barGap = n <= 16 ? 8 : n <= 31 ? 4 : n <= 95 ? 1.5 : 1;
  // Cap total stagger to ~600ms so 180-bar (6M) loads aren't a 5s crawl.
  const barStagger = Math.min(26, 600 / Math.max(1, n));

  const gridLines = [0, 0.25, 0.5, 0.75, 1];

  // Hover only reports the index for the headline/breakdown; bars should not dim
  // because the dashboard uses color stacks for source comparison.
  const setHover = (i: number | null) => {
    onHover?.(i);
  };

  // pre-compute the x tick indices
  const tickIdx = useMemo(() => {
    const n = points.length;
    if (n <= 1) return [0];
    const step = Math.max(1, Math.round((n - 1) / (xTicks - 1)));
    const idx: number[] = [];
    for (let i = 0; i < n; i += step) idx.push(i);
    if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
    return idx;
  }, [points.length, xTicks]);

  return (
    <div className="group/chart w-full select-none" onMouseLeave={() => setHover(null)}>
      <div className="flex" style={{ height }}>
        {/* Y axis labels */}
        <div className="relative w-9 shrink-0" style={{ height }}>
          {gridLines.map((g) => (
            <span
              key={g}
              className="absolute right-2 -translate-y-1/2 text-[10px] tabular-nums"
              style={{ top: `${(1 - g) * 100}%`, color: 'var(--ef-text-ghost)' }}
            >
              {formatAxis(g * yMax)}
            </span>
          ))}
        </div>

        {/* Plot area */}
        <div className="relative flex-1" style={{ height }}>
          {/* grid lines */}
          {gridLines.map((g) => (
            <div
              key={g}
              className="absolute left-0 right-0 border-t border-dashed"
              style={{ top: `${(1 - g) * 100}%`, borderColor: 'var(--ef-border)' }}
            />
          ))}

          {/* bars */}
          <div className="absolute inset-0 flex items-end justify-between" style={{ gap: barGap }}>
            {points.map((p, i) => {
              const segments = stackFor(p);
              const total = segments.reduce((sum, segment) => sum + segment.value, 0);
              const totalRows = Math.max(total > 0 ? 1 : 0, Math.round((total / yMax) * (height / unit)));
              const allocations = segments.map((segment) => (total > 0 && segment.value > 0 ? Math.max(1, Math.round((segment.value / total) * totalRows)) : 0));
              let allocated = allocations.reduce((sum, value) => sum + value, 0);
              const largestIndex = allocations.reduce((best, value, idx) => (value > allocations[best] ? idx : best), 0);
              while (allocated > totalRows && allocations[largestIndex] > 0) {
                allocations[largestIndex] -= 1;
                allocated -= 1;
              }
              if (allocated < totalRows && allocations.length > 0) {
                allocations[largestIndex] += totalRows - allocated;
              }

              return (
                <div
                  key={i}
                  className="relative flex flex-1 cursor-pointer flex-col-reverse items-stretch"
                  style={{
                    // one GPU-composited grow per bar (not per segment) → smooth load
                    transformOrigin: 'bottom',
                    ...(animate ? { animation: `ef-grow 460ms cubic-bezier(0.22,1,0.36,1) ${(i * barStagger).toFixed(0)}ms both` } : {}),
                  }}
                  onMouseEnter={() => setHover(i)}
                  onClick={() => onSelect?.(i)}
                >
                  {/* existing-user (lighter) segments at the bottom — keep the
                      two-tone split even when the bar is hovered */}
                  {segments.map((segment, segmentIndex) => (
                    <React.Fragment key={`${segment.label}-${segmentIndex}`}>
                      {Array.from({ length: allocations[segmentIndex] }).map((_, r) => (
                        <Segment key={`${segment.label}-${r}`} height={segHeight} gap={segGap} color={segment.color} />
                      ))}
                    </React.Fragment>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* X axis labels */}
      <div className="mt-2 flex pl-9">
        <div className="relative flex-1">
          {tickIdx.map((idx) => (
            <span
              key={idx}
              className="absolute -translate-x-1/2 whitespace-nowrap text-[10px]"
              style={{
                left: `${points.length > 1 ? (idx / (points.length - 1)) * 100 : 0}%`,
                color: 'var(--ef-text-faint)',
              }}
            >
              {points[idx]?.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export const SegmentedBarChart = React.memo(SegmentedBarChartImpl);

const Segment = React.memo(function Segment({
  height,
  gap,
  color,
}: {
  height: number;
  gap: number;
  color: string;
}) {
  return (
    <div
      style={{
        height,
        marginTop: gap,
        background: color,
        borderRadius: 1.5,
      }}
    />
  );
});
