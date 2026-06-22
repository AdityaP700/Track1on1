'use client';

import React, { useId, useState } from 'react';
import { motion } from 'framer-motion';

/**
 * Pie/donut with hatched (line-pattern) slice fills — each slice gets a distinct
 * stripe angle and shade, matching Efferd's orange-monochrome "traffic sources" chart.
 * Hovering a slice (or its legend row) highlights both.
 */
export interface DonutSlice {
  label: string;
  value: number;
  percent: number;
}

// Warm orange monochrome shades matching the reference image
const SHADES = ['#ea580c', '#f97316', '#fb923c', '#fdba74', '#fed7aa'];
const ANGLES = [0, 45, 90, 135, 20, 70];

export function HatchedDonut({
  slices,
  size = 300,
}: {
  slices: DonutSlice[];
  size?: number;
}) {
  const gid = useId().replace(/:/g, '');
  const [activeSource, setActiveSource] = useState<string | null>(null);

  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 12; // Extra padding for translation offset

  // build pie wedges (full pie, like the reference)
  const total = slices.reduce((s, x) => s + x.percent, 0) || 1;
  // running cumulative percent up to (but not including) slice i
  const cumBefore: number[] = [];
  slices.reduce((sum, s, i) => {
    cumBefore[i] = sum;
    return sum + s.percent;
  }, 0);

  const wedges = slices.map((slice, i) => {
    const start = (cumBefore[i] / total) * Math.PI * 2;
    const end = ((cumBefore[i] + slice.percent) / total) * Math.PI * 2;
    const large = end - start > Math.PI ? 1 : 0;
    const x0 = cx + r * Math.sin(start);
    const y0 = cy - r * Math.cos(start);
    const x1 = cx + r * Math.sin(end);
    const y1 = cy - r * Math.cos(end);
    const d = `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`;

    // Calculate angle that bisects the start and end angles for outward translation
    const midAngle = (start + end) / 2;
    const dx = Math.sin(midAngle);
    const dy = -Math.cos(midAngle);

    return { d, i, slice, dx, dy };
  });

  const isAnyActive = activeSource !== null;

  return (
    <div className="flex items-center gap-6 select-none w-full">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 overflow-visible">
        <defs>
          {slices.map((_, i) => {
            const shade = SHADES[i % SHADES.length];
            const angle = ANGLES[i % ANGLES.length];
            return (
              <pattern
                key={i}
                id={`hatch-${gid}-${i}`}
                patternUnits="userSpaceOnUse"
                width="6"
                height="6"
                patternTransform={`rotate(${angle})`}
              >
                {/* White background instead of dark background in pattern */}
                <rect width="6" height="6" fill="#ffffff" />
                <line x1="0" y1="0" x2="0" y2="6" stroke={shade} strokeWidth="2.4" />
              </pattern>
            );
          })}
        </defs>
        {wedges.map(({ d, i, slice, dx, dy }) => {
          const active = activeSource === slice.label;
          return (
            <motion.path
              key={i}
              d={d}
              fill={`url(#hatch-${gid}-${i})`}
              stroke="#ffffff" /* White stroke separator for light theme */
              strokeWidth={2}
              animate={{
                x: active ? dx * 10 : 0,
                y: active ? dy * 10 : 0,
                opacity: active ? 1 : (isAnyActive ? 0.3 : 1),
              }}
              transition={{
                duration: 0.25,
                ease: 'easeOut',
              }}
              style={{
                transformOrigin: 'center',
                cursor: 'pointer',
              }}
              onMouseEnter={() => setActiveSource(slice.label)}
              onMouseLeave={() => setActiveSource(null)}
            />
          );
        })}
      </svg>

      <div className="flex-1 space-y-2.5">
        {slices.map((s, i) => {
          const active = activeSource === s.label;
          return (
            <motion.div
              key={s.label}
              className="flex items-center gap-2 text-[13px] cursor-pointer"
              animate={{
                opacity: active ? 1 : (isAnyActive ? 0.3 : 1),
              }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              onMouseEnter={() => setActiveSource(s.label)}
              onMouseLeave={() => setActiveSource(null)}
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                style={{ background: SHADES[i % SHADES.length] }}
              />
              <motion.span
                className="flex-1 truncate font-medium"
                animate={{
                  color: active ? 'var(--ef-text)' : 'var(--ef-text-dim)',
                }}
                transition={{ duration: 0.25, ease: 'easeOut' }}
              >
                {s.label}
              </motion.span>
              <motion.span
                className="tabular-nums"
                animate={{
                  color: active ? 'var(--ef-text)' : 'var(--ef-text-faint)',
                }}
                transition={{ duration: 0.25, ease: 'easeOut' }}
              >
                {s.percent.toFixed(1)}%
              </motion.span>
              <motion.span
                className="w-10 text-right tabular-nums font-semibold"
                animate={{
                  color: active ? 'var(--ef-text)' : 'var(--ef-text)',
                }}
                transition={{ duration: 0.25, ease: 'easeOut' }}
              >
                {s.value}
              </motion.span>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
