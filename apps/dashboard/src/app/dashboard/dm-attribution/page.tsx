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
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

const platformIcons: Record<string, React.ReactNode> = {
  instagram: <Instagram size={14} className="text-pink-500" />,
  twitter: <Twitter size={14} className="text-sky-500" />,
  linkedin: <Sparkles size={14} className="text-[var(--primary)]" />,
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

  const totalRevenue = campaigns.reduce((sum, c) => sum + c.revenue, 0);
  const totalClicks = campaigns.reduce((sum, c) => sum + c.clicks, 0);
  const totalLeads = campaigns.reduce((sum, c) => sum + c.leads, 0);
  const totalSents = campaigns.reduce((sum, c) => sum + c.sents, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-[var(--foreground)] tracking-tight">Auto-DM Campaigns & Conversions</h2>
        <p className="text-sm text-[var(--foreground)]/60">Stitch social keyword triggers, comments, DMs, and sales into one conversion path.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">DMs Dispatched</p>
              <p className="mt-1 text-xl font-black text-[var(--foreground)]">{totalSents.toLocaleString()}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)]/80">
              <MessageSquare size={20} className="text-amber-600" />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Link Clicks</p>
              <p className="mt-1 text-xl font-black text-[var(--foreground)]">{totalClicks.toLocaleString()}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-sky-600">
              <MousePointerClick size={20} />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Booked Calls</p>
              <p className="mt-1 text-xl font-black text-[var(--foreground)]">{totalLeads.toLocaleString()}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-emerald-600">
              <TrendingUp size={20} />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Revenue</p>
              <p className="mt-1 text-xl font-black text-[var(--foreground)]">
                {totalRevenue.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-purple-600">
              <DollarSign size={20} />
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardHeader className="p-4 border-b border-[var(--border)] pb-4 flex flex-row items-center justify-between space-y-0">
          <CardTitle className="flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
            <MessageSquare size={18} className="text-[var(--primary)]" />
            <span>Keyword Campaigns Leaderboard</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent border-b border-[var(--border)]">
                <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Trigger Keyword</TableHead>
                <TableHead className="font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Platform</TableHead>
                <TableHead className="text-center font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">DMs Dispatched</TableHead>
                <TableHead className="text-center font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Clicks</TableHead>
                <TableHead className="text-center font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Bookings</TableHead>
                <TableHead className="text-right font-bold text-[10px] uppercase tracking-wider text-[var(--foreground)]/50">Attributed Revenue</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {campaigns.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-sm text-[var(--foreground)]/50">
                    No real DM attribution data is connected yet.
                  </TableCell>
                </TableRow>
              ) : (
                campaigns.map((camp, idx) => (
                  <TableRow key={idx} className="hover:bg-[var(--sidebar-accent)]/30 border-b border-[var(--border)]/40">
                    <TableCell>
                      <Badge variant="outline" className="font-mono text-xs border-[var(--border)] text-[var(--foreground)]/80 bg-[var(--background)] px-2 py-0.5">
                        &quot;{camp.keyword}&quot;
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2 capitalize text-sm font-semibold text-[var(--foreground)]">
                        {platformIcons[camp.platform]}
                        <span>{camp.platform}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-center font-bold text-sm text-[var(--foreground)]">{camp.sents}</TableCell>
                    <TableCell className="text-center">
                      <div className="flex items-center justify-center gap-1 text-sm font-medium text-[var(--foreground)]">
                        <MousePointerClick size={12} className="text-[var(--primary)]" />
                        <span>{camp.clicks}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 font-bold text-[10px]">
                        {camp.leads} leads
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-black text-sm text-[var(--foreground)]">
                      {camp.revenue.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
