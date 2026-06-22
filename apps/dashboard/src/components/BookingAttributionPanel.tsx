'use client';

import React, { useEffect, useState } from 'react';
import {
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Copy,
  ExternalLink,
  HelpCircle,
  Phone,
  Zap,
} from 'lucide-react';
import {
  VideoPerformanceMetric,
  WorkspaceFunnelSummary,
  getVideoPerformance,
  currentWorkspace,
} from '../lib/api';
import { useWorkspaceStore } from '../lib/workspace-store';
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3001';

// Built per-render with the active workspace slug so the copy-paste webhook URLs
// always target the user's current workspace.
function buildCalendarProviders(workspace: string) {
  return [
  {
    name: 'Calendly',
    logo: '/logos/calendly.png',
    slug: 'calendly',
    steps: [
      'Open Calendly → Integrations → Webhooks',
      'Create a new webhook',
      `Set URL to: ${API_BASE}/webhooks/${workspace}/calendly`,
      'Select events: invitee.created',
      'In your Calendly event type, add a "hidden field" named t1o1_smart_link_id',
      'SmartLinks automatically append ?t1o1_smart_link_id=... when clicked',
    ],
    docsUrl: 'https://help.calendly.com/hc/en-us/articles/223195488',
  },
  {
    name: 'Cal.com',
    logo: '/logos/cal.svg',
    slug: 'cal',
    steps: [
      'Go to Settings → Developer → Webhooks',
      'Add a new webhook',
      `Set URL to: ${API_BASE}/webhooks/${workspace}/cal`,
      'Enable: BOOKING_CREATED',
      'SmartLinks pass t1o1_smart_link_id in the booking metadata via the redirect URL',
    ],
    docsUrl: 'https://cal.com/docs/core-features/webhooks',
  },
  {
    name: 'GoHighLevel',
    logo: '/logos/gohighlevel.png',
    slug: 'gohighlevel',
    steps: [
      'In GHL, go to Settings → Integrations → Webhooks',
      'Create a Workflow with a webhook trigger action',
      `Set webhook URL to: ${API_BASE}/webhooks/${workspace}/gohighlevel`,
      'Include t1o1_smart_link_id as a custom field on your forms/funnels',
      'GHL funnels can auto-pass UTM/query params from the SmartLink URL',
    ],
    docsUrl: 'https://help.gohighlevel.com/support/solutions/articles/48001207048',
  },
  {
    name: 'iClosed',
    logo: '/logos/iclosed.svg',
    slug: 'iclosed',
    steps: [
      'In iClosed, go to Integrations → Webhooks',
      `Set webhook URL to: ${API_BASE}/webhooks/${workspace}/iclosed`,
      'Map the t1o1_smart_link_id field from your booking form',
      'Enable: appointment.booked',
    ],
    docsUrl: 'https://iclosed.io',
  },
  {
    name: 'Acuity / Squarespace',
    logo: null,
    slug: 'acuity',
    steps: [
      'Go to Business Settings → Integrations → Webhooks',
      `Set webhook URL to: ${API_BASE}/webhooks/${workspace}/acuity`,
      'Select trigger: scheduled (appointment created)',
      'Pass t1o1_smart_link_id via hidden intake form field',
    ],
    docsUrl: 'https://help.acuityscheduling.com/hc/en-us/articles/219149547',
  },
  ];
}

function useCopy(timeout = 1500) {
  const [copied, setCopied] = useState(false);
  const copy = (text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), timeout);
    });
  };
  return { copied, copy };
}

