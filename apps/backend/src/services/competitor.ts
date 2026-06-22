import config from '../config.js';
import type { PlatformType } from 'track1on1-db';

/**
 * Competitor content intelligence.
 *
 * Real implementation for YouTube (public Data API: subscribers / views / video
 * count). Other platforms are stored handle-only for now and return a null
 * snapshot — wiring them up requires each platform's API (often via Zernio),
 * which is a follow-up. Kept honest: callers can tell a real snapshot from a
 * "not yet supported" one by the `supported` flag.
 */
export interface CompetitorSnapshot {
  supported: boolean;
  title?: string;
  subscribers?: number;
  views?: number;
  videoCount?: number;
  fetchedAt: string;
}

export async function snapshotCompetitor(platform: PlatformType, handle: string): Promise<CompetitorSnapshot> {
  const fetchedAt = new Date().toISOString();

  if (platform === 'YOUTUBE' && config.YOUTUBE_API_KEY) {
    const params = new URLSearchParams({ part: 'snippet,statistics', key: config.YOUTUBE_API_KEY });
    if (/^UC[A-Za-z0-9_-]{20,}$/.test(handle)) {
      params.set('id', handle);
    } else {
      params.set('forHandle', handle.startsWith('@') ? handle : `@${handle}`);
    }
    const res = await fetch(`https://www.googleapis.com/youtube/v3/channels?${params.toString()}`);
    if (!res.ok) throw new Error(`YouTube competitor fetch failed: ${res.status}`);
    const data = (await res.json()) as {
      items?: Array<{ snippet?: { title?: string }; statistics?: Record<string, string> }>;
    };
    const channel = data.items?.[0];
    if (!channel) return { supported: true, fetchedAt };
    return {
      supported: true,
      title: channel.snippet?.title,
      subscribers: Number(channel.statistics?.subscriberCount ?? 0),
      views: Number(channel.statistics?.viewCount ?? 0),
      videoCount: Number(channel.statistics?.videoCount ?? 0),
      fetchedAt,
    };
  }

  // Not yet wired for this platform.
  return { supported: false, fetchedAt };
}
