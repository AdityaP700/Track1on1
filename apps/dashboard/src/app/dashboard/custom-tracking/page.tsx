'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Copy,
  Eye,
  Filter,
  ExternalLink,
  Hash,
  HelpCircle,
  Link2,
  Mail,
  MousePointerClick,
  Pencil,
  Plus,
  Radio,
  Search,
  Send,
  Twitter,
  Video,
} from 'lucide-react';
import {
  createContentSmartLink,
  createCustomTrackingContent,
  createEmailCampaign,
  createEmailMessage,
  getCustomTrackingContent,
  getEmailCampaigns,
  getEmailCampaignStats,
  updateEmailCampaign,
  type CustomTrackingContent,
  type CustomTrackingPlatform,
  type EmailCampaignInfo,
  type EmailCampaignStats,
  type EmailMessageInfo,
  type YouTubeSmartLinkInfo,
} from '@/lib/api';
import { SectionHeader } from '@/components/efferd/SectionScaffold';

type SourceKey = 'email' | 'twitter' | 'tiktok' | 'custom';

const SOURCES: Array<{
  key: SourceKey;
  label: string;
  platform: CustomTrackingPlatform;
  icon: React.ElementType;
  description: string;
}> = [
  { key: 'email', label: 'Email', platform: 'EMAIL', icon: Mail, description: 'Track newsletter CTAs, launch emails, and sequence links.' },
  { key: 'twitter', label: 'Twitter / X', platform: 'TWITTER', icon: Twitter, description: 'Track posts, threads, profile links, and reply CTAs.' },
  { key: 'tiktok', label: 'TikTok', platform: 'TIKTOK', icon: Video, description: 'Track TikTok videos, bio CTAs, and campaign links.' },
  { key: 'custom', label: 'Custom', platform: 'CUSTOM', icon: Radio, description: 'Track anything that does not map cleanly to a platform.' },
];

const SOURCE_HINTS: Record<SourceKey, { titlePlaceholder: string; urlPlaceholder: string; destinationPlaceholder: string }> = {
  email: {
    titlePlaceholder: 'Email CTA 3/04/26',
    urlPlaceholder: 'https://convertkit.com/campaign/launch-email',
    destinationPlaceholder: 'https://cal.com/yourname/audit',
  },
  twitter: {
    titlePlaceholder: 'X thread - attribution teardown',
    urlPlaceholder: 'https://x.com/you/status/123',
    destinationPlaceholder: 'https://yourdomain.com/template',
  },
  tiktok: {
    titlePlaceholder: 'TikTok video - offer breakdown',
    urlPlaceholder: 'https://www.tiktok.com/@you/video/123',
    destinationPlaceholder: 'https://yourdomain.com/checkout',
  },
  custom: {
    titlePlaceholder: 'Partner post - newsletter swap',
    urlPlaceholder: 'https://partner.example.com/post',
    destinationPlaceholder: 'https://yourdomain.com/offer',
  },
};

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ');
}

function compact(value: number): string {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

function sourceForKey(key: SourceKey) {
  return SOURCES.find((source) => source.key === key) ?? SOURCES[0];
}

function scopedExternalId(key: SourceKey, url: string) {
  const normalized = url.trim().toLowerCase();
  let hash = 0;
  for (let index = 0; index < normalized.length; index += 1) {
    hash = ((hash << 5) - hash + normalized.charCodeAt(index)) | 0;
  }
  return `${key}:${Math.abs(hash).toString(36)}`;
}

function Button({
  children,
  onClick,
  variant = 'secondary',
  disabled,
  className,
  type = 'button',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  disabled?: boolean;
  className?: string;
  type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn('inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition-colors disabled:opacity-60', variant !== 'primary' && 'border', className)}
      style={{
        background: variant === 'primary' ? 'var(--ef-accent)' : variant === 'ghost' ? 'transparent' : 'var(--ef-card)',
        borderColor: variant === 'primary' ? 'transparent' : 'var(--ef-border)',
        color: variant === 'primary' ? '#fff' : 'var(--ef-text)',
      }}
    >
      {children}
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
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="mt-2 h-11 w-full rounded-lg border bg-transparent px-3 text-[14px] outline-none"
        style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
      />
    </label>
  );
}

function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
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
      <Copy size={13} /> {copied ? 'Copied' : label}
    </button>
  );
}

