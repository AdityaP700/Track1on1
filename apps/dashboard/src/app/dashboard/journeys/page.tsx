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
  Target,
  TrendingUp,
  BarChart3
} from 'lucide-react';

const platformIcons: Record<string, React.ReactNode> = {
  youtube: <Youtube size={14} className="text-red-500" />,
  instagram: <Instagram size={14} className="text-pink-500" />,
  twitter: <Twitter size={14} className="text-sky-500" />,
  reddit: <Sparkles size={14} className="text-orange-500" />,
  linkedin: <Sparkles size={14} className="text-blue-600" />,
  custom: <ArrowRight size={14} className="text-purple-500" />,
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
    <div className="space-y-8">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Customer Journey Intelligence</h2>
        <p className="text-sm text-slate-500">Track entire cross-platform buyer timelines from first anonymous touch to revenue.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left: Customers List */}
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden flex flex-col h-[600px]">
          <div className="p-4 border-b border-slate-50 bg-slate-50/50 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Resolved Customers</span>
            <span className="text-xs bg-purple-50 text-purple-600 px-2 py-0.5 rounded-full font-bold">
              {journeys.length} profiles
            </span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-50 p-2 space-y-1">
            {journeys.map((j) => (
              <div 
                key={j.customerId} 
                onClick={() => setSelectedJourney(j)}
                className={`p-4 rounded-xl cursor-pointer transition-all flex items-start gap-4 ${
                  selectedJourney?.customerId === j.customerId 
                    ? 'bg-purple-50/60 border border-purple-100 shadow-sm' 
                    : 'hover:bg-slate-50/80 border border-transparent'
                }`}
              >
                <div className="h-10 w-10 bg-slate-50 text-slate-600 rounded-full flex items-center justify-center font-bold text-sm border border-slate-100">
                  {j.name.split(' ').map(n => n[0]).join('')}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800 text-sm truncate">{j.name}</span>
                    <span className="text-xs font-bold text-slate-900">${j.ltv.toLocaleString()}</span>
                  </div>
                  <p className="text-xs text-slate-400 truncate">{j.email}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Selected Journey Timeline */}
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 lg:col-span-2 flex flex-col h-[600px]">
          {selectedJourney ? (
            <div className="flex flex-col h-full">
              {/* Header Details */}
              <div className="flex items-center justify-between pb-6 border-b border-slate-50">
                <div className="flex items-center gap-4">
                  <div className="h-12 w-12 bg-purple-100 text-purple-700 rounded-2xl flex items-center justify-center font-extrabold text-lg">
                    {selectedJourney.name.split(' ').map(n => n[0]).join('')}
                  </div>
                  <div>
                    <h3 className="font-extrabold text-slate-800 text-lg leading-tight">{selectedJourney.name}</h3>
                    <p className="text-xs text-slate-400 font-semibold">{selectedJourney.email}</p>
                  </div>
                </div>

                <div className="text-right">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Total Lifetime Value</span>
                  <span className="text-2xl font-black text-purple-600">${selectedJourney.ltv.toLocaleString()}</span>
                </div>
              </div>

              {/* Journey Statistics */}
              <div className="grid grid-cols-3 gap-3 py-4 border-b border-slate-50">
                <div className="flex items-center gap-2">
                  <Zap size={14} className="text-amber-500" />
                  <div>
                    <p className="text-[10px] text-slate-400 uppercase font-bold">Touches</p>
                    <p className="text-sm font-bold text-slate-800">{selectedJourney.steps.length}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Calendar size={14} className="text-blue-500" />
                  <div>
                    <p className="text-[10px] text-slate-400 uppercase font-bold">Duration</p>
                    <p className="text-sm font-bold text-slate-800">{selectedJourney.steps[selectedJourney.steps.length - 1]?.day || 0} days</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <TrendingUp size={14} className="text-green-500" />
                  <div>
                    <p className="text-[10px] text-slate-400 uppercase font-bold">Value/Touch</p>
                    <p className="text-sm font-bold text-slate-800">${Math.round(selectedJourney.ltv / selectedJourney.steps.length)}</p>
                  </div>
                </div>
              </div>

              {/* Steps Timeline Container */}
              <div className="flex-1 overflow-y-auto py-6 pr-2 space-y-6 relative">
                {/* Vertical Line */}
                <div className="absolute left-6 top-10 bottom-10 w-0.5 bg-slate-100" />

                {selectedJourney.steps.map((step, idx) => (
                  <div key={idx} className="flex gap-6 items-start relative z-10">
                    {/* Circle Indicator */}
                    <div className={`h-12 w-12 rounded-full border-2 flex items-center justify-center bg-white shadow-sm transition-colors duration-300 flex-shrink-0 ${
                      step.event === 'Purchase' 
                        ? 'border-green-500 text-green-500 bg-green-50/20' 
                        : step.event === 'Call Booked' 
                        ? 'border-purple-500 text-purple-500 bg-purple-50/20' 
                        : 'border-slate-200 text-slate-400 hover:border-purple-400'
                    }`}>
                      {platformIcons[step.platform] ?? <Clock size={16} />}
                    </div>

                    {/* Step Card */}
                    <div className="flex-1 bg-slate-50/50 p-4 rounded-xl border border-slate-100 hover:shadow-sm transition-shadow">
                      <div className="flex items-center justify-between mb-1">
                        <span className={`text-xs font-bold ${
                          step.event === 'Purchase' 
                            ? 'text-green-600' 
                            : step.event === 'Call Booked' 
                            ? 'text-purple-600' 
                            : 'text-slate-700'
                        }`}>
                          {step.event}
                        </span>
                        <span className="text-[10px] text-slate-400 font-bold flex items-center gap-1">
                          <Calendar size={10} /> Day {step.day}
                        </span>
                      </div>
                      <p className="text-sm text-slate-600 font-medium">{step.details}</p>
                      <div className="text-[10px] text-slate-400 mt-2 capitalize flex items-center gap-1">
                        {platformIcons[step.platform]} {step.platform}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-400">
              <Map size={48} className="stroke-1 mb-4" />
              <span>Select a customer profile to inspect their journey map.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
