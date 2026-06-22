'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { UserButton } from '@clerk/nextjs';
import {
  Bell,
  LifeBuoy,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sun,
} from 'lucide-react';
import { useTheme } from '@/app/providers';
import { OnboardingChecklist } from '@/components/OnboardingChecklist';
import { WorkspaceProvider } from '@/components/WorkspaceProvider';
import { WorkspaceSwitcher } from '@/components/WorkspaceSwitcher';
import { NAV, type NavEntity, findActiveEntity } from './nav';

const SIDEBAR_ORDER = ['dashboard', 'funnel', 'youtube', 'custom-tracking', 'leads', 'comments', 'dm', 'integrations', 'workspace'];
const SIDEBAR_NAV = SIDEBAR_ORDER.map((id) => NAV.find((entity) => entity.id === id)).filter(
  (entity): entity is NavEntity => Boolean(entity),
);

function EntityNav({
  entity,
  active,
  collapsed,
}: {
  entity: NavEntity;
  active: boolean;
  collapsed: boolean;
}) {
  const Icon = entity.icon;

  return (
    <Link
      href={entity.href}
      title={entity.label}
      className={`group/item relative flex h-10 items-center rounded-lg transition-colors ${
        collapsed ? 'mx-2 justify-center' : 'mx-3 gap-3 px-3'
      }`}
      style={{
        background: active ? 'rgba(255,255,255,0.075)' : 'transparent',
        color: active ? 'var(--ef-text)' : 'var(--ef-text-faint)',
      }}
    >
      <span
        className={`absolute top-1/2 -translate-y-1/2 rounded-r-full transition-all duration-200 ${
          collapsed ? 'left-0' : '-left-3'
        }`}
        style={{ height: active ? 18 : 0, width: 3, background: 'var(--ef-accent)' }}
      />
      <span
        className="grid h-5 w-5 shrink-0 place-items-center transition-colors group-hover/item:text-[var(--ef-text)]"
        style={{ color: active ? 'var(--ef-accent)' : undefined }}
      >
        <Icon size={18} />
      </span>
      {!collapsed && (
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold group-hover/item:text-[var(--ef-text)]">
          {entity.label}
        </span>
      )}
    </Link>
  );
}

function DashboardSidebar({
  activeId,
  collapsed,
  onToggle,
}: {
  activeId: string;
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <aside
      className={`shrink-0 overflow-hidden border-r transition-[width] duration-200 ease-out ${
        collapsed ? 'w-[76px]' : 'w-[304px]'
      }`}
      style={{ background: 'var(--ef-bg)', borderColor: 'var(--ef-border)' }}
    >
      <div className="flex h-full min-h-0 flex-col">
        <div
          className={`flex h-16 shrink-0 items-center gap-3 border-b ${
            collapsed ? 'justify-center px-2' : 'px-4'
          }`}
          style={{ borderColor: 'var(--ef-border)' }}
        >
          <Link href="/dashboard" className={`flex min-w-0 items-center gap-3 ${collapsed ? 'justify-center' : 'flex-1'}`}>
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[13px] font-bold"
              style={{ background: 'var(--ef-text)', color: 'var(--ef-bg)' }}
            >
              1:1
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate text-[15px] font-semibold" style={{ color: 'var(--ef-text)' }}>
                  Track 1ON1
                </div>
                <div className="truncate text-[11px]" style={{ color: 'var(--ef-text-ghost)' }}>
                  Attribution OS
                </div>
              </div>
            )}
          </Link>
          <button
            onClick={onToggle}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors hover:bg-[var(--ef-card-hover)]"
            style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text-dim)' }}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overflow-x-hidden py-4">
          {SIDEBAR_NAV.map((entity) => (
            <EntityNav key={entity.id} entity={entity} active={entity.id === activeId} collapsed={collapsed} />
          ))}
        </nav>

        {!collapsed && (
          <div className="mx-3 mb-3 rounded-xl border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
            <div className="flex items-center gap-2 text-[12px] font-semibold" style={{ color: 'var(--ef-text)' }}>
              Active workspace
            </div>
            <div className="mt-2">
              <WorkspaceSwitcher />
            </div>
          </div>
        )}

        <div
          className={`flex h-16 shrink-0 items-center gap-3 border-t ${collapsed ? 'justify-center px-2' : 'px-4'}`}
          style={{ borderColor: 'var(--ef-border)' }}
        >
          <div className="shrink-0">
            <UserButton afterSignOutUrl="/sign-in" />
          </div>
          {!collapsed && (
            <>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold" style={{ color: 'var(--ef-text)' }}>
                  Account
                </div>
                <div className="truncate text-[11px]" style={{ color: 'var(--ef-text-ghost)' }}>
                  Signed in
                </div>
              </div>
              <button
                className="flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:bg-[var(--ef-card-hover)]"
                style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}
                title="Help"
                aria-label="Help"
              >
                <LifeBuoy size={15} />
              </button>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}

