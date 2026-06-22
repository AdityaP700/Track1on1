'use client';

import React, { useState, useEffect } from 'react';
import { Users, Gauge, Plus, Trash2, Crown, Shield, User as UserIcon, CreditCard, Check, ExternalLink } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  getPlanUsage,
  getTeam,
  inviteMember,
  removeMember,
  getBillingStatus,
  getAllPlans,
  startCheckout,
  openBillingPortal,
  type PlanUsage,
  type TeamMember,
  type PendingInvite,
  type BillingStatus,
  type PlanInfo,
} from '@/lib/api';

function UsageBar({ label, used, max }: { label: string; used: number; max: number }) {
  const unlimited = max < 0;
  const pct = unlimited ? 0 : max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
  const danger = pct >= 90;
  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[var(--foreground)]/70">{label}</span>
        <span className="text-[var(--foreground)]/60">
          {used.toLocaleString()} / {unlimited ? '∞' : max.toLocaleString()}
        </span>
      </div>
      <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[var(--foreground)]/10">
        <div
          className={`h-full rounded-full ${danger ? 'bg-rose-500' : 'bg-sky-500'}`}
          style={{ width: unlimited ? '8%' : `${pct}%` }}
        />
      </div>
    </div>
  );
}

const ROLE_ICON: Record<string, React.ReactNode> = {
  OWNER: <Crown size={14} className="text-amber-500" />,
  ADMIN: <Shield size={14} className="text-sky-500" />,
  MEMBER: <UserIcon size={14} className="text-[var(--foreground)]/50" />,
};

