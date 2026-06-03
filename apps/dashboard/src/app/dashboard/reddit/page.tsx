'use client';

import React, { useState, useEffect } from 'react';
import { getRedditStats } from '../../../lib/api';
import { 
  Globe, 
  MousePointerClick, 
  Sparkles,
  ArrowUpRight,
  TrendingUp,
  DollarSign
} from 'lucide-react';

interface RedditCommunityStats {
  subreddit: string;
  posts: number;
  clicks: number;
  leads: number;
  revenue: number;
}

export default function RedditIntelligencePage() {
  const [stats, setStats] = useState<RedditCommunityStats[]>([]);

  useEffect(() => {
    getRedditStats().then(res => setStats(res));
  }, []);

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Reddit Revenue Intelligence</h2>
        <p className="text-sm text-slate-500">Trace your leads, booked calls, and Stripe payments back to specific subreddits and threads.</p>
      </div>

      {/* Reddit Table */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-50 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
            <Globe size={18} className="text-orange-600" />
            Top Revenue-Generating Subreddits
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/50 text-slate-400 text-xs font-bold uppercase border-b border-slate-100">
                <th className="p-4">Subreddit</th>
                <th className="p-4 text-center">Tracked Posts</th>
                <th className="p-4 text-center">Total Clicks</th>
                <th className="p-4 text-center">Bookings</th>
                <th className="p-4 text-right">Attributed Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50 text-slate-700 text-sm font-medium">
              {stats.map((item, idx) => (
                <tr key={idx} className="hover:bg-slate-50/40 transition-colors">
                  <td className="p-4 font-bold text-slate-900">{item.subreddit}</td>
                  <td className="p-4 text-center font-semibold text-slate-600">{item.posts}</td>
                  <td className="p-4 text-center text-slate-600 font-semibold flex items-center justify-center gap-1">
                    <MousePointerClick size={12} className="text-purple-400" /> {item.clicks}
                  </td>
                  <td className="p-4 text-center text-slate-600 font-semibold">
                    <span className="bg-green-50 text-green-700 px-2 py-0.5 rounded-full text-xs font-bold">
                      {item.leads} leads
                    </span>
                  </td>
                  <td className="p-4 text-right font-extrabold text-slate-900 text-sm">
                    ${item.revenue.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
