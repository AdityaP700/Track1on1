'use client';

import React, { useEffect } from 'react';
import { useUser } from '@clerk/nextjs';
import { useRouter } from 'next/navigation';
import { Loader2, AlertTriangle } from 'lucide-react';
import { bootstrapWorkspaces } from '@/lib/api';
import { useWorkspaceStore, readPersistedSlug } from '@/lib/workspace-store';

/**
 * Resolves the logged-in user's active workspace before rendering the dashboard.
 * On first sign-in the backend auto-provisions an empty workspace. Children are
 * gated behind a loading state so no page mounts and fires `/api/workspaces/<demo>`
 * calls (which would 403) before the real active slug is set.
 */
export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn } = useUser();
  const router = useRouter();
  const status = useWorkspaceStore((s) => s.status);
  const setWorkspaces = useWorkspaceStore((s) => s.setWorkspaces);
  const setActive = useWorkspaceStore((s) => s.setActive);
  const setStatus = useWorkspaceStore((s) => s.setStatus);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      router.replace('/sign-in');
      return;
    }

    let cancelled = false;

    const run = async () => {
      setStatus('loading');
      const result = await bootstrapWorkspaces();
      if (cancelled) return;

      if (!result || result.workspaces.length === 0) {
        setStatus('error');
        return;
      }

      const persisted = readPersistedSlug();
      const active =
        result.workspaces.find((w) => w.slug === persisted)?.slug ?? result.workspaces[0].slug;

      setWorkspaces(result.workspaces);
      setActive(active);
      setStatus('ready');
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, router, setWorkspaces, setActive, setStatus]);

  if (isLoaded && !isSignedIn) {
    return (
      <div className="flex h-full min-h-[60vh] flex-col items-center justify-center gap-3 text-[var(--foreground)]/60">
        <Loader2 className="animate-spin" size={28} />
        <p className="text-sm font-medium">Redirecting to sign in...</p>
      </div>
    );
  }

  // Clerk still loading, or bootstrap in flight.
  if (!isLoaded || status === 'idle' || status === 'loading') {
    return (
      <div className="flex h-full min-h-[60vh] flex-col items-center justify-center gap-3 text-[var(--foreground)]/60">
        <Loader2 className="animate-spin" size={28} />
        <p className="text-sm font-medium">Loading your workspace…</p>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="flex h-full min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
        <AlertTriangle className="text-amber-500" size={28} />
        <p className="text-sm font-semibold text-[var(--foreground)]">Could not load your workspace</p>
        <p className="max-w-sm text-xs text-[var(--foreground)]/60">
          The backend may be unavailable. Check your connection and try again.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="mt-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-sm font-semibold text-[var(--foreground)] transition-all hover:bg-[var(--sidebar-accent)]"
        >
          Retry
        </button>
      </div>
    );
  }

  return <>{children}</>;
}
