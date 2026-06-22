'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  CirclePlay,
  Copy,
  ExternalLink,
  Eye,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  TextCursorInput,
  Wrench,
  X,
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  bulkReplaceYouTubeDescriptions,
  createYouTubeSmartLink,
  disconnectYouTube,
  getYouTubeDashboard,
  getSocialConnectUrl,
  selectYouTubeAccount,
  syncSocialAccounts,
  getYouTubeStatus,
  syncYouTubeComments,
  syncYouTubeMetadata,
  type YouTubeSmartLinkInfo,
  type YouTubeStatusInfo,
  type YouTubeVideoInfo,
} from '@/lib/api';

const UI_FONT = 'var(--font-geist), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

function compactNumber(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`;
  return String(value);
}

function formatAge(value: string | null) {
  if (!value) return 'unknown date';
  const published = new Date(value).getTime();
  if (!Number.isFinite(published)) return 'unknown date';
  const days = Math.max(0, Math.floor((Date.now() - published) / 86_400_000));
  if (days === 0) return 'today';
  if (days === 1) return '1 day ago';
  if (days < 30) return `${days} days ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

function formatDuration(seconds: number) {
  const safe = Math.max(0, seconds || 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

async function copyToClipboard(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

export default function YoutubeTrackingPage() {
  const [videos, setVideos] = useState<YouTubeVideoInfo[]>([]);
  const [status, setStatus] = useState<YouTubeStatusInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [accountPickerOpen, setAccountPickerOpen] = useState(false);
  const [search, setSearch] = useState('');

  async function load() {
    setLoading(true);
    const [dashboard, nextStatus] = await Promise.all([getYouTubeDashboard(), getYouTubeStatus()]);
    setVideos(dashboard.videos ?? []);
    setStatus(nextStatus);
    setLoading(false);
  }

  const youtubeConnected = Boolean(status?.youtubeOAuth?.connected);
  const hasConnectedChannel = youtubeConnected && (status?.realConnectedSources ?? 0) > 0;
  const connectedAccount = status?.youtubeOAuth?.accounts?.[0] ?? null;
  const availableAccounts = status?.youtubeOAuth?.availableAccounts ?? status?.youtubeOAuth?.accounts ?? [];
  const selectedAccountIds = status?.youtubeOAuth?.selectedAccountIds ?? [];
  const hasMultipleAvailableAccounts = availableAccounts.length > 1;
  const connectedName = connectedAccount?.displayName || connectedAccount?.username || status?.sources?.[0]?.displayName || 'YouTube channel';
  const connectedHandle = connectedAccount?.handle || connectedAccount?.username || null;
  const visibleVideos = useMemo(() => (hasConnectedChannel ? videos : []), [hasConnectedChannel, videos]);

  const filteredVideos = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return visibleVideos;
    return visibleVideos.filter((video) => video.title.toLowerCase().includes(q) || video.videoId.toLowerCase().includes(q));
  }, [visibleVideos, search]);

  const totals = useMemo(() => ({
    views: visibleVideos.reduce((sum, video) => sum + video.views, 0),
    clicks: visibleVideos.reduce((sum, video) => sum + video.clicks, 0),
    leads: visibleVideos.reduce((sum, video) => sum + video.leads, 0),
    revenue: visibleVideos.reduce((sum, video) => sum + video.revenue, 0),
  }), [visibleVideos]);

  async function runCommentSync() {
    setWorking('comments');
    setMessage(null);
    const result = await syncYouTubeComments({ includeReplies: true });
    setMessage(result.message);
    await load();
    setWorking(null);
  }

  async function connectYouTube() {
    setWorking('connect');
    setMessage(null);
    const returnTo = `${window.location.origin}/dashboard/integrations/callback?social=youtube&returnTo=/dashboard/youtube`;
    const result = await getSocialConnectUrl('youtube', returnTo);
    if (result?.url) {
      const popup = window.open(result.url, 'youtube-connect', 'width=640,height=780');
      if (!popup) window.location.assign(result.url);
      setMessage('Finish connecting YouTube, then this page will sync the connected account.');
      setWorking(null);
      return;
    }
    setMessage(result?.error ?? 'Could not start YouTube connection. Check the social connection configuration.');
    setWorking(null);
  }

  async function disconnectConnectedYouTube() {
    setWorking('disconnect');
    setMessage(null);
    const result = await disconnectYouTube(false);
    if (result?.success) {
      const errorCount = result.socialDisconnectErrors?.length ?? 0;
      setMessage(errorCount > 0
        ? 'Disconnected locally. Reconnect and select the right channel.'
        : 'YouTube disconnected. Connect again and select the channel you want to track.');
      setDisconnectOpen(false);
      await load();
    } else {
      setMessage('Could not disconnect YouTube. Try again.');
    }
    setWorking(null);
  }

  async function selectConnectedYouTubeAccount(accountId: string) {
    setWorking(`select:${accountId}`);
    setMessage(null);
    const result = await selectYouTubeAccount({ accountId, importVideos: true, maxResults: 25 });
    setMessage(result.message);
    if (result.success) setAccountPickerOpen(false);
    await load();
    setWorking(null);
  }

  const syncAccountsAndVideos = useCallback(async () => {
    setWorking('sync');
    setMessage(null);
    await syncSocialAccounts().catch(() => null);
    const nextStatus = await getYouTubeStatus();
    const nextAvailableAccounts = nextStatus.youtubeOAuth?.availableAccounts ?? nextStatus.youtubeOAuth?.accounts ?? [];
    const needsSelection = Boolean(nextStatus.youtubeOAuth?.selectionRequired || nextAvailableAccounts.length > 1);
    if (needsSelection) {
      setStatus(nextStatus);
      setMessage('Choose the YouTube channel you want to track.');
      setAccountPickerOpen(true);
      setWorking(null);
      return;
    }
    const result = await syncYouTubeMetadata();
    setMessage(result.message);
    await load();
    setWorking(null);
  }, []);

  useEffect(() => {
    let active = true;
    const loadInitial = async () => {
      const [dashboard, nextStatus] = await Promise.all([getYouTubeDashboard(), getYouTubeStatus()]);
      if (!active) return;
      setVideos(dashboard.videos ?? []);
      setStatus(nextStatus);
      setLoading(false);
    };
    void loadInitial();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: string; platform?: string } | null;
      if (data?.type === 't1o1:social-connected' && data.platform === 'youtube') {
        void syncAccountsAndVideos();
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [syncAccountsAndVideos]);

  return (
    <div className="mx-auto max-w-[1440px] px-6 py-6" onClick={() => setToolsOpen(false)}>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight" style={{ color: 'var(--ef-text)' }}>
            Youtube tracking
          </h1>
          <p className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
            Track videos, generate SmartLinks, sync comments, and update descriptions from connected channels.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={connectYouTube}
            disabled={working === 'connect'}
            className="inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold"
            style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
          >
            {working === 'connect' ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
            Connect YouTube
          </button>
          {youtubeConnected && (
            <button
              type="button"
              onClick={() => setDisconnectOpen(true)}
              disabled={working === 'disconnect'}
              className="inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold"
              style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
            >
              {working === 'disconnect' ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
              Disconnect
            </button>
          )}
          {youtubeConnected && hasMultipleAvailableAccounts && (
            <button
              type="button"
              onClick={() => setAccountPickerOpen(true)}
              disabled={working?.startsWith('select:')}
              className="inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold"
              style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
            >
              <Settings2 size={15} />
              Choose channel
            </button>
          )}
          <div className="relative">
            <button
              type="button"
              onClick={(event) => { event.stopPropagation(); setToolsOpen((open) => !open); }}
              className="inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold"
              style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
            >
              <Wrench size={14} /> Tools <ChevronDown size={14} />
            </button>
            {toolsOpen && (
              <div
                className="absolute right-0 z-30 mt-2 w-[268px] overflow-hidden rounded-xl border p-1 shadow-2xl"
                style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}
                onClick={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => { setToolsOpen(false); setBulkOpen(true); }}
                  disabled={!hasConnectedChannel || filteredVideos.length === 0}
                  className="flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left transition-colors hover:bg-[var(--ef-card-hover)]"
                >
                  <TextCursorInput size={18} className="mt-0.5 shrink-0" style={{ color: 'var(--ef-text-dim)' }} />
                  <span>
                    <span className="block text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>Bulk URL swap</span>
                    <span className="mt-0.5 block text-[12px] leading-4" style={{ color: 'var(--ef-text-dim)' }}>Replace URLs with SmartLinks</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={runCommentSync}
                  disabled={working === 'comments'}
                  className="flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left transition-colors hover:bg-[var(--ef-card-hover)] disabled:opacity-60"
                >
                  {working === 'comments' ? <Loader2 size={18} className="mt-0.5 animate-spin" /> : <CirclePlay size={18} className="mt-0.5" />}
                  <span>
                    <span className="block text-[14px] font-semibold" style={{ color: 'var(--ef-text)' }}>Sync comments</span>
                    <span className="mt-0.5 block text-[12px] leading-4" style={{ color: 'var(--ef-text-dim)' }}>Queue comment and reply sync for leads</span>
                  </span>
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={syncAccountsAndVideos}
            disabled={working === 'sync'}
            className="inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold"
            style={{ background: 'var(--ef-text)', color: 'var(--ef-bg)' }}
          >
            {working === 'sync' ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
            Refresh videos
          </button>
        </div>
      </div>

      {message && (
        <div className="mb-5 rounded-lg border px-4 py-3 text-[13px]" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}>
          {message}
        </div>
      )}

      <section className="grid gap-4 lg:grid-cols-4">
        <Metric label="Connected channels" value={status?.realConnectedSources ?? 0} detail={hasConnectedChannel ? `${status?.trackedVideos ?? visibleVideos.length} tracked videos` : 'connect YouTube to load videos'} />
        <Metric label="Views" value={compactNumber(totals.views)} detail="from synced metadata" />
        <Metric label="SmartLink clicks" value={compactNumber(totals.clicks)} detail={`${compactNumber(totals.leads)} conversions`} />
        <Metric label="Revenue" value={`$${compactNumber(totals.revenue)}`} detail={status?.clickhouseStatus === 'ok' ? 'live attribution' : 'ClickHouse unavailable'} />
      </section>

      <section className="mt-5 overflow-hidden rounded-xl border" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3" style={{ borderColor: 'var(--ef-border)' }}>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {youtubeConnected ? (
              <span className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-semibold" style={{ background: 'rgba(34,197,94,0.12)', color: '#22c55e' }}>
                <CheckCircle2 size={13} /> YouTube connected
              </span>
            ) : (
              <button
                type="button"
                onClick={connectYouTube}
                disabled={working === 'connect'}
                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-semibold disabled:opacity-60"
                style={{ background: 'rgba(245,158,11,0.12)', color: '#f59e0b' }}
              >
                {working === 'connect' ? <Loader2 size={13} className="animate-spin" /> : <AlertCircle size={13} />}
                Connect YouTube
              </button>
            )}
            <span className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px]" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>
              <Calendar size={13} /> Last sync {status?.latestVideoSyncedAt ? formatAge(status.latestVideoSyncedAt) : 'never'}
            </span>
            {youtubeConnected && (
              <span className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px]" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>
                {connectedName}{connectedHandle ? ` (@${connectedHandle.replace(/^@/, '')})` : ''}
              </span>
            )}
            {hasMultipleAvailableAccounts && (
              <button
                type="button"
                onClick={() => setAccountPickerOpen(true)}
                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-semibold"
                style={{ background: 'rgba(37,99,235,0.10)', color: '#2563eb' }}
              >
                <Settings2 size={13} /> {availableAccounts.length} channels available
              </button>
            )}
          </div>
          <div className="flex h-9 min-w-[280px] items-center gap-2 rounded-lg border px-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg)' }}>
            <Search size={14} style={{ color: 'var(--ef-text-faint)' }} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search videos..."
              className="w-full bg-transparent text-[13px] outline-none"
              style={{ color: 'var(--ef-text)' }}
            />
          </div>
        </div>

        {loading ? (
          <div className="grid min-h-[260px] place-items-center" style={{ color: 'var(--ef-text-dim)' }}>
            <Loader2 className="animate-spin" size={24} />
          </div>
        ) : !youtubeConnected ? (
          <div className="px-6 py-12 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>
              <CirclePlay size={22} />
            </div>
            <h2 className="mt-4 text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>Connect YouTube to load your videos</h2>
            <p className="mx-auto mt-1 max-w-[520px] text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
              Videos appear here only after the workspace has a connected YouTube account. After connecting, refresh pulls real channel videos.
            </p>
            <button
              type="button"
              onClick={connectYouTube}
              disabled={working === 'connect'}
              className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold"
              style={{ background: 'var(--ef-text)', color: 'var(--ef-bg)' }}
            >
              {working === 'connect' ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
              Connect YouTube
            </button>
          </div>
        ) : !hasConnectedChannel ? (
          <div className="px-6 py-12 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>
              <RefreshCw size={22} />
            </div>
            <h2 className="mt-4 text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>YouTube is connected, videos are not synced yet</h2>
            <p className="mx-auto mt-1 max-w-[560px] text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
              Refresh videos to sync the connected channel. If this stays empty, disconnect and reconnect the YouTube channel you want to track.
            </p>
            <button
              type="button"
              onClick={syncAccountsAndVideos}
              disabled={working === 'sync'}
              className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold"
              style={{ background: 'var(--ef-text)', color: 'var(--ef-bg)' }}
            >
              {working === 'sync' ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
              Refresh videos
            </button>
          </div>
        ) : filteredVideos.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text-dim)' }}>
              <RefreshCw size={22} />
            </div>
            <h2 className="mt-4 text-[16px] font-semibold" style={{ color: 'var(--ef-text)' }}>No public videos found</h2>
            <p className="mx-auto mt-1 max-w-[520px] text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
              The selected channel is {connectedName}{connectedHandle ? ` (@${connectedHandle.replace(/^@/, '')})` : ''}. YouTube returned 0 public uploads for this channel.{hasMultipleAvailableAccounts ? ' Choose a different channel if this is not the one you want to track.' : ' Disconnect and reconnect if you selected the wrong channel.'}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {hasMultipleAvailableAccounts && (
                <button
                  type="button"
                  onClick={() => setAccountPickerOpen(true)}
                  className="inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold"
                  style={{ background: 'var(--ef-text)', color: 'var(--ef-bg)' }}
                >
                  <Settings2 size={15} />
                  Choose channel
                </button>
              )}
              <button
                type="button"
                onClick={syncAccountsAndVideos}
                disabled={working === 'sync'}
                className="inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold"
                style={{ background: hasMultipleAvailableAccounts ? 'var(--ef-card)' : 'var(--ef-text)', color: hasMultipleAvailableAccounts ? 'var(--ef-text)' : 'var(--ef-bg)', border: hasMultipleAvailableAccounts ? '1px solid var(--ef-border)' : undefined }}
              >
                {working === 'sync' ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                Refresh videos
              </button>
              <button
                type="button"
                onClick={() => setDisconnectOpen(true)}
                disabled={working === 'disconnect'}
                className="inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-[13px] font-semibold"
                style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
              >
                {working === 'disconnect' ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                Disconnect channel
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-5 p-4 sm:grid-cols-2 xl:grid-cols-4">
            {filteredVideos.map((video) => (
              <VideoCard key={video.videoId} video={video} />
            ))}
          </div>
        )}
      </section>

      <BulkUpdateModal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        videos={filteredVideos}
        onDone={async (nextMessage) => {
          setMessage(nextMessage);
          await load();
        }}
      />
      <Dialog open={accountPickerOpen} onOpenChange={setAccountPickerOpen}>
        <DialogContent
          showCloseButton={false}
          className="dashboard-dialog-theme max-w-none border p-0"
          style={{ width: 'min(720px, calc(100vw - 48px))', borderColor: 'var(--modal-border-strong)', background: 'var(--modal-bg)', color: 'var(--modal-text)', fontFamily: UI_FONT, boxShadow: 'var(--modal-shadow)' }}
        >
          <div className="flex items-start justify-between gap-4 px-6 pb-4 pt-6">
            <DialogHeader className="gap-1">
              <DialogTitle className="text-[20px] font-semibold" style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}>
                Choose YouTube channel
              </DialogTitle>
              <DialogDescription className="text-[13px] leading-5" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>
                Select the channel this workspace should track. Your plan allows {status?.channelLimit ?? 'multiple'} active YouTube channel{status?.channelLimit === 1 ? '' : 's'}.
              </DialogDescription>
            </DialogHeader>
            <button type="button" onClick={() => setAccountPickerOpen(false)} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-[var(--modal-panel-hover)]" style={{ color: 'var(--modal-text-dim)' }} aria-label="Close">
              <X size={17} />
            </button>
          </div>
          <div className="space-y-3 px-6 pb-6">
            {availableAccounts.length === 0 ? (
              <div className="rounded-xl border p-4 text-[13px] leading-5" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)', color: 'var(--modal-text-dim)' }}>
                No YouTube channels were returned by the connection. Reconnect YouTube and make sure the target channel is selected during Google authorization.
              </div>
            ) : (
              availableAccounts.map((account) => {
                const handle = account.handle || account.username || null;
                const title = account.displayName || account.username || account.accountId;
                const isSelected = selectedAccountIds.includes(account.accountId) || connectedAccount?.accountId === account.accountId;
                const isWorking = working === `select:${account.accountId}`;
                return (
                  <div
                    key={account.accountId}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
                    style={{ borderColor: isSelected ? '#22c55e' : 'var(--modal-border)', background: isSelected ? 'rgba(34,197,94,0.08)' : 'var(--modal-panel-soft)' }}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="truncate text-[15px] font-semibold" style={{ color: 'var(--modal-text)' }}>{title}</div>
                        {isSelected && (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'rgba(34,197,94,0.14)', color: '#22c55e' }}>
                            <CheckCircle2 size={12} /> Selected
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-[12px]" style={{ color: 'var(--modal-text-dim)' }}>
                        {handle ? `@${handle.replace(/^@/, '')}` : 'No handle returned'} · {account.channelId || 'channel id will be resolved after selection'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => selectConnectedYouTubeAccount(account.accountId)}
                      disabled={isWorking || isSelected}
                      className="inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold disabled:opacity-60"
                      style={{ background: isSelected ? 'var(--modal-panel-hover)' : 'var(--modal-text)', color: isSelected ? 'var(--modal-text-dim)' : 'var(--modal-bg)' }}
                    >
                      {isWorking ? <Loader2 size={14} className="animate-spin" /> : <Settings2 size={14} />}
                      {isSelected ? 'Selected' : 'Use this channel'}
                    </button>
                  </div>
                );
              })
            )}
          </div>
          <div className="flex items-center justify-end gap-3 border-t px-6 py-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)' }}>
            <button type="button" onClick={() => setAccountPickerOpen(false)} className="h-10 rounded-lg border px-4 text-[13px] font-semibold" style={{ borderColor: 'var(--modal-border)', color: 'var(--modal-text)' }}>Close</button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={disconnectOpen} onOpenChange={setDisconnectOpen}>
        <DialogContent
          showCloseButton={false}
          className="dashboard-dialog-theme max-w-none border p-0"
          style={{ width: 'min(520px, calc(100vw - 48px))', borderColor: 'var(--modal-border-strong)', background: 'var(--modal-bg)', color: 'var(--modal-text)', fontFamily: UI_FONT, boxShadow: 'var(--modal-shadow)' }}
        >
          <div className="flex items-start justify-between gap-4 px-6 pb-4 pt-6">
            <DialogHeader className="gap-1">
              <DialogTitle className="text-[20px] font-semibold" style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}>
                Disconnect YouTube
              </DialogTitle>
              <DialogDescription className="text-[13px] leading-5" style={{ color: 'var(--modal-text-dim)', fontFamily: UI_FONT }}>
                This removes {connectedName}{connectedHandle ? ` (@${connectedHandle.replace(/^@/, '')})` : ''} from this workspace so you can connect the correct channel.
              </DialogDescription>
            </DialogHeader>
            <button type="button" onClick={() => setDisconnectOpen(false)} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-[var(--modal-panel-hover)]" style={{ color: 'var(--modal-text-dim)' }} aria-label="Close">
              <X size={17} />
            </button>
          </div>
          <div className="px-6 pb-6">
            <div className="rounded-xl border p-4 text-[13px] leading-5" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)', color: 'var(--modal-text-dim)' }}>
              Existing YouTube rows are marked disconnected. Reconnect with the same Google account and choose the Track1on1 channel in the channel picker.
            </div>
          </div>
          <div className="flex items-center justify-end gap-3 border-t px-6 py-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)' }}>
            <button type="button" onClick={() => setDisconnectOpen(false)} className="h-10 rounded-lg border px-4 text-[13px] font-semibold" style={{ borderColor: 'var(--modal-border)', color: 'var(--modal-text)' }}>Cancel</button>
            <button type="button" onClick={disconnectConnectedYouTube} disabled={working === 'disconnect'} className="inline-flex h-10 items-center gap-2 rounded-lg px-5 text-[13px] font-semibold text-white disabled:opacity-60" style={{ background: '#dc2626' }}>
              {working === 'disconnect' ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
              Disconnect
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: React.ReactNode; detail: string }) {
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
      <div className="text-[12px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--ef-text-dim)' }}>{label}</div>
      <div className="mt-2 text-[26px] font-semibold" style={{ color: 'var(--ef-text)' }}>{value}</div>
      <div className="mt-1 text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>{detail}</div>
    </div>
  );
}

