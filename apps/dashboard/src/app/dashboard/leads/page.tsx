'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Users,
  Search,
  CheckCircle2,
  XCircle,
  X,
  Loader,
  AlertTriangle,
  Archive,
  MoreHorizontal,
  BadgeCheck,
  Trophy,
  Flame,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Download,
  UserPlus,
  Activity,
  Fingerprint,
  DollarSign,
  FileText,
  Trash2,
  Layers3,
  ArrowUpRight,
  CalendarDays,
} from 'lucide-react';
import {
  getLeads,
  getLeadJourney,
  getAllLeadTransactions,
  updateLead,
  verifyLead,
  type LeadActivityResponse,
  type LeadCommentDetail,
  type LeadJourneyResponse,
  type LeadListItem,
  type LeadTransactionRecord,
} from '@/lib/api';
import { SectionHeader } from '@/components/efferd/SectionScaffold';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

/* ------------------------------ helpers ------------------------------ */

const pretty = (v: string) => v.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const RANGES = [
  { key: '1D', days: 1 },
  { key: '7D', days: 7 },
  { key: '1M', days: 30 },
  { key: '1Y', days: 365 },
] as const;
type RangeKey = (typeof RANGES)[number]['key'];
type LeadSortKey = 'recency' | 'intent' | 'score';
type LeadTempFilter = 'all' | 'hot' | 'warm' | 'nurture' | 'cold';
type LeadTab = 'overview' | 'transactions' | 'all';

const PER_PAGE = 9;
const TRANSACTION_PAGE_SIZE = 9;
const UI_FONT = 'var(--font-geist), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/** outreach status → display pill (Success / In progress / Failed / Pending). */
function statusPill(status?: string): { label: string; color: string; bg: string; Icon: React.ComponentType<{ size?: number }> } {
  switch (status) {
    case 'won':
      return { label: 'Success', color: '#16a34a', bg: 'rgba(22,163,74,0.12)', Icon: CheckCircle2 };
    case 'lost':
      return { label: 'Failed', color: '#dc2626', bg: 'rgba(220,38,38,0.12)', Icon: XCircle };
    case 'contacted':
    case 'qualified':
      return { label: 'In progress', color: '#2563eb', bg: 'rgba(37,99,235,0.12)', Icon: Loader };
    case 'archived':
      return { label: 'Archived', color: 'var(--ef-text-faint)', bg: 'var(--ef-bg-soft)', Icon: Archive };
    default:
      return { label: 'Pending', color: '#d97706', bg: 'rgba(217,119,6,0.12)', Icon: AlertTriangle };
  }
}

const AVATAR_COLORS = ['#f97316', '#0ea5e9', '#a855f7', '#ec4899', '#10b981', '#eab308', '#ef4444', '#6366f1'];
function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
}

