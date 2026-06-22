'use client';

import { useState } from 'react';
import { Download, ShieldOff, Trash2, Search, ListChecks } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  adAudienceCsvUrl,
  deletePrivacyData,
  exportPrivacyData,
  getPrivacyStatus,
  optOutSubject,
  type PrivacyExport,
  type PrivacyStatus,
} from '@/lib/api';

type Subject = { visitorId?: string; email?: string };

function useSubject() {
  const [email, setEmail] = useState('');
  const [visitorId, setVisitorId] = useState('');
  const subject: Subject = {
    email: email.trim() || undefined,
    visitorId: visitorId.trim() || undefined,
  };
  const valid = Boolean(subject.email || subject.visitorId);
  return { email, setEmail, visitorId, setVisitorId, subject, valid };
}

export default function PrivacyPage() {
  const { email, setEmail, visitorId, setVisitorId, subject, valid } = useSubject();
  const [status, setStatus] = useState<PrivacyStatus | null>(null);
  const [exported, setExported] = useState<PrivacyExport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(null);
    }
  };

  const onStatus = () =>
    run('status', async () => {
      const res = await getPrivacyStatus(subject);
      setStatus(res);
      if (!res) setMessage('No response from backend.');
    });

  const onExport = () =>
    run('export', async () => {
      const res = await exportPrivacyData(subject);
      setExported(res);
      if (res) {
        const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `track1on1-data-export-${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        setMessage('Export downloaded as JSON.');
      } else {
        setMessage('No data found for that subject.');
      }
    });

  const onOptOut = () =>
    run('optout', async () => {
      const res = await optOutSubject(subject);
      setMessage(res?.optedOut ? 'Subject opted out. Future tracking suppressed.' : 'Opt-out failed.');
      await onStatus();
    });

  const onDelete = () =>
    run('delete', async () => {
      if (!confirm('Permanently delete all data for this subject? This cannot be undone.')) return;
      const res = await deletePrivacyData(subject);
      setMessage(res?.deleted ? `Deleted ${res.deletedVisitors} visitor profile(s) and queued event erasure.` : 'Deletion failed.');
      setExported(null);
      await onStatus();
    });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold tracking-tight text-[var(--foreground)]">Privacy &amp; Data Rights</h2>
        <p className="text-sm text-[var(--foreground)]/60">
          Fulfill data-subject requests (access, export, deletion, opt-out) and manage ad-audience exports.
          All requests must be honored within 30 days.
        </p>
      </div>

      {/* Subject lookup */}
      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardHeader className="border-b border-[var(--border)]">
          <CardTitle className="flex items-center gap-2 text-sm font-bold">
            <Search size={16} /> Look up a data subject
          </CardTitle>
          <CardDescription className="text-xs">Identify an end user by email or visitor ID.</CardDescription>
        </CardHeader>
        <CardContent className="p-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--foreground)]/70">
              Email
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="buyer@example.com"
                className="rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--foreground)]/70">
              Visitor ID
              <input
                value={visitorId}
                onChange={(e) => setVisitorId(e.target.value)}
                placeholder="t1_abc123…"
                className="rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              disabled={!valid || busy !== null}
              onClick={onStatus}
              className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium text-[var(--foreground)]/80 hover:bg-[var(--sidebar-accent)] disabled:opacity-50"
            >
              <ListChecks size={15} /> Check status
            </button>
            <button
              disabled={!valid || busy !== null}
              onClick={onExport}
              className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium text-[var(--foreground)]/80 hover:bg-[var(--sidebar-accent)] disabled:opacity-50"
            >
              <Download size={15} /> Export (access / portability)
            </button>
            <button
              disabled={!valid || busy !== null}
              onClick={onOptOut}
              className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium text-amber-600 hover:bg-amber-50 disabled:opacity-50"
            >
              <ShieldOff size={15} /> Opt out
            </button>
            <button
              disabled={!valid || busy !== null}
              onClick={onDelete}
              className="inline-flex items-center gap-2 rounded-md border border-rose-300 px-3 py-1.5 text-sm font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
            >
              <Trash2 size={15} /> Delete (erasure)
            </button>
          </div>

          {busy && <p className="text-xs text-[var(--foreground)]/50">Working… ({busy})</p>}
          {message && <p className="text-sm text-[var(--foreground)]/80">{message}</p>}

          {status && (
            <div className="flex flex-wrap gap-2 pt-2">
              <Badge variant={status.optedOut ? 'destructive' : 'secondary'}>
                {status.optedOut ? 'Opted out' : 'Not opted out'}
              </Badge>
              <Badge variant="outline">{status.tracked ? 'Currently tracked' : 'Not tracked'}</Badge>
              <Badge variant="outline">{status.knownVisitorProfiles} visitor profile(s)</Badge>
            </div>
          )}

          {exported?.data?.found && (
            <pre className="mt-2 max-h-64 overflow-auto rounded-md border border-[var(--border)] bg-[var(--background)] p-3 text-xs text-[var(--foreground)]/80">
              {JSON.stringify(
                {
                  visitorIds: exported.data.visitorIds,
                  identities: exported.data.identities.length,
                  customers: exported.data.customers.length,
                  conversions: exported.data.conversions.length,
                  events: exported.data.events.length,
                },
                null,
                2,
              )}
            </pre>
          )}
        </CardContent>
      </Card>

      {/* Ad-audience hashed export */}
      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardHeader className="border-b border-[var(--border)]">
          <CardTitle className="text-sm font-bold">Hashed ad-audience export</CardTitle>
          <CardDescription className="text-xs">
            Download customer emails SHA-256 hashed for Meta / Google Ads custom audiences. Raw emails are never
            exported, and opted-out subjects are excluded.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-5">
          <a
            href={adAudienceCsvUrl()}
            className="inline-flex items-center gap-2 rounded-md bg-[var(--primary)] px-3 py-1.5 text-sm font-semibold text-[var(--primary-foreground)] hover:opacity-90"
          >
            <Download size={15} /> Download SHA-256 CSV
          </a>
        </CardContent>
      </Card>

      <p className="text-xs text-[var(--foreground)]/50">
        Tracking honors Do Not Track, Global Privacy Control, and the workspace opt-out list. Event data is
        auto-deleted after 12 months and YouTube data within 7 days of disconnect.
      </p>
    </div>
  );
}
