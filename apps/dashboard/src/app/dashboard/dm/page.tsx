'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flame,
  Instagram,
  Link2,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  addDMKeyword,
  createDMCampaign,
  deleteDMKeyword,
  getBuyerDetectionOverview,
  getDMCampaigns,
  getDMKeywords,
  getLeads,
  getSocialAccounts,
  syncDMCampaignAutomation,
  updateDMCampaign,
  type BuyerDetectionLeaderboardItem,
  type DMCampaign,
  type DmAutomationSyncResult,
  type DMKeywordStats,
} from '@/lib/api';
import type { BuyerDetectionComment } from 'track1on1-types';
import { SectionHeader } from '@/components/efferd/SectionScaffold';

interface AutomationForm {
  name: string;
  isActive: boolean;
  postUrl: string;
  postTitle: string;
  destinationUrl: string;
  replyMessage: string;
  keywords: string[];
}

const DEFAULT_FORM: AutomationForm = {
  name: 'Instagram DM Closer',
  isActive: true,
  postUrl: '',
  postTitle: '',
  destinationUrl: '',
  replyMessage: 'Hey! Here is the link I mentioned. Reply here if you want help deciding if it fits.',
  keywords: ['link', 'price', 'interested', 'details'],
};

const SUGGESTED_KEYWORDS = ['link', 'price', 'cost', 'interested', 'guide', 'template', 'audit', 'apply'];

function compact(value: number): string {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ');
}

function extractInstagramPostId(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const parts = url.pathname.split('/').filter(Boolean);
    const markerIndex = parts.findIndex((part) => ['p', 'reel', 'tv'].includes(part.toLowerCase()));
    if (markerIndex >= 0 && parts[markerIndex + 1]) return parts[markerIndex + 1];
  } catch {
    // Raw shortcode/id is valid input.
  }
  return raw.replace(/^@+/, '').replace(/[?#].*$/, '').replace(/^\/+|\/+$/g, '') || null;
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';
}

function leadTemperature(lead: BuyerDetectionLeaderboardItem) {
  const score = lead.compositeScore ?? lead.leadScore;
  if (score >= 80 || lead.bestClassification === 'buyer_intent') return { label: 'Hot', color: '#f97316', bg: 'rgba(249,115,22,0.14)' };
  if (score >= 55 || lead.bestClassification === 'high_intent') return { label: 'Warm', color: '#eab308', bg: 'rgba(234,179,8,0.12)' };
  return { label: 'Nurture', color: '#94a3b8', bg: 'var(--ef-bg-soft)' };
}

function buildFormFromCampaign(campaign: DMCampaign | null): AutomationForm {
  if (!campaign) return DEFAULT_FORM;
  const firstKeyword = campaign.keywords[0];
  return {
    ...DEFAULT_FORM,
    name: campaign.name || DEFAULT_FORM.name,
    isActive: campaign.isActive,
    postUrl: campaign.platformPostId ?? '',
    replyMessage: firstKeyword?.replyMessage || DEFAULT_FORM.replyMessage,
    destinationUrl: firstKeyword?.linkAttached || '',
    keywords: campaign.keywords.length > 0 ? campaign.keywords.map((keyword) => keyword.keyword) : DEFAULT_FORM.keywords,
  };
}

function syncMessage(result: DmAutomationSyncResult | null | undefined) {
  if (!result) return 'Automation saved. Could not read native sync status.';
  if (result.status === 'created' || result.status === 'updated') return 'Automation is live. Test it by commenting an exact trigger keyword from another Instagram account.';
  const reason = result.reason ?? 'unknown_reason';
  const labels: Record<string, string> = {
    no_connected_account: 'Automation saved, but no connected Instagram account was found for this workspace. Reconnect Instagram from Integrations, then save again.',
    no_keywords: 'Automation saved, but no trigger keywords are configured.',
    platform_unsupported: 'Automation saved, but this platform does not support native comment-to-DM automation yet.',
    zernio_unconfigured: 'Automation saved, but Instagram automation is not configured on the backend.',
    campaign_not_found: 'Automation saved, but the campaign could not be found during sync.',
  };
  return labels[reason] ?? `Automation saved, but native sync did not go live (${reason}).`;
}

function Button({
  children,
  onClick,
  variant = 'secondary',
  disabled,
  type = 'button',
  className,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  type?: 'button' | 'submit';
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn('inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition-colors disabled:opacity-50', variant !== 'primary' && 'border', className)}
      style={{
        background: variant === 'primary' ? 'var(--ef-accent)' : variant === 'danger' ? 'rgba(248,113,113,0.12)' : variant === 'ghost' ? 'transparent' : 'var(--ef-card)',
        borderColor: variant === 'primary' ? 'transparent' : 'var(--ef-border)',
        color: variant === 'primary' ? '#fff' : variant === 'danger' ? '#f87171' : 'var(--ef-text)',
      }}
    >
      {children}
    </button>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="relative h-6 w-11 rounded-full transition-colors"
      style={{ background: checked ? 'var(--ef-accent)' : 'var(--ef-border-strong)' }}
      aria-pressed={checked}
    >
      <span className="absolute top-1 h-4 w-4 rounded-full bg-white transition-all" style={{ left: checked ? 23 : 4 }} />
    </button>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        type={type}
        className="mt-2 h-11 w-full rounded-lg border bg-transparent px-3 text-[14px] outline-none"
        style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
      />
    </label>
  );
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
      }}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-semibold"
      style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
    >
      <Copy size={13} /> {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

function StatCard({ label, value, detail, icon: Icon, tone }: { label: string; value: string; detail: string; icon: React.ElementType; tone: string }) {
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>{label}</p>
          <p className="mt-3 text-[30px] font-semibold leading-none tabular-nums" style={{ color: 'var(--ef-text)' }}>{value}</p>
        </div>
        <span className="grid h-9 w-9 place-items-center rounded-lg border" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: tone }}>
          <Icon size={18} />
        </span>
      </div>
      <p className="mt-3 text-[12px]" style={{ color: tone }}>{detail}</p>
    </div>
  );
}

