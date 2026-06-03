'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Clock,
  DollarSign,
  Download,
  Flame,
  MousePointerClick,
  Play,
  Sparkles,
  Target,
  Users,
  Youtube,
} from 'lucide-react';
import { getYouTubeTimestampStats, YouTubeTimestampInfo } from '../../../lib/api';

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);

const formatCompact = (value: number) =>
  new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
}

function getHeatColor(intensity: number) {
  if (intensity >= 0.85) return 'bg-red-500';
  if (intensity >= 0.65) return 'bg-orange-400';
  if (intensity >= 0.45) return 'bg-amber-300';
  if (intensity >= 0.25) return 'bg-emerald-300';
  return 'bg-slate-200';
}

function StatTile({
  icon,
  label,
  value,
  detail,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase text-slate-500">
        {icon}
        {label}
      </div>
      <div className="text-2xl font-bold text-slate-950">{value}</div>
      <div className="mt-1 text-xs font-medium text-slate-500">{detail}</div>
    </div>
  );
}

export default function YouTubeTimestampPage() {
  const [stats, setStats] = useState<YouTubeTimestampInfo[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState('vid_101');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadStats() {
      try {
        const data = await getYouTubeTimestampStats();
        setStats(data);
      } finally {
        setLoading(false);
      }
    }

    loadStats();
  }, []);

  const videos = useMemo(() => {
    const uniqueVideos = new Map<string, YouTubeTimestampInfo>();
    stats.forEach((item) => uniqueVideos.set(item.videoId, item));
    return Array.from(uniqueVideos.values());
  }, [stats]);

  const filteredStats = useMemo(
    () =>
      stats
        .filter((item) => item.videoId === selectedVideoId)
        .sort((a, b) => a.timestampSec - b.timestampSec),
    [stats, selectedVideoId],
  );

  const selectedVideo = filteredStats[0];
  const totalClicks = filteredStats.reduce((sum, item) => sum + item.clicks, 0);
  const totalLeads = filteredStats.reduce((sum, item) => sum + item.leads, 0);
  const totalRevenue = filteredStats.reduce((sum, item) => sum + item.revenue, 0);
  const conversionRate = totalClicks > 0 ? (totalLeads / totalClicks) * 100 : 0;
  const revenuePerClick = totalClicks > 0 ? totalRevenue / totalClicks : 0;
  const maxRevenue = Math.max(...filteredStats.map((item) => item.revenue), 1);
  const bestMoment = filteredStats.reduce<YouTubeTimestampInfo | undefined>(
    (best, item) => (!best || item.revenue > best.revenue ? item : best),
    undefined,
  );
  const weakestMoment = filteredStats.reduce<YouTubeTimestampInfo | undefined>(
    (weakest, item) => (!weakest || item.revenue < weakest.revenue ? item : weakest),
    undefined,
  );

  const minuteBuckets = useMemo(() => {
    const duration = selectedVideo?.durationSec ?? 1;
    const bucketCount = Math.ceil(duration / 60);

    return Array.from({ length: bucketCount }, (_, index) => {
      const startSec = index * 60;
      const endSec = Math.min(startSec + 59, duration);
      const bucketStats = filteredStats.filter(
        (item) => item.timestampSec >= startSec && item.timestampSec <= endSec,
      );
      const revenue = bucketStats.reduce((sum, item) => sum + item.revenue, 0);
      const clicks = bucketStats.reduce((sum, item) => sum + item.clicks, 0);

      return {
        label: `${formatDuration(startSec)}-${formatDuration(endSec)}`,
        revenue,
        clicks,
        intensity: revenue / maxRevenue,
      };
    });
  }, [filteredStats, maxRevenue, selectedVideo?.durationSec]);

  if (loading) {
    return <div className="text-sm font-medium text-slate-500">Loading YouTube heatmap...</div>;
  }

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 text-sm font-bold uppercase text-red-600">
          <Youtube size={18} />
          Phase 2b Channel Intelligence
        </div>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-950">
              YouTube Timestamps Heatmap
            </h2>
            <p className="mt-1 max-w-3xl text-sm text-slate-500">
              See exactly which video moments generate tracked clicks, booked calls, and revenue.
            </p>
          </div>
          <button className="inline-flex w-fit items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50">
            <Download size={16} />
            Export
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        {videos.map((video) => (
          <button
            key={video.videoId}
            onClick={() => setSelectedVideoId(video.videoId)}
            className={`flex min-h-11 items-center gap-2 rounded-lg border px-4 py-2 text-left text-sm font-bold transition-all ${
              selectedVideoId === video.videoId
                ? 'border-red-500 bg-red-600 text-white shadow-md shadow-red-100'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Youtube size={16} />
            <span className="max-w-64 truncate">{video.title}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatTile
          icon={<MousePointerClick size={16} className="text-red-600" />}
          label="Timestamp Clicks"
          value={totalClicks.toLocaleString()}
          detail={`${filteredStats.length} tracked moments`}
        />
        <StatTile
          icon={<Users size={16} className="text-emerald-600" />}
          label="Booked Calls"
          value={totalLeads.toLocaleString()}
          detail={`${conversionRate.toFixed(1)}% click-to-lead`}
        />
        <StatTile
          icon={<DollarSign size={16} className="text-blue-600" />}
          label="Revenue"
          value={formatCurrency(totalRevenue)}
          detail={`${formatCurrency(revenuePerClick)} per click`}
        />
        <StatTile
          icon={<Flame size={16} className="text-orange-500" />}
          label="Best Moment"
          value={bestMoment?.timestamp ?? 'n/a'}
          detail={bestMoment ? `${formatCurrency(bestMoment.revenue)} attributed` : 'No data yet'}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <BarChart3 size={18} className="text-red-600" />
                  Revenue Heatmap Timeline
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  {selectedVideo?.title} - {selectedVideo ? formatDuration(selectedVideo.durationSec) : '0:00'} runtime - {formatCompact(selectedVideo?.views ?? 0)} views
                </p>
              </div>
              <span className="inline-flex w-fit items-center gap-1 rounded-full bg-red-50 px-3 py-1 text-xs font-bold text-red-700">
                <Play size={12} fill="currentColor" />
                Timestamp capture ready
              </span>
            </div>

            <div className="rounded-lg bg-slate-950 p-5">
              <div className="mb-5 flex h-44 items-end gap-2">
                {minuteBuckets.map((bucket, index) => (
                  <div key={bucket.label} className="group flex min-w-0 flex-1 flex-col items-center gap-2">
                    <div className="pointer-events-none min-h-5 rounded bg-slate-800 px-2 py-1 text-[11px] font-bold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                      {formatCurrency(bucket.revenue)}
                    </div>
                    <div
                      className={`w-full rounded-t ${getHeatColor(bucket.intensity)} transition-all group-hover:brightness-110`}
                      style={{
                        height: `${Math.max(8, bucket.intensity * 120)}px`,
                      }}
                    />
                    <div className="text-[10px] font-bold text-slate-500">{index + 1}</div>
                  </div>
                ))}
              </div>

              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div className="flex h-full">
                  {minuteBuckets.map((bucket) => (
                    <div
                      key={bucket.label}
                      className={`${getHeatColor(bucket.intensity)}`}
                      style={{ width: `${100 / minuteBuckets.length}%`, opacity: Math.max(0.35, bucket.intensity) }}
                      title={`${bucket.label}: ${formatCurrency(bucket.revenue)}`}
                    />
                  ))}
                </div>
              </div>

              <div className="mt-3 flex justify-between text-xs font-bold text-slate-500">
                <span>0:00</span>
                <span>{selectedVideo ? formatDuration(selectedVideo.durationSec) : '0:00'}</span>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-5 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Target size={18} className="text-emerald-600" />
                Ranked CTA Moments
              </h3>
              <span className="text-xs font-bold uppercase text-slate-400">Revenue sorted</span>
            </div>

            <div className="space-y-3">
              {[...filteredStats]
                .sort((a, b) => b.revenue - a.revenue)
                .map((item, index) => {
                  const intensity = item.revenue / maxRevenue;
                  const itemConversionRate = item.clicks > 0 ? (item.leads / item.clicks) * 100 : 0;

                  return (
                    <div key={`${item.videoId}-${item.timestampSec}`} className="rounded-lg border border-slate-200 p-4">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-950 text-sm font-black text-white">
                            {index + 1}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm font-black text-slate-950">{item.timestamp}</span>
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">
                                {item.momentType}
                              </span>
                            </div>
                            <div className="mt-1 text-sm font-medium text-slate-500">{item.ctaLabel}</div>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-3 text-right">
                          <div>
                            <div className="text-xs font-bold uppercase text-slate-400">Clicks</div>
                            <div className="text-sm font-bold text-slate-900">{item.clicks}</div>
                          </div>
                          <div>
                            <div className="text-xs font-bold uppercase text-slate-400">Conv.</div>
                            <div className="text-sm font-bold text-slate-900">{itemConversionRate.toFixed(1)}%</div>
                          </div>
                          <div>
                            <div className="text-xs font-bold uppercase text-slate-400">Revenue</div>
                            <div className="text-sm font-bold text-slate-900">{formatCurrency(item.revenue)}</div>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-red-500" style={{ width: `${Math.max(3, intensity * 100)}%` }} />
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>

        <aside className="space-y-6">
          <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-900">
              <Sparkles size={18} className="text-amber-500" />
              Optimization Readout
            </h3>
            <div className="space-y-4">
              <div className="rounded-lg bg-emerald-50 p-4">
                <div className="mb-1 flex items-center gap-2 text-sm font-bold text-emerald-800">
                  <ArrowUpRight size={16} />
                  Double down
                </div>
                <p className="text-sm font-medium text-emerald-900">
                  {bestMoment
                    ? `${bestMoment.timestamp} is your strongest CTA window with ${formatCurrency(bestMoment.revenue)} attributed.`
                    : 'Add timestamp events to identify a winning CTA window.'}
                </p>
              </div>
              <div className="rounded-lg bg-amber-50 p-4">
                <div className="mb-1 flex items-center gap-2 text-sm font-bold text-amber-800">
                  <ArrowDownRight size={16} />
                  Rework
                </div>
                <p className="text-sm font-medium text-amber-900">
                  {weakestMoment
                    ? `${weakestMoment.timestamp} is underperforming. Test a clearer offer, shorter CTA, or move it closer to the hook.`
                    : 'Weak windows will appear once timestamp data is captured.'}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-900">
              <Clock size={18} className="text-blue-600" />
              Minute Buckets
            </h3>
            <div className="space-y-2">
              {minuteBuckets
                .filter((bucket) => bucket.revenue > 0 || bucket.clicks > 0)
                .sort((a, b) => b.revenue - a.revenue)
                .slice(0, 5)
                .map((bucket) => (
                  <div key={bucket.label} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                    <span className="font-mono text-xs font-bold text-slate-600">{bucket.label}</span>
                    <span className="text-sm font-bold text-slate-950">{formatCurrency(bucket.revenue)}</span>
                  </div>
                ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