function AddContentModal({
  sourceKey,
  open,
  onClose,
  onCreated,
}: {
  sourceKey: SourceKey;
  open: boolean;
  onClose: () => void;
  onCreated: (content: CustomTrackingContent) => void;
}) {
  const source = sourceForKey(sourceKey);
  const hints = SOURCE_HINTS[sourceKey];
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const content = await createCustomTrackingContent({
        platform: source.platform,
        externalId: source.platform === 'CUSTOM' ? scopedExternalId(sourceKey, url) : undefined,
        title,
        url,
        description: description || source.description,
      });
      if (!content) {
        setError('Could not add content item.');
        return;
      }
      onCreated(content);
      setTitle('');
      setUrl('');
      setDescription('');
      setError(null);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4">
      <form onSubmit={submit} className="dashboard-dialog-theme w-full max-w-[620px] rounded-2xl border p-5 shadow-2xl" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[18px] font-semibold" style={{ color: 'var(--modal-text)' }}>Add content item</h2>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--modal-text-dim)' }}>{source.description}</p>
          </div>
            <button
              type="button"
              onClick={() => {
                setError(null);
                onClose();
              }}
              className="rounded-lg border px-3 py-1.5 text-[13px] font-semibold"
              style={{ borderColor: 'var(--modal-border)', color: 'var(--modal-text)' }}
            >
              Close
            </button>
        </div>

        <div className="mt-5 space-y-4">
          <Field label="Content name" value={title} onChange={setTitle} placeholder={hints.titlePlaceholder} />
          <Field label="Original content URL" value={url} onChange={setUrl} placeholder={hints.urlPlaceholder} type="url" />
          <label className="block">
            <span className="text-[12px] font-semibold" style={{ color: 'var(--modal-text-dim)' }}>Description</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Short internal note, audience, campaign, or CTA context"
              className="mt-2 min-h-[92px] w-full resize-y rounded-lg border bg-transparent p-3 text-[14px] outline-none"
              style={{ borderColor: 'var(--modal-border)', color: 'var(--modal-text)' }}
            />
          </label>
          {error && <div className="rounded-lg border px-3 py-2 text-[13px]" style={{ borderColor: 'rgba(248,113,113,0.4)', color: '#f87171' }}>{error}</div>}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button
            onClick={() => {
              setError(null);
              onClose();
            }}
            variant="secondary"
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={saving || !title.trim() || !url.trim()}>
            <Plus size={15} /> {saving ? 'Adding...' : 'Add content item'}
          </Button>
        </div>
      </form>
    </div>
  );
}

