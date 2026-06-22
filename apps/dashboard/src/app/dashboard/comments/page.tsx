'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  Download,
  Filter,
  Loader2,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  ThumbsUp,
  Youtube,
} from 'lucide-react';
import {
  generateCommentReply,
  getBuyerDetectionExportUrl,
  getCommentPipeline,
  postCommentReply,
  reanalyzeBuyerDetection,
  syncYouTubeCommentsForBuyerDetection,
  type CommentPipelineCategory,
  type CommentPipelineComment,
  type CommentPipelineResponse,
  type LeadTemperature,
} from '@/lib/api';
import { SectionHeader } from '@/components/efferd/SectionScaffold';

const CATEGORIES: Array<{ key: CommentPipelineCategory; label: string; color: string }> = [
  { key: 'all', label: 'All', color: '#94a3b8' },
  { key: 'buyer_intent', label: 'Buyer intent', color: '#22c55e' },
  { key: 'questions', label: 'Questions', color: '#f97316' },
  { key: 'objections', label: 'Objections', color: '#ef4444' },
  { key: 'praise', label: 'Praise', color: '#8b5cf6' },
  { key: 'spam', label: 'Spam', color: '#64748b' },
];

const TEMPERATURE: Record<LeadTemperature, { label: string; color: string; bg: string }> = {
  hot: { label: 'Hot', color: '#22c55e', bg: 'rgba(34,197,94,0.12)' },
  warm: { label: 'Warm', color: '#f97316', bg: 'rgba(249,115,22,0.14)' },
  cold: { label: 'Cold', color: '#64748b', bg: 'rgba(100,116,139,0.12)' },
};

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ');
}

function compact(value: number) {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

function money(value: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
}

function percent(value: number) {
  return `${Math.round(value * 100)}%`;
}

function pretty(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

function timeAgo(iso: string) {
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return 'recently';
  const diff = Math.max(0, Date.now() - time);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';
}

function closeRate(comment: CommentPipelineComment) {
  const base = comment.profile?.compositeScore ?? comment.leadScore;
  const verifiedBoost = comment.isVerifiedCustomer ? 12 : 0;
  return Math.min(98, Math.max(2, Math.round(base * 0.82 + comment.buyerProbability * 16 + verifiedBoost)));
}

function StyledSelect({
  value,
  onChange,
  children,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
  label: string;
  className?: string;
}) {
  return (
    <label className={cn('relative inline-flex items-center', className)}>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-full appearance-none rounded-lg border bg-transparent pl-3 pr-9 text-[13px] font-semibold outline-none"
        style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
      >
        {children}
      </select>
      <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ef-text-dim)' }} />
    </label>
  );
}

function StatCard({
  label,
  value,
  detail,
  icon: Icon,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ElementType;
  tone?: 'neutral' | 'green' | 'orange' | 'red';
}) {
  const color = tone === 'green' ? '#22c55e' : tone === 'orange' ? '#f97316' : tone === 'red' ? '#ef4444' : 'var(--ef-text-dim)';
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-semibold" style={{ color: 'var(--ef-text-dim)' }}>{label}</p>
          <p className="mt-3 text-[28px] font-semibold leading-none tabular-nums" style={{ color: 'var(--ef-text)' }}>{value}</p>
        </div>
        <span className="grid h-9 w-9 place-items-center rounded-lg border" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color }}>
          <Icon size={17} />
        </span>
      </div>
      <p className="mt-3 text-[12px] font-medium" style={{ color }}>{detail}</p>
    </div>
  );
}