function VideoCard({ video }: { video: YouTubeVideoInfo }) {
  const [destinationOpen, setDestinationOpen] = useState(false);
  const [destination, setDestination] = useState('');
  const [smartLink, setSmartLink] = useState<YouTubeSmartLinkInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function createLink() {
    if (!destination.trim()) return;
    setBusy(true);
    const link = await createYouTubeSmartLink(video.videoId, { destination: destination.trim() });
    setSmartLink(link);
    setBusy(false);
  }

  return (
    <article className="group overflow-hidden rounded-xl border" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
      <div className="relative aspect-video overflow-hidden" style={{ background: 'var(--ef-bg-soft)' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={video.thumbnailUrl ?? `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/35" />
        <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-1 text-[12px] font-semibold text-white shadow-lg">
          <Eye size={12} /> {compactNumber(video.views)}
        </span>
        <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold text-white">
          {formatDuration(video.durationSec)}
        </span>
      </div>
      <div className="p-3">
        <h3 className="line-clamp-2 min-h-[40px] text-[14px] font-semibold leading-5" style={{ color: 'var(--ef-text)' }}>
          {video.title}
        </h3>
        <div className="mt-2 flex items-center justify-between gap-2 text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>
          <span>{compactNumber(video.commentCount)} comments · {formatAge(video.publishedAt)}</span>
          {video.url && (
            <a href={video.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold">
              Open <ExternalLink size={12} />
            </a>
          )}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[12px]">
          <SmallStat label="Clicks" value={compactNumber(video.clicks)} />
          <SmallStat label="Leads" value={compactNumber(video.leads)} />
          <SmallStat label="Revenue" value={`$${compactNumber(video.revenue)}`} />
        </div>

        {destinationOpen && (
          <div className="mt-3 rounded-lg border p-2" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
            <input
              value={destination}
              onChange={(event) => setDestination(event.target.value)}
              placeholder="Destination URL"
              className="h-9 w-full rounded-lg border bg-transparent px-3 text-[13px] outline-none"
              style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
            />
            <button
              type="button"
              onClick={createLink}
              disabled={busy || !destination.trim()}
              className="mt-2 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg text-[13px] font-semibold text-white disabled:opacity-60"
              style={{ background: '#111827' }}
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
              Generate SmartLink
            </button>
          </div>
        )}

        {smartLink && (
          <button
            type="button"
            onClick={async () => setCopied(await copyToClipboard(smartLink.trackingUrl))}
            className="mt-3 flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-[12px]"
            style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}
          >
            <span className="truncate">{smartLink.trackingUrl}</span>
            {copied ? <CheckCircle2 size={14} /> : <Copy size={14} />}
          </button>
        )}

        {!destinationOpen && (
          <button
            type="button"
            onClick={() => setDestinationOpen(true)}
            className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border text-[13px] font-semibold"
            style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text)' }}
          >
            <Link2 size={14} /> Create SmartLink
          </button>
        )}
      </div>
    </article>
  );
}

function SmallStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg px-2 py-2" style={{ background: 'var(--ef-bg-soft)' }}>
      <div className="font-semibold" style={{ color: 'var(--ef-text)' }}>{value}</div>
      <div style={{ color: 'var(--ef-text-dim)' }}>{label}</div>
    </div>
  );
}

function BulkUpdateModal({
  open,
  onClose,
  videos,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  videos: YouTubeVideoInfo[];
  onDone: (message: string) => Promise<void>;
}) {
  const [url, setUrl] = useState('');
  const [matchHostname, setMatchHostname] = useState(false);
  const [preserveQuery, setPreserveQuery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setResult(null);
    const result = await bulkReplaceYouTubeDescriptions({
      videoIds: videos.map((video) => video.videoId),
      findUrl: url.trim(),
      matchHostname,
      preserveQuery,
    });
    setBusy(false);
    setResult(result.message);
    await onDone(result.message);
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="dashboard-dialog-theme flex max-h-[90vh] max-w-none flex-col overflow-hidden border p-0"
        style={{ width: 'min(760px, calc(100vw - 48px))', borderColor: 'var(--modal-border-strong)', background: 'var(--modal-bg)', color: 'var(--modal-text)', fontFamily: UI_FONT, boxShadow: 'var(--modal-shadow)' }}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 px-6 pb-4 pt-6">
          <DialogHeader className="gap-1">
            <DialogTitle className="text-[20px] font-semibold" style={{ color: 'var(--modal-text)', fontFamily: UI_FONT }}>
              Bulk Update Video Descriptions
            </DialogTitle>
            <DialogDescription className="sr-only">Create tracking links and update matching YouTube descriptions.</DialogDescription>
          </DialogHeader>
          <button type="button" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-[var(--modal-panel-hover)]" style={{ color: 'var(--modal-text-dim)' }} aria-label="Close">
            <X size={17} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
          <div className="mb-4 rounded-xl border p-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)' }}>
            <div className="flex items-center justify-between gap-3 text-[13px]" style={{ color: 'var(--modal-text)' }}>
              <span className="font-semibold">Updating videos in: All connected channels</span>
              <span style={{ color: 'var(--modal-text-dim)' }}>{videos.length} videos in scope</span>
            </div>
          </div>

          <div className="mb-4 rounded-xl border p-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
            <div className="text-[13px] font-semibold" style={{ color: 'var(--modal-text)' }}>How this works</div>
            <p className="mt-1 text-[13px] leading-5" style={{ color: 'var(--modal-text-dim)' }}>
              Find a URL in your video descriptions and swap it for a trackable SmartLink. If a matching video does not already have a SmartLink for that destination, one is created before the description is updated.
            </p>
          </div>

          <div className="mb-4 rounded-xl border p-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
            <div className="text-[13px] font-semibold" style={{ color: 'var(--modal-text)' }}>Flow type</div>
            <label className="mt-3 flex items-start gap-3">
              <input type="radio" checked readOnly className="mt-1" />
              <span>
                <span className="block text-[14px] font-semibold" style={{ color: 'var(--modal-text)' }}>Replace URLs</span>
                <span className="text-[12px]" style={{ color: 'var(--modal-text-dim)' }}>Find a specific URL in descriptions and swap it for a tracking link.</span>
              </span>
            </label>
            <label className="mt-3 flex items-start gap-3 opacity-50">
              <input type="radio" disabled className="mt-1" />
              <span>
                <span className="block text-[14px] font-semibold" style={{ color: 'var(--modal-text)' }}>Add Tracking Link</span>
                <span className="text-[12px]" style={{ color: 'var(--modal-text-dim)' }}>Coming after replacement is stable for all connected channels.</span>
              </span>
            </label>
          </div>

          <div className="rounded-lg border p-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
            <div className="text-[13px] font-semibold" style={{ color: 'var(--modal-text)' }}>URL to find</div>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--modal-text-dim)' }}>
              The URL the bulk run will look for in video descriptions.
            </p>
            <input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://form.typeform.com/to/..."
              className="mt-3 h-10 w-full rounded-lg border bg-transparent px-3 text-[13px] outline-none"
              style={{ borderColor: 'var(--modal-border)', color: 'var(--modal-text)' }}
            />
          </div>

          <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-lg border p-3" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
            <input type="checkbox" checked={matchHostname} onChange={(event) => setMatchHostname(event.target.checked)} className="mt-1" />
            <span>
              <span className="block text-[13px] font-semibold" style={{ color: 'var(--modal-text)' }}>Match hostname only</span>
              <span className="text-[12px]" style={{ color: 'var(--modal-text-dim)' }}>Useful when descriptions contain different paths under the same domain.</span>
            </span>
          </label>

          <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-lg border p-3" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel)' }}>
            <input type="checkbox" checked={preserveQuery} onChange={(event) => setPreserveQuery(event.target.checked)} className="mt-1" />
            <span>
              <span className="block text-[13px] font-semibold" style={{ color: 'var(--modal-text)' }}>Preserve original query strings</span>
              <span className="text-[12px]" style={{ color: 'var(--modal-text-dim)' }}>Only applies when hostname matching is enabled.</span>
            </span>
          </label>

          <div className="mt-4 rounded-lg border p-4 text-[13px]" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)', color: 'var(--modal-text-dim)' }}>
            Only videos whose current description contains this URL will be updated. Others are skipped.
          </div>

          {result && (
            <div className="mt-4 rounded-lg border p-4 text-[13px] font-semibold" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)', color: 'var(--modal-text)' }}>
              {result}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-3 border-t px-6 py-4" style={{ borderColor: 'var(--modal-border)', background: 'var(--modal-panel-soft)' }}>
          <button type="button" onClick={onClose} className="h-10 rounded-lg border px-4 text-[13px] font-semibold" style={{ borderColor: 'var(--modal-border)', color: 'var(--modal-text)' }}>Cancel</button>
          <button type="button" onClick={submit} disabled={busy || !url.trim() || videos.length === 0} className="inline-flex h-10 items-center gap-2 rounded-lg px-5 text-[13px] font-semibold text-white disabled:opacity-50" style={{ background: '#111827' }}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            Confirm & Update {videos.length} Videos
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
