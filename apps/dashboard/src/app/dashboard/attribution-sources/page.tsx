'use client';

import React, { useState, useEffect } from 'react';
import { DollarSign, Plug, Activity, Webhook } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { getAttributionBySource, type AttributionSource } from '@/lib/api';

// Capture method per provider — how the conversion reaches us. Mirrors the
// Connections directory so the user knows what to expect from each source.
const SCRIPT_CAPABLE = new Set(['gohighlevel', 'kajabi', 'clickfunnels', 'systeme', 'kartra', 'teachable', 'thinkific']);
const BOOKING = new Set(['calendly', 'cal', 'acuity', 'zoom', 'demio', 'webinarjam', 'iclosed']);
function captureMethod(provider: string): { label: string; color: string } {
  if (provider === 'manual/script') return { label: 'Script / manual', color: 'bg-slate-100 text-slate-600 dark:bg-slate-900/40 dark:text-slate-300' };
  if (SCRIPT_CAPABLE.has(provider)) return { label: 'Script + webhook', color: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300' };
  if (BOOKING.has(provider)) return { label: 'Booking webhook', color: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' };
  return { label: 'Webhook', color: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' };
}

export default function AttributionBySourcePage() {
  const [sources, setSources] = useState<AttributionSource[]>([]);
  const [totals, setTotals] = useState({ providers: 0, conversions: 0, revenueUsd: 0 });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getAttributionBySource().then((res) => {
      setSources(res?.sources ?? []);
      setTotals(res?.totals ?? { providers: 0, conversions: 0, revenueUsd: 0 });
      setLoading(false);
    });
  }, []);

  const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-[var(--foreground)] tracking-tight">Attribution by Source</h2>
        <p className="text-sm text-[var(--foreground)]/60">
          Which tools are driving your revenue — every conversion matched back to the provider it came from (Stripe, Kajabi, Calendly…).
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Attributed Revenue</p>
              <p className="mt-1 text-2xl font-black text-indigo-600">{usd(totals.revenueUsd)}</p>
            </div>
            <DollarSign size={20} className="text-indigo-500" />
          </CardContent>
        </Card>
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Conversions</p>
              <p className="mt-1 text-2xl font-black text-emerald-600">{totals.conversions.toLocaleString()}</p>
            </div>
            <Activity size={20} className="text-emerald-500" />
          </CardContent>
        </Card>
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Active Sources</p>
              <p className="mt-1 text-2xl font-black text-sky-600">{totals.providers}</p>
            </div>
            <Plug size={20} className="text-sky-500" />
          </CardContent>
        </Card>
      </div>

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardContent className="p-6">
          <h3 className="mb-6 flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
            <Webhook size={18} className="text-indigo-500" />
            Revenue by Provider
          </h3>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-b border-[var(--border)] hover:bg-transparent">
                  <TableHead className="text-[var(--foreground)]/70">Source</TableHead>
                  <TableHead className="text-[var(--foreground)]/70">Capture</TableHead>
                  <TableHead className="text-center text-[var(--foreground)]/70">Events</TableHead>
                  <TableHead className="text-center text-[var(--foreground)]/70">Conversions</TableHead>
                  <TableHead className="text-[var(--foreground)]/70">Breakdown</TableHead>
                  <TableHead className="text-right text-[var(--foreground)]/70">Revenue</TableHead>
                  <TableHead className="text-right text-[var(--foreground)]/70">Last event</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-8 text-center text-sm text-[var(--foreground)]/50">Loading…</TableCell>
                  </TableRow>
                ) : sources.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-8 text-center text-sm text-[var(--foreground)]/50">
                      No attributed conversions yet. Connect a provider in Connections → Revenue Attribution and fire a test event.
                    </TableCell>
                  </TableRow>
                ) : (
                  sources.map((s) => {
                    const cap = captureMethod(s.provider);
                    return (
                      <TableRow key={s.provider} className="border-b border-[var(--border)]/50 hover:bg-[var(--foreground)]/5">
                        <TableCell className="font-bold capitalize text-[var(--foreground)]">{s.provider}</TableCell>
                        <TableCell>
                          <Badge className={`text-[10px] ${cap.color}`}>{cap.label}</Badge>
                        </TableCell>
                        <TableCell className="text-center text-[var(--foreground)]/70">{s.webhookEvents.toLocaleString()}</TableCell>
                        <TableCell className="text-center font-semibold text-[var(--foreground)]">{s.conversions.toLocaleString()}</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {Object.entries(s.byEventType).map(([t, n]) => (
                              <span key={t} className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] text-[var(--foreground)]/60">
                                {t.replace('_', ' ')}: {n}
                              </span>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-bold text-[var(--foreground)]">{usd(s.revenueUsd)}</TableCell>
                        <TableCell className="text-right text-xs text-[var(--foreground)]/50">
                          {s.lastEventAt ? new Date(s.lastEventAt).toLocaleDateString() : '—'}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
