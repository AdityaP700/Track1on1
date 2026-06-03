import React from 'react';
import Link from 'next/link';
import { UserButton } from '@clerk/nextjs';
import { 
  LayoutDashboard, 
  Map, 
  Youtube, 
  MessageSquare, 
  Database, 
  Users, 
  Settings,
  TrendingUp,
  BarChart3
} from 'lucide-react';

interface SidebarLinkProps {
  href: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}

function SidebarLink({ href, icon, children }: SidebarLinkProps) {
  return (
    <Link 
      href={href} 
      className="flex items-center gap-3 px-4 py-3 text-slate-600 hover:text-purple-600 hover:bg-purple-50 rounded-xl transition-all duration-200 font-medium text-sm"
    >
      {icon}
      <span>{children}</span>
    </Link>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-screen bg-[#fbfaff]">
      {/* Sidebar */}
      <aside className="w-64 border-r border-slate-100 bg-white flex flex-col justify-between">
        <div className="p-6">
          {/* Logo */}
          <div className="flex items-center gap-2 mb-8">
            <div className="h-9 w-9 bg-purple-600 rounded-xl flex items-center justify-center text-white font-bold text-lg shadow-md shadow-purple-200">
              1:1
            </div>
            <div>
              <span className="font-extrabold text-lg text-slate-900 tracking-tight">TRACK 1ON1</span>
              <p className="text-[10px] text-slate-400 font-semibold tracking-wider uppercase">Revenue OS</p>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="space-y-1">
            <SidebarLink href="/dashboard" icon={<LayoutDashboard size={18} />}>
              Overview
            </SidebarLink>
            <SidebarLink href="/dashboard/journeys" icon={<Map size={18} />}>
              Customer Journeys
            </SidebarLink>
            
            {/* Phase 2 Intelligence */}
            <div className="pt-2 mt-2 border-t border-slate-100">
              <p className="text-xs font-bold text-slate-400 uppercase tracking-wider px-4 py-2">Intelligence</p>
              <SidebarLink href="/dashboard/attribution" icon={<BarChart3 size={18} />}>
                Attribution Models
              </SidebarLink>
            </div>

            {/* Channels */}
            <div className="pt-2 mt-2 border-t border-slate-100">
              <p className="text-xs font-bold text-slate-400 uppercase tracking-wider px-4 py-2">Channels</p>
              <SidebarLink href="/dashboard/youtube" icon={<Youtube size={18} />}>
                YouTube Timestamps
              </SidebarLink>
              <SidebarLink href="/dashboard/dm-attribution" icon={<MessageSquare size={18} />}>
                DM Attribution
              </SidebarLink>
              <SidebarLink href="/dashboard/reddit" icon={<TrendingUp size={18} />}>
                Reddit Intelligence
              </SidebarLink>
            </div>

            {/* Data */}
            <div className="pt-2 mt-2 border-t border-slate-100">
              <p className="text-xs font-bold text-slate-400 uppercase tracking-wider px-4 py-2">Data</p>
              <SidebarLink href="/dashboard/crm" icon={<Users size={18} />}>
                Content CRM
              </SidebarLink>
            </div>
          </nav>
        </div>

        {/* Footer Area with User Profile */}
        <div className="p-6 border-t border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <UserButton afterSignOutUrl="/sign-in" />
            <div className="flex flex-col">
              <span className="font-semibold text-sm text-slate-800">My Workspace</span>
              <span className="text-xs text-slate-400">Creator Tier</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Pane */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Header */}
        <header className="h-16 border-b border-slate-100 bg-white px-8 flex items-center justify-between">
          <h1 className="text-lg font-bold text-slate-800">Dashboard</h1>
          <div className="flex items-center gap-4">
            {/* Workspace Simulator Dropdown */}
            <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-100 cursor-pointer hover:bg-slate-100 transition-colors">
              <Database size={14} className="text-slate-400" />
              <span className="text-xs font-semibold text-slate-600">Acme Creator Inc.</span>
            </div>
          </div>
        </header>

        {/* Dynamic Panel */}
        <main className="flex-1 overflow-y-auto p-8 bg-[#fbfaff]">
          {children}
        </main>
      </div>
    </div>
  );
}