function WebhookUrlCopy({ url }: { url: string }) {
  const { copied, copy } = useCopy();
  return (
    <div className="mt-2 flex items-center gap-2 rounded-lg bg-[var(--background)] border border-[var(--border)] px-3 py-1.5">
      <code className="flex-1 overflow-x-auto text-xs text-[var(--foreground)]/70 font-mono">{url}</code>
      <Button
        variant="ghost"
        size="sm"
        className="gap-1 border border-[var(--border)] h-7 px-2"
        onClick={() => copy(url)}
      >
        {copied ? <CheckCircle2 size={13} className="text-emerald-600" /> : <Copy size={13} />}
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

function TopBookingVideos({ videos }: { videos: VideoPerformanceMetric[] }) {
  const sorted = [...videos]
    .filter((v) => v.totalBookings > 0 || v.totalConversions > 0)
    .sort((a, b) => b.totalBookings - a.totalBookings)
    .slice(0, 5);

  if (sorted.length === 0) return null;

  return (
    <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
      <CardContent className="p-6">
        <h4 className="mb-4 flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
          <CalendarCheck size={16} className="text-amber-500" />
          Top Booking Sources
        </h4>
        <div className="space-y-3">
          {sorted.map((video) => (
            <div key={video.contentId} className="flex items-center gap-3 border-b border-[var(--border)]/30 pb-2 last:border-0 last:pb-0">
              <div className="flex-1 min-w-0">
                <a
                  href={`https://youtube.com/watch?v=${video.videoId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="line-clamp-1 text-sm font-bold text-[var(--foreground)] hover:text-[var(--primary)] hover:underline flex items-center gap-1"
                >
                  {video.title}
                  <ExternalLink size={12} className="shrink-0 opacity-40" />
                </a>
                <div className="text-xs text-[var(--foreground)]/50">
                  {video.ageDays != null ? `${video.ageDays}d old` : ''} · {video.views.toLocaleString()} views
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-lg font-black text-amber-600 tabular-nums">{video.totalBookings}</div>
                <div className="text-[10px] text-[var(--foreground)]/40 uppercase tracking-wider font-bold">bookings</div>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-sm font-bold text-[var(--foreground)]/70 tabular-nums">
                  {video.bookingRate > 0 ? `${video.bookingRate.toFixed(2)}%` : '—'}
                </div>
                <div className="text-[10px] text-[var(--foreground)]/40 uppercase tracking-wider font-bold">of views</div>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export default function BookingAttributionPanel() {
  const [videos, setVideos] = useState<VideoPerformanceMetric[]>([]);
  const [funnel, setFunnel] = useState<WorkspaceFunnelSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeProvider, setActiveProvider] = useState<string | null>(null);
  const workspace = useWorkspaceStore((s) => s.activeSlug) ?? currentWorkspace();
  const calendarProviders = buildCalendarProviders(workspace);

  useEffect(() => {
    let cancelled = false;
    getVideoPerformance().then((result) => {
      if (!cancelled && result) {
        setVideos(result.videos);
        setFunnel(result.funnel);
      }
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  const hasBookings = (funnel?.totalBookings ?? 0) > 0;

  return (
    <div className="space-y-4">
      {/* Header stats */}
      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardContent className="p-6">
          <h3 className="mb-4 flex items-center gap-2 font-bold text-[var(--foreground)]">
            <Phone size={18} className="text-amber-500" />
            Booking Attribution
          </h3>

          {loading ? (
            <div className="flex h-16 items-center justify-center">
              <span className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--primary)]" />
            </div>
          ) : hasBookings ? (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="text-center p-3 rounded-lg border border-[var(--border)] bg-[var(--background)]">
                <div className="text-2xl font-black text-amber-600 tabular-nums">{funnel?.totalBookings ?? 0}</div>
                <div className="text-xs text-[var(--foreground)]/50 font-medium">Total bookings</div>
              </div>
              <div className="text-center p-3 rounded-lg border border-[var(--border)] bg-[var(--background)]">
                <div className="text-2xl font-black text-emerald-600 tabular-nums">{funnel?.recentBookings ?? 0}</div>
                <div className="text-xs text-[var(--foreground)]/50 font-medium">Last 30 days</div>
              </div>
              <div className="text-center p-3 rounded-lg border border-[var(--border)] bg-[var(--background)]">
                <div className="text-2xl font-black text-[var(--foreground)] tabular-nums">
                  {funnel?.clickToBookingRate ?? 0}%
                </div>
                <div className="text-xs text-[var(--foreground)]/50 font-medium">Click → booking</div>
              </div>
              <div className="text-center p-3 rounded-lg border border-[var(--border)] bg-[var(--background)]">
                <div className="text-2xl font-black text-[var(--foreground)] tabular-nums">
                  {funnel?.viewToClickRate ?? 0}%
                </div>
                <div className="text-xs text-[var(--foreground)]/50 font-medium">View → click (CTR)</div>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-amber-300 bg-amber-50/40 p-4 text-sm text-[var(--foreground)]/70">
              <div className="flex items-center gap-2 font-bold text-amber-700">
                <HelpCircle size={16} />
                <span>No bookings tracked yet.</span>
              </div>
              <p className="mt-1 ml-6 text-xs text-[var(--foreground)]/60">
                Connect your calendar tool below. Once set up, every booked call will be attributed to the
                YouTube video or SmartLink that drove the booking.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {!loading && hasBookings && <TopBookingVideos videos={videos} />}

      {/* Calendar integration setup */}
      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <div className="border-b border-[var(--border)]/60 px-6 py-4">
          <h3 className="flex items-center gap-2 font-bold text-[var(--foreground)]">
            <CalendarDays size={18} className="text-[var(--primary)]" />
            Calendar Integration Setup
          </h3>
          <p className="text-xs text-[var(--foreground)]/60 mt-1">
            Connect your booking tool to attribute every call booked back to the YouTube video or SmartLink that drove it.
          </p>
        </div>

        <div className="divide-y divide-[var(--border)]/40">
          {calendarProviders.map((provider) => (
            <div key={provider.name} className="px-6 py-4">
              <button
                className="flex w-full items-center justify-between text-left hover:opacity-85 transition-opacity"
                onClick={() => setActiveProvider(activeProvider === provider.name ? null : provider.name)}
              >
                <div className="flex items-center gap-3">
                  {provider.logo ? (
                    <img
                      src={provider.logo}
                      alt={provider.name}
                      className="h-6 w-6 rounded object-contain border border-[var(--border)]/50"
                      loading="lazy"
                    />
                  ) : (
                    <CalendarDays size={20} className="text-[var(--foreground)]/40" />
                  )}
                  <span className="font-bold text-sm text-[var(--foreground)]">{provider.name}</span>
                </div>
                <Zap
                  size={16}
                  className={`transition-colors ${activeProvider === provider.name ? 'text-[var(--primary)]' : 'text-[var(--foreground)]/30'}`}
                />
              </button>

              {activeProvider === provider.name && (
                <div className="mt-4 space-y-4">
                  <ol className="ml-2 space-y-2 text-xs text-[var(--foreground)]/70">
                    {provider.steps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary)]/10 text-[10px] font-bold text-[var(--primary)] border border-[var(--primary)]/20">
                          {idx + 1}
                        </span>
                        <span className="leading-relaxed mt-0.5">{step}</span>
                      </li>
                    ))}
                  </ol>
                  <div>
                    <p className="text-[10px] font-bold text-[var(--foreground)]/40 uppercase tracking-wider">Webhook URL</p>
                    <WebhookUrlCopy
                      url={`${API_BASE}/webhooks/${workspace}/${provider.slug}`}
                    />
                  </div>
                  <a
                    href={provider.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[var(--primary)] font-semibold hover:underline"
                  >
                    <ExternalLink size={12} /> Provider docs
                  </a>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="border-t border-[var(--border)]/60 px-6 py-4 bg-[var(--background)]/30">
          <p className="text-xs text-[var(--foreground)]/50 leading-relaxed">
            <span className="font-bold text-[var(--foreground)]">How attribution works:</span> When someone clicks a SmartLink on your video,
            we pass <code className="rounded bg-[var(--background)] border border-[var(--border)]/50 px-1.5 py-0.5 font-mono text-[10px]">t1o1_smart_link_id</code> as a URL parameter.
            Your booking tool passes it back in the webhook. We match the booking to the video automatically.
          </p>
        </div>
      </Card>
    </div>
  );
}
