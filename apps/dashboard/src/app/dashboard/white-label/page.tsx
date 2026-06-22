'use client';

import React, { useState, useEffect } from 'react';
import { Palette, Globe, Plus, Trash2, CheckCircle2, XCircle, Copy } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  getBranding,
  updateBranding,
  getDomains,
  addDomain,
  verifyDomain,
  deleteDomain,
  type Branding,
  type CustomDomain,
} from '@/lib/api';

export default function WhiteLabelPage() {
  const [enabled, setEnabled] = useState(false);
  const [branding, setBranding] = useState<Branding>({ brandName: '', brandLogoUrl: '', brandColor: '#4f46e5' });
  const [domains, setDomains] = useState<CustomDomain[]>([]);
  const [newDomain, setNewDomain] = useState('');
  const [dns, setDns] = useState<{ host: string; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);

  const loadDomains = () => getDomains().then(setDomains);

  useEffect(() => {
    getBranding().then((b) => {
      setEnabled(b?.whiteLabelEnabled ?? false);
      if (b?.branding) {
        setBranding({
          brandName: b.branding.brandName ?? '',
          brandLogoUrl: b.branding.brandLogoUrl ?? '',
          brandColor: b.branding.brandColor ?? '#4f46e5',
        });
      }
    });
    loadDomains();
  }, []);

  async function saveBranding() {
    setBusy(true);
    setSaved(false);
    const res = await updateBranding({
      brandName: branding.brandName || null,
      brandLogoUrl: branding.brandLogoUrl || null,
      brandColor: branding.brandColor || null,
    });
    if (res) setSaved(true);
    setBusy(false);
  }

  async function handleAddDomain() {
    if (!newDomain.trim()) return;
    setBusy(true);
    setDomainError(null);
    const res = await addDomain(newDomain.trim().toLowerCase());
    if (res === null) {
      setDomainError('Custom domains require the Agency plan.');
    } else if (res.dns) {
      setDns({ host: res.dns.host, value: res.dns.value });
    }
    setNewDomain('');
    await loadDomains();
    setBusy(false);
  }

  async function handleVerify(id: string) {
    setBusy(true);
    const res = await verifyDomain(id);
    if (res && !res.verified) setDomainError(res.error ?? 'Not verified yet.');
    await loadDomains();
    setBusy(false);
  }

  async function handleDeleteDomain(id: string) {
    setBusy(true);
    await deleteDomain(id);
    await loadDomains();
    setBusy(false);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-[var(--foreground)] tracking-tight">White-Label &amp; Domains</h2>
        <p className="text-sm text-[var(--foreground)]/60">
          Brand client reports with your own identity and serve smart links from your own domain.
        </p>
      </div>

      {!enabled && (
        <Card className="border border-amber-300 bg-amber-50 dark:bg-amber-950/30 shadow-sm">
          <CardContent className="p-4 text-sm text-amber-700 dark:text-amber-300">
            White-label branding and custom domains are Agency-plan features. Saving requires an upgrade.
          </CardContent>
        </Card>
      )}

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardContent className="p-6">
          <h3 className="mb-5 flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
            <Palette size={18} className="text-violet-500" />
            Brand Identity
          </h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-[var(--foreground)]/70">Brand name</label>
              <Input
                value={branding.brandName ?? ''}
                onChange={(e) => setBranding({ ...branding, brandName: e.target.value })}
                placeholder="Acme Agency"
                className="mt-1"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[var(--foreground)]/70">Logo URL</label>
              <Input
                value={branding.brandLogoUrl ?? ''}
                onChange={(e) => setBranding({ ...branding, brandLogoUrl: e.target.value })}
                placeholder="https://…/logo.png"
                className="mt-1"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[var(--foreground)]/70">Brand color</label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="color"
                  value={branding.brandColor ?? '#4f46e5'}
                  onChange={(e) => setBranding({ ...branding, brandColor: e.target.value })}
                  className="h-9 w-12 cursor-pointer rounded border border-[var(--border)] bg-transparent"
                />
                <Input
                  value={branding.brandColor ?? ''}
                  onChange={(e) => setBranding({ ...branding, brandColor: e.target.value })}
                  placeholder="#4f46e5"
                  className="max-w-[120px]"
                />
              </div>
            </div>
          </div>
          <div className="mt-5 flex items-center gap-3">
            <Button onClick={saveBranding} disabled={busy}>Save Branding</Button>
            {saved && <span className="text-xs text-emerald-600">Saved.</span>}
          </div>
        </CardContent>
      </Card>

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardContent className="p-6">
          <h3 className="mb-5 flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
            <Globe size={18} className="text-sky-500" />
            Custom Domains
          </h3>

          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Input
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder="links.yourbrand.com"
              className="max-w-xs"
              onKeyDown={(e) => e.key === 'Enter' && handleAddDomain()}
            />
            <Button onClick={handleAddDomain} disabled={busy || !newDomain.trim()}>
              <Plus size={16} className="mr-1" /> Add Domain
            </Button>
            {domainError && <span className="text-xs text-rose-500">{domainError}</span>}
          </div>

          {dns && (
            <div className="mb-4 rounded-md border border-[var(--border)] bg-[var(--background)] p-3 text-xs">
              <p className="mb-2 font-semibold text-[var(--foreground)]">Add this TXT record, then verify:</p>
              <div className="flex items-center gap-2 font-mono">
                <span className="text-[var(--foreground)]/60">Host:</span>
                <code className="rounded bg-[var(--foreground)]/10 px-1">{dns.host}</code>
                <Copy
                  size={12}
                  className="cursor-pointer text-[var(--foreground)]/40"
                  onClick={() => navigator.clipboard?.writeText(dns.host)}
                />
              </div>
              <div className="mt-1 flex items-center gap-2 font-mono">
                <span className="text-[var(--foreground)]/60">Value:</span>
                <code className="rounded bg-[var(--foreground)]/10 px-1">{dns.value}</code>
                <Copy
                  size={12}
                  className="cursor-pointer text-[var(--foreground)]/40"
                  onClick={() => navigator.clipboard?.writeText(dns.value)}
                />
              </div>
            </div>
          )}

          <div className="space-y-2">
            {domains.length === 0 ? (
              <p className="py-4 text-center text-sm text-[var(--foreground)]/50">No custom domains added yet.</p>
            ) : (
              domains.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between rounded-md border border-[var(--border)]/60 px-3 py-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {d.verified ? (
                      <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                    ) : (
                      <XCircle size={16} className="text-amber-500 shrink-0" />
                    )}
                    <span className="truncate text-sm font-medium text-[var(--foreground)]">{d.domain}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {d.verified ? (
                      <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 text-[10px]">
                        Verified
                      </Badge>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => handleVerify(d.id)} disabled={busy}>
                        Verify
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => handleDeleteDomain(d.id)} disabled={busy}>
                      <Trash2 size={14} className="text-rose-500" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
