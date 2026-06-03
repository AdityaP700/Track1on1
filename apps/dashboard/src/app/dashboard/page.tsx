import React from 'react';
import { getDashboardStats, getCustomerJourneys } from '@/lib/api';
import { 
  DollarSign, 
  MousePointerClick, 
  CheckCircle, 
  ArrowUpRight, 
  Youtube, 
  Instagram, 
  Twitter, 
  MessageSquare,
  Globe
} from 'lucide-react';

const platformIcons: Record<string, React.ReactNode> = {
  youtube: <Youtube size={16} className="text-red-500" />,
  instagram: <Instagram size={16} className="text-pink-500" />,
  twitter: <Twitter size={16} className="text-sky-500" />,
  reddit: <Globe size={16} className="text-orange-500" />,
  linkedin: <Globe size={16} className="text-blue-600" />,
  custom: <MousePointerClick size={16} className="text-purple-500" />,
};

export default async function DashboardPage() {
  const stats = await getDashboardStats();
  const journeys = await getCustomerJourneys();

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Top Welcome Title */}
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Revenue Operations Overview</h2>
        <p className="text-sm text-slate-500">Real-time content-to-revenue intelligence layer.</p>
      </div>

      {/* Grid Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Metric 1 */}
        <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm flex items-center justify-between hover:shadow-md transition-shadow">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Tracked Revenue</span>
            <h3 className="text-3xl font-extrabold text-slate-900">${stats.totalRevenue.toLocaleString()}</h3>
            <p className="text-xs text-green-500 font-semibold flex items-center gap-1">
              <ArrowUpRight size={14} /> +12.4% vs last month
            </p>
          </div>
          <div className="h-12 w-12 bg-purple-50 rounded-xl flex items-center justify-center text-purple-600 shadow-inner">
            <DollarSign size={20} />
          </div>
        </div>

        {/* Metric 2 */}
        <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm flex items-center justify-between hover:shadow-md transition-shadow">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Total Conversions</span>
            <h3 className="text-3xl font-extrabold text-slate-900">{stats.totalConversions}</h3>
            <p className="text-xs text-green-500 font-semibold flex items-center gap-1">
              <ArrowUpRight size={14} /> +8.2% vs last month
            </p>
          </div>
          <div className="h-12 w-12 bg-green-50 rounded-xl flex items-center justify-center text-green-600 shadow-inner">
            <CheckCircle size={20} />
          </div>
        </div>

        {/* Metric 3 */}
        <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm flex items-center justify-between hover:shadow-md transition-shadow">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Attributed Clicks</span>
            <h3 className="text-3xl font-extrabold text-slate-900">{stats.totalClicks.toLocaleString()}</h3>
            <p className="text-xs text-purple-500 font-semibold flex items-center gap-1">
              3.4% click-to-lead conversion
            </p>
          </div>
          <div className="h-12 w-12 bg-blue-50 rounded-xl flex items-center justify-center text-blue-600 shadow-inner">
            <MousePointerClick size={20} />
          </div>
        </div>
      </div>

      {/* Main Charts & Feeds */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Revenue by Platform (Chart Pane) */}
        <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm lg:col-span-2 space-y-6">
          <h4 className="text-base font-bold text-slate-800">Revenue Distribution by Platform</h4>
          
          <div className="space-y-5">
            {stats.revenueByPlatform.map((plat) => {
              const percentage = (plat.revenue / stats.totalRevenue) * 100;
              return (
                <div key={plat.platform} className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2 font-semibold capitalize text-slate-700">
                      {platformIcons[plat.platform]}
                      {plat.platform}
                    </div>
                    <div className="flex items-center gap-4 text-xs font-semibold text-slate-500">
                      <span>{plat.conversions} conversions</span>
                      <span className="text-slate-800 font-bold">${plat.revenue.toLocaleString()}</span>
                    </div>
                  </div>
                  {/* Custom progress bar */}
                  <div className="h-2.5 w-full bg-slate-50 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-gradient-to-r from-purple-500 to-purple-600 rounded-full transition-all duration-500"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Recent Buying Journeys Ledger */}
        <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-6">
          <h4 className="text-base font-bold text-slate-800">Recent Customer Stitchings</h4>
          
          <div className="divide-y divide-slate-50">
            {journeys.slice(0, 3).map((journey) => (
              <div key={journey.customerId} className="py-4 first:pt-0 last:pb-0 flex items-start gap-4">
                <div className="h-10 w-10 bg-purple-50 text-purple-700 rounded-full flex items-center justify-center font-bold text-sm shadow-inner uppercase">
                  {journey.name.split(' ').map(n => n[0]).join('')}
                </div>
                <div className="flex-1 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800 text-sm">{journey.name}</span>
                    <span className="text-xs font-bold text-purple-600 bg-purple-50 px-2 py-0.5 rounded-full">
                      ${journey.ltv.toLocaleString()} LTV
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 font-medium">{journey.email}</p>
                  <div className="flex items-center gap-1.5 pt-1">
                    <span className="text-[10px] bg-slate-50 border border-slate-100 px-2 py-0.5 rounded text-slate-500 font-medium flex items-center gap-1 capitalize">
                      {platformIcons[journey.firstTouchPlatform]}
                      First touch: {journey.firstTouchPlatform}
                    </span>
                    <span className="text-[10px] bg-purple-50 text-purple-600 px-2 py-0.5 rounded font-semibold">
                      {journey.steps.length} steps
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
