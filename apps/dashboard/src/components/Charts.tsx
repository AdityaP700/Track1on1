'use client';

import React from 'react';

/* ------------------------------ RadialDonut ------------------------------ */

interface DonutSlice {
  label: string;
  value: number;
  percent: number;
  color: string;
}

const DONUT_COLORS = ['#197c73', '#b56a12', '#3557a6', '#15835b', '#b84242', '#286f9f', '#667a75', '#10201d'];

export function RadialDonut({ slices, centerLabel, centerValue }: { slices: DonutSlice[]; centerLabel: string; centerValue: string }) {
  const radius = 70;
  const stroke = 14;
  const cx = 90;
  const cy = 90;
  const circumference = 2 * Math.PI * radius;

  // Pre-compute offsets so we never mutate after render.
  const segs: Array<{ slice: DonutSlice; dash: number; offset: number }> = [];
  let running = 0;
  for (const slice of slices) {
    const dash = (slice.percent / 100) * circumference;
    segs.push({ slice, dash, offset: running });
    running += dash;
  }

  return (
    <div className="flex items-center justify-center">
      <svg width={180} height={180} viewBox="0 0 180 180">
        {segs.map(({ slice, dash, offset }, i) => (
          <circle
            key={slice.label}
            r={radius}
            cx={cx}
            cy={cy}
            fill="none"
            stroke={slice.color || DONUT_COLORS[i % DONUT_COLORS.length]}
            strokeWidth={stroke}
            strokeDasharray={`${dash} ${circumference - dash}`}
            strokeDashoffset={-offset}
            strokeLinecap="butt"
            transform="rotate(-90 90 90)"
            className="transition-all duration-300"
          />
        ))}
        {/* Center text */}
        <text x={cx} y={cy - 8} textAnchor="middle" className="fill-base-content/50 text-[10px]">{centerLabel}</text>
        <text x={cx} y={cy + 10} textAnchor="middle" className="fill-base-content text-lg font-black">{centerValue}</text>
      </svg>
    </div>
  );
}

/* ---------------------------- StackedBarChart ---------------------------- */

interface StackedBarSeries {
  key: string;
  label: string;
  color: string;
  data: number[];
}

interface StackedBarChartProps {
  labels: string[];
  series: StackedBarSeries[];
  height?: number;
  onBarClick?: (labelIndex: number) => void;
  activeBarIndex?: number;
}

export function StackedBarChart({ labels, series, height = 200, onBarClick, activeBarIndex }: StackedBarChartProps) {
  const padding = { top: 8, bottom: 36, left: 8, right: 8 };
  const chartW = 800;
  const chartH = height;
  const plotW = chartW - padding.left - padding.right;
  const plotH = chartH - padding.top - padding.bottom;
  const barCount = labels.length;
  const barWidth = Math.max(6, Math.floor(plotW / barCount) - 1);
  const gap = Math.max(1, Math.floor(barWidth * 0.15));

  // Compute global max from stacked sums.
  let globalMax = 0;
  for (let i = 0; i < barCount; i++) {
    const stackSum = series.reduce((sum, s) => sum + (s.data[i] ?? 0), 0);
    if (stackSum > globalMax) globalMax = stackSum;
  }
  const yMax = Math.max(1, globalMax);
  const scaleY = (value: number) => (value / yMax) * plotH;

  return (
    <div className="overflow-x-auto">
      <svg width={chartW} height={chartH} viewBox={`0 0 ${chartW} ${chartH}`}>
        {/* Horizontal grid lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padding.top + plotH - scaleY(frac * yMax);
          return (
            <g key={frac}>
              <line x1={padding.left} x2={chartW - padding.right} y1={y} y2={y} stroke="#d8e5e2" strokeWidth={0.5} />
              <text x={padding.left - 4} y={y + 4} textAnchor="end" className="fill-base-content/30 text-[9px]">
                {frac === 0 ? '0' : Math.round(frac * yMax)}
              </text>
            </g>
          );
        })}

        {/* Bars */}
        {labels.map((label, i) => {
          const x = padding.left + i * barWidth + (i > 0 ? gap : 0);
          let yBottom = padding.top + plotH;
          return (
            <g
              key={i}
              className={onBarClick ? 'cursor-pointer' : ''}
              onClick={() => onBarClick?.(i)}
            >
              {series.map((s) => {
                const val = s.data[i] ?? 0;
                const h = scaleY(val);
                const y = yBottom - h;
                yBottom = y;
                return <rect key={s.key} x={x} y={y} width={barWidth - gap} height={Math.max(h, 0.5)} fill={s.color} rx={1} />;
              })}
              {i === activeBarIndex && (
                <rect x={x - 1} y={padding.top} width={barWidth - gap + 2} height={plotH} fill="none" stroke="#197c73" strokeWidth={1.5} rx={2} />
              )}
            </g>
          );
        })}

        {/* X-axis labels (every 7 days) */}
        {labels.map((label, i) => {
          if (i % 7 !== 0 && i !== labels.length - 1) return null;
          const x = padding.left + i * barWidth + gap;
          return (
            <text key={`x-${i}`} x={x + barWidth / 2} y={chartH - 10} textAnchor="middle" className="fill-base-content/40 text-[9px]">
              {label.slice(5)}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
