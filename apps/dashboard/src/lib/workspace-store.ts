'use client';

import { create } from 'zustand';
import { setActiveWorkspace, type MyWorkspace } from './api';

/**
 * Client-side store of the user's workspaces + which one is active. `setActive` is
 * the single choke point: it pushes the slug into the `lib/api` module holder (so
 * every `/api/workspaces/*` call uses it) and persists the choice to localStorage.
 */

const LS_KEY = 't1o1.activeWorkspace';

export type WorkspaceStatus = 'idle' | 'loading' | 'ready' | 'error';

interface WorkspaceState {
  workspaces: MyWorkspace[];
  activeSlug: string | null;
  status: WorkspaceStatus;
  setWorkspaces: (workspaces: MyWorkspace[]) => void;
  setActive: (slug: string) => void;
  setStatus: (status: WorkspaceStatus) => void;
}

export const useWorkspaceStore = create<WorkspaceState>()((set) => ({
  workspaces: [],
  activeSlug: null,
  status: 'idle',
  setWorkspaces: (workspaces) => set({ workspaces }),
  setActive: (slug) => {
    setActiveWorkspace(slug);
    try {
      localStorage.setItem(LS_KEY, slug);
    } catch {
      // ignore storage failures (private mode, quota)
    }
    set({ activeSlug: slug });
  },
  setStatus: (status) => set({ status }),
}));

/** The workspace slug persisted from a previous session, if any. */
export function readPersistedSlug(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(LS_KEY);
  } catch {
    return null;
  }
}

/** The active workspace's display name (for the switcher button). */
export function useActiveWorkspaceName(): string | null {
  return useWorkspaceStore((s) => s.workspaces.find((w) => w.slug === s.activeSlug)?.name ?? null);
}
