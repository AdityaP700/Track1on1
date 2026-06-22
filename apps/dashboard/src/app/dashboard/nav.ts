import type { LucideIcon } from 'lucide-react';
import {
  LayoutGrid,
  Filter,
  MessageSquare,
  Send,
  Users,
  Plug,
  Building2,
  Youtube,
  Radar,
} from 'lucide-react';

export interface NavEntity {
  id: string;
  label: string;
  icon: LucideIcon;
  /** the single page this entity opens */
  href: string;
}

/**
 * Flat sidebar — one entity, one page. No sub-categories. Clicking an entity
 * opens exactly its page. Single source of truth for the rail (rendered in
 * dashboard/layout.tsx) and active-state detection.
 */
export const NAV: NavEntity[] = [
  { id: 'dashboard', label: 'Overview', icon: LayoutGrid, href: '/dashboard' },
  { id: 'funnel', label: 'Funnel Analytics', icon: Filter, href: '/dashboard/funnel' },
  { id: 'youtube', label: 'Youtube tracking', icon: Youtube, href: '/dashboard/youtube' },
  { id: 'custom-tracking', label: 'Custom Tracking', icon: Radar, href: '/dashboard/custom-tracking' },
  { id: 'comments', label: 'Comment Pipeline', icon: MessageSquare, href: '/dashboard/comments' },
  { id: 'dm', label: 'DM Closer', icon: Send, href: '/dashboard/dm' },
  { id: 'leads', label: 'Leads', icon: Users, href: '/dashboard/leads' },
  { id: 'integrations', label: 'Integrations', icon: Plug, href: '/dashboard/integrations' },
  { id: 'workspace', label: 'Workspace', icon: Building2, href: '/dashboard/settings' },
];

/** strip query/hash for path comparison */
function basePath(href: string): string {
  return href.split('?')[0].split('#')[0];
}

export function pathMatches(pathname: string, href: string): boolean {
  const p = basePath(href);
  if (p === '/dashboard') return pathname === '/dashboard';
  return pathname === p || pathname.startsWith(`${p}/`);
}

/** The entity that owns the current route. */
export function findActiveEntity(pathname: string): NavEntity {
  for (const entity of NAV) {
    if (pathMatches(pathname, entity.href)) return entity;
  }
  return NAV[0];
}
