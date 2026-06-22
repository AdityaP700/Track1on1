'use client';

import Link from 'next/link';
import { useUser, UserProfile } from '@clerk/nextjs';
import { Calendar, CheckCircle2, CreditCard, Database, Link2, Plug, Shield, UserCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

const setupItems = [
  { label: 'Integrations', href: '/dashboard/integrations', detail: 'Connect Stripe, HubSpot, Slack, Calendly, and webhooks.', icon: <Plug size={16} /> },
  { label: 'YouTube Tracking', href: '/dashboard/youtube', detail: 'Create tracking links and update video descriptions.', icon: <Link2 size={16} /> },
  { label: 'Customer Journeys', href: '/dashboard/journeys', detail: 'Inspect the breadcrumb trail from click to sale.', icon: <Database size={16} /> },
];

export default function ProfilePage() {
  const { user, isLoaded } = useUser();
  const email = user?.primaryEmailAddress?.emailAddress ?? 'Not available';
  const createdAt = user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : 'Not available';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold tracking-tight text-[var(--foreground)]">Profile & Workspace</h2>
        <p className="text-sm text-[var(--foreground)]/60">
          Manage your account, workspace setup, and the attribution pipeline for your creator brand.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm lg:col-span-2">
          <CardHeader className="border-b border-[var(--border)]">
            <CardTitle className="flex items-center gap-2 text-sm font-bold">
              <UserCircle size={16} />
              Account
            </CardTitle>
            <CardDescription className="text-xs">Signed-in user details from Clerk</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--background)]">
                {user?.imageUrl ? (
                  <img src={user.imageUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <UserCircle size={28} className="text-[var(--foreground)]/40" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="truncate text-lg font-black text-[var(--foreground)]">
                    {isLoaded ? (user?.fullName || user?.username || 'Track 1ON1 User') : 'Loading...'}
                  </h3>
                  <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700">Creator Tier</Badge>
                </div>
                <p className="mt-1 text-sm text-[var(--foreground)]/60">{email}</p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--foreground)]/40">
                  <Calendar size={12} />
                  Joined
                </div>
                <div className="text-sm font-bold text-[var(--foreground)]">{createdAt}</div>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--foreground)]/40">
                  <Shield size={12} />
                  Security
                </div>
                <div className="text-sm font-bold text-[var(--foreground)]">Clerk managed</div>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--foreground)]/40">
                  <CreditCard size={12} />
                  Billing
                </div>
                <div className="text-sm font-bold text-[var(--foreground)]">Creator Tier</div>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardHeader className="border-b border-[var(--border)]">
            <CardTitle className="text-sm font-bold">Workspace</CardTitle>
            <CardDescription className="text-xs">Current workspace</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 p-5">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--foreground)]/40">Workspace</div>
              <div className="mt-1 text-lg font-black text-[var(--foreground)]">My Workspace</div>
              <div className="mt-1 text-xs text-[var(--foreground)]/55">Revenue Intelligence OS</div>
            </div>
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
              <span>Ready for attribution once SmartLinks, script, and conversion webhooks are connected.</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardHeader className="border-b border-[var(--border)]">
          <CardTitle className="text-sm font-bold">Setup Shortcuts</CardTitle>
          <CardDescription className="text-xs">The fastest path from login to attributed revenue</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 p-5 md:grid-cols-3">
          {setupItems.map((item) => (
            <Link key={item.label} href={item.href} className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-4 transition-colors hover:bg-[var(--sidebar-accent)]/40">
              <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--card)] text-[var(--primary)]">
                {item.icon}
              </div>
              <h3 className="text-sm font-bold text-[var(--foreground)]">{item.label}</h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--foreground)]/55">{item.detail}</p>
            </Link>
          ))}
        </CardContent>
      </Card>

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardHeader className="border-b border-[var(--border)]">
          <CardTitle className="text-sm font-bold">Account Settings</CardTitle>
          <CardDescription className="text-xs">Edit profile, email, password, and connected login methods</CardDescription>
        </CardHeader>
        <CardContent className="p-5">
          <UserProfile routing="hash" />
        </CardContent>
      </Card>
    </div>
  );
}