export default function DmCloserPage() {
  const [campaign, setCampaign] = useState<DMCampaign | null>(null);
  const [form, setForm] = useState<AutomationForm>(DEFAULT_FORM);
  const [leads, setLeads] = useState<BuyerDetectionLeaderboardItem[]>([]);
  const [comments, setComments] = useState<BuyerDetectionComment[]>([]);
  const [stats, setStats] = useState<DMKeywordStats[]>([]);
  const [instagramAccount, setInstagramAccount] = useState<{ accountId: string; username?: string | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [newKeyword, setNewKeyword] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadData() {
    const [campaignList, leadList, overview, socialAccounts, keywordStats] = await Promise.all([
      getDMCampaigns(),
      getLeads({ limit: 200 }),
      getBuyerDetectionOverview(),
      getSocialAccounts(),
      getDMKeywords(),
    ]);
    const instagramCampaign = campaignList.find((item) => item.platform === 'INSTAGRAM') ?? null;
    const ig = (socialAccounts?.accounts ?? []).find((account) => account.platform?.toLowerCase() === 'instagram') ?? null;
    setCampaign(instagramCampaign);
    setForm(buildFormFromCampaign(instagramCampaign));
    setLeads(leadList ?? []);
    setComments(overview.recentComments ?? []);
    setInstagramAccount(ig);
    setStats(keywordStats);
    setLoading(false);
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      const [campaignList, leadList, overview, socialAccounts, keywordStats] = await Promise.all([
        getDMCampaigns(),
        getLeads({ limit: 200 }),
        getBuyerDetectionOverview(),
        getSocialAccounts(),
        getDMKeywords(),
      ]);
      if (!alive) return;
      const instagramCampaign = campaignList.find((item) => item.platform === 'INSTAGRAM') ?? null;
      const ig = (socialAccounts?.accounts ?? []).find((account) => account.platform?.toLowerCase() === 'instagram') ?? null;
      setCampaign(instagramCampaign);
      setForm(buildFormFromCampaign(instagramCampaign));
      setLeads(leadList ?? []);
      setComments(overview.recentComments ?? []);
      setInstagramAccount(ig);
      setStats(keywordStats);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const commentByAuthor = useMemo(() => {
    const map = new Map<string, BuyerDetectionComment>();
    comments.forEach((comment) => {
      if (!map.has(comment.authorChannelId)) map.set(comment.authorChannelId, comment);
    });
    return map;
  }, [comments]);

  const hotLeads = useMemo(() => leads.filter((lead) => (lead.compositeScore ?? lead.leadScore) >= 70).slice(0, 8), [leads]);
  const totalSents = stats.reduce((sum, item) => sum + item.sents, 0);
  const totalClicks = stats.reduce((sum, item) => sum + item.clicks, 0);
  const totalRevenue = stats.reduce((sum, item) => sum + item.revenue, 0);
  const activeKeywords = form.keywords.length;
  const automationStatus = instagramAccount ? (campaign?.socialAutomationId ? 'Live automation' : 'Connected, not live yet') : 'Instagram not connected';

  const setFormValue = <K extends keyof AutomationForm>(key: K, value: AutomationForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const addKeyword = (keyword: string) => {
    const clean = keyword.trim().toLowerCase();
    if (!clean) return;
    setForm((current) => ({
      ...current,
      keywords: Array.from(new Set([...current.keywords, clean])),
    }));
    setNewKeyword('');
  };

  const removeKeyword = (keyword: string) => {
    setForm((current) => ({ ...current, keywords: current.keywords.filter((item) => item !== keyword) }));
  };

  async function saveAutomation() {
    setSaving(true);
    setToast(null);
    setError(null);
    try {
      const platformPostId = extractInstagramPostId(form.postUrl);
      const trackingPayload = {
        destinationUrl: form.destinationUrl.trim() || undefined,
        postUrl: form.postUrl.trim().startsWith('http') ? form.postUrl.trim() : undefined,
        postTitle: form.postTitle.trim() || undefined,
      };

      let saved = campaign;
      if (!saved) {
        saved = await createDMCampaign({
          platform: 'INSTAGRAM',
          name: form.name.trim() || DEFAULT_FORM.name,
          isActive: form.isActive,
          platformPostId,
          keywords: form.keywords.map((keyword) => ({
            keyword,
            replyMessage: form.replyMessage,
            ...trackingPayload,
          })),
        });
      } else {
        const updated = await updateDMCampaign(saved.id, {
          name: form.name.trim() || DEFAULT_FORM.name,
          isActive: form.isActive,
          platformPostId,
          ...trackingPayload,
        });
        if (!updated.ok) throw new Error('Could not update campaign');

        const wanted = new Set(form.keywords);
        for (const keyword of saved.keywords) {
          await deleteDMKeyword(saved.id, keyword.id);
        }
        for (const keyword of wanted) {
          await addDMKeyword(saved.id, {
            keyword,
            replyMessage: form.replyMessage,
            ...trackingPayload,
          });
        }
      }

      if (!saved) throw new Error('Could not save automation');
      const syncResult = await syncDMCampaignAutomation(saved.id);
      await loadData();
      setToast(syncMessage(syncResult?.automation));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save automation');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1540px] px-6 py-6">
      <SectionHeader
        icon={Instagram}
        title="DM Closer"
        description="Instagram comment-to-DM automation: keywords, tracked offer links, and reply flow."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={loadData} variant="secondary">
              <RefreshCw size={15} /> Refresh
            </Button>
            <Button onClick={saveAutomation} disabled={saving} variant="primary">
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Zap size={15} />} Save automation
            </Button>
          </div>
        }
      />

      {toast && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border px-4 py-3 text-[13px] font-semibold" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}>
          <CheckCircle2 size={16} style={{ color: '#22c55e' }} /> {toast}
        </div>
      )}
      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border px-4 py-3 text-[13px] font-semibold" style={{ borderColor: 'rgba(248,113,113,0.4)', background: 'rgba(248,113,113,0.08)', color: '#f87171' }}>
          <AlertCircle size={16} /> {error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard icon={Instagram} label="Instagram status" value={instagramAccount ? 'Connected' : 'Missing'} detail={instagramAccount?.username ?? automationStatus} tone={instagramAccount ? '#22c55e' : '#f87171'} />
        <StatCard icon={Settings2} label="Automation" value={campaign?.socialAutomationId ? 'Live' : campaign ? 'Saved' : 'Draft'} detail={automationStatus} tone={campaign?.socialAutomationId ? '#22c55e' : 'var(--ef-accent)'} />
        <StatCard icon={MessageCircle} label="DM sends" value={compact(totalSents)} detail={`${compact(totalClicks)} tracked clicks`} tone="var(--ef-accent)" />
        <StatCard icon={Flame} label="Revenue" value={`$${compact(totalRevenue)}`} detail={`${activeKeywords} active keywords`} tone="#22c55e" />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_430px]">
        <div className="space-y-4">
          <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-[18px] font-semibold" style={{ color: 'var(--ef-text)' }}>Instagram automation setup</h2>
                <p className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
                  This saves a real Instagram DM campaign. The backend syncs it to native comment automations when Instagram is connected.
                </p>
              </div>
              <div className="flex items-center gap-3 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                <span className="text-[13px] font-semibold" style={{ color: 'var(--ef-text)' }}>{form.isActive ? 'Active' : 'Paused'}</span>
                <Toggle checked={form.isActive} onChange={(value) => setFormValue('isActive', value)} />
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Field label="Campaign name" value={form.name} onChange={(value) => setFormValue('name', value)} placeholder="Instagram DM Closer" />
              <Field label="Instagram post or reel" value={form.postUrl} onChange={(value) => setFormValue('postUrl', value)} placeholder="https://instagram.com/reel/..." />
              <Field label="Internal label" value={form.postTitle} onChange={(value) => setFormValue('postTitle', value)} placeholder="Launch reel, webinar post, bio CTA..." />
              <Field label="Offer destination" value={form.destinationUrl} onChange={(value) => setFormValue('destinationUrl', value)} placeholder="https://checkout.yoursite.com" type="url" />
            </div>

            <label className="mt-4 block">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>DM message</span>
              <textarea
                value={form.replyMessage}
                onChange={(event) => setFormValue('replyMessage', event.target.value)}
                className="mt-2 min-h-[118px] w-full resize-y rounded-lg border bg-transparent p-3 text-[14px] leading-6 outline-none"
                style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
                placeholder="Write the DM that should be sent when someone comments a trigger keyword."
              />
            </label>

            {campaign?.keywords?.some((keyword) => keyword.linkAttached) && (
              <div className="mt-4 rounded-lg border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--ef-text)' }}>
                    <Link2 size={15} style={{ color: 'var(--ef-accent)' }} /> Active tracked link
                  </span>
                  <CopyButton value={campaign.keywords.find((keyword) => keyword.linkAttached)?.linkAttached ?? ''} />
                </div>
                <p className="mt-2 break-all text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>{campaign.keywords.find((keyword) => keyword.linkAttached)?.linkAttached}</p>
              </div>
            )}
          </section>

          <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[18px] font-semibold" style={{ color: 'var(--ef-text)' }}>Trigger keywords</h2>
                <p className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
                  Any matching Instagram comment can trigger the DM automation.
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  value={newKeyword}
                  onChange={(event) => setNewKeyword(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') addKeyword(newKeyword);
                  }}
                  placeholder="Add keyword"
                  className="h-10 w-44 rounded-lg border bg-transparent px-3 text-[13px] outline-none"
                  style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
                />
                <Button onClick={() => addKeyword(newKeyword)} variant="secondary">
                  <Plus size={15} /> Add
                </Button>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {form.keywords.map((keyword) => (
                <span key={keyword} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-[13px] font-semibold" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text)' }}>
                  {keyword}
                  <button type="button" onClick={() => removeKeyword(keyword)} style={{ color: 'var(--ef-text-faint)' }}>
                    <Trash2 size={13} />
                  </button>
                </span>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {SUGGESTED_KEYWORDS.filter((keyword) => !form.keywords.includes(keyword)).map((keyword) => (
                <button
                  key={keyword}
                  type="button"
                  onClick={() => addKeyword(keyword)}
                  className="rounded-md border px-2.5 py-1.5 text-[12px]"
                  style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}
                >
                  + {keyword}
                </button>
              ))}
            </div>
          </section>

          <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
            <h2 className="text-[18px] font-semibold" style={{ color: 'var(--ef-text)' }}>Keyword performance</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-[13px]">
                <thead style={{ color: 'var(--ef-text-faint)' }}>
                  <tr className="border-b" style={{ borderColor: 'var(--ef-border)' }}>
                    <th className="py-3 font-semibold">Keyword</th>
                    <th className="py-3 font-semibold">Platform</th>
                    <th className="py-3 font-semibold">Sents</th>
                    <th className="py-3 font-semibold">Clicks</th>
                    <th className="py-3 font-semibold">Leads</th>
                    <th className="py-3 font-semibold">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center" style={{ color: 'var(--ef-text-dim)' }}>No DM attribution yet. Save an automation and trigger a comment-to-DM flow to populate this.</td>
                    </tr>
                  ) : stats.map((item) => (
                    <tr key={`${item.platform}:${item.keyword}`} className="border-b" style={{ borderColor: 'var(--ef-border-soft)' }}>
                      <td className="py-3 font-semibold" style={{ color: 'var(--ef-text)' }}>{item.keyword}</td>
                      <td className="py-3 capitalize" style={{ color: 'var(--ef-text-dim)' }}>{item.platform}</td>
                      <td className="py-3 tabular-nums" style={{ color: 'var(--ef-text)' }}>{item.sents}</td>
                      <td className="py-3 tabular-nums" style={{ color: 'var(--ef-text)' }}>{item.clicks}</td>
                      <td className="py-3 tabular-nums" style={{ color: 'var(--ef-text)' }}>{item.leads}</td>
                      <td className="py-3 tabular-nums" style={{ color: 'var(--ef-text)' }}>${compact(item.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <aside className="space-y-4">
          <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
            <h2 className="inline-flex items-center gap-2 text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>
              <Bot size={17} style={{ color: 'var(--ef-accent)' }} /> Test preview
            </h2>
            <div className="mt-5 rounded-xl border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-full" style={{ background: 'rgba(249,115,22,0.14)', color: 'var(--ef-accent)' }}>
                  <Instagram size={18} />
                </span>
                <div>
                  <p className="text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>{instagramAccount?.username ?? 'your_instagram'}</p>
                  <p className="text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>Comment trigger preview</p>
                </div>
              </div>
              <div className="mt-4 rounded-lg px-3 py-2 text-[13px]" style={{ background: 'var(--ef-card)', color: 'var(--ef-text-dim)' }}>
                Someone comments: <strong style={{ color: 'var(--ef-text)' }}>{form.keywords[0] ?? 'link'}</strong>
              </div>
              <div className="ml-auto mt-3 max-w-[88%] rounded-lg px-3 py-2 text-[13px] leading-5" style={{ background: 'rgba(249,115,22,0.14)', color: 'var(--ef-text)' }}>
                {form.replyMessage}
                {form.destinationUrl && (
                  <div className="mt-2 break-all text-[12px]" style={{ color: 'var(--ef-accent)' }}>{form.destinationUrl}</div>
                )}
              </div>
            </div>
          </section>

          <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="inline-flex items-center gap-2 text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>
                <Sparkles size={17} style={{ color: 'var(--ef-accent)' }} /> High-intent commenters
              </h2>
              <a href="/dashboard/comments" className="inline-flex items-center gap-1 text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>
                Pipeline <ExternalLink size={12} />
              </a>
            </div>
            <div className="mt-4 space-y-3">
              {loading ? (
                <div className="grid h-40 place-items-center">
                  <Loader2 size={20} className="animate-spin" style={{ color: 'var(--ef-text-dim)' }} />
                </div>
              ) : hotLeads.length === 0 ? (
                <div className="rounded-lg border p-4 text-center text-[13px]" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}>
                  No hot commenters yet. Sync/analyze comments first.
                </div>
              ) : hotLeads.map((lead) => {
                const temp = leadTemperature(lead);
                const comment = commentByAuthor.get(lead.authorChannelId);
                return (
                  <div key={lead.authorChannelId} className="rounded-lg border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                    <div className="flex items-center gap-3">
                      <span className="grid h-9 w-9 place-items-center rounded-full text-[12px] font-semibold" style={{ background: temp.bg, color: temp.color }}>
                        {initials(lead.authorDisplayName)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold" style={{ color: 'var(--ef-text)' }}>{lead.authorDisplayName}</p>
                        <p className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{lead.totalComments} comments</p>
                      </div>
                      <span className="rounded-md px-2 py-1 text-[11px] font-semibold" style={{ background: temp.bg, color: temp.color }}>{lead.compositeScore ?? lead.leadScore}</span>
                    </div>
                    {comment && <p className="mt-3 line-clamp-2 text-[12px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>&ldquo;{comment.text}&rdquo;</p>}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
            <h2 className="text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>What to test end to end</h2>
            <div className="mt-4 space-y-3 text-[13px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>
              <p>1. Connect Instagram in Integrations.</p>
              <p>2. Add an Instagram reel/post URL, offer destination, DM message, and keywords here.</p>
              <p>3. Save automation. Backend creates/updates the campaign, smart link, keyword rows, and native social automation.</p>
              <p>4. Comment a trigger keyword on the selected post from another account.</p>
              <p>5. Confirm DM send, click the tracked link, then check DM attribution and funnel analytics.</p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
