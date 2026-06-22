'use client';

import React, { useState, useEffect } from 'react';
import { getContentCRMItems } from '../../../lib/api';
import { 
  Users, 
  Video, 
  Sparkles,
  Link2,
  DollarSign,
  ArrowRightLeft,
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface CRMItem {
  type: 'customer' | 'content';
  id: string;
  title: string;
  subtitle: string;
  revenue: number;
  relations: Array<{ id: string; title: string; revenue: number }>;
}

export default function ContentCRMPage() {
  const [items, setItems] = useState<CRMItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<CRMItem | null>(null);

  useEffect(() => {
    getContentCRMItems().then((res) => {
      setItems(res);
      if (res.length > 0) setSelectedItem(res[0]);
    });
  }, []);

  const handleSelectRelation = (relId: string) => {
    const matched = items.find(item => item.id === relId);
    if (matched) setSelectedItem(matched);
  };

  const totalRevenue = items.reduce((sum, item) => sum + item.revenue, 0);
  const totalCustomers = items.filter(i => i.type === 'customer').length;
  const totalContent = items.filter(i => i.type === 'content').length;
  const totalRelations = items.reduce((sum, item) => sum + item.relations.length, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-[var(--foreground)] tracking-tight">Content CRM</h2>
        <p className="text-sm text-[var(--foreground)]/60">Track the bi-directional relationship between content assets and customer revenue.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Total Revenue Tracked</p>
              <p className="mt-1 text-xl font-black text-[var(--foreground)]">
                {totalRevenue.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)]/80">
              <DollarSign size={20} className="text-emerald-600" />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Customers</p>
              <p className="mt-1 text-xl font-black text-[var(--foreground)]">{totalCustomers}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-sky-600">
              <Users size={20} />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Content Assets</p>
              <p className="mt-1 text-xl font-black text-[var(--foreground)]">{totalContent}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-rose-600">
              <Video size={20} />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider">Relationships</p>
              <p className="mt-1 text-xl font-black text-[var(--foreground)]">{totalRelations}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--primary)]">
              <Link2 size={20} />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: CRM Ledger */}
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm flex flex-col h-[600px]">
          <CardHeader className="p-4 border-b border-[var(--border)] flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-xs font-bold text-[var(--foreground)]/60 uppercase tracking-wider">Content CRM Ledger</CardTitle>
            <Badge variant="outline" className="bg-[var(--sidebar-accent)] border-[var(--border)] text-[var(--foreground)]">{items.length} nodes</Badge>
          </CardHeader>
          <CardContent className="flex-1 overflow-y-auto p-2">
            {items.length === 0 ? (
              <div className="flex h-full items-center justify-center px-5 text-center text-sm text-[var(--foreground)]/50">
                No real CRM nodes are connected yet.
              </div>
            ) : (
              <div className="flex flex-col gap-1 w-full">
                {items.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setSelectedItem(item)}
                    className={`flex items-start justify-between gap-3 p-3 rounded-lg transition-all border text-left w-full ${
                      selectedItem?.id === item.id
                        ? 'bg-[var(--sidebar-accent)] text-[var(--sidebar-accent-foreground)] border-[var(--border)] shadow-xs'
                        : 'border-transparent hover:bg-[var(--sidebar-accent)]/40 hover:border-[var(--border)]/20'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className={`h-9 w-9 rounded-lg flex items-center justify-center flex-shrink-0 border ${
                        item.type === 'customer'
                          ? selectedItem?.id === item.id 
                            ? 'bg-[var(--background)] text-sky-600 border-[var(--border)]' 
                            : 'bg-sky-50 text-sky-600 border-sky-100'
                          : selectedItem?.id === item.id 
                            ? 'bg-[var(--background)] text-rose-600 border-[var(--border)]' 
                            : 'bg-rose-50 text-rose-600 border-rose-100'
                      }`}>
                        {item.type === 'customer' ? <Users size={16} /> : <Video size={16} />}
                      </div>
                      <div className="min-w-0">
                        <span className="font-bold text-sm block truncate text-[var(--foreground)]">
                          {item.title}
                        </span>
                        <span className="text-xs truncate block text-[var(--foreground)]/60">
                          {item.subtitle}
                        </span>
                      </div>
                    </div>

                    <span className="text-xs font-bold self-center text-[var(--foreground)]">
                      {item.revenue.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right: Selected Node Mapping Detail */}
        <Card className="border border-[var(--border)] bg-[var(--card)] shadow-sm lg:col-span-2 flex flex-col h-[600px]">
          {selectedItem ? (
            <div className="flex flex-col h-full">
              {/* Header Node Info */}
              <div className="p-6 border-b border-[var(--border)]">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className={`h-12 w-12 rounded-xl flex items-center justify-center border ${
                      selectedItem.type === 'customer'
                        ? 'bg-sky-50 text-sky-600 border-sky-100'
                        : 'bg-rose-50 text-rose-600 border-rose-100'
                    }`}>
                      {selectedItem.type === 'customer' ? <Users size={20} /> : <Video size={20} />}
                    </div>
                    <div>
                      <Badge variant="outline" className={`text-[10px] uppercase font-bold tracking-wider ${
                        selectedItem.type === 'customer' ? 'bg-sky-50 text-sky-800 border-sky-200' : 'bg-rose-50 text-rose-800 border-rose-200'
                      }`}>
                        {selectedItem.type} node
                      </Badge>
                      <h3 className="font-bold text-[var(--foreground)] text-lg leading-tight mt-1">{selectedItem.title}</h3>
                      <p className="text-xs text-[var(--foreground)]/60 font-medium">{selectedItem.subtitle}</p>
                    </div>
                  </div>

                  <div className="text-right sm:text-right text-left">
                    <span className="text-[10px] font-bold text-[var(--foreground)]/50 uppercase tracking-wider block">Financial Impact</span>
                    <span className="text-2xl font-black text-emerald-600">
                      {selectedItem.revenue.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}
                    </span>
                  </div>
                </div>
              </div>

              {/* Graph Link / Mapping Details */}
              <div className="flex-1 overflow-y-auto p-6">
                <div className="space-y-4">
                  <h4 className="text-xs font-bold text-[var(--foreground)]/60 uppercase tracking-widest flex items-center gap-1.5">
                    <ArrowRightLeft size={14} className="text-[var(--primary)]" />
                    <span>Bi-directional Relationships ({selectedItem.relations.length})</span>
                  </h4>

                  <div className="space-y-2">
                    {selectedItem.relations.length === 0 ? (
                      <div className="rounded-lg border border-sky-100 bg-sky-50/50 p-4 text-sky-800 flex items-center gap-2">
                        <Sparkles size={16} className="text-sky-600" />
                        <span className="text-sm font-semibold">No relationships recorded for this node yet.</span>
                      </div>
                    ) : (
                      selectedItem.relations.map((rel, idx) => (
                        <Card
                          key={idx}
                          onClick={() => handleSelectRelation(rel.id)}
                          className="border border-[var(--border)]/70 bg-[var(--background)] hover:bg-[var(--sidebar-accent)]/30 cursor-pointer transition-all hover:scale-[1.005]"
                        >
                          <div className="p-4 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <Link2 size={16} className="text-[var(--primary)] flex-shrink-0" />
                              <span className="text-sm font-semibold text-[var(--foreground)] truncate">
                                {rel.title}
                              </span>
                            </div>

                            {rel.revenue > 0 && (
                              <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 text-xs font-bold">
                                {rel.revenue.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}
                              </Badge>
                            )}
                          </div>
                        </Card>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="p-4 border-t border-[var(--border)] bg-[var(--sidebar)]/30">
                <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-3 text-xs text-[var(--foreground)]/70 flex items-center gap-2 shadow-2xs">
                  <Sparkles size={14} className="text-[var(--primary)]" />
                  <span>Click any related item to jump to that node&apos;s CRM record.</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-[var(--foreground)]/50 p-6">
              <Users size={48} className="stroke-1 mb-4 text-[var(--foreground)]/30" />
              <span className="text-sm text-center font-medium">
                {items.length === 0 ? 'CRM relationships will appear after real customer/content data is connected.' : 'Select an item in the ledger to view its CRM connections.'}
              </span>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