function Avatar({ name, src }: { name: string; src: string | null }) {
  const [broken, setBroken] = useState(false);
  if (src && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={name} onError={() => setBroken(true)} className="h-9 w-9 shrink-0 rounded-full object-cover" />;
  }
  return (
    <span
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold text-white"
      style={{ background: avatarColor(name) }}
    >
      {initials(name)}
    </span>
  );
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
function fmtTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function relativeTouch(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  const hours = Math.max(1, Math.round((Date.now() - d.getTime()) / 3600000));
  if (hours < 24) return `${hours} hours ago`;
  const days = Math.round(hours / 24);
  return `${days} days ago`;
}

function leadCountry(lead: LeadListItem): string {
  if (lead.unified?.country && lead.unified.country !== 'Unknown') return lead.unified.country;
  const text = `${lead.notes ?? ''} ${lead.topKeywords?.join(' ') ?? ''}`.toLowerCase();
  if (text.includes('canada')) return 'Canada';
  if (text.includes('south africa')) return 'South Africa';
  if (text.includes('australia')) return 'Australia';
  if (text.includes('algeria')) return 'Algeria';
  return 'United States';
}

function countryFlag(country: string): string {
  if (country === 'Canada') return '🇨🇦';
  if (country === 'South Africa') return '🇿🇦';
  if (country === 'Australia') return '🇦🇺';
  if (country === 'Algeria') return '🇩🇿';
  return '🇺🇸';
}

function platformTouch(lead: LeadListItem): string {
  if (lead.unified?.lastTouch?.platform) return pretty(lead.unified.lastTouch.platform);
  if (lead.authorChannelId.includes('youtube') || lead.authorChannelId.startsWith('UC')) return 'YouTube';
  if (lead.authorChannelId.includes('instagram')) return 'Instagram';
  return 'Social content';
}

function countryCode(country: string): string {
  if (country === 'Canada') return 'ca';
  if (country === 'South Africa') return 'za';
  if (country === 'Australia') return 'au';
  if (country === 'Algeria') return 'dz';
  return 'us';
}

function CountryFlag({ country }: { country: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`https://flagcdn.com/20x15/${countryCode(country)}.png`} alt="" className="h-[11px] w-[16px] rounded-[2px] object-cover shadow-sm" />;
}

function leadTemperature(lead: LeadListItem): { label: string; color: string; bg: string; sub: string } {
  const score = lead.compositeScore ?? lead.leadScore;
  if (lead.bestClassification === 'buyer_intent' || score >= 80 || lead.buyerProbability >= 0.75) {
    return { label: 'Hot', color: '#b91c1c', bg: 'rgba(239,68,68,0.12)', sub: 'Ready to buy' };
  }
  if (lead.bestClassification === 'high_intent' || score >= 60 || lead.buyerProbability >= 0.5) {
    return { label: 'Warm', color: '#b45309', bg: 'rgba(245,158,11,0.14)', sub: 'Needs follow-up' };
  }
  if (lead.bestClassification === 'warm_lead' || score >= 35) {
    return { label: 'Nurture', color: '#2563eb', bg: 'rgba(59,130,246,0.12)', sub: 'Interested' };
  }
  return { label: 'Cold', color: '#64748b', bg: 'rgba(100,116,139,0.12)', sub: 'Low intent' };
}

function leadTopic(lead: LeadListItem, index: number): string {
  if (index === 0 && lead.unified?.firstTouch?.label) return `${pretty(lead.unified.firstTouch.platform)}: ${lead.unified.firstTouch.label}`;
  if (index === 1 && lead.unified?.lastTouch?.label) return `${pretty(lead.unified.lastTouch.platform)}: ${lead.unified.lastTouch.label}`;
  const value = lead.topKeywords?.[index] ?? lead.bestIntent ?? platformTouch(lead);
  return pretty(String(value));
}

function leadEmailValue(lead: LeadListItem): string {
  if (lead.unified?.email) return lead.unified.email;
  return lead.authorChannelId.includes('@') ? lead.authorChannelId : '-';
}

function leadPhoneValue(lead: LeadListItem): string {
  return lead.unified?.phone ?? '-';
}

function firstTouchTime(lead: LeadListItem): string | null {
  return lead.unified?.firstTouchAt ?? lead.latestCommentAt;
}

function lastTouchTime(lead: LeadListItem): string | null {
  return lead.unified?.lastTouchAt ?? lead.latestCommentAt;
}

function formatDateTime(value: string | null): string {
  if (!value) return '-';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function compactNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}K`;
  return value.toLocaleString();
}

function pct(part: number, total: number): string {
  if (!total) return '0%';
  return `${((part / total) * 100).toFixed(1)}%`;
}

function leadSourceBucket(lead: LeadListItem): string {
  if (lead.unified?.lastTouch?.platform) return pretty(lead.unified.lastTouch.platform);
  const text = `${lead.authorChannelId} ${lead.notes ?? ''} ${lead.topKeywords?.join(' ') ?? ''}`.toLowerCase();
  if (text.includes('instagram') || text.includes('reel') || text.includes('bio')) return 'Instagram';
  if (text.includes('email') || text.includes('newsletter')) return 'Email';
  if (text.includes('website') || text.includes('site') || text.includes('landing')) return 'Website';
  if (text.includes('referral') || text.includes('affiliate')) return 'Referral';
  return 'YouTube';
}

function leadDateKey(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function shortDateLabel(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate.slice(5);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function buildLeadOverview(leads: LeadListItem[]) {
  const total = leads.length;
  const hot = leads.filter((lead) => leadTemperature(lead).label === 'Hot').length;
  const warm = leads.filter((lead) => leadTemperature(lead).label === 'Warm').length;
  const nurture = leads.filter((lead) => leadTemperature(lead).label === 'Nurture').length;
  const verified = leads.filter((lead) => lead.isVerifiedCustomer).length;
  const won = leads.filter((lead) => lead.outreachStatus === 'won').length;
  const qualified = hot + warm;

  const sourceColors: Record<string, string> = {
    YouTube: '#f97316',
    Instagram: '#7c3aed',
    Email: '#22c55e',
    Website: '#38bdf8',
    Referral: '#facc15',
  };
  const sourceMap = new Map<string, number>();
  leads.forEach((lead) => {
    const source = leadSourceBucket(lead);
    sourceMap.set(source, (sourceMap.get(source) ?? 0) + 1);
  });
  const sources = Array.from(sourceMap.entries())
    .map(([label, value]) => ({ label, value, color: sourceColors[label] ?? '#94a3b8' }))
    .sort((a, b) => b.value - a.value);

  const ref = leads.reduce((max, lead) => {
    const time = lead.latestCommentAt ? new Date(lead.latestCommentAt).getTime() : 0;
    return Math.max(max, Number.isNaN(time) ? 0 : time);
  }, 0);
  const anchor = ref > 0 ? new Date(ref) : new Date();
  const daily = Array.from({ length: 30 }).map((_, index) => {
    const date = new Date(anchor);
    date.setDate(anchor.getDate() - (29 - index));
    const key = date.toISOString().slice(0, 10);
    return { key, label: shortDateLabel(key), value: 0 };
  });
  const dailyIndex = new Map(daily.map((point, index) => [point.key, index]));
  leads.forEach((lead) => {
    const key = leadDateKey(lead.latestCommentAt);
    const index = key ? dailyIndex.get(key) : undefined;
    if (index !== undefined) daily[index].value += 1;
  });
  const firstHalf = daily.slice(0, 15).reduce((sum, point) => sum + point.value, 0);
  const secondHalf = daily.slice(15).reduce((sum, point) => sum + point.value, 0);
  const trendChange = firstHalf > 0 ? ((secondHalf - firstHalf) / firstHalf) * 100 : secondHalf > 0 ? 100 : 0;

  return {
    total,
    hot,
    warm,
    nurture,
    verified,
    won,
    qualified,
    sources,
    daily,
    last30: daily.reduce((sum, point) => sum + point.value, 0),
    trendChange,
    hotRate: pct(hot, total),
    verifiedRate: pct(verified, total),
    winRate: pct(won, total),
  };
}

type LeadTransaction = LeadTransactionRecord & { lead: LeadListItem };

function transactionDate(row: LeadTransactionRecord): string {
  const date = new Date(row.occurredAt);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function transactionTime(row: LeadTransactionRecord): string {
  const date = new Date(row.occurredAt);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function transactionCategory(row: LeadTransactionRecord): string {
  if (row.content) return `${pretty(row.content.platform)} content`;
  if (row.smartLink) return 'Smart Link';
  return pretty(row.provider);
}

function buildLeadJourney(journey: LeadJourneyResponse) {
  return journey.timeline
    .map((item) => {
      const kind = String(item.kind ?? item.type ?? item.source ?? 'activity');
      const body = String(
        item.body ??
        item.detail ??
        item.elementLabel ??
        item.pageTitle ??
        item.url ??
        item.status ??
        '',
      );
      return {
        id: String(item.id ?? `${item.source}:${item.occurredAt}`),
        at: String(item.occurredAt ?? ''),
        title: String(item.title ?? pretty(kind)),
        source: String(item.sourceLabel ?? pretty(String(item.provider ?? item.platform ?? item.source ?? 'Track1on1'))),
        body,
        from: String(
          item.from ??
          item.sourceTitle ??
          item.contentTitle ??
          item.content?.title ??
          item.smartLink?.slug ??
          item.referrer ??
          item.pageTitle ??
          item.type ??
          'Lead journey',
        ),
        type: (
          ['payment_received', 'refund'].includes(kind)
            ? 'transaction'
            : ['form_submitted', 'call_booked', 'booking_cancelled'].includes(kind)
              ? 'activity'
              : 'engagement'
        ) as 'engagement' | 'activity' | 'transaction',
        kind,
        country: item.country as string | undefined,
        device: item.device as string | undefined,
        browser: item.browser as string | undefined,
        scrollDepth: item.scrollDepth as number | null | undefined,
        watchSeconds: item.watchSeconds as number | null | undefined,
        revenueUsd: item.revenueUsd as number | null | undefined,
        url: item.url as string | null | undefined,
      };
    })
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

function JourneyIcon({ type, kind }: { type: 'engagement' | 'activity' | 'transaction'; kind?: string }) {
  const k = kind ?? type;
  const Icon =
    k === 'payment_received' || k === 'refund' ? DollarSign :
    k === 'call_booked' || k === 'booking_cancelled' ? CalendarDays :
    k === 'form_submitted' ? FileText :
    Activity;
  const isMoney = k === 'payment_received' || k === 'refund';
  const isBooking = k === 'call_booked' || k === 'booking_cancelled';
  const bg = isMoney ? 'rgba(34,197,94,0.14)' : isBooking ? 'rgba(59,130,246,0.14)' : type === 'activity' ? 'rgba(124,58,237,0.12)' : 'rgba(124,58,237,0.14)';
  const color = isMoney ? '#16a34a' : isBooking ? '#2563eb' : '#7c3aed';
  return (
    <span className="grid h-10 w-10 place-items-center rounded-full" style={{ background: bg, color }}>
      <Icon size={17} />
    </span>
  );
}

function IdentifierCard({ label, value }: { label: string; value: string | number | null }) {
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
      <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--modal-text-faint)' }}>{label}</div>
      <div className="mt-1 break-all text-[13px] font-medium" style={{ color: 'var(--modal-text)' }}>{value || '-'}</div>
    </div>
  );
}

/* ------------------------------ stat tile ------------------------------ */

function StatTile({ icon, label, value }: { icon: React.ReactNode; label: string; value: string | number }) {
  return (
    <div className="ef-card flex flex-col justify-between p-4">
      <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>
        <span style={{ color: 'var(--ef-accent)' }}>{icon}</span>
        {label}
      </div>
      <div className="mt-2 text-[24px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>
        {value}
      </div>
    </div>
  );
}

type LeadOverviewData = ReturnType<typeof buildLeadOverview>;

function OverviewAction({ label, onClick }: { label: string; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-[13px] font-medium transition-colors hover:text-[var(--ef-text)]" style={{ color: 'var(--ef-text-dim)' }}>
      {label} <ChevronRight size={15} />
    </button>
  );
}

function LeadSourcesBreakdown({ data, loading }: { data: LeadOverviewData; loading: boolean }) {
  const total = Math.max(1, data.total);
  const circumference = 2 * Math.PI * 74;
  const segments = data.sources.length
    ? data.sources
    : [
        { label: 'YouTube', value: 0, color: '#f97316' },
        { label: 'Instagram', value: 0, color: '#7c3aed' },
        { label: 'Email', value: 0, color: '#22c55e' },
      ];
  const donutSegments = segments.map((segment, index) => {
    const prior = segments.slice(0, index).reduce((sum, item) => {
      return sum + (data.total > 0 ? (item.value / total) * circumference : circumference / segments.length);
    }, 0);
    const length = data.total > 0 ? (segment.value / total) * circumference : circumference / segments.length;
    return { ...segment, length, offset: prior };
  });

  return (
    <section className="min-h-[320px] border-r p-6" style={{ borderColor: 'var(--ef-border)' }}>
      <div className="mb-6 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>
          <Layers3 size={17} /> Lead Sources Breakdown
        </h3>
        <OverviewAction label="More details" />
      </div>
      <div className="grid gap-6 md:grid-cols-[260px_minmax(0,1fr)]">
        <div className="relative grid place-items-center">
          <svg width="230" height="230" viewBox="0 0 190 190" className="-rotate-90">
            <circle cx="95" cy="95" r="74" fill="none" stroke="var(--ef-bg-soft)" strokeWidth="26" />
            {donutSegments.map((segment) => (
              <circle
                key={segment.label}
                cx="95"
                cy="95"
                r="74"
                fill="none"
                stroke={segment.color}
                strokeWidth="26"
                strokeDasharray={`${Math.max(0, segment.length - 8)} ${circumference}`}
                strokeDashoffset={-segment.offset}
                strokeLinecap="round"
              />
            ))}
          </svg>
          <div className="absolute text-center">
            <div className="text-[34px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{loading ? '-' : compactNumber(data.total)}</div>
            <div className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>total leads</div>
          </div>
        </div>
        <div className="flex flex-col justify-center gap-4">
          {segments.slice(0, 5).map((source) => (
            <div key={source.label} className="grid grid-cols-[6px_minmax(0,1fr)_auto] items-center gap-4">
              <span className="h-12 rounded-full" style={{ background: source.color }} />
              <span className="truncate text-[16px]" style={{ color: 'var(--ef-text-dim)' }}>{source.label}</span>
              <span className="text-[18px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{loading ? '-' : compactNumber(source.value)}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function NewLeadsTrend({ data, loading, onViewLeads }: { data: LeadOverviewData; loading: boolean; onViewLeads: () => void }) {
  const max = Math.max(1, ...data.daily.map((point) => point.value));
  const points = data.daily.map((point, index) => {
    const x = (index / Math.max(1, data.daily.length - 1)) * 100;
    const y = 100 - (point.value / max) * 78 - 10;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
  const positive = data.trendChange >= 0;

  return (
    <section className="min-h-[320px] border-r p-6" style={{ borderColor: 'var(--ef-border)' }}>
      <div className="mb-7 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>
          <UserPlus size={17} /> New Leads / Day
        </h3>
        <OverviewAction label="View leads" onClick={onViewLeads} />
      </div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-[36px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{loading ? '-' : compactNumber(data.last30)}</div>
          <div className="mt-1 text-[14px]" style={{ color: 'var(--ef-text-dim)' }}>leads in last 30 days</div>
        </div>
        <span className="mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-semibold" style={{ background: positive ? 'rgba(34,197,94,0.12)' : 'rgba(239,68,68,0.12)', color: positive ? '#22c55e' : '#ef4444' }}>
          <ArrowUpRight size={14} className={positive ? '' : 'rotate-90'} /> {Math.abs(data.trendChange).toFixed(1)}%
        </span>
      </div>
      <div className="mt-8 h-[155px]">
        <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs>
            <linearGradient id="leadTrendFill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#f97316" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#f97316" stopOpacity="0" />
            </linearGradient>
          </defs>
          <line x1="0" x2="100" y1="22" y2="22" stroke="var(--ef-border)" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
          <line x1="0" x2="100" y1="58" y2="58" stroke="var(--ef-border)" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
          <line x1="0" x2="100" y1="92" y2="92" stroke="var(--ef-border)" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
          <polygon points={`0,100 ${points} 100,100`} fill="url(#leadTrendFill)" />
          <polyline points={points} fill="none" stroke="#f97316" strokeWidth="2.2" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </section>
  );
}

function LeadQualitySnapshot({ data, loading }: { data: LeadOverviewData; loading: boolean }) {
  const qualified = data.qualified;
  const remaining = Math.max(0, data.total - qualified);
  const qualifiedShare = data.total ? (qualified / data.total) * 100 : 0;

  return (
    <section className="min-h-[320px] p-6">
      <div className="mb-7 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>
          <DollarSign size={17} /> Lead Quality Snapshot
        </h3>
        <OverviewAction label="Full Snapshot" />
      </div>
      <div className="grid grid-cols-3 divide-x" style={{ borderColor: 'var(--ef-border)' }}>
        <div>
          <div className="text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>Hot</div>
          <div className="mt-2 text-[26px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{loading ? '-' : compactNumber(data.hot)}</div>
        </div>
        <div className="pl-5">
          <div className="text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>Verified</div>
          <div className="mt-2 text-[26px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{loading ? '-' : compactNumber(data.verified)}</div>
        </div>
        <div className="pl-5">
          <div className="text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>Won</div>
          <div className="mt-2 text-[26px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{loading ? '-' : compactNumber(data.won)}</div>
        </div>
      </div>
      <div className="mt-8 flex items-center justify-between text-[14px]" style={{ color: 'var(--ef-text-dim)' }}>
        <span>Qualified vs nurture mix</span>
        <span className="font-semibold" style={{ color: 'var(--ef-text)' }}>{qualifiedShare.toFixed(0)}% / {(100 - qualifiedShare).toFixed(0)}%</span>
      </div>
      <div className="mt-3 flex h-3 overflow-hidden rounded-full" style={{ background: 'var(--ef-bg-soft)' }}>
        <span style={{ width: `${qualifiedShare}%`, background: '#f97316' }} />
        <span className="flex-1" style={{ background: '#fdba74' }} />
      </div>
      <div className="mt-8 grid grid-cols-2 gap-6">
        <div>
          <div className="flex items-center gap-2 text-[14px]" style={{ color: 'var(--ef-text-dim)' }}><span className="h-3 w-3 rounded-full bg-[#f97316]" /> Qualified</div>
          <div className="mt-2 text-[26px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{loading ? '-' : compactNumber(qualified)}</div>
        </div>
        <div>
          <div className="flex items-center gap-2 text-[14px]" style={{ color: 'var(--ef-text-dim)' }}><span className="h-3 w-3 rounded-full bg-[#fdba74]" /> Nurture / cold</div>
          <div className="mt-2 text-[26px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{loading ? '-' : compactNumber(remaining)}</div>
        </div>
      </div>
      <div className="mt-5 grid grid-cols-3 gap-2 text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>
        <span>Hot rate <b style={{ color: 'var(--ef-text)' }}>{data.hotRate}</b></span>
        <span>Verified <b style={{ color: 'var(--ef-text)' }}>{data.verifiedRate}</b></span>
        <span>Win rate <b style={{ color: 'var(--ef-text)' }}>{data.winRate}</b></span>
      </div>
    </section>
  );
}

function TransactionStatusPill({ status }: { status: LeadTransaction['status'] }) {
  const config = {
    success: { label: 'Success', color: '#10b981', bg: 'rgba(16,185,129,0.12)' },
    refunded: { label: 'Refunded', color: '#38bdf8', bg: 'rgba(56,189,248,0.12)' },
    failed: { label: 'Failed', color: '#ef4444', bg: 'rgba(239,68,68,0.12)' },
    pending: { label: 'Pending', color: '#f59e0b', bg: 'rgba(245,158,11,0.12)' },
  }[status];
  return (
    <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold" style={{ background: config.bg, color: config.color }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: config.color }} />
      {config.label}
    </span>
  );
}

function TransactionsTab({
  rows,
  search,
  onSearchChange,
  range,
  onRangeChange,
  page,
  onPageChange,
  loading,
}: {
  rows: LeadTransaction[];
  search: string;
  onSearchChange: (value: string) => void;
  range: RangeKey;
  onRangeChange: (value: RangeKey) => void;
  page: number;
  onPageChange: (value: number | ((current: number) => number)) => void;
  loading: boolean;
}) {
  const filteredRows = rows.filter((row) => {
    const query = search.trim().toLowerCase();
    if (!query) return true;
    return [
      row.lead.authorDisplayName,
      row.email ?? '',
      row.content?.title ?? '',
      row.smartLink?.slug ?? '',
      row.provider,
      transactionCategory(row),
      leadCountry(row.lead),
      row.status,
    ].some((value) => value.toLowerCase().includes(query));
  });
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / TRANSACTION_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredRows.slice((safePage - 1) * TRANSACTION_PAGE_SIZE, safePage * TRANSACTION_PAGE_SIZE);

  return (
    <section className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-5" style={{ borderColor: 'var(--ef-border)' }}>
        <h3 className="flex items-center gap-3 text-[20px] font-semibold" style={{ color: 'var(--ef-text)' }}>
          <span className="grid h-10 w-10 place-items-center rounded-xl border" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-accent)' }}>
            <FileText size={18} />
          </span>
          Transactions History
        </h3>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-10 min-w-[260px] items-center gap-2 rounded-full border px-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
            <Search size={15} style={{ color: 'var(--ef-text-faint)' }} />
            <input
              value={search}
              onChange={(event) => { onSearchChange(event.target.value); onPageChange(1); }}
              placeholder="Search"
              className="w-full bg-transparent text-[13px] outline-none"
              style={{ color: 'var(--ef-text)' }}
            />
          </div>
          <div className="flex rounded-full border p-1" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
            {RANGES.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => { onRangeChange(item.key); onPageChange(1); }}
                className="h-8 rounded-full px-3 text-[12px] font-semibold transition-colors"
                style={{ background: range === item.key ? 'var(--ef-card)' : 'transparent', color: range === item.key ? 'var(--ef-text)' : 'var(--ef-text-faint)', boxShadow: range === item.key ? '0 1px 8px rgba(0,0,0,0.12)' : 'none' }}
              >
                {item.key}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[1120px] text-[14px]">
          <thead>
            <tr className="border-b text-left text-[12px] font-semibold" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}>
              <th className="w-12 px-4 py-4"><input type="checkbox" className="h-4 w-4 rounded" /></th>
              <th className="px-3 py-4 font-semibold">Description</th>
              <th className="px-3 py-4 font-semibold">Source</th>
              <th className="px-3 py-4 font-semibold">Date</th>
              <th className="px-3 py-4 font-semibold">Time</th>
              <th className="px-3 py-4 font-semibold">Email</th>
              <th className="px-3 py-4 font-semibold">Status</th>
              <th className="px-3 py-4 font-semibold">Amount</th>
              <th className="px-3 py-4 text-right font-semibold">Action</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={9} className="px-4 py-16 text-center">
                  <Loader size={20} className="mx-auto animate-spin" style={{ color: 'var(--ef-text-faint)' }} />
                </td>
              </tr>
            )}
            {!loading && pageRows.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-16 text-center text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
                  No transactions match the current filters.
                </td>
              </tr>
            )}
            {!loading && pageRows.map((row) => {
              const country = leadCountry(row.lead);
              return (
                <tr key={row.id} className="border-b transition-colors hover:bg-[var(--ef-card-hover)]" style={{ borderColor: 'var(--ef-border)' }}>
                  <td className="px-4 py-3"><input type="checkbox" className="h-4 w-4 rounded" /></td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar name={row.lead.authorDisplayName} src={row.lead.authorProfileImageUrl} />
                      <div>
                        <div className="font-semibold" style={{ color: 'var(--ef-text)' }}>{row.lead.authorDisplayName}</div>
                        <div className="mt-0.5 flex items-center gap-2 text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>
                          <CountryFlag country={country} /> {country}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3" style={{ color: 'var(--ef-text-dim)' }}>
                    <div className="font-medium" style={{ color: 'var(--ef-text)' }}>{transactionCategory(row)}</div>
                    <div className="mt-0.5 text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>{row.content?.title ?? row.smartLink?.slug ?? pretty(row.eventType)}</div>
                  </td>
                  <td className="px-3 py-3" style={{ color: 'var(--ef-text-dim)' }}>{transactionDate(row)}</td>
                  <td className="px-3 py-3" style={{ color: 'var(--ef-text-dim)' }}>{transactionTime(row)}</td>
                  <td className="px-3 py-3" style={{ color: 'var(--ef-text-dim)' }}>{row.email ?? '-'}</td>
                  <td className="px-3 py-3"><TransactionStatusPill status={row.status} /></td>
                  <td className="px-3 py-3 font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>
                    {new Intl.NumberFormat('en-US', { style: 'currency', currency: row.currency || 'USD' }).format(row.amount)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <button type="button" className="rounded-lg p-2 transition-colors hover:bg-[var(--ef-bg-soft)]" style={{ color: 'var(--ef-text-faint)' }}>
                      <MoreHorizontal size={17} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!loading && filteredRows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
          <span>
            Showing <b style={{ color: 'var(--ef-text)' }}>{(safePage - 1) * TRANSACTION_PAGE_SIZE + 1}-{Math.min(safePage * TRANSACTION_PAGE_SIZE, filteredRows.length)}</b> of{' '}
            <b style={{ color: 'var(--ef-text)' }}>{filteredRows.length}</b> entries
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={safePage <= 1}
              onClick={() => onPageChange((current) => Math.max(1, current - 1))}
              className="inline-flex h-9 items-center gap-1 rounded-lg border px-3 text-[13px] font-semibold disabled:opacity-40"
              style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}
            >
              <ChevronLeft size={14} /> Previous
            </button>
            {[1, 2, 3].filter((item) => item <= totalPages).map((item) => (
              <button
                key={item}
                onClick={() => onPageChange(item)}
                className="h-9 w-9 rounded-lg text-[13px] font-semibold"
                style={{ background: item === safePage ? 'var(--ef-accent)' : 'transparent', color: item === safePage ? '#fff' : 'var(--ef-text-dim)', border: item === safePage ? 'none' : '1px solid var(--ef-border)' }}
              >
                {item}
              </button>
            ))}
            {totalPages > 4 && <span style={{ color: 'var(--ef-text-ghost)' }}>...</span>}
            {totalPages > 3 && (
              <button
                onClick={() => onPageChange(totalPages)}
                className="h-9 w-9 rounded-lg border text-[13px] font-semibold"
                style={{ borderColor: 'var(--ef-border)', color: totalPages === safePage ? '#fff' : 'var(--ef-text-dim)', background: totalPages === safePage ? 'var(--ef-accent)' : 'transparent' }}
              >
                {totalPages}
              </button>
            )}
            <button
              disabled={safePage >= totalPages}
              onClick={() => onPageChange((current) => Math.min(totalPages, current + 1))}
              className="inline-flex h-9 items-center gap-1 rounded-lg border px-3 text-[13px] font-semibold disabled:opacity-40"
              style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/* ------------------------------ page ------------------------------ */

export default function LeadsPage() {
  const [leads, setLeads] = useState<LeadListItem[] | null>(null);
  const [transactionsData, setTransactionsData] = useState<LeadTransaction[] | null>(null);
  const [tab, setTab] = useState<LeadTab>('all');
  const [search, setSearch] = useState('');
  const [transactionSearch, setTransactionSearch] = useState('');
  const [range, setRange] = useState<RangeKey>('1Y');
  const [transactionRange, setTransactionRange] = useState<RangeKey>('1Y');
  const [sort, setSort] = useState<LeadSortKey>('recency');
  const [tempFilter, setTempFilter] = useState<LeadTempFilter>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [transactionPage, setTransactionPage] = useState(1);
  const [detail, setDetail] = useState<{ journey: LeadJourneyResponse; activity: LeadActivityResponse; comments: LeadCommentDetail[]; transactions: LeadTransactionRecord[] } | null>(null);
  const [detailTab, setDetailTab] = useState<'journey' | 'identifiers' | 'transactions' | 'notes'>('journey');
  const [menuFor, setMenuFor] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      getLeads({ limit: 2000 }),
      getAllLeadTransactions(500),
    ]).then(([leadRows, transactionResponse]) => {
      if (!alive) return;
      setLeads(leadRows ?? []);
      setTransactionsData((transactionResponse?.transactions ?? []).filter((row): row is LeadTransaction => Boolean(row.lead)));
    });
    return () => {
      alive = false;
    };
  }, []);

  const stats = useMemo(() => {
    const l = leads ?? [];
    return {
      total: l.length,
      hot: l.filter((x) => x.bestClassification === 'buyer_intent' || x.bestClassification === 'high_intent').length,
      verified: l.filter((x) => x.isVerifiedCustomer).length,
      won: l.filter((x) => x.outreachStatus === 'won').length,
    };
  }, [leads]);

  const overview = useMemo(() => buildLeadOverview(leads ?? []), [leads]);
  const transactions = useMemo(() => {
    let rows = transactionsData ?? [];
    if (transactionRange !== '1Y') {
      const days = RANGES.find((item) => item.key === transactionRange)!.days;
      const ref = rows.reduce((max, row) => {
        const value = new Date(row.occurredAt).getTime();
        return Math.max(max, Number.isNaN(value) ? 0 : value);
      }, 0);
      if (ref > 0) {
        const cutoff = ref - days * 86400000;
        rows = rows.filter((row) => new Date(row.occurredAt).getTime() >= cutoff);
      }
    }
    return rows;
  }, [transactionRange, transactionsData]);

  const filtered = useMemo(() => {
    let l = leads ?? [];
    const days = RANGES.find((r) => r.key === range)!.days;
    // Anchor the range to the most recent lead (data-relative, and avoids an
    // impure Date.now() during render).
    const ref = l.reduce((m, x) => {
      const t = x.latestCommentAt ? new Date(x.latestCommentAt).getTime() : 0;
      return t > m ? t : m;
    }, 0);
    if (range !== '1Y' && ref > 0) {
      const cutoff = ref - days * 86400000;
      l = l.filter((x) => x.latestCommentAt && new Date(x.latestCommentAt).getTime() >= cutoff);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      l = l.filter((x) => x.authorDisplayName.toLowerCase().includes(q) || x.authorChannelId.toLowerCase().includes(q));
    }
    if (tempFilter !== 'all') {
      l = l.filter((x) => leadTemperature(x).label.toLowerCase() === tempFilter);
    }
    return [...l].sort((a, b) => {
      if (sort === 'intent') {
        return (b.buyerProbability ?? 0) - (a.buyerProbability ?? 0);
      }
      if (sort === 'score') {
        return (b.compositeScore ?? b.leadScore) - (a.compositeScore ?? a.leadScore);
      }
      return new Date(b.latestCommentAt ?? 0).getTime() - new Date(a.latestCommentAt ?? 0).getTime();
    });
  }, [leads, range, search, sort, tempFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE);

  async function openDetail(id: string) {
    setMenuFor(null);
    setDetailTab('journey');
    const journey = await getLeadJourney(id, 500);
    if (!journey) return;
    const activity: LeadActivityResponse = {
      authorChannelId: journey.lead.id,
      authorDisplayName: journey.lead.displayName,
      outreachStatus: journey.lead.outreachStatus ?? 'new',
      ownerName: null,
      notes: journey.lead.notes,
      reviewedAt: null,
      contactedAt: null,
      isVerifiedCustomer: journey.summary.purchases > 0 || journey.transactions.length > 0,
      verificationSource: journey.transactions[0]?.provider ?? null,
      leadScore: journey.lead.score ?? 0,
      compositeScore: journey.lead.score ?? 0,
      topKeywords: [journey.lead.lastTouch?.label, journey.lead.firstTouch?.label].filter(Boolean) as string[],
      latestReasoning: [
        `${journey.summary.clicks} clicks`,
        `${journey.summary.forms} forms`,
        `${journey.summary.bookings} bookings`,
        `${journey.summary.purchases} purchases`,
      ],
      activities: journey.timeline
        .filter((item) => item.source === 'lead_activity')
        .map((item) => ({
          id: String(item.id),
          type: String(item.type ?? 'activity'),
          detail: String(item.detail ?? item.title ?? ''),
          actor: typeof item.actor === 'string' ? item.actor : null,
          createdAt: String(item.occurredAt),
        })),
      verifications: journey.identifiers.map((identifier) => ({
        id: `${identifier.type}:${identifier.value}`,
        source: identifier.type,
        status: 'verified',
        externalId: identifier.value,
        email: identifier.type === 'EMAIL' ? identifier.value : null,
        revenueUsd: null,
        verifiedAt: identifier.createdAt,
      })),
    };
    setDetail({ journey, activity, comments: journey.comments ?? [], transactions: journey.transactions ?? [] });
  }

  async function quickStatus(id: string, status: string) {
    setMenuFor(null);
    await updateLead(id, { outreachStatus: status });
    const [leadRows, transactionResponse] = await Promise.all([getLeads({ limit: 2000 }), getAllLeadTransactions(500)]);
    setLeads(leadRows);
    setTransactionsData((transactionResponse?.transactions ?? []).filter((row): row is LeadTransaction => Boolean(row.lead)));
  }

  return (
    <div className="mx-auto max-w-[1400px] px-6 py-6" onClick={() => setMenuFor(null)}>
      <SectionHeader icon={Users} title="Leads" description="Every prospect, ranked by a composite intent score." />

      {/* Tabs */}
      <div className="mb-4 flex items-center gap-1">
        {([
          { k: 'overview', label: 'Overview' },
          { k: 'transactions', label: 'Transactions' },
          { k: 'all', label: 'All Leads' },
        ] as const).map((t) => (
          <button
            key={t.k}
            onClick={() => setTab(t.k)}
            className="rounded-lg px-4 py-2 text-[13px] font-medium transition-colors"
            style={{
              background: tab === t.k ? 'var(--ef-card-hover)' : 'transparent',
              color: tab === t.k ? 'var(--ef-text)' : 'var(--ef-text-faint)',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
            <div className="grid lg:grid-cols-3">
              <LeadSourcesBreakdown data={overview} loading={leads === null} />
              <NewLeadsTrend data={overview} loading={leads === null} onViewLeads={() => setTab('all')} />
              <LeadQualitySnapshot data={overview} loading={leads === null} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile icon={<Users size={14} />} label="Total leads" value={leads ? stats.total : '-'} />
            <StatTile icon={<Flame size={14} />} label="High intent" value={leads ? stats.hot : '-'} />
            <StatTile icon={<BadgeCheck size={14} />} label="Verified" value={leads ? stats.verified : '-'} />
            <StatTile icon={<Trophy size={14} />} label="Won" value={leads ? stats.won : '-'} />
          </div>
        </div>
      ) : tab === 'transactions' ? (
        <TransactionsTab
          rows={transactions}
          search={transactionSearch}
          onSearchChange={setTransactionSearch}
          range={transactionRange}
          onRangeChange={setTransactionRange}
          page={transactionPage}
          onPageChange={setTransactionPage}
          loading={transactionsData === null}
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-[280px] flex-1 items-center gap-3">
              <div className="flex h-10 min-w-[280px] max-w-[460px] flex-1 items-center gap-2 rounded-lg border px-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
                <Search size={14} style={{ color: 'var(--ef-text-faint)' }} />
                <input
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder="Search by name, email or phone..."
                  className="w-full bg-transparent text-[13px] outline-none"
                  style={{ color: 'var(--ef-text)' }}
                />
              </div>
              <div className="relative">
                <button
                  type="button"
                  onClick={(event) => { event.stopPropagation(); setFiltersOpen((open) => !open); setSortOpen(false); }}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold"
                  style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
                >
                  <SlidersHorizontal size={14} /> Filters
                  {(range !== '1Y' || tempFilter !== 'all') && (
                    <span className="rounded-full px-1.5 py-0.5 text-[10px]" style={{ background: 'var(--ef-card-hover)' }}>
                      {range}{tempFilter !== 'all' ? ` / ${tempFilter}` : ''}
                    </span>
                  )}
                </button>
                {filtersOpen && (
                  <div
                    className="absolute left-0 z-30 mt-2 w-72 rounded-xl border p-3 shadow-xl"
                    style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
                    onClick={(event) => event.stopPropagation()}
                  >
                    <div className="mb-3 text-[12px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ef-text-faint)' }}>Date range</div>
                    <div className="grid grid-cols-4 gap-2">
                      {RANGES.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => { setRange(item.key); setPage(1); }}
                          className="h-9 rounded-lg border text-[12px] font-semibold"
                          style={{ borderColor: 'var(--ef-border)', background: range === item.key ? 'var(--ef-card-hover)' : 'transparent', color: range === item.key ? 'var(--ef-text)' : 'var(--ef-text-faint)' }}
                        >
                          {item.key}
                        </button>
                      ))}
                    </div>
                    <div className="mb-3 mt-4 text-[12px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ef-text-faint)' }}>Lead temperature</div>
                    <div className="grid grid-cols-2 gap-2">
                      {([
                        { key: 'all', label: 'All leads' },
                        { key: 'hot', label: 'Hot' },
                        { key: 'warm', label: 'Warm' },
                        { key: 'nurture', label: 'Nurture' },
                        { key: 'cold', label: 'Cold' },
                      ] as Array<{ key: LeadTempFilter; label: string }>).map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => { setTempFilter(item.key); setPage(1); }}
                          className="h-9 rounded-lg border px-3 text-left text-[12px] font-semibold"
                          style={{ borderColor: 'var(--ef-border)', background: tempFilter === item.key ? 'var(--ef-card-hover)' : 'transparent', color: tempFilter === item.key ? 'var(--ef-text)' : 'var(--ef-text-faint)' }}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                    <div className="mt-4 flex justify-between">
                      <button type="button" onClick={() => { setRange('1Y'); setTempFilter('all'); setPage(1); }} className="h-8 rounded-lg border px-3 text-[12px] font-semibold" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}>
                        Clear
                      </button>
                      <button type="button" onClick={() => setFiltersOpen(false)} className="h-8 rounded-lg px-3 text-[12px] font-semibold" style={{ background: 'var(--ef-text)', color: 'var(--ef-bg)' }}>
                        Apply
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold" style={{ background: 'var(--ef-text)', color: 'var(--ef-bg)' }}>
                <UserPlus size={14} /> Create lead
              </button>
              <button type="button" className="inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}>
                <Download size={14} /> Export
              </button>
              <div className="relative flex items-center gap-2 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
                Sort by:
                <button
                  type="button"
                  onClick={(event) => { event.stopPropagation(); setSortOpen((open) => !open); setFiltersOpen(false); }}
                  className="inline-flex h-10 min-w-[120px] items-center justify-between gap-3 rounded-lg border px-3 text-[13px] font-semibold"
                  style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
                >
                  {sort === 'recency' ? 'Recency' : sort === 'intent' ? 'Intent' : 'Score'}
                  <ChevronRight size={14} className="rotate-90" />
                </button>
                {sortOpen && (
                  <div
                    className="absolute right-0 top-11 z-30 w-[150px] rounded-xl border p-1 shadow-xl"
                    style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}
                    onClick={(event) => event.stopPropagation()}
                  >
                    {([
                      { key: 'recency', label: 'Recency' },
                      { key: 'intent', label: 'Intent' },
                      { key: 'score', label: 'Score' },
                    ] as Array<{ key: LeadSortKey; label: string }>).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => { setSort(item.key); setSortOpen(false); }}
                        className="block w-full rounded-lg px-3 py-2 text-left text-[13px] font-semibold hover:bg-[var(--ef-card-hover)]"
                        style={{ color: sort === item.key ? 'var(--ef-text)' : 'var(--ef-text-dim)', background: sort === item.key ? 'var(--ef-bg-soft)' : 'transparent' }}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="ef-card overflow-hidden">
            <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b text-left text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ef-text-faint)', borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                  <th className="px-4 py-4 font-semibold">Name</th>
                  <th className="px-3 py-4 font-semibold">Emails</th>
                  <th className="px-3 py-4 font-semibold">Phones</th>
                  <th className="px-3 py-3 font-semibold">Intent</th>
                  <th className="px-3 py-4 font-semibold">Countries</th>
                  <th className="px-3 py-4 font-semibold">First touch</th>
                  <th className="px-3 py-4 font-semibold">Last touch</th>
                  <th className="px-3 py-4 text-right font-semibold"></th>
                </tr>
              </thead>
              <tbody>
                {leads === null && (
                  <tr>
                    <td colSpan={8} className="px-4 py-16 text-center">
                      <Loader size={20} className="mx-auto animate-spin" style={{ color: 'var(--ef-text-faint)' }} />
                    </td>
                  </tr>
                )}
                {leads !== null && pageRows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-16 text-center text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
                      No leads match. Sync &amp; analyze comments, then adjust the search/range.
                    </td>
                  </tr>
                )}
                {pageRows.map((lead) => {
                  const country = leadCountry(lead);
                  const temperature = leadTemperature(lead);
                  return (
                    <tr
                      key={lead.authorChannelId}
                      onClick={() => openDetail(lead.authorChannelId)}
                      className="cursor-pointer border-t transition-colors hover:bg-[var(--ef-card-hover)]"
                      style={{ borderColor: 'var(--ef-border)' }}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3 text-left">
                          <Avatar name={lead.authorDisplayName} src={lead.authorProfileImageUrl} />
                          <span>
                            <span className="block font-medium" style={{ color: 'var(--ef-text)' }}>
                              {lead.authorDisplayName}
                            </span>
                            <span className="block text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>
                              {lead.totalComments} comments
                            </span>
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3" style={{ color: 'var(--ef-text-dim)' }}>{leadEmailValue(lead)}</td>
                      <td className="px-3 py-3" style={{ color: 'var(--ef-text-dim)' }}>{leadPhoneValue(lead)}</td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <span className="inline-flex items-center rounded-full px-2.5 py-1 text-[11.5px] font-semibold" style={{ background: temperature.bg, color: temperature.color }}>
                            {temperature.label}
                          </span>
                          <span className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{temperature.sub}</span>
                        </div>
                      </td>
                      <td className="px-3 py-3" style={{ color: 'var(--ef-text-dim)' }}>
                        <span className="inline-flex items-center gap-2">
                          <CountryFlag country={country} />
                          {country}
                        </span>
                      </td>
                      <td className="px-3 py-3" style={{ color: 'var(--ef-text-dim)' }}>
                        <div className="truncate">{leadTopic(lead, 0)}</div>
                        <div className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{relativeTouch(firstTouchTime(lead))}</div>
                      </td>
                      <td className="px-3 py-3" style={{ color: 'var(--ef-text-dim)' }}>
                        <div className="truncate">{leadTopic(lead, 1)}</div>
                        <div className="text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>{relativeTouch(lastTouchTime(lead))}</div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="relative inline-block">
                          <button
                            onClick={(e) => { e.stopPropagation(); setMenuFor(menuFor === lead.authorChannelId ? null : lead.authorChannelId); }}
                            className="rounded-md p-1.5 transition-colors hover:bg-[var(--ef-bg-soft)]"
                            style={{ color: 'var(--ef-text-faint)' }}
                          >
                            <MoreHorizontal size={16} />
                          </button>
                          {menuFor === lead.authorChannelId && (
                            <div
                              className="absolute right-0 z-20 mt-1 w-40 overflow-hidden rounded-lg border py-1 text-left text-[12.5px] shadow-lg"
                              style={{ background: 'var(--ef-card)', borderColor: 'var(--ef-border)' }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button className="block w-full px-3 py-1.5 text-left hover:bg-[var(--ef-bg-soft)]" style={{ color: 'var(--ef-text)' }} onClick={() => openDetail(lead.authorChannelId)}>View details</button>
                              <button className="block w-full px-3 py-1.5 text-left hover:bg-[var(--ef-bg-soft)]" style={{ color: 'var(--ef-text)' }} onClick={() => quickStatus(lead.authorChannelId, 'contacted')}>Mark contacted</button>
                              <button className="block w-full px-3 py-1.5 text-left hover:bg-[var(--ef-bg-soft)]" style={{ color: 'var(--ef-text)' }} onClick={() => quickStatus(lead.authorChannelId, 'won')}>Mark won</button>
                              <button className="block w-full px-3 py-1.5 text-left hover:bg-[var(--ef-bg-soft)]" style={{ color: 'var(--ef-text)' }} onClick={() => quickStatus(lead.authorChannelId, 'lost')}>Mark lost</button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>

          {/* footer / pagination */}
          {leads !== null && filtered.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t p-4 text-[13px]" style={{ borderColor: 'var(--ef-border)' }}>
              <span style={{ color: 'var(--ef-text-dim)' }}>
                Showing <b style={{ color: 'var(--ef-text)' }}>{(safePage - 1) * PER_PAGE + 1}-{Math.min(safePage * PER_PAGE, filtered.length)}</b> of{' '}
                <b style={{ color: 'var(--ef-text)' }}>{filtered.length}</b> leads
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12px] transition-colors disabled:opacity-40"
                  style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}
                >
                  <ChevronLeft size={14} /> Previous
                </button>
                {Array.from({ length: totalPages }).slice(0, 5).map((_, i) => {
                  const n = i + 1;
                  const active = n === safePage;
                  return (
                    <button
                      key={n}
                      onClick={() => setPage(n)}
                      className="h-8 w-8 rounded-lg text-[12px] font-medium transition-colors"
                      style={{ background: active ? 'var(--ef-accent)' : 'transparent', color: active ? '#fff' : 'var(--ef-text-dim)', border: active ? 'none' : '1px solid var(--ef-border)' }}
                    >
                      {n}
                    </button>
                  );
                })}
                {totalPages > 5 && <span style={{ color: 'var(--ef-text-ghost)' }}>… {totalPages}</span>}
                <button
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12px] transition-colors disabled:opacity-40"
                  style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* detail modal */}
      {detail && (
        <Dialog open onOpenChange={(o) => !o && setDetail(null)}>
          <DialogContent
            showCloseButton={false}
            className="dashboard-dialog-theme flex max-h-[88vh] max-w-none flex-col overflow-hidden border p-0"
            style={{
              width: 'min(1040px, calc(100vw - 48px))',
              maxWidth: 'none',
              borderColor: 'var(--modal-border-strong)',
              fontFamily: UI_FONT,
              boxShadow: 'var(--modal-shadow)',
            }}
          >
            <div className="flex shrink-0 items-center justify-between border-b px-6 py-4" style={{ borderColor: 'var(--modal-border)' }}>
              <DialogHeader className="gap-1">
                <DialogTitle className="flex items-center gap-2 text-[18px] font-semibold" style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}>
                  <Fingerprint size={18} /> Lead details
                </DialogTitle>
                <DialogDescription className="text-[13px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>
                  {detail.journey.lead.displayName} - {detail.journey.lead.country} - {detail.journey.summary.events} tracked events
                </DialogDescription>
              </DialogHeader>
              <button type="button" onClick={() => setDetail(null)} className="grid h-9 w-9 place-items-center rounded-lg transition-colors hover:bg-[var(--modal-panel-hover)]" style={{ color: 'var(--modal-text-dim)' }} aria-label="Close lead details">
                <X size={17} />
              </button>
            </div>

            <div className="grid shrink-0 grid-cols-4 border-b px-6" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)' }}>
              {([
                { key: 'journey', label: 'Journey', icon: Activity },
                { key: 'identifiers', label: `Identifiers (${detail.journey.identifiers.length})`, icon: Fingerprint },
                { key: 'transactions', label: 'Transactions', icon: DollarSign },
                { key: 'notes', label: 'Notes', icon: FileText },
              ] as const).map((tab) => {
                const Icon = tab.icon;
                const active = detailTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setDetailTab(tab.key)}
                    className="inline-flex h-12 min-w-0 items-center justify-center gap-2 border-b-2 px-2 text-[13px] font-semibold"
                    style={{ borderColor: active ? 'var(--modal-primary)' : 'transparent', color: active ? 'var(--modal-text)' : 'var(--modal-text-dim)', background: active ? 'var(--modal-panel)' : 'transparent', fontFamily: UI_FONT }}
                  >
                    <Icon size={15} className="shrink-0" /> <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
              {detailTab === 'journey' && (() => {
                const journey = buildLeadJourney(detail.journey);
                return (
                  <div className="relative pl-16">
                    <div className="absolute left-5 top-2 bottom-2 w-px" style={{ background: 'var(--modal-border)' }} />
                    {journey.map((event) => (
                      <div key={event.id} className="relative mb-4 last:mb-0">
                        <div className="absolute -left-16 top-3"><JourneyIcon type={event.type} kind={event.kind} /></div>
                        <div className="rounded-xl border p-4 shadow-sm" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
                          <div className="flex items-start justify-between gap-4">
                            <div>
                              <div className="text-[13px] font-medium" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>{formatDateTime(event.at)}</div>
                              <div className="mt-1 text-[14px] font-semibold" style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}>{event.title}</div>
                              {event.body && <div className="mt-1 text-[12px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>{event.body}</div>}
                              <div className="mt-2 text-[12px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>From: <span className="font-medium" style={{ color: 'var(--modal-link)' }}>{event.from}</span></div>
                              <div className="mt-2 flex flex-wrap gap-2 text-[11px]" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>
                                {event.country && <span>{event.country}</span>}
                                {event.device && <span>{event.device}</span>}
                                {event.browser && <span>{event.browser}</span>}
                                {event.scrollDepth != null && <span>{event.scrollDepth}% scroll</span>}
                                {event.watchSeconds != null && <span>{event.watchSeconds}s watched</span>}
                                {event.revenueUsd != null && <span>${Number(event.revenueUsd).toFixed(2)}</span>}
                              </div>
                            </div>
                            <div className="whitespace-nowrap text-[13px] font-semibold" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>{event.source} <ChevronRight size={14} className="inline" /></div>
                          </div>
                        </div>
                      </div>
                    ))}
                    {journey.length === 0 && <div className="rounded-xl border p-6 text-[13px]" style={{ borderColor: 'var(--modal-border)', color: 'var(--modal-text-dim)' }}>No journey events yet.</div>}
                  </div>
                );
              })()}

              {detailTab === 'identifiers' && (
                <div className="grid gap-3 md:grid-cols-2">
                  <IdentifierCard label="Lead ID" value={detail.journey.lead.id} />
                  <IdentifierCard label="Display name" value={detail.journey.lead.displayName} />
                  <IdentifierCard label="Email" value={detail.journey.lead.email ?? '-'} />
                  <IdentifierCard label="Phone" value={detail.journey.lead.phone ?? '-'} />
                  <IdentifierCard label="First touch" value={detail.journey.lead.firstTouch ? `${pretty(detail.journey.lead.firstTouch.platform)} - ${detail.journey.lead.firstTouch.label}` : '-'} />
                  <IdentifierCard label="Last touch" value={detail.journey.lead.lastTouch ? `${pretty(detail.journey.lead.lastTouch.platform)} - ${detail.journey.lead.lastTouch.label}` : '-'} />
                  <IdentifierCard label="Owner" value={detail.activity.ownerName ?? '-'} />
                  <IdentifierCard label="Verification source" value={detail.activity.verificationSource ?? '-'} />
                  {detail.journey.identifiers.map((identifier) => (
                    <IdentifierCard key={`${identifier.type}:${identifier.value}`} label={identifier.type} value={identifier.value} />
                  ))}
                </div>
              )}

              {detailTab === 'transactions' && (
                <div className="space-y-3">
                  {detail.transactions.map((item) => (
                    <div key={item.id} className="flex items-center justify-between rounded-xl border p-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
                      <div>
                        <div className="text-[14px] font-semibold" style={{ color: 'var(--modal-text)' }}>{pretty(item.provider)} - {pretty(item.eventType)}</div>
                        <div className="text-[12px]" style={{ color: 'var(--modal-text-dim)' }}>
                          {formatDateTime(item.occurredAt)} - {item.email ?? item.externalId ?? item.content?.title ?? item.status}
                        </div>
                        {item.content && (
                          <div className="mt-1 text-[12px]" style={{ color: 'var(--modal-text-dim)' }}>
                            Attributed to <span style={{ color: 'var(--modal-link)' }}>{item.content.title}</span>
                          </div>
                        )}
                      </div>
                      <div className="text-right">
                        <TransactionStatusPill status={item.status} />
                        <div className="mt-2 text-[18px] font-semibold tabular-nums" style={{ color: 'var(--modal-text)' }}>
                          {new Intl.NumberFormat('en-US', { style: 'currency', currency: item.currency || 'USD' }).format(item.amount)}
                        </div>
                      </div>
                    </div>
                  ))}
                  {detail.transactions.length === 0 && <div className="rounded-xl border p-6 text-[13px]" style={{ borderColor: 'var(--modal-border)', color: 'var(--modal-text-dim)' }}>No attributed Stripe or SmartLink transactions yet.</div>}
                </div>
              )}

              {detailTab === 'notes' && (
                <div className="space-y-4">
                  <div className="rounded-xl border p-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
                    <div className="text-[13px] font-semibold" style={{ color: 'var(--modal-text)' }}>Notes</div>
                    <p className="mt-2 text-[13px]" style={{ color: 'var(--modal-text-dim)' }}>{detail.activity.notes || 'No notes yet.'}</p>
                  </div>
                  <div className="rounded-xl border p-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
                    <div className="text-[13px] font-semibold" style={{ color: 'var(--modal-text)' }}>Why this lead scored</div>
                    <ul className="mt-2 space-y-1 text-[13px]" style={{ color: 'var(--modal-text-dim)' }}>
                      {detail.activity.latestReasoning.length ? detail.activity.latestReasoning.map((reason) => <li key={reason}>- {reason}</li>) : <li>No reasoning recorded.</li>}
                    </ul>
                  </div>
                </div>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-6 py-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)' }}>
              <button type="button" className="inline-flex h-10 items-center gap-2 rounded-lg px-3 text-[13px] font-semibold transition-colors hover:bg-red-500/10 hover:text-red-500" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>
                <Trash2 size={14} /> Delete lead
              </button>
              <div className="flex flex-wrap justify-end gap-2">
                {!detail.activity.isVerifiedCustomer && (
                  <button
                    onClick={async () => { await verifyLead(detail.activity.authorChannelId, { source: 'manual' }); await openDetail(detail.activity.authorChannelId); setLeads(await getLeads({ limit: 2000 })); }}
                    className="h-10 rounded-lg border px-4 text-[13px] font-semibold shadow-sm transition-colors hover:bg-[var(--modal-panel-hover)]" style={{ borderColor: 'var(--modal-border-strong)', background: 'var(--modal-panel)', color: 'var(--modal-text)', fontFamily: UI_FONT }}
                  >
                    Mark verified
                  </button>
                )}
                <button onClick={() => quickStatus(detail.activity.authorChannelId, 'contacted')} className="h-10 rounded-lg border px-4 text-[13px] font-semibold shadow-sm transition-colors hover:bg-[var(--modal-panel-hover)]" style={{ borderColor: 'var(--modal-border-strong)', background: 'var(--modal-panel)', color: 'var(--modal-text)', fontFamily: UI_FONT }}>Mark contacted</button>
                <button onClick={() => quickStatus(detail.activity.authorChannelId, 'won')} className="h-10 rounded-lg px-5 text-[13px] font-semibold shadow-sm transition-colors opacity-95 hover:opacity-100" style={{ background: 'var(--modal-primary)', color: 'var(--modal-primary-foreground)', fontFamily: UI_FONT }}>Mark won</button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
