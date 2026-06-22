'use client';

import React, { useState, useEffect } from 'react';
import { getAttributionData, getContentScores, AttributionModel, ContentScore } from '../../../lib/api';
import { BarChart3, TrendingUp, Grid3x3, Layers } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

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
    ...attribution.flatMap((a) => (a.data ?? []).map((d) => d.revenueUsd)),
    1
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <span className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--primary)]"></span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-[var(--foreground)] tracking-tight">Revenue Attribution Models</h2>
        <p className="text-sm text-[var(--foreground)]/60">Compare 5 attribution models: First-Touch, Last-Touch, Linear, Time-Decay, and Position-Based.</p>
      </div>

      {/* Model Selector */}
      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardContent className="p-6">
          <h3 className="text-xs font-bold text-[var(--foreground)]/50 uppercase tracking-wider mb-4">Select Attribution Model</h3>
          {attribution.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border)] p-5 text-sm text-[var(--foreground)]/60">
              No real attribution runs are available yet.
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {attribution.map((model) => (
                <Button
                  key={model.model}
                  onClick={() => setSelectedModel(model.model)}
                  variant={selectedModel === model.model ? 'secondary' : 'ghost'}
                  size="sm"
                  className="border border-[var(--border)]"
                >
                  {model.model.replace(/_/g, ' ')}
                </Button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Selected Model Details */}
      {selectedAttributionData && (
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)]">
                <BarChart3 size={20} className="text-[var(--primary)]" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[var(--foreground)]">
                  {selectedAttributionData.model.replace(/_/g, ' ')} Attribution
                </h3>
                <p className="text-xs text-[var(--foreground)]/60 mt-1">
                  {selectedAttributionData.model === 'FIRST_TOUCH' && 'Give 100% credit to first interaction'}
                  {selectedAttributionData.model === 'LAST_TOUCH' && 'Give 100% credit to last interaction'}
                  {selectedAttributionData.model === 'LINEAR' && 'Distribute credit equally across all touches'}
                  {selectedAttributionData.model === 'TIME_DECAY' && 'Weight recent touches more heavily'}
                  {selectedAttributionData.model === 'POSITION_BASED' && '40% first + 40% last + 20% middle'}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-[var(--border)] hover:bg-transparent">
                    <TableHead className="text-[var(--foreground)]/70">Content</TableHead>
                    <TableHead className="text-right text-[var(--foreground)]/70">Attributed Revenue</TableHead>
                    <TableHead className="text-[var(--foreground)]/70">Distribution</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selectedAttributionData.data.map((item, idx) => {
                    const totalRev = selectedAttributionData.data.reduce((sum, d) => sum + d.revenueUsd, 0);
                    const percentage = totalRev > 0 ? (item.revenueUsd / totalRev) * 100 : 0;
                    return (
                      <TableRow key={idx} className="border-b border-[var(--border)]/50 hover:bg-[var(--foreground)]/5">
                        <TableCell>
                          <span className="font-semibold text-[var(--foreground)]">{item.contentId}</span>
                        </TableCell>
                        <TableCell className="text-right">
                          <span className="font-bold text-[var(--foreground)]">
                            ${item.revenueUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Progress
                              value={(item.revenueUsd / maxRevenue) * 100}
                              className="w-full h-2"
                            />
                            <span className="text-xs font-semibold text-[var(--foreground)]/60 w-12 text-right">
                              {percentage.toFixed(1)}%
                            </span>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="border-t border-[var(--border)] my-4"></div>

            <div className="flex justify-between items-center px-4">
              <span className="font-semibold text-[var(--foreground)]">Total Revenue Attributed</span>
              <span className="text-xl font-bold text-[var(--primary)]">
                ${selectedAttributionData.data.reduce((sum, d) => sum + d.revenueUsd, 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Content Score Leaderboard */}
      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardContent className="p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)]">
              <Layers size={20} className="text-[var(--primary)]" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-[var(--foreground)]">Content Value Scores</h3>
              <p className="text-xs text-[var(--foreground)]/60 mt-1">Weekly scoring: Revenue × 0.5 + Leads × 100 + Customers × 500</p>
            </div>
          </div>

          <div className="overflow-x-auto">
            {contentScores.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border)] p-5 text-sm text-[var(--foreground)]/60">
                No real content value scores are available yet.
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-[var(--border)] hover:bg-transparent">
                    <TableHead className="text-[var(--foreground)]/70">Content Title</TableHead>
                    <TableHead className="text-[var(--foreground)]/70">Platform</TableHead>
                    <TableHead className="text-center text-[var(--foreground)]/70">Revenue Score</TableHead>
                    <TableHead className="text-center text-[var(--foreground)]/70">Leads</TableHead>
                    <TableHead className="text-center text-[var(--foreground)]/70">Customers</TableHead>
                    <TableHead className="text-right text-[var(--foreground)]/70">LTV Score</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {contentScores.map((score) => (
                    <TableRow key={score.contentId} className="border-b border-[var(--border)]/50 hover:bg-[var(--foreground)]/5">
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-semibold text-[var(--foreground)] line-clamp-1">{score.title}</span>
                          <span className="text-xs text-[var(--foreground)]/60">{score.contentId}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="capitalize border border-[var(--border)] bg-[var(--background)]">
                          {score.platform}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center font-semibold text-[var(--foreground)]">
                        ${score.revenueScore.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                      </TableCell>
                      <TableCell className="text-center font-semibold text-[var(--foreground)]">{score.leadScore}</TableCell>
                      <TableCell className="text-center font-semibold text-[var(--foreground)]">{score.customerScore}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          <TrendingUp size={14} className="text-emerald-600" />
                          <span className="font-bold text-[var(--foreground)]">
                            ${score.ltvScore.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Model Comparison */}
      <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
        <CardContent className="p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)]">
              <Grid3x3 size={20} className="text-[var(--primary)]" />
            </div>
            <h3 className="text-lg font-bold text-[var(--foreground)]">5-Model Comparison Matrix</h3>
          </div>

          {attribution.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border)] p-5 text-sm text-[var(--foreground)]/60">
              No model comparison is available until real attribution data exists.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-[var(--border)] hover:bg-transparent">
                    <TableHead className="text-[var(--foreground)]/70">Content ID</TableHead>
                    {attribution.map((m) => (
                      <TableHead key={m.model} className="text-right text-[var(--foreground)]/70">
                        <span className="text-xs whitespace-nowrap">{m.model.replace(/_/g, ' ')}</span>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selectedAttributionData?.data.map((item) => (
                    <TableRow key={item.contentId} className="border-b border-[var(--border)]/50 hover:bg-[var(--foreground)]/5">
                      <TableCell className="font-semibold text-[var(--foreground)]">{item.contentId}</TableCell>
                      {attribution.map((model) => {
                        const revenue = model.data.find((d) => d.contentId === item.contentId)?.revenueUsd ?? 0;
                        return (
                          <TableCell key={model.model} className="text-right">
                            <span className="text-xs font-semibold text-[var(--foreground)]">
                              ${revenue.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                            </span>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
