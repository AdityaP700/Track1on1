'use client';

import React, { useState, useEffect } from 'react';
import { getDMKeywords } from '../../../lib/api';
import { 
  Instagram, 
  Twitter, 
  MessageSquare,
  Sparkles,
  MousePointerClick,
  DollarSign,
  TrendingUp
} from 'lucide-react';

const platformIcons: Record<string, React.ReactNode> = {
  instagram: <Instagram size={14} className="text-pink-500" />,
  twitter: <Twitter size={14} className="text-sky-500" />,
  linkedin: <Sparkles size={14} className="text-blue-600" />,
};

interface DMKeywordStats {
  keyword: string;
  platform: string;
  sents: number;
  clicks: number;
  leads: number;
  revenue: number;
}

export default function DMAttributionPage() {
  const [campaigns, setCampaigns] = useState<DMKeywordStats[]>([]);

  useEffect(() => {
    getDMKeywords().then(res => setCampaigns(res));
  }, []);

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Auto-DM Campaigns & Conversions</h2>
        <p className="text-sm text-slate-500">Stitch social keyword triggers, comments, DMs, and sales into one conversion path.</p>
      </div>

      {/* Campaigns Table */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-50 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
            <MessageSquare size={18} className="text-purple-600" />
            Keyword Campaigns Leaderboard
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/50 text-slate-400 text-xs font-bold uppercase border-b border-slate-100">
                <th className="p-4">Trigger Keyword</th>
                <th className="p-4">Platform</th>
                <th className="p-4 text-center">DMs Dispatched</th>
                <th className="p-4 text-center">Clicks</th>
                <th className="p-4 text-center">Bookings</th>
                <th className="p-4 text-right">Attributed Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50 text-slate-700 text-sm font-medium">
              {campaigns.map((camp, idx) => (
                <tr key={idx} className="hover:bg-slate-50/40 transition-colors">
                  <td className="p-4">
                    <span className="bg-purple-50 text-purple-700 px-3 py-1.5 rounded-lg border border-purple-100 font-bold font-mono text-xs shadow-sm">
                      &quot;{camp.keyword}&quot;
                    </span>
                  </td>
                  <td className="p-4">
                    <div className="flex items-center gap-2 capitalize">
                      {platformIcons[camp.platform]}
                      <span>{camp.platform}</span>
                    </div>
                  </td>
                  <td className="p-4 text-center font-semibold text-slate-600">{camp.sents}</td>
                  <td className="p-4 text-center text-slate-600 font-semibold flex items-center justify-center gap-1">
                    <MousePointerClick size={12} className="text-purple-400" /> {camp.clicks}
                  </td>
                  <td className="p-4 text-center text-slate-600 font-semibold">
                    <span className="bg-green-50 text-green-700 px-2 py-0.5 rounded-full text-xs font-bold">
                      {camp.leads} leads
                    </span>
                  </td>
                  <td className="p-4 text-right font-extrabold text-slate-900 text-sm">
                    ${camp.revenue.toLocaleString()}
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
