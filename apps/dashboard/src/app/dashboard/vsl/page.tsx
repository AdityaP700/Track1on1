'use client';

import React, { useState, useEffect } from 'react';
import { Film, TrendingDown, DollarSign, Users } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { getVslDropoff, type VslBucket } from '@/lib/api';

function fmtTime(minute: number) {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default function VslDropoffPage() {
  const [buckets, setBuckets] = useState<VslBucket[]>([]);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    getVslDropoff().then((res) => {
      if (res === null) setLocked(true);
      setBuckets(res?.buckets ?? []);
      setLoading(false);
    });
  }, []);

  const peak = buckets.reduce((max, b) => Math.max(max, b.viewers), 0);
  const start = buckets[0]?.viewers ?? 0;
  const end = buckets[buckets.length - 1]?.viewers ?? 0;
  const retention = start > 0 ? Math.round((end / start) * 100) : 0;
  const totalConversions = buckets.reduce((s, b) => s + b.conversions, 0);
  const totalRevenue = buckets.reduce((s, b) => s + b.revenue, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-[var(--foreground)] tracking-tight">VSL Drop-Off Map</h2>
        <p className="text-sm text-[var(--foreground)]/60">
          See exactly where viewers stop watching your video sales letters — and where the money is made.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Peak Viewers</p>
              <p className="mt-1 text-2xl font-black text-sky-600">{peak.toLocaleString()}</p>
            </div>
            <Users size={20} className="text-sky-500" />
          </CardContent>
        </Card>
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">End Retention</p>
              <p className="mt-1 text-2xl font-black text-amber-600">{retention}%</p>
            </div>
            <TrendingDown size={20} className="text-amber-500" />
          </CardContent>
        </Card>
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Conversions</p>
              <p className="mt-1 text-2xl font-black text-emerald-600">{totalConversions.toLocaleString()}</p>
            </div>
            <Film size={20} className="text-emerald-500" />
          </CardContent>
        </Card>
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Revenue</p>
              <p className="mt-1 text-2xl font-black text-indigo-600">
                {totalRevenue.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}
              </p>
            </div>
            <DollarSign size={20} className="text-indigo-500" />
          </CardContent>
        </Card>
      </div>

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardContent className="p-6">
          <h3 className="flex items-center gap-2 text-base font-bold text-[var(--foreground)] mb-6">
            <Film size={18} className="text-indigo-500" />
            Attention by Minute
          </h3>

          {loading ? (
            <p className="py-8 text-center text-sm text-[var(--foreground)]/50">Loading drop-off data…</p>
          ) : locked ? (
            <p className="py-8 text-center text-sm text-[var(--foreground)]/50">
              VSL drop-off is a Pro feature. Upgrade your plan to unlock it.
            </p>
          ) : buckets.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--foreground)]/50">
              No video playback data yet. Embed your VSL with the on-site script and add{' '}
              <code className="rounded bg-[var(--foreground)]/10 px-1">data-t1o1-video=&quot;your-video-id&quot;</code> to the
              video element.
            </p>
          ) : (
            <div className="space-y-2">
              {buckets.map((b) => {
                const pct = peak > 0 ? Math.round((b.viewers / peak) * 100) : 0;
                return (
                  <div key={b.minuteBucket} className="flex items-center gap-3">
                    <span className="w-14 shrink-0 text-right text-xs font-mono text-[var(--foreground)]/60">
                      {fmtTime(b.minuteBucket)}
                    </span>
                    <div className="relative h-7 flex-1 overflow-hidden rounded bg-[var(--foreground)]/5">
                      <div
                        className="h-full rounded bg-gradient-to-r from-sky-500/80 to-indigo-500/80"
                        style={{ width: `${pct}%` }}
                      />
                      <span className="absolute inset-y-0 left-2 flex items-center text-xs font-semibold text-[var(--foreground)]">
                        {b.viewers.toLocaleString()} viewers
                      </span>
                    </div>
                    {b.conversions > 0 && (
                      <span className="w-28 shrink-0 text-right text-xs font-semibold text-emerald-600">
                        {b.conversions} conv ·{' '}
                        {b.revenue.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