function ContentCard({
  item,
  active,
  onClick,
}: {
  item: CustomTrackingContent;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full rounded-xl border p-4 text-left transition-colors"
      style={{
        borderColor: active ? 'var(--ef-accent)' : 'var(--ef-border)',
        background: active ? 'var(--ef-card-hover)' : 'var(--ef-card)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold" style={{ color: 'var(--ef-text)' }}>{item.title}</h3>
          <p className="mt-2 line-clamp-2 text-[13px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>
            {item.description || item.url}
          </p>
        </div>
        <span className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold" style={{ background: 'rgba(34,197,94,0.14)', color: '#22c55e' }}>
          {item.smartLinks.length} links
        </span>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 border-t pt-3 text-[12px]" style={{ borderColor: 'var(--ef-border-soft)', color: 'var(--ef-text-faint)' }}>
        <span><strong className="tabular-nums" style={{ color: 'var(--ef-text)' }}>{compact(item.viewCount)}</strong> views</span>
        <span><strong className="tabular-nums" style={{ color: 'var(--ef-text)' }}>{compact(item.likeCount)}</strong> likes</span>
        <span><strong className="tabular-nums" style={{ color: 'var(--ef-text)' }}>{compact(item.commentCount)}</strong> comments</span>
      </div>
    </button>
  );
}

function LinkBuilder({
  sourceKey,
  selected,
  onLinkCreated,
}: {
  sourceKey: SourceKey;
  selected: CustomTrackingContent | null;
  onLinkCreated: (link: YouTubeSmartLinkInfo) => void;
}) {
  const hints = SOURCE_HINTS[sourceKey];
  const [destinationByKey, setDestinationByKey] = useState<Record<string, string>>({});
  const [campaignByKey, setCampaignByKey] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formKey = `${sourceKey}:${selected?.id ?? 'none'}`;
  const destination = destinationByKey[formKey] ?? '';
  const currentCampaign = campaignByKey[formKey] ?? '';

  const setDestination = (value: string) => {
    setDestinationByKey((current) => ({ ...current, [formKey]: value }));
  };

  const setCurrentCampaign = (value: string) => {
    setCampaignByKey((current) => ({ ...current, [formKey]: value }));
  };

  const createLink = async () => {
    if (!selected) return;
    setCreating(true);
    setError(null);
    try {
      const link = await createContentSmartLink(selected.id, {
        destination,
        campaign: currentCampaign || undefined,
      });
      if (!link) {
        setError('Could not create tracking link.');
        return;
      }
      onLinkCreated(link);
    } finally {
      setCreating(false);
    }
  };

  return (
    <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="inline-flex items-center gap-2 text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>
            <Link2 size={17} style={{ color: 'var(--ef-accent)' }} /> Tracking link builder
          </h2>
          <p className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
            Create a Track 1ON1 URL for the offer, call booking page, checkout, form, or lead magnet.
          </p>
        </div>
      </div>
      <div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_220px_auto]">
        <Field label="Destination URL" value={destination} onChange={setDestination} placeholder={hints.destinationPlaceholder} type="url" />
        <Field label="Campaign" value={currentCampaign} onChange={setCurrentCampaign} placeholder="spring-launch" />
        <div className="flex items-end">
          <Button onClick={createLink} variant="primary" disabled={!selected || !destination.trim() || creating} className="w-full">
            <Plus size={15} /> {creating ? 'Creating...' : 'Create link'}
          </Button>
        </div>
      </div>
      {error && <div className="mt-3 rounded-lg border px-3 py-2 text-[13px]" style={{ borderColor: 'rgba(248,113,113,0.4)', color: '#f87171' }}>{error}</div>}
      {!selected && <p className="mt-3 text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>Select or add a content item first.</p>}
    </section>
  );
}

type CampaignRow = EmailCampaignInfo & { stats: EmailCampaignStats | null };

const EMAIL_STATUSES = ['active', 'completed', 'archived'] as const;

function pct(value: number | undefined) {
  return `${((value ?? 0) * 100).toFixed(1)}%`;
}

function shortDate(value: string | null | undefined) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function EmailMetricCard({
  icon: Icon,
  value,
  label,
  detail,
  tone,
}: {
  icon: React.ElementType;
  value: string;
  label: string;
  detail: string;
  tone: 'amber' | 'violet' | 'green' | 'blue';
}) {
  const colors = {
    amber: { bg: 'rgba(251,191,36,0.16)', fg: '#f59e0b' },
    violet: { bg: 'rgba(124,58,237,0.13)', fg: '#7c3aed' },
    green: { bg: 'rgba(34,197,94,0.16)', fg: '#22c55e' },
    blue: { bg: 'rgba(59,130,246,0.14)', fg: '#3b82f6' },
  }[tone];

  return (
    <div className="rounded-xl border p-5 shadow-sm" style={{ borderColor: 'var(--ef-border)', background: colors.bg }}>
      <Icon size={24} style={{ color: colors.fg }} />
      <div className="mt-5 flex flex-wrap items-baseline gap-3">
        <span className="text-[28px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{value}</span>
        <span className="text-[13px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>{label}</span>
      </div>
      <p className="mt-2 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>{detail}</p>
    </div>
  );
}

function EmailPerformanceChart({ rows }: { rows: CampaignRow[] }) {
  const points = rows
    .slice()
    .reverse()
    .slice(-7)
    .map((row) => ({
      label: shortDate(row.createdAt).replace(', 2026', ''),
      opens: row.stats?.stats.totalOpens ?? 0,
      clicks: row.stats?.stats.totalClicks ?? 0,
    }));
  const max = Math.max(1, ...points.flatMap((point) => [point.opens, point.clicks]));
  const width = 760;
  const height = 240;
  const pad = 40;
  const xFor = (index: number) => pad + (points.length <= 1 ? 0 : (index / (points.length - 1)) * (width - pad * 2));
  const yFor = (value: number) => height - pad - (value / max) * (height - pad * 2);
  const pathFor = (key: 'opens' | 'clicks') => points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${xFor(index)} ${yFor(point[key])}`).join(' ');

  return (
    <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
      <h3 className="text-[18px] font-semibold" style={{ color: 'var(--ef-text)' }}>Performance Over Time</h3>
      <p className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>Opens vs clicks across recent campaigns</p>
      <div className="mt-6 h-[280px] overflow-hidden">
        {points.length === 0 ? (
          <div className="grid h-full place-items-center rounded-lg border border-dashed text-[13px]" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}>
            Create a campaign to start seeing email performance.
          </div>
        ) : (
          <svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
            {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
              <g key={tick}>
                <line x1={pad} x2={width - pad} y1={pad + tick * (height - pad * 2)} y2={pad + tick * (height - pad * 2)} stroke="var(--ef-border)" />
              </g>
            ))}
            <path d={pathFor('opens')} fill="none" stroke="#7c3aed" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            <path d={pathFor('clicks')} fill="none" stroke="#22c55e" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            {points.map((point, index) => (
              <g key={`${point.label}-${index}`}>
                <circle cx={xFor(index)} cy={yFor(point.opens)} r="5" fill="#7c3aed" />
                <circle cx={xFor(index)} cy={yFor(point.clicks)} r="5" fill="#22c55e" />
                <text x={xFor(index)} y={height - 10} textAnchor="middle" fontSize="12" fill="var(--ef-text-dim)">{point.label}</text>
              </g>
            ))}
          </svg>
        )}
      </div>
      <div className="mt-2 flex justify-center gap-5 text-[13px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>
        <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: '#7c3aed' }} /> Opens</span>
        <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: '#22c55e' }} /> Clicks</span>
      </div>
    </section>
  );
}

function CreateCampaignModal({
  selected,
  open,
  onClose,
  onCreated,
}: {
  selected: CustomTrackingContent | null;
  open: boolean;
  onClose: () => void;
  onCreated: (campaign: EmailCampaignInfo) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [expectedRecipients, setExpectedRecipients] = useState('');
  const [status, setStatus] = useState<(typeof EMAIL_STATUSES)[number]>('active');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createEmailCampaign({
        contentId: selected.id,
        name: name.trim(),
        description: description.trim() || undefined,
        expectedRecipients: expectedRecipients ? Number(expectedRecipients) : undefined,
      });
      if (!created) {
        setError('Could not create campaign.');
        return;
      }
      const campaign = status === 'active' ? created : await updateEmailCampaign(created.id, { status });
      onCreated(campaign ?? created);
      setName('');
      setDescription('');
      setExpectedRecipients('');
      setStatus('active');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4">
      <form onSubmit={submit} className="dashboard-dialog-theme w-full max-w-[720px] rounded-2xl border p-6 shadow-2xl" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[20px] font-semibold" style={{ color: 'var(--modal-text)' }}>Create Campaign</h2>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--modal-text-dim)' }}>Trackkit - Campaigns - Create Campaign</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg border px-3 py-1.5 text-[13px] font-semibold" style={{ borderColor: 'var(--modal-border)', color: 'var(--modal-text)' }}>Close</button>
        </div>

        <div className="mt-6 space-y-5">
          <label className="block">
            <span className="text-[12px] font-semibold" style={{ color: 'var(--modal-text)' }}>Application <span style={{ color: '#f43f5e' }}>*</span></span>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--modal-text-dim)' }}>Select the application this campaign belongs to. Messages will be tracked under this application API key.</p>
            <input readOnly value={selected?.title ?? ''} className="mt-2 h-11 w-full rounded-lg border px-3 text-[14px] outline-none" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)', color: 'var(--modal-text)' }} />
          </label>
          <Field label="Name *" value={name} onChange={setName} placeholder="e.g., Q1 Newsletter" />
          <label className="block">
            <span className="text-[12px] font-semibold" style={{ color: 'var(--modal-text)' }}>Description</span>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--modal-text-dim)' }}>Optional notes about the campaign purpose, audience, or content.</p>
            <textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="e.g., Monthly promo for loyal customers" className="mt-2 min-h-[84px] w-full resize-y rounded-lg border bg-transparent p-3 text-[14px] outline-none" style={{ borderColor: 'var(--modal-border)', color: 'var(--modal-text)' }} />
          </label>
          <Field label="Expected Recipients *" value={expectedRecipients} onChange={setExpectedRecipients} placeholder="e.g. 1000" type="number" />
          <label className="block">
            <span className="text-[12px] font-semibold" style={{ color: 'var(--modal-text)' }}>Status <span style={{ color: '#f43f5e' }}>*</span></span>
            <div className="mt-2 space-y-1 text-[12px]" style={{ color: 'var(--modal-text-dim)' }}>
              <p><strong style={{ color: '#60a5fa' }}>Active</strong> &nbsp; Currently sending or accepting new messages via API.</p>
              <p><strong style={{ color: '#22c55e' }}>Completed</strong> &nbsp; Sending finished. Stats are final, no new messages expected.</p>
              <p><strong style={{ color: 'var(--modal-text)' }}>Archived</strong> &nbsp; Hidden from main list. Use for old campaigns you want to keep.</p>
            </div>
            <select value={status} onChange={(event) => setStatus(event.target.value as (typeof EMAIL_STATUSES)[number])} className="mt-3 h-11 w-full rounded-lg border px-3 text-[14px] outline-none" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)', color: 'var(--modal-text)' }}>
              {EMAIL_STATUSES.map((item) => <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}
            </select>
          </label>
          {error && <div className="rounded-lg border px-3 py-2 text-[13px]" style={{ borderColor: 'rgba(248,113,113,0.4)', color: '#f87171' }}>{error}</div>}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <Button onClick={onClose} variant="secondary">Cancel</Button>
          <Button type="submit" variant="primary" disabled={saving || !selected || !name.trim() || !expectedRecipients.trim()}>
            <Plus size={15} /> {saving ? 'Creating...' : 'Create Campaign'}
          </Button>
        </div>
      </form>
    </div>
  );
}

function EmailTrackingPanel({ selected }: { selected: CustomTrackingContent | null }) {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [activeCampaignId, setActiveCampaignId] = useState('');
  const [campaignFilter, setCampaignFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [destination, setDestination] = useState('');
  const [linkText, setLinkText] = useState('');
  const [result, setResult] = useState<EmailMessageInfo | null>(null);
  const [creating, setCreating] = useState(false);
  const [campaignBusy, setCampaignBusy] = useState(false);

  const loadCampaigns = React.useCallback(async () => {
    if (!selected) return;
    const items = await getEmailCampaigns();
    const scoped = items.filter((item) => item.contentId === selected.id);
    const withStats = await Promise.all(scoped.map(async (campaign) => ({
      ...campaign,
      stats: await getEmailCampaignStats(campaign.id),
    })));
    setCampaigns(withStats);
    setActiveCampaignId((current) => current || withStats[0]?.id || '');
  }, [selected]);

  useEffect(() => {
    let alive = true;
    if (!selected) return undefined;
    getEmailCampaigns().then(async (items) => {
      if (!alive) return;
      const scoped = items.filter((item) => item.contentId === selected.id);
      const withStats = await Promise.all(scoped.map(async (campaign) => ({
        ...campaign,
        stats: await getEmailCampaignStats(campaign.id),
      })));
      if (!alive) return;
      setCampaigns(withStats);
      setActiveCampaignId((current) => current || withStats[0]?.id || '');
    });
    return () => {
      alive = false;
    };
  }, [selected, result?.id]);

  const activeCampaign = campaigns.find((item) => item.id === activeCampaignId) ?? campaigns[0] ?? null;
  const totals = campaigns.reduce((acc, campaign) => {
    const stats = campaign.stats?.stats;
    acc.registered += stats?.registered ?? campaign.messages ?? 0;
    acc.opens += stats?.totalOpens ?? 0;
    acc.clicks += stats?.totalClicks ?? 0;
    acc.uniqueOpens += stats?.uniqueOpens ?? 0;
    acc.uniqueClickers += stats?.uniqueClickers ?? 0;
    return acc;
  }, { registered: 0, opens: 0, clicks: 0, uniqueOpens: 0, uniqueClickers: 0 });
  const openRate = totals.registered ? totals.uniqueOpens / totals.registered : 0;
  const ctr = totals.registered ? totals.uniqueClickers / totals.registered : 0;
  const totalEvents = totals.opens + totals.clicks;
  const allLinks = campaigns.flatMap((campaign) => (campaign.stats?.stats.links ?? []).map((link) => ({ ...link, campaignName: campaign.name }))).sort((a, b) => b.totalClicks - a.totalClicks).slice(0, 5);

  const filteredCampaigns = campaigns.filter((campaign) => {
    const matchesQuery = !query.trim() || [campaign.name, campaign.description ?? ''].some((value) => value.toLowerCase().includes(query.trim().toLowerCase()));
    const matchesStatus = statusFilter === 'all' || campaign.status === statusFilter;
    return matchesQuery && matchesStatus;
  });

  const createAssets = async () => {
    if (!selected || !activeCampaign) return;
    setCreating(true);
    try {
      const response = await createEmailMessage({
        contentId: selected.id,
        campaignId: activeCampaign.id,
        recipientEmail: recipientEmail || undefined,
        subject: subject || activeCampaign.name,
        links: [{ id: 'primary-cta', text: linkText || 'Primary CTA', url: destination }],
      });
      setResult(response);
      await loadCampaigns();
    } finally {
      setCreating(false);
    }
  };

  const updateCampaignStatus = async (campaignId: string, status: 'active' | 'completed' | 'archived') => {
    setCampaignBusy(true);
    try {
      const updated = await updateEmailCampaign(campaignId, { status });
      if (updated) {
        setCampaigns((current) => current.map((item) => item.id === updated.id ? { ...item, ...updated } : item));
      }
    } finally {
      setCampaignBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <EmailMetricCard icon={Mail} tone="amber" value={compact(totals.registered)} label="Emails registered" detail="Total tracked emails" />
        <EmailMetricCard icon={Eye} tone="violet" value={compact(totals.opens)} label="Opens Recorded" detail={`${pct(openRate)} Avg. Open Rate`} />
        <EmailMetricCard icon={MousePointerClick} tone="green" value={compact(totals.clicks)} label="Clicks Recorded" detail={`${pct(ctr)} Avg. CTR`} />
        <EmailMetricCard icon={Activity} tone="blue" value={compact(totalEvents)} label="Total Events" detail="All tracked interactions" />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(360px,1fr)]">
        <EmailPerformanceChart rows={campaigns} />
        <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
          <h3 className="text-[18px] font-semibold" style={{ color: 'var(--ef-text)' }}>Most Clicked Links</h3>
          <p className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>Top performing links across all messages</p>
          <div className="mt-6 space-y-5">
            {allLinks.length === 0 && <p className="text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>No clicked links yet.</p>}
            {allLinks.map((link) => {
              const share = totals.clicks ? link.totalClicks / totals.clicks : 0;
              return (
                <div key={`${link.campaignName}-${link.linkId}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>{link.linkText || link.linkId}</p>
                      <p className="mt-1 truncate text-[12px]" style={{ color: '#22c55e' }}>{link.destination}</p>
                    </div>
                    <span className="text-[13px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{pct(share)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>
                    <span className="rounded-md px-2 py-1 font-semibold" style={{ background: 'rgba(248,113,113,0.22)', color: '#fb7185' }}>{link.totalClicks} clicks</span>
                    <span>{link.uniqueClicks} visitor(s)</span>
                    <span className="rounded-md px-2 py-1" style={{ background: 'var(--ef-bg-soft)' }}>{link.campaignName}</span>
                  </div>
                  <div className="mt-2 h-1 rounded-full" style={{ background: 'var(--ef-bg-soft)' }}>
                    <div className="h-full rounded-full" style={{ width: `${Math.max(3, share * 100)}%`, background: '#fb7185' }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-semibold" style={{ color: 'var(--ef-text)' }}>Campaigns</h2>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>Trackkit - Campaigns</p>
          </div>
          <Button variant="primary" onClick={() => setCreateOpen(true)} disabled={!selected}>
            <Plus size={15} /> Create Campaign
          </Button>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[280px] flex-1 max-w-md">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ef-text-faint)' }} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name or description" className="h-11 w-full rounded-lg border bg-transparent pl-10 pr-3 text-[13px] outline-none" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select value={campaignFilter} onChange={(event) => setCampaignFilter(event.target.value)} className="h-11 rounded-lg border px-3 text-[13px] outline-none" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text-dim)' }}>
              <option value="">All Applications</option>
              {selected && <option value={selected.id}>{selected.title}</option>}
            </select>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-11 rounded-lg border px-3 text-[13px] outline-none" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text-dim)' }}>
              <option value="all">All Statuses</option>
              {EMAIL_STATUSES.map((status) => <option key={status} value={status}>{status[0].toUpperCase() + status.slice(1)}</option>)}
            </select>
            <button type="button" className="grid h-11 w-11 place-items-center rounded-lg border" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }} aria-label="Filter campaigns">
              <Filter size={16} />
            </button>
          </div>
        </div>

        <p className="mt-6 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>Showing {filteredCampaigns.length ? `1-${filteredCampaigns.length}` : '0'} of {campaigns.length} items.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-[13px]">
            <thead style={{ color: 'var(--ef-text-faint)' }}>
              <tr className="border-b" style={{ borderColor: 'var(--ef-border)' }}>
                <th className="py-3 font-semibold">Campaign</th>
                <th className="py-3 font-semibold">Status</th>
                <th className="py-3 font-semibold">Emails</th>
                <th className="py-3 font-semibold">Performance</th>
                <th className="py-3 font-semibold">Created</th>
                <th className="py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredCampaigns.map((campaign) => {
                const stats = campaign.stats?.stats;
                const registered = stats?.registered ?? campaign.messages ?? 0;
                const expected = campaign.expectedRecipients;
                return (
                  <tr key={campaign.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--ef-border-soft)' }}>
                    <td className="py-4">
                      <button type="button" onClick={() => setActiveCampaignId(campaign.id)} className="text-left">
                        <span className="block font-semibold" style={{ color: activeCampaignId === campaign.id ? 'var(--ef-accent)' : 'var(--ef-text)' }}>{campaign.name}</span>
                        <span className="mt-1 block text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>{campaign.description || 'No description'}</span>
                        <span className="mt-1 block text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>{selected?.title}</span>
                      </button>
                    </td>
                    <td className="py-4">
                      <span className="rounded-md px-2 py-1 text-[12px] font-semibold" style={{ background: campaign.status === 'active' ? 'rgba(59,130,246,0.16)' : campaign.status === 'completed' ? 'rgba(34,197,94,0.16)' : 'var(--ef-bg-soft)', color: campaign.status === 'active' ? '#60a5fa' : campaign.status === 'completed' ? '#22c55e' : 'var(--ef-text-dim)' }}>{campaign.status}</span>
                    </td>
                    <td className="py-4 tabular-nums" style={{ color: 'var(--ef-text)' }}>
                      {registered}{expected ? <span style={{ color: 'var(--ef-text-dim)' }}> ({Math.round((registered / expected) * 100)}% of {expected})</span> : null}
                    </td>
                    <td className="py-4">
                      <div className="flex flex-wrap gap-2">
                        <span className="rounded-md px-2 py-1 text-[12px] font-semibold" style={{ background: 'rgba(124,58,237,0.14)', color: '#8b5cf6' }}><Eye size={13} className="mr-1 inline" />{pct(stats?.openRate)}</span>
                        <span className="rounded-md px-2 py-1 text-[12px] font-semibold" style={{ background: 'rgba(34,197,94,0.14)', color: '#22c55e' }}>CTR: {pct(stats?.clickRate)}</span>
                        <span className="rounded-md px-2 py-1 text-[12px] font-semibold" style={{ background: 'rgba(59,130,246,0.14)', color: '#3b82f6' }}>CTOR: {pct(stats?.clickToOpenRate)}</span>
                      </div>
                    </td>
                    <td className="py-4" style={{ color: 'var(--ef-text-dim)' }}>{shortDate(campaign.createdAt)}</td>
                    <td className="py-4">
                      <div className="flex justify-end gap-2">
                        <button type="button" className="grid h-9 w-9 place-items-center rounded-lg border" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }} title="Edit status" onClick={() => updateCampaignStatus(campaign.id, campaign.status === 'completed' ? 'active' : 'completed')} disabled={campaignBusy}>
                          <Pencil size={15} />
                        </button>
                        <button type="button" className="grid h-9 w-9 place-items-center rounded-lg border" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }} title="Use campaign" onClick={() => setActiveCampaignId(campaign.id)}>
                          <ArrowRight size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredCampaigns.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center" style={{ color: 'var(--ef-text-dim)' }}>No campaigns yet. Create one to start registering tracked messages.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="inline-flex items-center gap-2 text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>
              <Send size={17} style={{ color: 'var(--ef-accent)' }} /> Register tracked message
            </h2>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
              Register each recipient before your mailer sends, then insert the generated pixel and tracked links.
            </p>
          </div>
          <Button onClick={createAssets} variant="primary" disabled={!selected || !activeCampaign || creating || !destination.trim() || !subject.trim()}>
            <Hash size={15} /> {creating ? 'Registering...' : 'Register message'}
          </Button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-[260px_repeat(4,minmax(0,1fr))]">
          <label className="block">
            <span className="text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>Campaign</span>
            <select value={activeCampaign?.id ?? ''} onChange={(event) => setActiveCampaignId(event.target.value)} className="mt-2 h-11 w-full rounded-lg border px-3 text-[14px] outline-none" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)', background: 'var(--ef-card)' }}>
              <option value="">Select campaign</option>
              {campaigns.filter((campaign) => campaign.status === 'active').map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}
            </select>
          </label>
          <Field label="Recipient email" value={recipientEmail} onChange={setRecipientEmail} placeholder="lead@example.com" type="email" />
          <Field label="Subject" value={subject} onChange={setSubject} placeholder="Quick question about your growth" />
          <Field label="CTA text" value={linkText} onChange={setLinkText} placeholder="Book a call" />
          <Field label="CTA destination" value={destination} onChange={setDestination} placeholder="https://..." type="url" />
        </div>
        {result && (
          <div className="mt-5 space-y-3">
            <div className="rounded-lg border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>Open pixel HTML</span>
                <CopyButton value={result.trackingPixelHtml ?? ''} />
              </div>
              <code className="mt-3 block overflow-x-auto whitespace-nowrap rounded-md p-3 text-[12px]" style={{ background: 'var(--ef-card)', color: 'var(--ef-text-dim)' }}>
                {result.trackingPixelHtml}
              </code>
            </div>
            {result.links.map((link) => (
              <div key={link.linkKey} className="rounded-lg border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>{link.text || link.linkKey}</span>
                  <CopyButton value={link.trackingUrl ?? ''} />
                </div>
                <p className="mt-2 break-all text-[13px]" style={{ color: 'var(--ef-text)' }}>{link.trackingUrl}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <CreateCampaignModal
        selected={selected}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(campaign) => {
          setCampaigns((current) => [{ ...campaign, stats: null }, ...current]);
          setActiveCampaignId(campaign.id);
          void loadCampaigns();
        }}
      />
    </div>
  );
}

function SelectedDetail({
  selected,
  onLinkCreated,
  sourceKey,
  onCreateContent,
}: {
  selected: CustomTrackingContent | null;
  onLinkCreated: (link: YouTubeSmartLinkInfo) => void;
  sourceKey: SourceKey;
  onCreateContent: () => void;
}) {
  if (!selected) {
    if (sourceKey === 'email') {
      const steps = [
        ['Create source', 'Add the email campaign or sequence where this CTA will live.'],
        ['Register recipient', 'Generate one tracked message per recipient before sending.'],
        ['Copy tracking', 'Use the open pixel and tracked CTA URL inside your own email tool.'],
        ['Measure journey', 'Opens, clicks, source touches, and downstream conversions stitch into leads.'],
      ];

      return (
        <section className="rounded-xl border p-6" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-accent)', background: 'var(--ef-bg-soft)' }}>
                <Mail size={18} />
              </span>
              <h2 className="mt-4 text-[22px] font-semibold" style={{ color: 'var(--ef-text)' }}>Set up email tracking</h2>
              <p className="mt-2 text-[13px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>
                Trackkit-style email tracking is built here: create an email source, generate the pixel and tracked CTA URL, then send from your own mailer or ESP.
              </p>
            </div>
            <Button variant="primary" onClick={onCreateContent}>
              <Plus size={15} /> Create email item
            </Button>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            {steps.map(([title, body], index) => (
              <div key={title} className="rounded-xl border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full text-[12px] font-semibold" style={{ background: 'var(--ef-accent)', color: '#fff' }}>
                  {index + 1}
                </span>
                <h3 className="mt-3 text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>{title}</h3>
                <p className="mt-2 text-[12px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>{body}</p>
              </div>
            ))}
          </div>

          <div className="mt-5 rounded-xl border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
            <div className="flex flex-wrap items-center gap-3">
              <CheckCircle2 size={17} style={{ color: 'var(--ef-accent)' }} />
              <p className="text-[13px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>
                Once an email item is selected, this panel shows campaign creation, message registration, pixel HTML, tracked CTA URL, campaign stats, and completion controls.
              </p>
            </div>
          </div>
        </section>
      );
    }

    return (
      <section className="grid min-h-[420px] place-items-center rounded-xl border p-8 text-center" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
        <div>
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-xl border" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}>
            <Radio size={20} />
          </span>
          <h2 className="mt-4 text-[17px] font-semibold" style={{ color: 'var(--ef-text)' }}>Select a content item</h2>
          <p className="mt-2 max-w-md text-[13px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>
            Add a source item, then generate a tracking URL for every CTA you place inside it.
          </p>
          <Button variant="primary" onClick={onCreateContent} className="mt-4">
            <Plus size={15} /> Add content item
          </Button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[20px] font-semibold" style={{ color: 'var(--ef-text)' }}>{selected.title}</h2>
              <span className="rounded-md px-2 py-1 text-[11px] font-semibold" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>{selected.platform}</span>
            </div>
            <p className="mt-2 max-w-3xl text-[13px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>{selected.description || selected.url}</p>
          </div>
          <a href={selected.url} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-[13px] font-semibold" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}>
            <ExternalLink size={15} /> Open source
          </a>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3">
          {[
            ['Smart links', selected.smartLinks.length],
            ['Views', selected.viewCount],
            ['Engagement', selected.likeCount + selected.commentCount],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
              <p className="text-[11px] font-semibold" style={{ color: 'var(--ef-text-faint)' }}>{label}</p>
              <p className="mt-2 text-[24px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{compact(Number(value))}</p>
            </div>
          ))}
        </div>
      </section>

      <LinkBuilder selected={selected} sourceKey={sourceKey} onLinkCreated={onLinkCreated} />

      {sourceKey === 'email' && <EmailTrackingPanel selected={selected} />}

      <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
        <h2 className="text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>Generated links</h2>
        <div className="mt-4 space-y-3">
          {selected.smartLinks.length === 0 ? (
            <div className="rounded-lg border p-4 text-[13px]" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>
              No tracking links yet. Create one for the CTA destination you will place in this content.
            </div>
          ) : (
            selected.smartLinks.map((link) => (
              <div key={link.id} className="rounded-lg border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold" style={{ color: 'var(--ef-text)' }}>{link.destination}</p>
                    <p className="mt-1 break-all text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>{link.trackingUrl}</p>
                  </div>
                  <CopyButton value={link.trackingUrl} />
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

export default function CustomTrackingPage() {
  const [activeSource, setActiveSource] = useState<SourceKey>('email');
  const [items, setItems] = useState<CustomTrackingContent[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const source = sourceForKey(activeSource);

  useEffect(() => {
    let alive = true;
    getCustomTrackingContent(source.platform).then((content) => {
      if (!alive) return;
      const scoped = source.platform === 'CUSTOM'
        ? content.filter((item) => item.externalId.startsWith(`${activeSource}:`))
        : content;
      setItems(scoped);
      setSelectedId(scoped[0]?.id ?? null);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [activeSource, source.platform]);

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (!search) return items;
    return items.filter((item) => [item.title, item.description ?? '', item.url].some((value) => value.toLowerCase().includes(search)));
  }, [items, query]);

  const selected = filtered.find((item) => item.id === selectedId) ?? filtered[0] ?? null;

  const addCreatedContent = (content: CustomTrackingContent) => {
    setItems((current) => [content, ...current]);
    setSelectedId(content.id);
  };

  const addCreatedLink = (link: YouTubeSmartLinkInfo) => {
    setItems((current) => current.map((item) => {
      if (item.id !== link.contentId) return item;
      return {
        ...item,
        smartLinks: [
          {
            id: link.id,
            slug: link.slug,
            destination: link.destination,
            trackingUrl: link.trackingUrl,
            conversionEndpoint: link.conversionEndpoint,
            createdAt: link.createdAt,
            updatedAt: link.updatedAt,
          },
          ...item.smartLinks.filter((existing) => existing.id !== link.id),
        ],
      };
    }));
  };

  return (
    <div className="mx-auto max-w-[1540px] px-6 py-6">
      <SectionHeader
        icon={Radio}
        title="Custom Tracking"
        description="Create content-first tracking links for email, X, TikTok, and anything else."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary">
              <HelpCircle size={15} /> Help
            </Button>
            <Button variant="primary" onClick={() => setModalOpen(true)}>
              <Plus size={15} /> Add content item
            </Button>
          </div>
        }
      />

      <section className="rounded-xl border" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
        <div className="flex items-center gap-2 overflow-x-auto border-b px-3 py-3" style={{ borderColor: 'var(--ef-border)' }}>
          {SOURCES.map((item) => {
            const Icon = item.icon;
            const active = item.key === activeSource;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setLoading(true);
                  setActiveSource(item.key);
                }}
                className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition-colors"
                style={{
                  background: active ? 'var(--ef-card-hover)' : 'transparent',
                  color: active ? 'var(--ef-text)' : 'var(--ef-text-dim)',
                  borderBottom: active ? '2px solid var(--ef-accent)' : '2px solid transparent',
                }}
              >
                <Icon size={15} style={{ color: active ? 'var(--ef-accent)' : undefined }} />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="grid min-h-[760px] grid-cols-1 xl:grid-cols-[430px_minmax(0,1fr)]">
          <aside className="border-r" style={{ borderColor: 'var(--ef-border)' }}>
            <div className="border-b p-4" style={{ borderColor: 'var(--ef-border)' }}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>{source.label}</h2>
                  <p className="mt-1 text-[12px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>{source.description}</p>
                </div>
                <span className="rounded-full px-2.5 py-1 text-[11px] font-semibold" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>
                  {filtered.length} items
                </span>
              </div>
              <div className="relative mt-4">
                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ef-text-faint)' }} />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={`Search ${source.label.toLowerCase()} items`}
                  className="h-10 w-full rounded-lg border bg-transparent pl-9 pr-3 text-[13px] outline-none"
                  style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
                />
              </div>
            </div>

            <div className="space-y-3 p-4">
              {loading && (
                <div className="rounded-xl border p-8 text-center text-[13px]" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}>
                  Loading content items...
                </div>
              )}
              {!loading && filtered.length === 0 && (
                <div className="rounded-xl border p-8 text-center" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                  <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl border" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}>
                    <Plus size={18} />
                  </span>
                  <h3 className="mt-4 text-[15px] font-semibold" style={{ color: 'var(--ef-text)' }}>No content items yet</h3>
                  <p className="mt-2 text-[13px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>
                    Add the email, reel, post, community message, or campaign where the CTA will live.
                  </p>
                  <Button onClick={() => setModalOpen(true)} variant="primary" className="mt-4">
                    <Plus size={15} /> Add content item
                  </Button>
                </div>
              )}
              {filtered.map((item) => (
                <ContentCard key={item.id} item={item} active={selected?.id === item.id} onClick={() => setSelectedId(item.id)} />
              ))}
            </div>
          </aside>

          <main className="min-w-0 p-4">
            <SelectedDetail
              selected={selected}
              sourceKey={activeSource}
              onLinkCreated={addCreatedLink}
              onCreateContent={() => setModalOpen(true)}
            />
          </main>
        </div>
      </section>

      <AddContentModal
        sourceKey={activeSource}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={addCreatedContent}
      />
    </div>
  );
}