function CommentCard({
  comment,
  selected,
  onSelect,
}: {
  comment: CommentPipelineComment;
  selected: boolean;
  onSelect: () => void;
}) {
  const temp = TEMPERATURE[comment.temperature];
  const rate = closeRate(comment);
  return (
    <button
      type="button"
      onClick={onSelect}
      className="w-full rounded-xl border p-4 text-left transition-colors hover:bg-[var(--ef-card-hover)]"
      style={{
        borderColor: selected ? 'var(--ef-text)' : 'var(--ef-border)',
        background: selected ? 'var(--ef-card-hover)' : 'var(--ef-card)',
      }}
    >
      <div className="flex items-start gap-3">
        {comment.authorProfileImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={comment.authorProfileImageUrl} alt="" className="h-11 w-11 rounded-full object-cover" />
        ) : (
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[12px] font-semibold" style={{ background: temp.bg, color: temp.color }}>
            {initials(comment.authorDisplayName)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>{comment.authorDisplayName}</p>
              <p className="mt-0.5 truncate text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>{comment.videoTitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-md px-2 py-1 text-[11px] font-semibold" style={{ background: temp.bg, color: temp.color }}>{temp.label}</span>
              <span className="rounded-md px-2 py-1 text-[11px] font-semibold tabular-nums" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>{rate}% close</span>
            </div>
          </div>
          <p className="mt-3 text-[14px] leading-6" style={{ color: 'var(--ef-text-dim)' }}>{comment.text}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--ef-text-faint)' }}>
            <span className="font-semibold tabular-nums" style={{ color: temp.color }}>{comment.leadScore} score</span>
            <span>{percent(comment.buyerProbability)} probability</span>
            <span>{pretty(comment.intent)}</span>
            <span>{timeAgo(comment.publishedAt)}</span>
          </div>
        </div>
      </div>
    </button>
  );
}

function TemperaturePanel({ data }: { data: CommentPipelineResponse }) {
  const total = Math.max(1, data.temperatures.hot + data.temperatures.warm + data.temperatures.cold);
  const hot = data.temperatures.hot / total;
  const warm = data.temperatures.warm / total;
  const cold = data.temperatures.cold / total;
  return (
    <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>Possible close rate</h2>
          <p className="mt-1 text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>Lead temperature from AI intent and profile activity.</p>
        </div>
        <Filter size={18} style={{ color: 'var(--ef-text-dim)' }} />
      </div>
      <div className="mt-5 overflow-hidden rounded-lg border" style={{ borderColor: 'var(--ef-border)' }}>
        <div className="flex h-3">
          <span style={{ width: `${hot * 100}%`, background: TEMPERATURE.hot.color }} />
          <span style={{ width: `${warm * 100}%`, background: TEMPERATURE.warm.color }} />
          <span style={{ width: `${cold * 100}%`, background: TEMPERATURE.cold.color }} />
        </div>
      </div>
      <div className="mt-4 grid gap-2">
        {(['hot', 'warm', 'cold'] as LeadTemperature[]).map((key) => {
          const meta = TEMPERATURE[key];
          const count = data.temperatures[key];
          return (
            <div key={key} className="flex items-center justify-between rounded-lg border px-3 py-2" style={{ borderColor: 'var(--ef-border-soft)', background: 'var(--ef-bg-soft)' }}>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: meta.color }} />
                <span className="text-[13px] font-semibold" style={{ color: 'var(--ef-text)' }}>{meta.label}</span>
              </div>
              <span className="text-[13px] font-semibold tabular-nums" style={{ color: 'var(--ef-text-dim)' }}>{count}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ReplyPanel({
  comment,
  onPosted,
}: {
  comment: CommentPipelineComment | null;
  onPosted: (message: string) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [postingId, setPostingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string | null>>({});

  if (!comment) {
    return (
      <section className="rounded-xl border p-8 text-center" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-xl border" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>
          <MessageSquare size={20} />
        </span>
        <h3 className="mt-4 text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>Select a comment</h3>
        <p className="mt-2 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>Open a comment to generate, edit, and post a public reply.</p>
      </section>
    );
  }

  const draft = drafts[comment.id] ?? '';
  const temp = TEMPERATURE[comment.temperature];
  const error = errors[comment.id] ?? null;

  const generate = async () => {
    setLoadingId(comment.id);
    setErrors((current) => ({ ...current, [comment.id]: null }));
    try {
      const result = await generateCommentReply(comment.id, { tone: 'professional creator reply' });
      setDrafts((current) => ({ ...current, [comment.id]: result.reply }));
    } finally {
      setLoadingId(null);
    }
  };

  const post = async () => {
    if (!draft.trim()) {
      setErrors((current) => ({ ...current, [comment.id]: 'Generate or write a reply first.' }));
      return;
    }
    setPostingId(comment.id);
    setErrors((current) => ({ ...current, [comment.id]: null }));
    try {
      const result = await postCommentReply(comment.id, draft.trim());
      if (!result.success) {
        setErrors((current) => ({ ...current, [comment.id]: result.error ?? 'Could not post reply.' }));
        return;
      }
      onPosted('Reply posted and added to the lead journey.');
    } finally {
      setPostingId(null);
    }
  };

  return (
    <section className="rounded-xl border" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
      <div className="border-b p-5" style={{ borderColor: 'var(--ef-border)' }}>
        <div className="flex items-start gap-4">
          {comment.authorProfileImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={comment.authorProfileImageUrl} alt="" className="h-12 w-12 rounded-full object-cover" />
          ) : (
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-[13px] font-semibold" style={{ background: temp.bg, color: temp.color }}>
              {initials(comment.authorDisplayName)}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[18px] font-semibold" style={{ color: 'var(--ef-text)' }}>{comment.authorDisplayName}</h2>
              <span className="rounded-md px-2 py-1 text-[11px] font-semibold" style={{ background: temp.bg, color: temp.color }}>{temp.label}</span>
              <span className="rounded-md px-2 py-1 text-[11px] font-semibold" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>{closeRate(comment)}% close rate</span>
            </div>
            <p className="mt-1 truncate text-[13px]" style={{ color: 'var(--ef-text-faint)' }}>{comment.videoTitle} - {timeAgo(comment.publishedAt)}</p>
          </div>
        </div>
        <blockquote className="mt-5 rounded-xl border p-4 text-[15px] leading-6" style={{ borderColor: 'var(--ef-border-soft)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text)' }}>
          {comment.text}
        </blockquote>
      </div>

      <div className="grid grid-cols-3 border-b" style={{ borderColor: 'var(--ef-border)' }}>
        <div className="p-4">
          <p className="text-[11px] font-semibold uppercase" style={{ color: 'var(--ef-text-faint)' }}>Score</p>
          <p className="mt-2 text-[26px] font-semibold tabular-nums" style={{ color: temp.color }}>{comment.leadScore}</p>
        </div>
        <div className="border-l p-4" style={{ borderColor: 'var(--ef-border)' }}>
          <p className="text-[11px] font-semibold uppercase" style={{ color: 'var(--ef-text-faint)' }}>Intent</p>
          <p className="mt-2 truncate text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>{pretty(comment.intent)}</p>
        </div>
        <div className="border-l p-4" style={{ borderColor: 'var(--ef-border)' }}>
          <p className="text-[11px] font-semibold uppercase" style={{ color: 'var(--ef-text-faint)' }}>Activity</p>
          <p className="mt-2 text-[26px] font-semibold tabular-nums" style={{ color: 'var(--ef-text)' }}>{comment.profile?.totalComments ?? 1}</p>
        </div>
      </div>

      <div className="space-y-4 p-5">
        <div className="flex flex-wrap gap-2">
          <span className="rounded-md px-2 py-1 text-[12px] font-semibold" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>{pretty(comment.classification)}</span>
          {comment.categories.filter((item) => item !== 'all').map((category) => (
            <span key={category} className="rounded-md px-2 py-1 text-[12px]" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>{pretty(category)}</span>
          ))}
          {comment.keywords.slice(0, 5).map((keyword) => (
            <span key={keyword} className="rounded-md px-2 py-1 text-[12px]" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>{keyword}</span>
          ))}
        </div>

        {comment.reasoning.length > 0 && (
          <div className="rounded-lg border p-3" style={{ borderColor: 'var(--ef-border-soft)', background: 'var(--ef-bg-soft)' }}>
            <p className="text-[12px] font-semibold" style={{ color: 'var(--ef-text)' }}>AI routing notes</p>
            <ul className="mt-2 space-y-1.5 text-[13px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>
              {comment.reasoning.slice(0, 3).map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
          </div>
        )}

        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="inline-flex items-center gap-2 text-[15px] font-semibold" style={{ color: 'var(--ef-text)' }}>
                <Bot size={16} style={{ color: 'var(--ef-accent)' }} /> Reply composer
              </h3>
              <p className="mt-1 text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>Generate with AI, edit it, then post the public reply.</p>
            </div>
            <button
              type="button"
              onClick={generate}
              disabled={loadingId === comment.id}
              className="inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold disabled:opacity-60"
              style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
            >
              {loadingId === comment.id ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              {draft ? 'Regenerate' : 'Generate AI reply'}
            </button>
          </div>
          <textarea
            value={draft}
            onChange={(event) => setDrafts((current) => ({ ...current, [comment.id]: event.target.value }))}
            placeholder="Generate a customized reply or write one manually..."
            className="mt-4 min-h-[126px] w-full resize-y rounded-lg border bg-transparent p-3 text-[14px] leading-6 outline-none"
            style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
          />
          {error && (
            <div className="mt-3 rounded-lg border px-3 py-2 text-[13px] font-semibold" style={{ borderColor: 'rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.10)', color: '#ef4444' }}>
              {error}
            </div>
          )}
          <button
            type="button"
            onClick={post}
            disabled={postingId === comment.id || !draft.trim()}
            className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-[13px] font-semibold text-white disabled:opacity-60"
            style={{ background: 'var(--ef-accent)' }}
          >
            {postingId === comment.id ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            Post reply
          </button>
        </div>
      </div>
    </section>
  );
}

function ActionStrip({
  syncing,
  reanalyzing,
  onSync,
  onReanalyze,
}: {
  syncing: boolean;
  reanalyzing: boolean;
  onSync: () => void;
  onReanalyze: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onSync}
        disabled={syncing}
        className="inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold text-white disabled:opacity-60"
        style={{ background: 'var(--ef-accent)' }}
      >
        {syncing ? <Loader2 size={15} className="animate-spin" /> : <Youtube size={15} />}
        Sync comments
      </button>
      <button
        type="button"
        onClick={onReanalyze}
        disabled={reanalyzing}
        className="inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-[13px] font-semibold disabled:opacity-60"
        style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
      >
        {reanalyzing ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
        Reanalyze
      </button>
      <a
        href={getBuyerDetectionExportUrl()}
        className="inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-[13px] font-semibold"
        style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
      >
        <Download size={15} /> Export CSV
      </a>
    </div>
  );
}

export default function CommentPipelinePage() {
  const [data, setData] = useState<CommentPipelineResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<CommentPipelineCategory>('all');
  const [videoId, setVideoId] = useState('all');
  const [days, setDays] = useState('30');
  const [sort, setSort] = useState('closeRate');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async (next?: Partial<{ category: CommentPipelineCategory; videoId: string; days: string; query: string }>) => {
    setLoading(true);
    const effective = {
      category: next?.category ?? category,
      videoId: next?.videoId ?? videoId,
      days: next?.days ?? days,
      query: next?.query ?? query,
    };
    const result = await getCommentPipeline({
      category: effective.category,
      videoId: effective.videoId,
      days: Number(effective.days) > 0 ? Number(effective.days) : undefined,
      search: effective.query.trim() || undefined,
      limit: 500,
    });
    setData(result);
    setLoading(false);
  }, [category, days, query, videoId]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void load();
    }, 250);
    return () => window.clearTimeout(handle);
  }, [load]);

  const comments = useMemo(() => {
    const rows = [...(data?.comments ?? [])];
    if (sort === 'newest') {
      rows.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
    } else if (sort === 'score') {
      rows.sort((a, b) => b.leadScore - a.leadScore || closeRate(b) - closeRate(a));
    } else if (sort === 'comments') {
      rows.sort((a, b) => (b.profile?.totalComments ?? 1) - (a.profile?.totalComments ?? 1));
    } else {
      rows.sort((a, b) => closeRate(b) - closeRate(a) || b.leadScore - a.leadScore);
    }
    return rows;
  }, [data?.comments, sort]);

  const selected = useMemo(() => {
    if (!comments.length) return null;
    return comments.find((comment) => comment.id === selectedId) ?? comments[0];
  }, [comments, selectedId]);

  const sync = async () => {
    setSyncing(true);
    setToast(null);
    try {
      const result = await syncYouTubeCommentsForBuyerDetection();
      setToast(result.message);
      await load();
    } finally {
      setSyncing(false);
    }
  };

  const reanalyze = async () => {
    setReanalyzing(true);
    setToast(null);
    try {
      const result = await reanalyzeBuyerDetection();
      setToast(result.message);
      await load();
    } finally {
      setReanalyzing(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1540px] px-6 py-6">
      <SectionHeader
        icon={MessageSquare}
        title="Comment Pipeline"
        description="Review YouTube comments per video, classify intent with AI, and reply from one queue."
        action={<ActionStrip syncing={syncing} reanalyzing={reanalyzing} onSync={sync} onReanalyze={reanalyze} />}
      />

      {toast && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border px-4 py-3 text-[13px] font-semibold" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}>
          <CheckCircle2 size={16} style={{ color: '#22c55e' }} /> {toast}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard icon={MessageCircle} label="Comments in view" value={compact(data?.stats.totalComments ?? 0)} detail="synced and analyzed" />
        <StatCard icon={Sparkles} label="Buyer intent" value={compact(data?.stats.buyerIntent ?? 0)} detail="shown in Leads automatically" tone="green" />
        <StatCard icon={ThumbsUp} label="Questions" value={compact(data?.stats.questions ?? 0)} detail="best for helpful replies" tone="orange" />
        <StatCard icon={AlertTriangle} label="Est. pipeline" value={money(data?.stats.estimatedPipeline ?? 0)} detail="AI-weighted opportunity" tone="green" />
      </div>

      <section className="mt-4 rounded-xl border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1fr_220px_160px_160px]">
          <div className="relative">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ef-text-faint)' }} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search comments, commenters, videos, keywords..."
              className="h-10 w-full rounded-lg border bg-transparent pl-9 pr-3 text-[13px] outline-none"
              style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
            />
          </div>
          <StyledSelect label="Video" value={videoId} onChange={setVideoId}>
            <option value="all">All videos</option>
            {(data?.videos ?? []).map((video) => (
              <option key={video.videoId} value={video.videoId}>{video.title}</option>
            ))}
          </StyledSelect>
          <StyledSelect label="Date range" value={days} onChange={setDays}>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="0">All time</option>
          </StyledSelect>
          <StyledSelect label="Sort" value={sort} onChange={setSort}>
            <option value="closeRate">Close rate</option>
            <option value="score">AI score</option>
            <option value="newest">Newest</option>
            <option value="comments">Most active</option>
          </StyledSelect>
        </div>
        <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
          {CATEGORIES.map((item) => {
            const active = category === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setCategory(item.key)}
                className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-[12px] font-semibold"
                style={{
                  borderColor: active ? 'var(--ef-text)' : 'var(--ef-border)',
                  background: active ? 'var(--ef-card-hover)' : 'transparent',
                  color: active ? 'var(--ef-text)' : 'var(--ef-text-dim)',
                }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: item.color }} />
                {item.label}
                <span className="tabular-nums" style={{ color: active ? 'var(--ef-text)' : 'var(--ef-text-faint)' }}>{data?.counts[item.key] ?? 0}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(460px,0.9fr)_minmax(540px,1fr)]">
        <div className="space-y-4">
          <section className="rounded-xl border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>Comments</h2>
                <p className="mt-1 text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>{comments.length} comments match the current filters.</p>
              </div>
              {loading && <Loader2 size={18} className="animate-spin" style={{ color: 'var(--ef-text-dim)' }} />}
            </div>
            <div className="mt-4 max-h-[900px] space-y-3 overflow-y-auto pr-1">
              {!loading && comments.length === 0 && (
                <div className="grid min-h-[360px] place-items-center p-8 text-center">
                  <div>
                    <span className="mx-auto grid h-12 w-12 place-items-center rounded-xl border" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}>
                      <Youtube size={18} />
                    </span>
                    <h3 className="mt-4 text-[15px] font-semibold" style={{ color: 'var(--ef-text)' }}>No comments yet</h3>
                    <p className="mt-2 max-w-sm text-[13px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>
                      Connect YouTube, sync comments, and run analysis. This view only shows real synced comments.
                    </p>
                  </div>
                </div>
              )}
              {comments.map((comment) => (
                <CommentCard key={comment.id} comment={comment} selected={selected?.id === comment.id} onSelect={() => setSelectedId(comment.id)} />
              ))}
            </div>
          </section>
        </div>

        <div className="space-y-4">
          {data && <TemperaturePanel data={data} />}
          <ReplyPanel comment={selected} onPosted={(message) => setToast(message)} />
        </div>
      </div>
    </div>
  );
}
