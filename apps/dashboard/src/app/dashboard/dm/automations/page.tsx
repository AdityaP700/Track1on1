'use client';

import React, { useEffect, useState } from 'react';
import { Zap, Plus, Trash2, Link2, Power, Loader2 } from 'lucide-react';
import {
  getDMCampaigns,
  createDMCampaign,
  updateDMCampaign,
  deleteDMCampaign,
  addDMKeyword,
  deleteDMKeyword,
  type DMCampaign,
} from '@/lib/api';
import { SectionHeader } from '@/components/efferd/SectionScaffold';

const PLATFORMS = ['INSTAGRAM', 'FACEBOOK', 'YOUTUBE', 'TWITTER', 'LINKEDIN', 'REDDIT', 'TIKTOK'];
const NATIVE = new Set(['INSTAGRAM', 'FACEBOOK']);

const inputCls =
  'h-9 w-full rounded-md border px-2.5 text-[13px] outline-none focus:border-[var(--ef-border-strong)]';
const inputStyle = {
  borderColor: 'var(--ef-border)',
  background: 'var(--ef-bg-soft)',
  color: 'var(--ef-text)',
} as const;

export default function DmAutomationsPage() {
  const [campaigns, setCampaigns] = useState<DMCampaign[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ platform: 'INSTAGRAM', name: '', keyword: '', replyMessage: '', linkAttached: '' });
  const [kwDraft, setKwDraft] = useState<Record<string, { keyword: string; replyMessage: string; linkAttached: string }>>({});

  const reload = async () => setCampaigns(await getDMCampaigns());
  useEffect(() => {
    let alive = true;
    (async () => {
      const d = await getDMCampaigns();
      if (alive) setCampaigns(d);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const create = async () => {
    if (!form.name.trim() || !form.keyword.trim() || !form.replyMessage.trim()) return;
    setBusy(true);
    try {
      await createDMCampaign({
        platform: form.platform,
        name: form.name.trim(),
        isActive: true,
        keywords: [{ keyword: form.keyword.trim(), replyMessage: form.replyMessage.trim(), linkAttached: form.linkAttached.trim() || undefined }],
      });
      setForm({ platform: 'INSTAGRAM', name: '', keyword: '', replyMessage: '', linkAttached: '' });
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (c: DMCampaign) => {
    setBusy(true);
    try {
      await updateDMCampaign(c.id, { isActive: !c.isActive });
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (c: DMCampaign) => {
    if (!window.confirm(`Delete campaign "${c.name}"? This removes its automation too.`)) return;
    setBusy(true);
    try {
      await deleteDMCampaign(c.id);
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const addKw = async (c: DMCampaign) => {
    const d = kwDraft[c.id];
    if (!d?.keyword?.trim() || !d?.replyMessage?.trim()) return;
    setBusy(true);
    try {
      await addDMKeyword(c.id, { keyword: d.keyword.trim(), replyMessage: d.replyMessage.trim(), linkAttached: d.linkAttached?.trim() || undefined });
      setKwDraft((p) => ({ ...p, [c.id]: { keyword: '', replyMessage: '', linkAttached: '' } }));
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const delKw = async (c: DMCampaign, keywordId: string) => {
    setBusy(true);
    try {
      await deleteDMKeyword(c.id, keywordId);
      await reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] px-6 py-6">
      <SectionHeader
        icon={Zap}
        title="DM Automations"
        description="Keyword campaigns that auto-DM a tracked link. Instagram & Facebook fire natively via your connected accounts; other platforms track manual sends."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[360px_1fr]">
        {/* New campaign */}
        <div className="ef-card h-fit p-5">
          <div className="mb-3 text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>
            New campaign
          </div>
          <div className="space-y-2.5">
            <select className={inputCls} style={inputStyle} value={form.platform} onChange={(e) => setForm((f) => ({ ...f, platform: e.target.value }))}>
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {p[0] + p.slice(1).toLowerCase()}
                  {NATIVE.has(p) ? ' · native' : ''}
                </option>
              ))}
            </select>
            <input className={inputCls} style={inputStyle} placeholder="Campaign name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            <input className={inputCls} style={inputStyle} placeholder="Trigger keyword (e.g. guide)" value={form.keyword} onChange={(e) => setForm((f) => ({ ...f, keyword: e.target.value }))} />
            <textarea
              className="min-h-[72px] w-full rounded-md border px-2.5 py-2 text-[13px] outline-none focus:border-[var(--ef-border-strong)]"
              style={inputStyle}
              placeholder="Reply message sent as a DM"
              value={form.replyMessage}
              onChange={(e) => setForm((f) => ({ ...f, replyMessage: e.target.value }))}
            />
            <input className={inputCls} style={inputStyle} placeholder="Tracked link (optional)" value={form.linkAttached} onChange={(e) => setForm((f) => ({ ...f, linkAttached: e.target.value }))} />
            <button
              onClick={create}
              disabled={busy || !form.name || !form.keyword || !form.replyMessage}
              className="flex h-9 w-full items-center justify-center gap-2 rounded-md text-[13px] font-medium transition-opacity hover:opacity-90 disabled:opacity-40"
              style={{ background: 'var(--ef-accent)', color: '#fff' }}
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />} Create campaign
            </button>
          </div>
        </div>

        {/* Campaign list */}
        <div className="space-y-3">
          {campaigns === null && (
            <div className="ef-card flex h-32 items-center justify-center">
              <Loader2 size={20} className="animate-spin" style={{ color: 'var(--ef-text-faint)' }} />
            </div>
          )}
          {campaigns?.length === 0 && (
            <div className="ef-card p-10 text-center text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
              No DM campaigns yet. Create one on the left — connect an Instagram/Facebook account in Integrations to fire it automatically.
            </div>
          )}
          {campaigns?.map((c) => {
            const draft = kwDraft[c.id] ?? { keyword: '', replyMessage: '', linkAttached: '' };
            return (
              <div key={c.id} className="ef-card p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>
                    {c.name}
                  </span>
                  <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>
                    {c.platform.toLowerCase()}
                  </span>
                  {c.socialAutomationId ? (
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: 'rgba(22,163,74,0.15)', color: 'var(--ef-pos)' }}>
                      Automated
                    </span>
                  ) : NATIVE.has(c.platform) ? (
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-faint)' }}>
                      Not connected
                    </span>
                  ) : (
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-faint)' }}>
                      Tracking only
                    </span>
                  )}
                  <div className="ml-auto flex items-center gap-1.5">
                    <button
                      onClick={() => toggle(c)}
                      disabled={busy}
                      title={c.isActive ? 'Pause' : 'Activate'}
                      className="flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12px] transition-colors"
                      style={{ borderColor: 'var(--ef-border)', color: c.isActive ? 'var(--ef-pos)' : 'var(--ef-text-faint)' }}
                    >
                      <Power size={13} /> {c.isActive ? 'Active' : 'Paused'}
                    </button>
                    <button onClick={() => remove(c)} disabled={busy} title="Delete" className="flex h-8 w-8 items-center justify-center rounded-md border transition-colors" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-neg)' }}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* keywords */}
                <div className="mt-3 space-y-1.5">
                  {c.keywords.map((k) => (
                    <div key={k.id} className="flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-[12.5px]" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                      <span className="rounded px-1.5 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--ef-card-hover)', color: 'var(--ef-text)' }}>
                        {k.keyword}
                      </span>
                      <span className="truncate" style={{ color: 'var(--ef-text-dim)' }}>
                        {k.replyMessage}
                      </span>
                      {k.linkAttached && <Link2 size={12} className="shrink-0" style={{ color: 'var(--ef-accent)' }} />}
                      <button onClick={() => delKw(c, k.id)} disabled={busy} className="ml-auto shrink-0" style={{ color: 'var(--ef-text-ghost)' }} title="Remove keyword">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>

                {/* add keyword */}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input className="h-8 w-28 rounded-md border px-2 text-[12px] outline-none" style={inputStyle} placeholder="keyword" value={draft.keyword} onChange={(e) => setKwDraft((p) => ({ ...p, [c.id]: { ...draft, keyword: e.target.value } }))} />
                  <input className="h-8 flex-1 rounded-md border px-2 text-[12px] outline-none" style={inputStyle} placeholder="reply message" value={draft.replyMessage} onChange={(e) => setKwDraft((p) => ({ ...p, [c.id]: { ...draft, replyMessage: e.target.value } }))} />
                  <input className="h-8 w-40 rounded-md border px-2 text-[12px] outline-none" style={inputStyle} placeholder="link (optional)" value={draft.linkAttached} onChange={(e) => setKwDraft((p) => ({ ...p, [c.id]: { ...draft, linkAttached: e.target.value } }))} />
                  <button onClick={() => addKw(c)} disabled={busy || !draft.keyword || !draft.replyMessage} className="flex h-8 items-center gap-1 rounded-md border px-2.5 text-[12px] disabled:opacity-40" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}>
                    <Plus size={13} /> Add
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
