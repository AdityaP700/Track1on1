'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeDollarSign,
  BarChart3,
  Brain,
  CheckCircle2,
  Clock,
  Download,
  LinkIcon,
  MessageSquareText,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  TrendingUp,
  Users,
  Youtube,
} from 'lucide-react';
import {
  BuyerDetectionClassification,
  BuyerDetectionOverviewResponse,
  BuyerDetectionOpportunity,
  BuyerDetectionTrendPoint,
  getBuyerDetectionExportUrl,
  getBuyerDetectionOpportunities,
  getBuyerDetectionOverview,
  getBuyerDetectionTrends,
  reanalyzeBuyerDetection,
  syncYouTubeCommentsForBuyerDetection,
} from '../../../lib/api';
import LeadPipeline from '../../../components/LeadPipeline';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";

const classificationMeta: Record<BuyerDetectionClassification, {
  label: string;
  badge: string;
  text: string;
}> = {
  buyer_intent: { label: 'Buyer Intent', badge: 'bg-emerald-50 text-emerald-800 border-emerald-300', text: 'text-emerald-700' },
  high_intent: { label: 'High Intent', badge: 'bg-rose-50 text-rose-800 border-rose-300', text: 'text-rose-700' },
  warm_lead: { label: 'Warm Lead', badge: 'bg-amber-50 text-amber-800 border-amber-300', text: 'text-amber-700' },
  neutral: { label: 'Neutral', badge: 'bg-slate-50 text-slate-800 border-slate-300', text: 'text-slate-500' },
  negative: { label: 'Negative', badge: 'bg-zinc-100 text-zinc-800 border-zinc-300', text: 'text-zinc-600' },
};

