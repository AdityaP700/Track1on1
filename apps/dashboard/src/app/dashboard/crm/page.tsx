'use client';

import React, { useState, useEffect } from 'react';
import { getContentCRMItems } from '../../../lib/api';
import { 
  Users, 
  Video, 
  MessageSquare,
  Sparkles,
  Link2,
  DollarSign,
  ArrowRightLeft
} from 'lucide-react';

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

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Content CRM</h2>
        <p className="text-sm text-slate-500">Track the bi-directional relationship between content assets and customer revenue.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left: CRM Ledger */}
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden flex flex-col h-[600px]">
          <div className="p-4 border-b border-slate-50 bg-slate-50/50 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Content CRM Ledger</span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-50 p-2 space-y-1">
            {items.map((item) => (
              <div 
                key={item.id} 
                onClick={() => setSelectedItem(item)}
                className={`p-4 rounded-xl cursor-pointer transition-all flex items-start justify-between gap-4 ${
                  selectedItem?.id === item.id 
                    ? 'bg-purple-50/60 border border-purple-100 shadow-sm' 
                    : 'hover:bg-slate-50/80 border border-transparent'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className={`h-9 w-9 rounded-xl flex items-center justify-center ${
                    item.type === 'customer' 
                      ? 'bg-blue-50 text-blue-600' 
                      : 'bg-red-50 text-red-600'
                  }`}>
                    {item.type === 'customer' ? <Users size={16} /> : <Video size={16} />}
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-slate-800 text-sm block truncate">{item.title}</span>
                    <span className="text-xs text-slate-400 font-semibold truncate block">{item.subtitle}</span>
                  </div>
                </div>

                <span className="text-xs font-extrabold text-slate-900 self-center">
                  ${item.revenue.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Selected Node Mapping Detail */}
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 lg:col-span-2 flex flex-col h-[600px]">
          {selectedItem ? (
            <div className="flex flex-col h-full justify-between">
              <div>
                {/* Header Node Info */}
                <div className="flex items-start justify-between pb-6 border-b border-slate-50">
                  <div className="flex items-center gap-4">
                    <div className={`h-12 w-12 rounded-2xl flex items-center justify-center font-extrabold text-lg ${
                      selectedItem.type === 'customer' 
                        ? 'bg-blue-100 text-blue-700' 
                        : 'bg-red-100 text-red-700'
                    }`}>
                      {selectedItem.type === 'customer' ? <Users size={20} /> : <Video size={20} />}
                    </div>
                    <div>
                      <span className="text-xs font-bold text-purple-600 uppercase tracking-wider bg-purple-50 px-2 py-0.5 rounded">
                        {selectedItem.type} node
                      </span>
                      <h3 className="font-extrabold text-slate-800 text-lg leading-tight mt-1">{selectedItem.title}</h3>
                      <p className="text-xs text-slate-400 font-medium">{selectedItem.subtitle}</p>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Financial Impact</span>
                    <span className="text-2xl font-black text-purple-600">${selectedItem.revenue.toLocaleString()}</span>
                  </div>
                </div>

                {/* Graph Link / Mapping Details */}
                <div className="py-6 space-y-4">
                  <h4 className="text-xs font-extrabold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                    <ArrowRightLeft size={14} className="text-purple-500" />
                    Bi-directional Relationships
                  </h4>

                  <div className="space-y-3">
                    {selectedItem.relations.map((rel, idx) => (
                      <div 
                        key={idx} 
                        onClick={() => handleSelectRelation(rel.id)}
                        className="flex items-center justify-between p-4 rounded-xl border border-slate-100 bg-slate-50/50 hover:bg-purple-50/30 hover:border-purple-200 cursor-pointer transition-all group"
                      >
                        <div className="flex items-center gap-3">
                          <Link2 size={16} className="text-slate-400 group-hover:text-purple-500 transition-colors" />
                          <span className="text-sm font-semibold text-slate-700 group-hover:text-purple-900 truncate max-w-sm sm:max-w-md">
                            {rel.title}
                          </span>
                        </div>
                        
                        {rel.revenue > 0 && (
                          <span className="text-xs font-bold text-slate-900 bg-white border border-slate-100 px-2 py-1 rounded-lg">
                            ${rel.revenue.toLocaleString()}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-100 p-4 rounded-xl text-xs text-slate-400 font-semibold text-center">
                Tip: Clicking any related item automatically jumps to and inspects that node&apos;s CRM record.
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-400">
              <Users size={48} className="stroke-1 mb-4" />
              <span>Select an item in the ledger to view its CRM connections.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
