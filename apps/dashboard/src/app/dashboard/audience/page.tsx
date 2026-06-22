'use client';

import React, { useState, useEffect } from 'react';
import { Target, ThumbsUp, HelpCircle, ThumbsDown, Users } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { getAudienceSegments, type AudienceSegments } from '@/lib/api';

const SEGMENT_META: Record<string, { label: string; desc: string; color: string; bar: string; icon: React.ReactNode }> = {
  buyers: {
    label: 'Buyers',
    desc: 'High & buyer intent — ready to purchase',
    color: 'text-emerald-600',
    bar: 'bg-emerald-500',
    icon: <ThumbsUp size={20} className="text-emerald-500" />,
  },
  hesitant: {
    label: 'Hesitant',
    desc: 'Warm leads — interested but not convinced',
    color: 'text-amber-600',
    bar: 'bg-amber-500',
    icon: <HelpCircle size={20} className="text-amber-500" />,
  },
  wrongFit: {
    label: 'Wrong Fit',
    desc: 'Negative signals — unlikely to convert',
    color: 'text-rose-600',
    bar: 'bg-rose-500',
    icon: <ThumbsDown size={20} className="text-rose-500" />,
  },
  unknown: {
    label: 'Unknown',
    desc: 'Neutral — not enough signal yet',
    color: 'text-slate-500',
    bar: 'bg-slate-400',
    icon: <Users size={20} className="text-slate-400" />,
  },
};

export default function AudiencePage() {
  const [data, setData] = useState<AudienceSegments | null>(null);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    getAudienceSegments().then((res) => {
      if (res === null) setLocked(true);
      setData(res);
      setLoading(false);
    });
  }, []);

  const segs = data?.segments ?? { buyers: 0, hesitant: 0, wrongFit: 0, unknown: 0 };
  const total = segs.buyers + segs.hesitant + segs.wrongFit + segs.unknown;
  const order: Array<keyof typeof segs> = ['buyers', 'hesitant', 'wrongFit', 'unknown'];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-[var(--foreground)] tracking-tight">Audience Segmentation</h2>
        <p className="text-sm text-[var(--foreground)]/60">
          Your audience split into buyers, hesitant leads, and wrong-fit — derived from buyer-intent analysis of your comments.
        </p>
      </div>

      {loading ? (
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-8 text-center text-sm text-[var(--foreground)]/50">Loading segments…</CardContent>
        </Card>
      ) : locked ? (
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-8 text-center text-sm text-[var(--foreground)]/50">
            Audience segmentation is a Pro feature. Upgrade your plan to unlock it.
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {order.map((key) => {
              const meta = SEGMENT_META[key];
              const value = segs[key];
              const pct = total > 0 ? Math.round((value / total) * 100) : 0;
              return (
                <Card key={key} className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">{meta.label}</p>
                      {meta.icon}
                    </div>
                    <p className={`mt-1 text-2xl font-black ${meta.color}`}>{value.toLocaleString()}</p>
                    <p className="text-xs text-[var(--foreground)]/50 mt-1">{pct}% of audience</p>
                    <p className="mt-2 text-[11px] leading-tight text-[var(--foreground)]/50">{meta.desc}</p>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
            <CardContent className="p-6">
              <h3 className="flex items-center gap-2 text-base font-bold text-[var(--foreground)] mb-6">
                <Target size={18} className="text-indigo-500" />
                Distribution
              </h3>
              {total === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--foreground)]/50">
                  No classified leads yet. Sync and analyze your comments to populate segments.
                </p>
              ) : (
                <>
                  <div className="flex h-6 w-full overflow-hidden rounded-full">
                    {order.map((key) =>
                      segs[key] > 0 ? (
                        <div
                          key={key}
                          className={SEGMENT_META[key].bar}
                          style={{ width: `${(segs[key] / total) * 100}%` }}
                          title={`${SEGMENT_META[key].label}: ${segs[key]}`}
                        />
                      ) : null,
                    )}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-4">
                    {order.map((key) => (
                      <div key={key} className="flex items-center gap-2 text-xs text-[var(--foreground)]/70">
                        <span className={`h-3 w-3 rounded-sm ${SEGMENT_META[key].bar}`} />
                        {SEGMENT_META[key].label} ({segs[key].toLocaleString()})
                      </div>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