function formatCompact(value: number) {
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

function formatPercent(value: number) {
  return `${Math.round(value * 100)}%`;
}

function formatDate(value: string | null) {
  if (!value) return 'n/a';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

function getOpportunityIcon(type: BuyerDetectionOpportunity['type']) {
  if (type === 'pricing_question') return <BadgeDollarSign size={16} />;
  if (type === 'purchase_link_request') return <LinkIcon size={16} />;
  if (type === 'booking_request') return <Clock size={16} />;
  if (type === 'negative_save') return <AlertTriangle size={16} />;
  return <Target size={16} />;
}

export default function BuyerDetectionPage() {
  const [overview, setOverview] = useState<BuyerDetectionOverviewResponse | null>(null);
  const [opportunities, setOpportunities] = useState<BuyerDetectionOpportunity[]>([]);
  const [trends, setTrends] = useState<BuyerDetectionTrendPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [query, setQuery] = useState('');

  async function loadData() {
    const [overviewData, opportunityData, trendData] = await Promise.all([
      getBuyerDetectionOverview(),
      getBuyerDetectionOpportunities(),
      getBuyerDetectionTrends(),
    ]);

    setOverview(overviewData);
    setOpportunities(opportunityData);
    setTrends(trendData);
  }

  useEffect(() => {
    let cancelled = false;

    async function loadInitialData() {
      const [overviewData, opportunityData, trendData] = await Promise.all([
        getBuyerDetectionOverview(),
        getBuyerDetectionOpportunities(),
        getBuyerDetectionTrends(),
      ]);

      if (cancelled) return;

      setOverview(overviewData);
      setOpportunities(opportunityData);
      setTrends(trendData);
      setLoading(false);
    }

    loadInitialData();

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSyncComments() {
    setSyncing(true);
    try {
      await syncYouTubeCommentsForBuyerDetection();
      await loadData();
    } finally {
      setSyncing(false);
    }
  }

  async function handleReanalyze() {
    setReanalyzing(true);
    try {
      await reanalyzeBuyerDetection();
      await loadData();
    } finally {
      setReanalyzing(false);
    }
  }

  const filteredComments = useMemo(() => {
    const comments = overview?.recentComments ?? [];
    const normalizedQuery = query.trim().toLowerCase();

    if (!normalizedQuery) {
      return comments;
    }

    return comments.filter((comment) =>
      [
        comment.authorDisplayName,
        comment.videoTitle,
        comment.text,
        comment.classification,
        ...comment.keywords,
      ].some((value) => value.toLowerCase().includes(normalizedQuery)),
    );
  }, [overview?.recentComments, query]);

  const maxTrend = Math.max(
    ...trends.map((trend) => trend.buyerIntent + trend.highIntent + trend.warmLeads),
    1,
  );

  if (loading || !overview) {
    return (
      <div className="flex h-64 items-center justify-center">
        <span className="animate-spin inline-block h-8 w-8 border-2 border-[var(--primary)] border-t-transparent rounded-full"></span>
      </div>
    );
  }

  const intentRate = overview.totalComments > 0
    ? (overview.buyerIntent + overview.highIntent + overview.warmLeads) / overview.totalComments
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between animate-fade-in">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold uppercase text-[var(--primary)]">
            <Brain size={18} />
            <span>Comment Pipeline</span>
          </div>
          <h2 className="mt-1 text-2xl font-black tracking-tight text-[var(--foreground)]">
            Comment Pipeline
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-[var(--foreground)]/60">
            Classify every comment by intent, rank purchase signals, and surface buyers — without claiming confirmed customers unless verification exists.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={handleSyncComments}
            disabled={syncing}
            size="sm"
            className="gap-2"
          >
            {syncing ? <span className="animate-spin inline-block h-3 w-3 border-2 border-white border-t-transparent rounded-full" /> : <Youtube size={15} />}
            <span>Sync Comments</span>
          </Button>
          <Button
            onClick={handleReanalyze}
            disabled={reanalyzing}
            variant="ghost"
            size="sm"
            className="gap-2 hover:bg-[var(--sidebar-accent)] text-[var(--foreground)]"
          >
            {reanalyzing ? <span className="animate-spin inline-block h-3 w-3 border-2 border-current border-t-transparent rounded-full" /> : <RefreshCw size={15} />}
            <span>Reanalyze</span>
          </Button>
          <a
            href={getBuyerDetectionExportUrl()}
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className: "gap-2 border-[var(--border)] bg-[var(--card)] hover:bg-[var(--sidebar-accent)] text-[var(--foreground)]"
            })}
          >
            <Download size={15} />
            <span>Export Leads</span>
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Total Comments</p>
              <p className="mt-1 text-xl font-black text-[var(--foreground)]">{formatCompact(overview.totalComments)}</p>
              <span className="text-[10px] text-[var(--foreground)]/40 font-bold">{formatCompact(overview.analyzedComments)} analyzed</span>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)]/60">
              <MessageSquareText size={20} />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Buyer Intent</p>
              <p className="mt-1 text-xl font-black text-emerald-600">{overview.buyerIntent}</p>
              <span className="text-[10px] text-[var(--foreground)]/40 font-bold">Self-reported purchase</span>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-emerald-600">
              <CheckCircle2 size={20} />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">High Intent</p>
              <p className="mt-1 text-xl font-black text-rose-600">{overview.highIntent}</p>
              <span className="text-[10px] text-[var(--foreground)]/40 font-bold">Pricing/booking/link asks</span>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-rose-600">
              <BadgeDollarSign size={20} />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Warm Leads</p>
              <p className="mt-1 text-xl font-black text-amber-600">{overview.warmLeads}</p>
              <span className="text-[10px] text-[var(--foreground)]/40 font-bold">{formatPercent(intentRate)} signal rate</span>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-amber-600">
              <Sparkles size={20} />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm col-span-2 lg:col-span-1">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Negative</p>
              <p className="mt-1 text-xl font-black text-[var(--foreground)]">{overview.negative}</p>
              <span className="text-[10px] text-[var(--foreground)]/40 font-bold">Refunds, complaints</span>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)]/40">
              <AlertTriangle size={20} />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4 border-b border-[var(--border)] px-5">
              <div>
                <CardTitle className="flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
                  <Users size={18} className="text-[var(--primary)]" />
                  <span>Leaderboard</span>
                </CardTitle>
                <CardDescription className="text-xs text-[var(--foreground)]/60">Top commenters ranked by purchase intent.</CardDescription>
              </div>
              <Badge variant="outline" className="border-[var(--border)] bg-[var(--sidebar-accent)] text-[var(--foreground)] font-bold">{overview.averageLeadScore} avg score</Badge>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent border-b border-[var(--border)]">
                    <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Commenter</TableHead>
                    <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Classification</TableHead>
                    <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Intent</TableHead>
                    <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Lead Score</TableHead>
                    <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Probability</TableHead>
                    <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Signals</TableHead>
                    <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Latest</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {overview.topCommenters.map((profile) => {
                    const meta = classificationMeta[profile.bestClassification];
                    return (
                      <TableRow key={profile.authorChannelId} className="hover:bg-[var(--sidebar-accent)]/30 border-b border-[var(--border)]/40">
                        <TableCell>
                          <div className="font-bold text-sm text-[var(--foreground)]">{profile.authorDisplayName}</div>
                          <div className="text-[10px] text-[var(--foreground)]/50 font-bold">{profile.totalComments} comments</div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={`${meta.badge} text-[10px] uppercase font-bold tracking-wider px-2 py-0.5`}>
                            {meta.label}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="border-[var(--border)] text-[var(--foreground)]/80 text-[10px] capitalize">
                            {profile.bestIntent.replaceAll('_', ' ')}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1 w-24">
                            <span className={`font-black text-sm ${meta.text}`}>{profile.leadScore}</span>
                            <Progress className="h-1" value={profile.leadScore} max={100} />
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="text-sm font-bold text-[var(--foreground)]">{formatPercent(profile.buyerProbability)}</div>
                          <div className="text-[10px] text-[var(--foreground)]/50 font-semibold">{formatPercent(profile.confidence)} conf.</div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {profile.topKeywords.slice(0, 3).map((keyword) => (
                              <Badge key={keyword} variant="outline" className="bg-[var(--sidebar-accent)]/40 border-[var(--border)]/40 text-[var(--foreground)]/80 text-[9px]">
                                {keyword}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-[var(--foreground)]/60 font-semibold">{formatDate(profile.latestCommentAt)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <LeadPipeline />

          <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
            <CardHeader className="flex flex-col gap-3 border-b border-[var(--border)] px-5 py-4 lg:flex-row lg:items-center lg:justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
                  <Search size={18} className="text-[var(--primary)]" />
                  <span>Comment Intelligence</span>
                </CardTitle>
                <CardDescription className="text-xs text-[var(--foreground)]/60">Badges, scores, confidence, explanation, and detected keywords.</CardDescription>
              </div>
              <div className="relative w-full max-w-xs">
                <Search size={14} className="absolute left-2.5 top-2.5 text-[var(--foreground)]/40" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="pl-8 text-xs border-[var(--border)] bg-[var(--card)]"
                  placeholder="Search comments"
                />
              </div>
            </CardHeader>
            <CardContent className="divide-y divide-[var(--border)]/35 p-0">
              {filteredComments.map((comment) => {
                const meta = classificationMeta[comment.classification];
                return (
                  <article key={comment.id} className="px-5 py-4 hover:bg-[var(--sidebar-accent)]/20 transition-all">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-[var(--foreground)]">{comment.authorDisplayName}</span>
                          <Badge variant="outline" className={`${meta.badge} text-[9px] uppercase font-bold px-1.5 py-0`}>
                            {meta.label}
                          </Badge>
                          <Badge variant="outline" className="border-[var(--border)] text-[var(--foreground)]/80 text-[9px] capitalize">
                            {comment.intent.replaceAll('_', ' ')}
                          </Badge>
                          {comment.isVerifiedCustomer && <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[9px] font-bold">Verified Customer</Badge>}
                        </div>
                        <p className="mt-2 text-sm leading-relaxed text-[var(--foreground)]/90">{comment.text}</p>
                        <div className="mt-2.5 flex flex-wrap gap-1">
                          {comment.keywords.map((keyword) => (
                            <Badge key={keyword} variant="outline" className="bg-[var(--sidebar-accent)]/20 border-[var(--border)]/50 text-[var(--foreground)]/70 text-[9px]">
                              {keyword}
                            </Badge>
                          ))}
                        </div>
                        <div className="mt-2 text-[10px] text-[var(--foreground)]/50 font-semibold">
                          {comment.videoTitle} - {formatDate(comment.publishedAt)}
                        </div>
                      </div>
                      <div className="w-full shrink-0 rounded-lg border border-[var(--border)]/70 bg-[var(--background)]/75 p-3.5 lg:w-64">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-[var(--foreground)]/50">Lead Score</span>
                          <span className={`text-base font-black ${meta.text}`}>{comment.leadScore}</span>
                        </div>
                        <Progress className="h-1" value={comment.leadScore} max={100} />
                        <div className="mt-2 text-[10px] text-[var(--foreground)]/50 font-bold">
                          Buyer probability {formatPercent(comment.buyerProbability)} - Confidence {formatPercent(comment.confidence)}
                        </div>
                        <ul className="mt-2 space-y-1 text-xs text-[var(--foreground)]/70 border-t border-[var(--border)]/30 pt-1.5">
                          {comment.reasoning.slice(0, 2).map((reason) => (
                            <li key={reason} className="leading-snug">- {reason}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </article>
                );
              })}
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-6">
          <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
            <CardHeader className="border-b border-[var(--border)] px-5 py-4">
              <CardTitle className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
                <Target size={18} className="text-rose-500" />
                <span>Hidden Opportunities</span>
              </CardTitle>
              <CardDescription className="text-xs text-[var(--foreground)]/60">Questions worth routing to sales.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 p-4">
              {opportunities.slice(0, 6).map((opportunity) => (
                <div key={opportunity.id} className="rounded-lg border border-[var(--border)]/80 bg-[var(--background)] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[var(--foreground)]">
                      {getOpportunityIcon(opportunity.type)}
                      <span className="truncate max-w-[180px]">{opportunity.title}</span>
                    </div>
                    <Badge variant="outline" className="bg-rose-50 text-rose-800 border-rose-200 text-[10px] font-bold">{opportunity.leadScore}</Badge>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <Badge variant="outline" className="border-[var(--border)] text-[var(--foreground)]/70 text-[9px] capitalize">{opportunity.intent.replaceAll('_', ' ')}</Badge>
                    <span className="text-[10px] text-[var(--foreground)]/50 font-bold">{formatPercent(opportunity.buyerProbability)} prob.</span>
                  </div>
                  <p className="mt-2 line-clamp-3 text-xs text-[var(--foreground)]/80 leading-normal">{opportunity.commentText}</p>
                  <div className="mt-2 text-[9px] text-[var(--foreground)]/50 font-bold truncate">
                    {opportunity.authorDisplayName} - {opportunity.videoTitle}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
            <CardHeader className="border-b border-[var(--border)] px-5 py-4">
              <CardTitle className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
                <TrendingUp size={18} className="text-emerald-500" />
                <span>Intent Trends</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3.5 p-4">
              {trends.map((trend) => {
                const signal = trend.buyerIntent + trend.highIntent + trend.warmLeads;
                return (
                  <div key={trend.date}>
                    <div className="mb-1 flex items-center justify-between text-[10px]">
                      <span className="font-bold text-[var(--foreground)]/60">{trend.date}</span>
                      <span className="text-[var(--foreground)]/50 font-bold">{signal} signals</span>
                    </div>
                    <Progress
                      className="h-2 border border-[var(--border)]/20"
                      value={signal}
                      max={maxTrend}
                    />
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </aside>
      </div>

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardHeader className="border-b border-[var(--border)] px-5 py-4">
          <CardTitle className="flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
            <BarChart3 size={18} className="text-[var(--primary)]" />
            <span>Video Breakdown</span>
          </CardTitle>
          <CardDescription className="text-xs text-[var(--foreground)]/60">Videos ranked by comment conversion potential.</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-2">
          {overview.videoBreakdown.map((video) => (
            <div key={video.contentId} className="rounded-lg border border-[var(--border)]/70 bg-[var(--background)] p-4 flex flex-col justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-500">
                  <Youtube size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="line-clamp-2 font-bold text-sm text-[var(--foreground)] leading-snug">{video.title}</h4>
                  <div className="mt-1 text-[10px] text-[var(--foreground)]/50 font-bold">{video.totalComments} comments</div>
                </div>
                <Badge variant="outline" className="bg-[var(--sidebar-accent)] border-[var(--border)] text-[var(--foreground)] text-xs font-black">{video.conversionPotential}</Badge>
              </div>
              <div className="mt-4 grid grid-cols-4 gap-2 text-center border-t border-[var(--border)]/20 pt-3">
                <div>
                  <div className="text-sm font-black text-emerald-600">{video.buyerIntent}</div>
                  <div className="text-[9px] text-[var(--foreground)]/50 font-bold">Buyer</div>
                </div>
                <div>
                  <div className="text-sm font-black text-rose-600">{video.highIntent}</div>
                  <div className="text-[9px] text-[var(--foreground)]/50 font-bold">High</div>
                </div>
                <div>
                  <div className="text-sm font-black text-amber-600">{video.warmLeads}</div>
                  <div className="text-[9px] text-[var(--foreground)]/50 font-bold">Warm</div>
                </div>
                <div>
                  <div className="text-sm font-black text-[var(--foreground)]/60">{video.negative}</div>
                  <div className="text-[9px] text-[var(--foreground)]/50 font-bold">Negative</div>
                </div>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
