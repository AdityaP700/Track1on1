'use client';

import React, { useState, useEffect } from 'react';
import { getAttributionData, getContentScores, AttributionModel, ContentScore } from '../../../lib/api';
import { BarChart3, TrendingUp, Grid3x3, Layers } from 'lucide-react';

const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];

export default function AttributionPage() {
  const [attribution, setAttribution] = useState<AttributionModel[]>([]);
  const [contentScores, setContentScores] = useState<ContentScore[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>('FIRST_TOUCH');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      try {
        const attr = await getAttributionData();
        const scores = await getContentScores();
        setAttribution(attr.attributions);
        setContentScores(scores);
      } catch (error) {
        console.error('Failed to load attribution data:', error);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  const selectedAttributionData = attribution.find((a) => a.model === selectedModel);
  const maxRevenue = Math.max(
    ...attribution.flatMap((a) => a.data.map((d) => d.revenueUsd))
  );

  if (loading) {
    return <div className="text-slate-500">Loading attribution models...</div>;
  }

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Revenue Attribution Models</h2>
        <p className="text-sm text-slate-500">Compare 5 attribution models: First-Touch, Last-Touch, Linear, Time-Decay, and Position-Based.</p>
      </div>

      {/* Model Selector */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6">
        <h3 className="text-sm font-bold text-slate-600 mb-4 uppercase tracking-wider">Select Attribution Model</h3>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          {attribution.map((model) => (
            <button
              key={model.model}
              onClick={() => setSelectedModel(model.model)}
              className={`px-4 py-2 rounded-lg font-semibold text-sm transition-all ${
                selectedModel === model.model
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {model.model.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Selected Model Details */}
      {selectedAttributionData && (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-50 flex items-center gap-3">
            <BarChart3 size={20} className="text-blue-600" />
            <div>
              <h3 className="text-base font-bold text-slate-800">
                {selectedAttributionData.model.replace(/_/g, ' ')} Attribution
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                {selectedAttributionData.model === 'FIRST_TOUCH' && 'Give 100% credit to first interaction'}
                {selectedAttributionData.model === 'LAST_TOUCH' && 'Give 100% credit to last interaction'}
                {selectedAttributionData.model === 'LINEAR' && 'Distribute credit equally across all touches'}
                {selectedAttributionData.model === 'TIME_DECAY' && 'Weight recent touches more heavily'}
                {selectedAttributionData.model === 'POSITION_BASED' && '40% first + 40% last + 20% middle'}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/50 text-slate-400 text-xs font-bold uppercase border-b border-slate-100">
                  <th className="p-4">Content</th>
                  <th className="p-4 text-right">Attributed Revenue</th>
                  <th className="p-4">Distribution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {selectedAttributionData.data.map((item, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/40 transition-colors">
                    <td className="p-4">
                      <div className="flex items-center gap-2">
                        <div
                          className="w-3 h-3 rounded-full"
                          style={{ backgroundColor: COLORS[idx % COLORS.length] }}
                        />
                        <span className="font-medium text-slate-700">{item.contentId}</span>
                      </div>
                    </td>
                    <td className="p-4 text-right">
                      <span className="font-extrabold text-slate-900">
                        ${item.revenueUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                      </span>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="flex-grow bg-slate-100 rounded-full h-2 overflow-hidden">
                          <div
                            className="h-full transition-all"
                            style={{
                              width: `${(item.revenueUsd / maxRevenue) * 100}%`,
                              backgroundColor: COLORS[idx % COLORS.length],
                            }}
                          />
                        </div>
                        <span className="text-xs font-semibold text-slate-600 w-10 text-right">
                          {((item.revenueUsd / selectedAttributionData.data.reduce((sum, d) => sum + d.revenueUsd, 0)) * 100).toFixed(1)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="p-4 bg-slate-50/50 border-t border-slate-100 flex justify-between items-center">
            <span className="font-semibold text-slate-700">Total Revenue Attributed</span>
            <span className="text-lg font-extrabold text-slate-900">
              ${selectedAttributionData.data.reduce((sum, d) => sum + d.revenueUsd, 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
            </span>
          </div>
        </div>
      )}

      {/* Content Score Leaderboard */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-50 flex items-center gap-3">
          <Layers size={20} className="text-purple-600" />
          <div>
            <h3 className="text-base font-bold text-slate-800">Content Value Scores</h3>
            <p className="text-xs text-slate-500 mt-1">Weekly scoring: Revenue × 0.5 + Leads × 100 + Customers × 500</p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/50 text-slate-400 text-xs font-bold uppercase border-b border-slate-100">
                <th className="p-4">Content Title</th>
                <th className="p-4">Platform</th>
                <th className="p-4 text-center">Revenue Score</th>
                <th className="p-4 text-center">Leads</th>
                <th className="p-4 text-center">Customers</th>
                <th className="p-4 text-right">LTV Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {contentScores.map((score) => (
                <tr key={score.contentId} className="hover:bg-slate-50/40 transition-colors">
                  <td className="p-4">
                    <div className="flex flex-col">
                      <span className="font-semibold text-slate-800 line-clamp-1">{score.title}</span>
                      <span className="text-xs text-slate-500">{score.contentId}</span>
                    </div>
                  </td>
                  <td className="p-4">
                    <span className="inline-block bg-slate-100 text-slate-700 px-2.5 py-1 rounded-full text-xs font-semibold capitalize">
                      {score.platform}
                    </span>
                  </td>
                  <td className="p-4 text-center font-semibold text-slate-700">
                    ${score.revenueScore.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                  </td>
                  <td className="p-4 text-center font-semibold text-slate-700">{score.leadScore}</td>
                  <td className="p-4 text-center font-semibold text-slate-700">{score.customerScore}</td>
                  <td className="p-4 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <TrendingUp size={14} className="text-green-600" />
                      <span className="font-extrabold text-slate-900">
                        ${score.ltvScore.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Model Comparison */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6">
        <div className="flex items-center gap-3 mb-6">
          <Grid3x3 size={20} className="text-orange-600" />
          <h3 className="text-base font-bold text-slate-800">5-Model Comparison Matrix</h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-100">
                <th className="p-3">Content ID</th>
                {attribution.map((m) => (
                  <th key={m.model} className="p-3 text-right">
                    <span className="text-xs">{m.model.replace(/_/g, '\n')}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {selectedAttributionData?.data.map((item) => (
                <tr key={item.contentId} className="hover:bg-slate-50/40">
                  <td className="p-3 font-semibold text-slate-800">{item.contentId}</td>
                  {attribution.map((model) => {
                    const revenue = model.data.find((d) => d.contentId === item.contentId)?.revenueUsd ?? 0;
                    return (
                      <td key={model.model} className="p-3 text-right">
                        <span className="text-xs font-semibold text-slate-700">
                          ${revenue.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
