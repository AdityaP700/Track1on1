'use client';

import React, { useState, useEffect } from 'react';
import {
  MousePointerClick,
  Activity,
  Eye,
  PlayCircle,
  LogOut,
  Users,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  getBehaviorSummary,
  getExitIntent,
  type BehaviorSummary,
  type ExitIntentByContent,
} from '@/lib/api';

function StatCard({
  label,
  value,
  hint,
  icon,
  color,
}: {
  label: string;
  value: string;
  hint: string;
  icon: React.ReactNode;
  color: string;
}) {
  return (
    <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
      <CardContent className="p-4 flex items-center justify-between">
        <div>
          <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">{label}</p>
          <p className={`mt-1 text-2xl font-black ${color}`}>{value}</p>
          <p className="text-xs text-[var(--foreground)]/50 mt-1">{hint}</p>
        </div>
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)]">
          {icon}
        </div>
      </CardContent>
    </Card>
  );
}

export default function BehaviorPage() {
  const [summary, setSummary] = useState<BehaviorSummary | null>(null);
  const [exitByContent, setExitByContent] = useState<ExitIntentByContent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([getBehaviorSummary(), getExitIntent()]).then(([s, e]) => {
      setSummary(s);
      setExitByContent(e?.byContent ?? []);
      setLoading(false);
    });
  }, []);

  const sessions = summary?.sessions ?? 0;
  const scrolls = summary?.scrolls ?? 0;
  const hovers = summary?.hovers ?? 0;
  const watchEvents = summary?.watchEvents ?? 0;
  const exitIntents = summary?.exitIntents ?? 0;
  const exitRate = summary?.exitIntentRate ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-[var(--foreground)] tracking-tight">Visitor Behavior</h2>
        <p className="text-sm text-[var(--foreground)]/60">
          Scroll depth, watch time, hover intent, and exit-intent signals captured by the on-site tracking script.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Sessions"
          value={sessions.toLocaleString()}
          hint={`${(summary?.pageViews ?? 0).toLocaleString()} page views`}
          icon={<Users size={20} className="text-sky-500" />}
          color="text-sky-600"
        />
        <StatCard
          label="Scroll Events"
          value={scrolls.toLocaleString()}
          hint={sessions > 0 ? `${(scrolls / sessions).toFixed(1)} per session` : 'No sessions yet'}
          icon={<Activity size={20} className="text-violet-500" />}
          color="text-violet-600"
        />
        <StatCard
          label="Hover Intent"
          value={hovers.toLocaleString()}
          hint={sessions > 0 ? `${(hovers / sessions).toFixed(1)} per session` : 'No sessions yet'}
          icon={<Eye size={20} className="text-amber-500" />}
          color="text-amber-600"
        />
        <StatCard
          label="Watch-Time Events"
          value={watchEvents.toLocaleString()}
          hint="HTML5 video/audio engagement"
          icon={<PlayCircle size={20} className="text-emerald-500" />}
          color="text-emerald-600"
        />
        <StatCard
          label="Exit Intents"
          value={exitIntents.toLocaleString()}
          hint="Visitors about to bounce"
          icon={<LogOut size={20} className="text-rose-500" />}
          color="text-rose-600"
        />
        <StatCard
          label="Exit-Intent Rate"
          value={`${(exitRate * 100).toFixed(1)}%`}
          hint="Exit intents / session"
          icon={<MousePointerClick size={20} className="text-indigo-500" />}
          color="text-indigo-600"
        />
      </div>

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardContent className="p-6">
          <div className="flex items-center justify-between mb-6">
            <h3 className="flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
              <LogOut size={18} className="text-rose-500" />
              Where Visitors Are Bailing
            </h3>
          </div>

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-b border-[var(--border)] hover:bg-transparent">
                  <TableHead className="text-[var(--foreground)]/70">Content</TableHead>
                  <TableHead className="text-[var(--foreground)]/70">Smart Link</TableHead>
                  <TableHead className="text-right text-[var(--foreground)]/70">Exit Intents</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={3} className="py-8 text-center text-sm text-[var(--foreground)]/50">
                      Loading behavior data…
                    </TableCell>
                  </TableRow>
                ) : exitByContent.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="py-8 text-center text-sm text-[var(--foreground)]/50">
                      No exit-intent events captured yet. Install the on-site script on your sales pages to start collecting.
                    </TableCell>
                  </TableRow>
                ) : (
                  exitByContent.map((row, idx) => (
                    <TableRow key={idx} className="border-b border-[var(--border)]/50 hover:bg-[var(--foreground)]/5">
                      <TableCell className="font-mono text-xs text-[var(--foreground)]">
                        {row.contentId ?? <span className="text-[var(--foreground)]/40">—</span>}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-[var(--foreground)]">
                        {row.smartLinkId ?? <span className="text-[var(--foreground)]/40">—</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge
                          variant="secondary"
                          className="border border-rose-200 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 text-[10px]"
                        >
                          {row.exitIntents.toLocaleString()}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
