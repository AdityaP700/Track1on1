'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  CheckSquare,
  Download,
  Filter,
  ListPlus,
  MessageSquareText,
  Send,
  Square,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import {
  BuyerDetectionLeaderboardItem,
  LeadActivityResponse,
  LeadCommentDetail,
  LeadFilterParams,
  LeadListSummary,
  addLeadsToList,
  bulkUpdateLeads,
  createLeadList,
  getFilteredLeadsExportUrl,
  getLeadActivity,
  getLeadComments,
  getLeadLists,
  getLeads,
  pushLeadsToCrm,
  updateLead,
  verifyLead,
} from '../lib/api';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";

const OUTREACH_STATUSES = ['new', 'reviewed', 'contacted', 'qualified', 'won', 'lost', 'archived'];
const VERIFICATION_SOURCES = ['stripe', 'hubspot', 'salesforce', 'pipedrive', 'convertkit', 'kajabi', 'teachable', 'skool', 'circle', 'manual', 'webhook'];
const CLASSIFICATIONS = ['buyer_intent', 'high_intent', 'warm_lead', 'neutral', 'negative'];

function pretty(value: string) {
  return value.replaceAll('_', ' ');
}

export default function LeadPipeline() {
  const [leads, setLeads] = useState<BuyerDetectionLeaderboardItem[]>([]);
  const [lists, setLists] = useState<LeadListSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<LeadFilterParams>({ limit: 100 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drilldown, setDrilldown] = useState<LeadActivityResponse | null>(null);
  const [drilldownComments, setDrilldownComments] = useState<LeadCommentDetail[]>([]);
  const [busy, setBusy] = useState(false);

  async function reload() {
    const [leadData, listData] = await Promise.all([getLeads(filter), getLeadLists()]);
    setLeads(leadData);
    setLists(listData);
    setLoading(false);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [leadData, listData] = await Promise.all([getLeads(filter), getLeadLists()]);
      if (cancelled) return;
      setLeads(leadData);
      setLists(listData);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [filter]);

  const allSelected = leads.length > 0 && leads.every((lead) => selected.has(lead.authorChannelId));

  function toggle(authorChannelId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(authorChannelId)) next.delete(authorChannelId);
      else next.add(authorChannelId);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(leads.map((lead) => lead.authorChannelId)));
  }

  async function applyBulkStatus(status: string) {
    if (selected.size === 0) return;
    setBusy(true);
    try {
      await bulkUpdateLeads(Array.from(selected), { outreachStatus: status });
      setSelected(new Set());
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function handleAssign() {
    if (selected.size === 0) return;
    const owner = window.prompt('Assign selected leads to (teammate name):');
    if (owner === null) return;
    setBusy(true);
    try {
      await bulkUpdateLeads(Array.from(selected), { ownerName: owner || null });
      setSelected(new Set());
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveToList() {
    if (selected.size === 0) return;
    const name = window.prompt('Save selected leads to list (existing or new name):');
    if (!name) return;
    setBusy(true);
    try {
      let list = lists.find((item) => item.name.toLowerCase() === name.toLowerCase());
      if (!list) {
        const created = await createLeadList(name);
        if (created) list = created;
      }
      if (list) {
        await addLeadsToList(list.id, Array.from(selected));
        setSelected(new Set());
        await reload();
      }
    } finally {
      setBusy(false);
    }
  }

  async function openDrilldown(authorChannelId: string) {
    const [activity, comments] = await Promise.all([
      getLeadActivity(authorChannelId),
      getLeadComments(authorChannelId),
    ]);
    setDrilldownComments(comments);
    setDrilldown(activity);
  }

  async function handleCrmPush() {
    if (selected.size === 0) return;
    setBusy(true);
    try {
      const result = await pushLeadsToCrm(Array.from(selected));
      if (result) {
        window.alert(`CRM push: ${result.pushed} pushed, ${result.failed} failed of ${result.matched} matched.`);
        setSelected(new Set());
        await reload();
      } else {
        window.alert('CRM push failed (no CRM webhook configured?).');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(authorChannelId: string) {
    const source = window.prompt(`Verification source (${VERIFICATION_SOURCES.join(', ')}):`, 'manual');
    if (!source || !VERIFICATION_SOURCES.includes(source)) return;
    setBusy(true);
    try {
      await verifyLead(authorChannelId, { source });
      await reload();
      if (drilldown?.authorChannelId === authorChannelId) {
        setDrilldown(await getLeadActivity(authorChannelId));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleInlineStatus(authorChannelId: string, status: string) {
    await updateLead(authorChannelId, { outreachStatus: status });
    await reload();
  }

  const activeFilterCount = useMemo(
    () =>
      [filter.classification, filter.intent, filter.status, filter.owner, filter.verifiedOnly, filter.search].filter(
        Boolean,
      ).length,
    [filter],
  );

  return (
    <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
      <CardHeader className="flex flex-col gap-3 border-b border-[var(--border)] pb-4 lg:flex-row lg:items-center lg:justify-between space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
            <UserCheck size={18} className="text-[var(--primary)]" />
            <span>Lead Pipeline</span>
            {activeFilterCount > 0 && <Badge variant="outline" className="ml-2 bg-[var(--sidebar-accent)] border-[var(--border)] text-[var(--foreground)]">{activeFilterCount} filters</Badge>}
          </CardTitle>
          <CardDescription className="text-xs text-[var(--foreground)]/60">
            Filter, review, assign, verify, and route leads. Composite score blends intent, recency, repeat engagement, and verification.
          </CardDescription>
        </div>
        <a
          href={getFilteredLeadsExportUrl(filter)}
          className={buttonVariants({
            variant: "outline",
            size: "sm",
            className: "gap-2 border-[var(--border)] bg-[var(--card)] hover:bg-[var(--sidebar-accent)] text-[var(--foreground)]"
          })}
        >
          <Download size={15} />
          <span>Export filtered</span>
        </a>
      </CardHeader>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-5 py-3">
        <Filter size={14} className="text-[var(--foreground)]/40" />
        <select
          className="h-8 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--foreground)] shadow-xs focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          value={filter.classification ?? ''}
          onChange={(e) => setFilter((f) => ({ ...f, classification: e.target.value || undefined }))}
        >
          <option value="">All classifications</option>
          {CLASSIFICATIONS.map((value) => (
            <option key={value} value={value}>{pretty(value)}</option>
          ))}
        </select>
        <select
          className="h-8 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--foreground)] shadow-xs focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          value={filter.status ?? ''}
          onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value || undefined }))}
        >
          <option value="">All statuses</option>
          {OUTREACH_STATUSES.map((value) => (
            <option key={value} value={value}>{pretty(value)}</option>
          ))}
        </select>
        <Input
          placeholder="Min composite score"
          type="number"
          className="h-8 w-40 text-xs border-[var(--border)] bg-[var(--card)]"
          value={filter.minScore ?? ''}
          onChange={(e) => setFilter((f) => ({ ...f, minScore: e.target.value ? Number(e.target.value) : undefined }))}
        />
        <Input
          placeholder="Search name/channel"
          className="h-8 w-44 text-xs border-[var(--border)] bg-[var(--card)]"
          value={filter.search ?? ''}
          onChange={(e) => setFilter((f) => ({ ...f, search: e.target.value || undefined }))}
        />
        <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer select-none">
          <input
            type="checkbox"
            className="rounded border-[var(--border)] text-[var(--primary)] focus:ring-[var(--primary)]"
            checked={Boolean(filter.verifiedOnly)}
            onChange={(e) => setFilter((f) => ({ ...f, verifiedOnly: e.target.checked || undefined }))}
          />
          <span>Verified only</span>
        </label>
        {activeFilterCount > 0 && (
          <Button
            size="sm"
            variant="ghost"
            className="h-8 gap-1 hover:bg-[var(--sidebar-accent)] text-rose-600 hover:text-rose-700"
            onClick={() => setFilter({ limit: 100 })}
          >
            <X size={12} />
            <span>Clear</span>
          </Button>
        )}
      </div>

      {/* Bulk action bar */}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--sidebar)]/50 px-5 py-3 animate-fade-in">
          <span className="text-xs font-bold border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 rounded shadow-2xs">{selected.size} selected</span>
          <select
            className="h-8 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--foreground)] shadow-xs focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
            defaultValue=""
            disabled={busy}
            onChange={(e) => e.target.value && applyBulkStatus(e.target.value)}
          >
            <option value="" disabled>Set status…</option>
            {OUTREACH_STATUSES.map((value) => (
              <option key={value} value={value}>{pretty(value)}</option>
            ))}
          </select>
          <Button variant="outline" size="sm" className="h-8 gap-1 border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]" disabled={busy} onClick={handleAssign}>
            <UserCheck size={14} /> Assign
          </Button>
          <Button variant="outline" size="sm" className="h-8 gap-1 border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]" disabled={busy} onClick={handleSaveToList}>
            <ListPlus size={14} /> Save to list
          </Button>
          <Button variant="outline" size="sm" className="h-8 gap-1 border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]" disabled={busy} onClick={() => applyBulkStatus('reviewed')}>
            <BadgeCheck size={14} /> Mark reviewed
          </Button>
          <Button variant="outline" size="sm" className="h-8 gap-1 border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]" disabled={busy} onClick={handleCrmPush}>
            <Send size={14} /> Push to CRM
          </Button>
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto">
        {loading ? (
          <div className="flex h-32 items-center justify-center">
            <span className="animate-spin inline-block h-6 w-6 border-2 border-[var(--primary)] border-t-transparent rounded-full" />
          </div>
        ) : leads.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-[var(--foreground)]/50">
            No leads match these filters. Sync + analyze comments, then adjust filters.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent border-b border-[var(--border)]">
                <TableHead className="w-8">
                  <button onClick={toggleAll} aria-label="Select all" className="hover:scale-105 transition-transform duration-100">
                    {allSelected ? <CheckSquare size={16} className="text-[var(--primary)]" /> : <Square size={16} className="text-[var(--foreground)]/30" />}
                  </button>
                </TableHead>
                <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Lead</TableHead>
                <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Composite</TableHead>
                <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Intent</TableHead>
                <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Status</TableHead>
                <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Owner</TableHead>
                <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Verified</TableHead>
                <TableHead className="w-16"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.map((lead) => (
                <TableRow key={lead.authorChannelId} className={`${selected.has(lead.authorChannelId) ? 'bg-[var(--sidebar-accent)]/40' : ''} hover:bg-[var(--sidebar-accent)]/20 border-b border-[var(--border)]/40`}>
                  <TableCell>
                    <button onClick={() => toggle(lead.authorChannelId)} aria-label="Select lead" className="hover:scale-105 transition-transform duration-100">
                      {selected.has(lead.authorChannelId) ? <CheckSquare size={16} className="text-[var(--primary)]" /> : <Square size={16} className="text-[var(--foreground)]/30" />}
                    </button>
                  </TableCell>
                  <TableCell>
                    <button className="text-left group" onClick={() => openDrilldown(lead.authorChannelId)}>
                      <div className="font-bold text-[var(--foreground)] group-hover:text-[var(--primary)] transition-colors">{lead.authorDisplayName}</div>
                      <div className="text-xs text-[var(--foreground)]/50">{lead.totalComments} comments · score {lead.leadScore}</div>
                    </button>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-sm text-[var(--foreground)]">{lead.compositeScore ?? lead.leadScore}</span>
                      <Progress
                        className="h-1.5 w-16 border border-[var(--border)]/30"
                        value={lead.compositeScore ?? lead.leadScore}
                        max={100}
                      />
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="border-[var(--border)] text-[var(--foreground)]/80 text-[10px] capitalize">
                      {pretty(lead.bestIntent)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <select
                      className={`h-7 rounded-md border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 text-xs text-[var(--foreground)] font-bold shadow-2xs focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring ${
                        lead.outreachStatus === 'won' ? 'text-emerald-700 border-emerald-300 bg-emerald-50' : 
                        lead.outreachStatus === 'lost' ? 'text-rose-700 border-rose-300 bg-rose-50' : 
                        lead.outreachStatus === 'contacted' ? 'text-blue-700 border-blue-300 bg-blue-50' : ''
                      }`}
                      value={lead.outreachStatus ?? 'new'}
                      onChange={(e) => handleInlineStatus(lead.authorChannelId, e.target.value)}
                    >
                      {OUTREACH_STATUSES.map((value) => (
                        <option key={value} value={value}>{pretty(value)}</option>
                      ))}
                    </select>
                  </TableCell>
                  <TableCell className="text-sm font-medium text-[var(--foreground)]/70">{lead.ownerName ?? '—'}</TableCell>
                  <TableCell>
                    {lead.isVerifiedCustomer ? (
                      <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-300 text-[10px] gap-1 font-bold">
                        <BadgeCheck size={11} />
                        <span>{lead.verificationSource}</span>
                      </Badge>
                    ) : (
                      <Button variant="outline" size="sm" className="h-7 text-xs border-[var(--border)] text-[var(--foreground)]" disabled={busy} onClick={() => handleVerify(lead.authorChannelId)}>
                        Verify
                      </Button>
                    )}
                  </TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" className="h-7 text-xs text-[var(--foreground)]" onClick={() => openDrilldown(lead.authorChannelId)}>
                      Details
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Drill-down / explainability modal */}
      {drilldown && (
        <Dialog open={!!drilldown} onOpenChange={(o) => !o && setDrilldown(null)}>
          <DialogContent className="max-w-2xl border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-lg font-bold">
                <Sparkles size={18} className="text-[var(--primary)]" />
                <span>{drilldown.authorDisplayName}</span>
              </DialogTitle>
              <DialogDescription className="text-xs text-[var(--foreground)]/60">
                Composite {drilldown.compositeScore} · best comment {drilldown.leadScore} · {drilldown.outreachStatus}
                {drilldown.isVerifiedCustomer && ` · verified via ${drilldown.verificationSource}`}
              </DialogDescription>
            </DialogHeader>

            <div className="mt-2 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--foreground)]/50">Why this score</div>
                <ul className="mt-1.5 space-y-1 text-sm text-[var(--foreground)]/80">
                  {drilldown.latestReasoning.length ? (
                    drilldown.latestReasoning.map((reason) => <li key={reason}>· {reason}</li>)
                  ) : (
                    <li className="text-[var(--foreground)]/40 italic">No reasoning recorded.</li>
                  )}
                </ul>
                <div className="mt-3 flex flex-wrap gap-1">
                  {drilldown.topKeywords.map((keyword) => (
                    <Badge key={keyword} variant="outline" className="border-[var(--border)] text-[var(--foreground)]/80 text-[10px]">
                      {keyword}
                    </Badge>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--foreground)]/50">Verifications</div>
                {drilldown.verifications.length ? (
                  <ul className="mt-1.5 space-y-1.5 text-sm">
                    {drilldown.verifications.map((verification) => (
                      <li key={verification.id} className="flex items-center gap-2">
                        <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-300 text-[10px] font-bold">
                          {verification.source}
                        </Badge>
                        <span className="text-[var(--foreground)]/70 text-xs font-semibold">{verification.status}</span>
                        {verification.revenueUsd != null && (
                          <span className="text-[var(--foreground)]/50 text-xs">(${verification.revenueUsd})</span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs mt-1 border-[var(--border)] text-[var(--foreground)]"
                    disabled={busy}
                    onClick={() => handleVerify(drilldown.authorChannelId)}
                  >
                    Add verification
                  </Button>
                )}
              </div>
            </div>

            <div className="mt-4">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--foreground)]/50">
                Comments ({drilldownComments.length})
              </div>
              <ul className="mt-1.5 max-h-56 space-y-2 overflow-y-auto pr-1">
                {drilldownComments.length ? (
                  drilldownComments.map((comment) => (
                    <li key={comment.id} className="rounded-lg border border-[var(--border)]/70 bg-[var(--background)] p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2 mb-1.5">
                        <Badge variant="outline" className="border-[var(--border)] text-[var(--foreground)]/80 text-[9px] uppercase tracking-wider font-bold">
                          {comment.classification.replaceAll('_', ' ')}
                        </Badge>
                        <Badge variant="outline" className="bg-[var(--sidebar-accent)] border-[var(--border)] text-[var(--foreground)] text-[9px] uppercase tracking-wider font-bold">
                          {comment.intent.replaceAll('_', ' ')}
                        </Badge>
                        {comment.isReply && <Badge variant="outline" className="text-[9px] border-[var(--border)]">reply</Badge>}
                        <span className="text-xs font-bold text-[var(--foreground)]/50 ml-auto">score {comment.leadScore}</span>
                      </div>
                      <p className="text-[var(--foreground)]/90 leading-normal">{comment.text}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--foreground)]/40">
                        <MessageSquareText size={11} />
                        <span className="truncate max-w-[200px]">{comment.videoTitle}</span>
                        <span>· {new Date(comment.publishedAt).toLocaleDateString()}</span>
                      </div>
                      {comment.reasoning.length > 0 && (
                        <ul className="mt-2 border-t border-[var(--border)]/30 pt-1.5 text-xs text-[var(--foreground)]/60 space-y-0.5">
                          {comment.reasoning.slice(0, 2).map((reason) => (
                            <li key={reason}>· {reason}</li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))
                ) : (
                  <li className="text-sm text-[var(--foreground)]/40 italic">No comments found.</li>
                )}
              </ul>
            </div>

            <div className="mt-4">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--foreground)]/50">Activity</div>
              <ul className="mt-1.5 max-h-48 space-y-1.5 overflow-y-auto text-sm pr-1">
                {drilldown.activities.length ? (
                  drilldown.activities.map((activity) => (
                    <li key={activity.id} className="flex items-center justify-between gap-2 border-b border-[var(--border)]/20 pb-1.5">
                      <span>
                        <Badge variant="outline" className="bg-[var(--sidebar-accent)]/50 border-[var(--border)] text-[var(--foreground)] text-[9px] mr-2">
                          {pretty(activity.type)}
                        </Badge>
                        <span className="text-[var(--foreground)]/80 font-medium">{activity.detail}</span>
                      </span>
                      <span className="shrink-0 text-xs text-[var(--foreground)]/40">
                        {new Date(activity.createdAt).toLocaleString()}
                      </span>
                    </li>
                  ))
                ) : (
                  <li className="text-[var(--foreground)]/40 italic">No activity yet.</li>
                )}
              </ul>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}