export default function SettingsPage() {
  const [pu, setPu] = useState<PlanUsage | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [plans, setPlans] = useState<PlanInfo[]>([]);
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);
  const [interval, setInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [billingNotice] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const b = new URLSearchParams(window.location.search).get('billing');
    if (b === 'success') return 'Payment received — your plan is being activated.';
    if (b === 'cancelled') return 'Checkout cancelled. No changes were made.';
    return null;
  });

  const loadTeam = () =>
    getTeam().then((t) => {
      setMembers(t?.members ?? []);
      setInvites(t?.pendingInvites ?? []);
    });

  useEffect(() => {
    getPlanUsage().then(setPu);
    getBillingStatus().then(setBilling);
    getAllPlans().then((res) => setPlans(res?.plans ?? []));
    loadTeam();
  }, []);

  async function handleUpgrade(planKey: 'starter' | 'pro' | 'agency') {
    setCheckoutBusy(planKey);
    setError(null);
    const res = await startCheckout(planKey, interval);
    if (res?.url) {
      window.location.assign(res.url);
      return;
    }
    setError('Could not start checkout. Billing may not be configured yet.');
    setCheckoutBusy(null);
  }

  // Yearly pricing mirrors the public pricing page (~20% off the monthly rate).
  const YEARLY_MONTHLY: Record<string, number> = { starter: 119, pro: 238, agency: 726 };
  function displayPrice(p: PlanInfo): number {
    return interval === 'yearly' ? (YEARLY_MONTHLY[p.key] ?? Math.round(p.priceUsd * 0.8)) : p.priceUsd;
  }

  async function handleManageBilling() {
    setBusy(true);
    const res = await openBillingPortal();
    if (res?.url) window.location.assign(res.url);
    else setError('Billing portal unavailable. Subscribe first to manage billing.');
    setBusy(false);
  }

  async function handleInvite() {
    if (!email.trim()) return;
    setBusy(true);
    setError(null);
    const res = await inviteMember(email.trim());
    if (res === null) setError('Could not send invite — you may have hit your team member limit.');
    setEmail('');
    await loadTeam();
    setBusy(false);
  }

  async function handleRemove(id: string) {
    setBusy(true);
    await removeMember(id);
    await loadTeam();
    setBusy(false);
  }

  const plan = pu?.plan;
  const usage = pu?.usage;
  const teamUsed = usage?.teamMembers ?? members.length + invites.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-[var(--foreground)] tracking-tight">Workspace Settings</h2>
        <p className="text-sm text-[var(--foreground)]/60">Your plan, billing, usage this period, and team members.</p>
      </div>

      {billingNotice && (
        <Card className="border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 shadow-sm">
          <CardContent className="p-4 text-sm text-emerald-700 dark:text-emerald-300">{billingNotice}</CardContent>
        </Card>
      )}

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardContent className="p-6">
          <div className="mb-5 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
              <CreditCard size={18} className="text-indigo-500" />
              Plans &amp; Billing
            </h3>
            <div className="flex items-center gap-2">
              {billing && (
                <Badge
                  className={
                    billing.planStatus === 'active'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : billing.planStatus === 'past_due'
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-900/40 dark:text-slate-300'
                  }
                >
                  {billing.planStatus}
                </Badge>
              )}
              {billing?.hasCustomer && (
                <Button variant="outline" size="sm" onClick={handleManageBilling} disabled={busy}>
                  <ExternalLink size={14} className="mr-1" /> Manage billing
                </Button>
              )}
            </div>
          </div>

          {billing && !billing.billingConfigured && (
            <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
              Billing is not configured on this server (no Stripe keys). Plan cards are shown for reference.
            </p>
          )}

          <div className="mb-4 inline-flex items-center rounded-lg border border-[var(--border)] p-0.5 text-xs">
            <button
              onClick={() => setInterval('monthly')}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                interval === 'monthly' ? 'bg-indigo-500 text-white' : 'text-[var(--foreground)]/60'
              }`}
            >
              Monthly
            </button>
            <button
              onClick={() => setInterval('yearly')}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                interval === 'yearly' ? 'bg-indigo-500 text-white' : 'text-[var(--foreground)]/60'
              }`}
            >
              Yearly <span className="text-emerald-400">·save 20%</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {plans.map((p) => {
              const current = billing?.planKey === p.key;
              return (
                <div
                  key={p.key}
                  className={`rounded-lg border p-4 ${current ? 'border-indigo-400 ring-1 ring-indigo-400/40' : 'border-[var(--border)]'}`}
                >
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-[var(--foreground)]">{p.name}</p>
                    {current && <Check size={16} className="text-indigo-500" />}
                  </div>
                  <p className="mt-1 text-2xl font-black text-[var(--foreground)]">
                    ${displayPrice(p)}
                    <span className="text-xs font-medium text-[var(--foreground)]/50">
                      /mo{interval === 'yearly' ? ' · billed yearly' : ''}
                    </span>
                  </p>
                  <ul className="mt-3 space-y-1 text-[11px] text-[var(--foreground)]/60">
                    <li>{p.maxClicksPerMonth.toLocaleString()} clicks / mo</li>
                    <li>{p.maxSmartLinks.toLocaleString()} smart links</li>
                    <li>{p.maxTeamMembers} team members</li>
                    <li>{p.dmMonthlyLimit.toLocaleString()} DMs / platform</li>
                  </ul>
                  <Button
                    className="mt-4 w-full"
                    variant={current ? 'outline' : 'default'}
                    disabled={current || checkoutBusy === p.key}
                    onClick={() => handleUpgrade(p.key as 'starter' | 'pro' | 'agency')}
                  >
                    {current ? 'Current plan' : checkoutBusy === p.key ? 'Redirecting…' : `Choose ${p.name}`}
                  </Button>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardContent className="p-6">
          <div className="mb-5 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
              <Gauge size={18} className="text-sky-500" />
              Plan &amp; Usage
            </h3>
            {plan && (
              <Badge className="bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300">
                {plan.name}
              </Badge>
            )}
          </div>

          {plan && usage ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <UsageBar label="Clicks this month" used={usage.clicks} max={plan.maxClicksPerMonth} />
              <UsageBar label="Smart links" used={usage.smartLinks} max={plan.maxSmartLinks} />
              <UsageBar label="Team members" used={teamUsed} max={plan.maxTeamMembers} />
              <UsageBar label="Instagram DMs" used={usage.dms.instagram} max={plan.dmMonthlyLimit} />
              <UsageBar label="Twitter DMs" used={usage.dms.twitter} max={plan.dmMonthlyLimit} />
              <UsageBar
                label="YouTube channels"
                used={usage.accountsByPlatform?.YOUTUBE ?? usage.accountsByPlatform?.youtube ?? 0}
                max={plan.maxYoutube}
              />
            </div>
          ) : (
            <p className="py-4 text-center text-sm text-[var(--foreground)]/50">Loading plan…</p>
          )}
        </CardContent>
      </Card>

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardContent className="p-6">
          <h3 className="mb-5 flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
            <Users size={18} className="text-emerald-500" />
            Team Members
          </h3>

          <div className="mb-5 flex flex-wrap items-center gap-3">
            <Input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teammate@email.com"
              className="max-w-xs"
              type="email"
              onKeyDown={(e) => e.key === 'Enter' && handleInvite()}
            />
            <Button onClick={handleInvite} disabled={busy || !email.trim()}>
              <Plus size={16} className="mr-1" /> Invite
            </Button>
            {error && <span className="text-xs text-rose-500">{error}</span>}
          </div>

          <div className="space-y-2">
            {members.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-md border border-[var(--border)]/60 px-3 py-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {ROLE_ICON[m.role]}
                  <span className="truncate text-sm font-medium text-[var(--foreground)]">{m.name || m.email}</span>
                  <span className="truncate text-xs text-[var(--foreground)]/50">{m.email}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant="outline" className="text-[10px]">{m.role}</Badge>
                  {m.role !== 'OWNER' && (
                    <Button variant="ghost" size="sm" onClick={() => handleRemove(m.id)} disabled={busy}>
                      <Trash2 size={14} className="text-rose-500" />
                    </Button>
                  )}
                </div>
              </div>
            ))}

            {invites.map((i) => (
              <div
                key={i.id}
                className="flex items-center justify-between rounded-md border border-dashed border-[var(--border)] px-3 py-2"
              >
                <span className="truncate text-sm text-[var(--foreground)]/70">{i.email}</span>
                <Badge variant="secondary" className="text-[10px]">Pending · {i.role}</Badge>
              </div>
            ))}

            {members.length === 0 && invites.length === 0 && (
              <p className="py-4 text-center text-sm text-[var(--foreground)]/50">No team members yet.</p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
