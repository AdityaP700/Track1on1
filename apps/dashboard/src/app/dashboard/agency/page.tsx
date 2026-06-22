'use client';

import React, { useState, useEffect } from 'react';
import { Building2, DollarSign, Link2, Users } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { getAgencyDashboard, setActiveWorkspace, type AgencyWorkspace } from '@/lib/api';

export default function AgencyPage() {
  const [workspaces, setWorkspaces] = useState<AgencyWorkspace[]>([]);
  const [totals, setTotals] = useState<{ workspaces: number; conversions?: number; revenueUsd?: number }>({ workspaces: 0 });
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    getAgencyDashboard().then((res) => {
      if (res === null || res.error) setLocked(true);
      setWorkspaces(res?.workspaces ?? []);
      setTotals(res?.totals ?? { workspaces: 0 });
      setLoading(false);
    });
  }, []);

  function openWorkspace(slug: string) {
    setActiveWorkspace(slug);
    window.location.assign('/dashboard');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-[var(--foreground)] tracking-tight">Agency Dashboard</h2>
        <p className="text-sm text-[var(--foreground)]/60">All your client workspaces and their performance in one place.</p>
      </div>

      {locked ? (
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-8 text-center text-sm text-[var(--foreground)]/50">
            The multi-client agency dashboard requires the Agency plan on at least one workspace.
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Clients</p>
                  <p className="mt-1 text-2xl font-black text-sky-600">{totals.workspaces}</p>
                </div>
                <Building2 size={20} className="text-sky-500" />
              </CardContent>
            </Card>
            <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Total Conversions</p>
                  <p className="mt-1 text-2xl font-black text-emerald-600">{(totals.conversions ?? 0).toLocaleString()}</p>
                </div>
                <Users size={20} className="text-emerald-500" />
              </CardContent>
            </Card>
            <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Total Revenue</p>
                  <p className="mt-1 text-2xl font-black text-indigo-600">
                    {(totals.revenueUsd ?? 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}
                  </p>
                </div>
                <DollarSign size={20} className="text-indigo-500" />
              </CardContent>
            </Card>
          </div>

          <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
            <CardContent className="p-6">
              <h3 className="mb-6 flex items-center gap-2 text-base font-bold text-[var(--foreground)]">
                <Building2 size={18} className="text-sky-500" />
                Client Workspaces
              </h3>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="border-b border-[var(--border)] hover:bg-transparent">
                      <TableHead className="text-[var(--foreground)]/70">Workspace</TableHead>
                      <TableHead className="text-[var(--foreground)]/70">Plan</TableHead>
                      <TableHead className="text-center text-[var(--foreground)]/70">Role</TableHead>
                      <TableHead className="text-center text-[var(--foreground)]/70">Links</TableHead>
                      <TableHead className="text-center text-[var(--foreground)]/70">Members</TableHead>
                      <TableHead className="text-center text-[var(--foreground)]/70">Conversions</TableHead>
                      <TableHead className="text-right text-[var(--foreground)]/70">Revenue</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={7} className="py-8 text-center text-sm text-[var(--foreground)]/50">
                          Loading clients…
                        </TableCell>
                      </TableRow>
                    ) : workspaces.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="py-8 text-center text-sm text-[var(--foreground)]/50">
                          No client workspaces found.
                        </TableCell>
                      </TableRow>
                    ) : (
                      workspaces.map((w) => (
                        <TableRow
                          key={w.id}
                          className="cursor-pointer border-b border-[var(--border)]/50 hover:bg-[var(--foreground)]/5"
                          onClick={() => openWorkspace(w.slug)}
                        >
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Link2 size={14} className="text-sky-500" />
                              <span className="font-bold text-[var(--foreground)]">{w.name}</span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[10px]">{w.plan}</Badge>
                          </TableCell>
                          <TableCell className="text-center text-xs text-[var(--foreground)]/70">{w.role}</TableCell>
                          <TableCell className="text-center text-[var(--foreground)]">{w.smartLinks}</TableCell>
                          <TableCell className="text-center text-[var(--foreground)]">{w.members}</TableCell>
                          <TableCell className="text-center text-[var(--foreground)]">{w.conversions}</TableCell>
                          <TableCell className="text-right font-bold text-[var(--foreground)]">
                            {w.revenueUsd.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
