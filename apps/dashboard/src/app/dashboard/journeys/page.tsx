'use client';

import React, { useState, useEffect } from 'react';
import { getCustomerJourneys } from '@/lib/api';
import { 
  Youtube, 
  Instagram, 
  Twitter, 
  Map, 
  Calendar,
  Clock,
  ArrowRight,
  Sparkles,
  Zap,
  TrendingUp,
  Globe
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const platformIcons: Record<string, React.ReactNode> = {
  youtube: <Youtube size={14} className="text-rose-600" />,
  instagram: <Instagram size={14} className="text-pink-500" />,
  twitter: <Twitter size={14} className="text-sky-500" />,
  reddit: <Globe size={14} className="text-amber-500" />,
  linkedin: <Globe size={14} className="text-[var(--primary)]" />,
  custom: <ArrowRight size={14} className="text-[var(--foreground)]/60" />,
};

interface Journey {
  customerId: string;
  name: string;
  email: string;
  ltv: number;
  firstTouchPlatform: string;
  steps: Array<{
    day: number;
    platform: string;
    event: string;
    details: string;
  }>;
}

export default function CustomerJourneysPage() {
  const [journeys, setJourneys] = useState<Journey[]>([]);
  const [selectedJourney, setSelectedJourney] = useState<Journey | null>(null);

  useEffect(() => {
    getCustomerJourneys().then((res) => {
      setJourneys(res);
      if (res.length > 0) setSelectedJourney(res[0]);
    });
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-[var(--foreground)] tracking-tight">Customer Journey Intelligence</h2>
        <p className="text-sm text-[var(--foreground)]/60">Track entire cross-platform buyer timelines from first anonymous touch to revenue.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Customers List */}
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm flex flex-col h-[600px]">
          <CardHeader className="p-4 border-b border-[var(--border)] flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-xs font-bold text-[var(--foreground)]/60 uppercase tracking-wider">Resolved Customers</CardTitle>
            <Badge variant="outline" className="bg-[var(--sidebar-accent)] border-[var(--border)] text-[var(--foreground)]">{journeys.length} profiles</Badge>
          </CardHeader>
          <CardContent className="flex-1 overflow-y-auto p-2">
            {journeys.length === 0 ? (
              <div className="flex h-full items-center justify-center px-5 text-center text-sm text-[var(--foreground)]/50">
                No real customer journeys are recorded yet.
              </div>
            ) : (
              <div className="flex flex-col gap-1 w-full">
                {journeys.map((j) => (
                  <button
                    key={j.customerId}
                    onClick={() => setSelectedJourney(j)}
                    className={`flex items-start gap-3 p-3 rounded-lg transition-all border text-left w-full ${
                      selectedJourney?.customerId === j.customerId
                        ? 'bg-[var(--sidebar-accent)] text-[var(--sidebar-accent-foreground)] border-[var(--border)] shadow-xs'
                        : 'border-transparent hover:bg-[var(--sidebar-accent)]/40 hover:border-[var(--border)]/20'
                    }`}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--background)] text-sm font-bold text-[var(--foreground)] shadow-2xs">
                      {j.name.split(' ').map(n => n[0]).join('')}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm truncate text-[var(--foreground)]">
                          {j.name}
                        </span>
                        <span className="text-xs font-black text-[var(--foreground)]">
                          ${j.ltv.toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs truncate text-[var(--foreground)]/60">
                        {j.email}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right: Selected Journey Timeline */}
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm lg:col-span-2 flex flex-col h-[600px]">
          {selectedJourney ? (
            <div className="flex flex-col h-full">
              {/* Header Details */}
              <div className="p-6 border-b border-[var(--border)]">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--background)] text-lg font-black text-[var(--foreground)] shadow-xs">
                      {selectedJourney.name.split(' ').map(n => n[0]).join('')}
                    </div>
                    <div>
                      <h3 className="font-bold text-[var(--foreground)] text-lg leading-tight">{selectedJourney.name}</h3>
                      <p className="text-xs text-[var(--foreground)]/60 font-medium">{selectedJourney.email}</p>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider block">Total Lifetime Value</span>
                    <span className="text-2xl font-black text-emerald-600">${selectedJourney.ltv.toLocaleString()}</span>
                  </div>
                </div>
              </div>

              {/* Journey Statistics */}
              <div className="grid grid-cols-3 border-b border-[var(--border)] bg-[var(--sidebar)]/30 text-center">
                <div className="py-3 px-4 border-r border-[var(--border)]/40 flex flex-col justify-center items-center">
                  <span className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider flex items-center gap-1"><Zap size={11} className="text-amber-500" /> Touches</span>
                  <span className="text-base font-black text-[var(--foreground)]">{selectedJourney.steps.length}</span>
                </div>
                <div className="py-3 px-4 border-r border-[var(--border)]/40 flex flex-col justify-center items-center">
                  <span className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider flex items-center gap-1"><Calendar size={11} className="text-sky-500" /> Duration</span>
                  <span className="text-base font-black text-[var(--foreground)]">{selectedJourney.steps[selectedJourney.steps.length - 1]?.day || 0} days</span>
                </div>
                <div className="py-3 px-4 flex flex-col justify-center items-center">
                  <span className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider flex items-center gap-1"><TrendingUp size={11} className="text-emerald-500" /> Value/Touch</span>
                  <span className="text-base font-black text-[var(--foreground)]">
                    ${selectedJourney.steps.length > 0 ? Math.round(selectedJourney.ltv / selectedJourney.steps.length) : 0}
                  </span>
                </div>
              </div>

              {/* Steps Timeline Container */}
              <div className="flex-1 overflow-y-auto p-6">
                {selectedJourney.steps.length === 0 ? (
                  <div className="rounded-lg border border-[var(--border)]/50 border-dashed p-5 text-sm text-[var(--foreground)]/60 text-center">
                    No touch timeline has been reconstructed for this customer yet.
                  </div>
                ) : (
                  <div className="relative pl-6 border-l border-[var(--border)] ml-4 space-y-6">
                    {selectedJourney.steps.map((step, idx) => (
                      <div key={idx} className="relative">
                        {/* Timeline Icon dot */}
                        <div className={`absolute -left-[37px] top-1.5 w-6 h-6 rounded-full border border-[var(--border)] flex items-center justify-center bg-[var(--card)] shadow-2xs ${
                          step.event === 'Purchase'
                            ? 'text-emerald-600 border-emerald-300'
                            : step.event === 'Call Booked'
                            ? 'text-amber-600 border-amber-300'
                            : 'text-[var(--foreground)]/60'
                        }`}>
                          {platformIcons[step.platform] ?? <Clock size={11} />}
                        </div>
                        
                        <Card className="border border-[var(--border)]/70 bg-[var(--card)] shadow-xs">
                          <div className="p-4">
                            <div className="flex items-center justify-between mb-1.5">
                              <Badge variant="outline" className={`text-[10px] uppercase font-bold tracking-wider ${
                                step.event === 'Purchase'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  : step.event === 'Call Booked'
                                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                                  : 'border-[var(--border)] text-[var(--foreground)]/80'
                              }`}>
                                {step.event}
                              </Badge>
                              <span className="text-[10px] text-[var(--foreground)]/50 font-bold flex items-center gap-1">
                                <Calendar size={10} /> Day {step.day}
                              </span>
                            </div>
                            <p className="text-sm text-[var(--foreground)]/90 font-medium leading-relaxed">{step.details}</p>
                            <div className="text-[10px] text-[var(--foreground)]/50 font-bold mt-2.5 capitalize flex items-center gap-1.5">
                              {platformIcons[step.platform]}
                              <span>{step.platform}</span>
                            </div>
                          </div>
                        </Card>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-[var(--foreground)]/50 p-6">
              <Map size={48} className="stroke-1 mb-4 text-[var(--foreground)]/30" />
              <span className="text-sm font-medium text-center">
                {journeys.length === 0 ? 'Customer journeys will appear after real conversions are connected.' : 'Select a customer profile to inspect their journey map.'}
              </span>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