function TopBar({
  activeEntity,
  collapsed,
  theme,
  toggleTheme,
}: {
  activeEntity: NavEntity;
  collapsed: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
}) {
  const ActiveIcon = activeEntity.icon;

  return (
    <header
      className="flex h-16 shrink-0 items-center gap-4 border-b px-6"
      style={{ background: 'var(--ef-bg)', borderColor: 'var(--ef-border)' }}
    >
      <div className="flex min-w-0 items-center gap-2">
        <ActiveIcon size={16} style={{ color: 'var(--ef-accent)' }} />
        <span className="truncate text-[15px] font-semibold" style={{ color: 'var(--ef-text)' }}>
          {activeEntity.label}
        </span>
      </div>

      <div className="flex-1" />

      <button
        className="hidden items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors hover:bg-[var(--ef-card-hover)] sm:flex"
        style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text-faint)' }}
      >
        <Search size={15} />
        <span className="text-[12px]">Search</span>
        <kbd
          className="rounded border px-1.5 text-[11px]"
          style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-ghost)' }}
        >
          /
        </kbd>
      </button>

      <button
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border transition-colors hover:bg-[var(--ef-card-hover)]"
        style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text-dim)' }}
        aria-label="Notifications"
        title="Notifications"
      >
        <Bell size={16} />
        <span
          className="ef-pulse absolute right-2 top-2 h-1.5 w-1.5 rounded-full"
          style={{ background: 'var(--ef-pos)' }}
        />
      </button>

      <button
        onClick={toggleTheme}
        aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
        className="flex h-9 w-9 items-center justify-center rounded-lg border transition-colors hover:bg-[var(--ef-card-hover)]"
        style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text-dim)' }}
      >
        {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
      </button>

      <div className={collapsed ? 'hidden lg:block' : 'hidden'}>
        <WorkspaceSwitcher />
      </div>
    </header>
  );
}

function OverviewShell({
  children,
  activeEntity,
  collapsed,
  onToggle,
  theme,
  toggleTheme,
}: {
  children: React.ReactNode;
  activeEntity: NavEntity;
  collapsed: boolean;
  onToggle: () => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
}) {
  return (
    <div className="efferd flex h-screen" style={{ background: 'var(--ef-bg)' }}>
      <DashboardSidebar activeId={activeEntity.id} collapsed={collapsed} onToggle={onToggle} />
      <div className="flex flex-1 flex-col overflow-hidden">
        <TopBar activeEntity={activeEntity} collapsed={collapsed} theme={theme} toggleTheme={toggleTheme} />
        <main className="flex-1 overflow-y-auto" style={{ background: 'var(--ef-bg)' }}>
          <WorkspaceProvider>
            <OnboardingChecklist />
            {children}
          </WorkspaceProvider>
        </main>
      </div>
    </div>
  );
}

function AppShell({
  children,
  activeEntity,
  collapsed,
  onToggle,
  theme,
  toggleTheme,
}: {
  children: React.ReactNode;
  activeEntity: NavEntity;
  collapsed: boolean;
  onToggle: () => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
}) {
  return (
    <div className="efferd flex h-screen" style={{ background: 'var(--ef-bg)' }}>
      <DashboardSidebar activeId={activeEntity.id} collapsed={collapsed} onToggle={onToggle} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar activeEntity={activeEntity} collapsed={collapsed} theme={theme} toggleTheme={toggleTheme} />
        <main className="min-h-0 flex-1 overflow-y-auto" style={{ background: 'var(--ef-bg)' }}>
          <WorkspaceProvider>{children}</WorkspaceProvider>
        </main>
      </div>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = React.useState(false);

  const activeEntity = findActiveEntity(pathname);
  const isOverview = pathname === '/dashboard';
  const toggleSidebar = () => setCollapsed((value) => !value);

  if (isOverview) {
    return (
      <OverviewShell
        activeEntity={activeEntity}
        collapsed={collapsed}
        onToggle={toggleSidebar}
        theme={theme}
        toggleTheme={toggleTheme}
      >
        {children}
      </OverviewShell>
    );
  }

  return (
    <AppShell
      activeEntity={activeEntity}
      collapsed={collapsed}
      onToggle={toggleSidebar}
      theme={theme}
      toggleTheme={toggleTheme}
    >
      {children}
    </AppShell>
  );
}
