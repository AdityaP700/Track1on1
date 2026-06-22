'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Database, Check, ChevronsUpDown, Plus, Loader2 } from 'lucide-react';
import { useWorkspaceStore } from '@/lib/workspace-store';
import { createWorkspace } from '@/lib/api';

/**
 * Header workspace control: shows the active workspace, lets the user switch
 * between the workspaces they belong to, and create a new one. Switching reloads
 * the page so every client page re-fetches against the new slug (the slug is
 * persisted before reload, so the provider restores it).
 */
export function WorkspaceSwitcher() {
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const activeSlug = useWorkspaceStore((s) => s.activeSlug);
  const setActive = useWorkspaceStore((s) => s.setActive);

  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const active = workspaces.find((w) => w.slug === activeSlug);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setCreating(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const switchTo = (slug: string) => {
    if (slug === activeSlug) {
      setOpen(false);
      return;
    }
    setActive(slug);
    window.location.reload();
  };

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name || busy) return;
    setBusy(true);
    const ws = await createWorkspace(name);
    if (ws) {
      setActive(ws.slug);
      window.location.reload();
      return;
    }
    setBusy(false);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--sidebar-accent)] text-sm font-semibold text-[var(--foreground)] transition-all shadow-xs"
      >
        <Database size={14} className="text-[var(--foreground)]/60" />
        <span className="max-w-[160px] truncate">{active?.name ?? 'Workspace'}</span>
        <ChevronsUpDown size={13} className="text-[var(--foreground)]/40" />
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-1 w-64 overflow-hidden rounded-md border border-[var(--border)] bg-[var(--card)] shadow-lg">
          <div className="max-h-72 overflow-y-auto py-1">
            {workspaces.map((w) => (
              <button
                key={w.id}
                onClick={() => switchTo(w.slug)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-[var(--sidebar-accent)] transition-colors"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-semibold text-[var(--foreground)]">{w.name}</span>
                  <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--foreground)]/45">
                    {w.role}
                  </span>
                </span>
                {w.slug === activeSlug && <Check size={15} className="shrink-0 text-[var(--primary)]" />}
              </button>
            ))}
          </div>

          <div className="border-t border-[var(--border)]">
            {creating ? (
              <form onSubmit={submitCreate} className="flex items-center gap-2 p-2">
                <input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Workspace name"
                  className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-sm text-[var(--foreground)] outline-none focus:border-[var(--primary)]"
                />
                <button
                  type="submit"
                  disabled={busy || !newName.trim()}
                  className="flex items-center gap-1 rounded bg-[var(--primary)] px-2.5 py-1.5 text-xs font-bold text-[var(--primary-foreground)] disabled:opacity-50"
                >
                  {busy ? <Loader2 size={13} className="animate-spin" /> : 'Add'}
                </button>
              </form>
            ) : (
              <button
                onClick={() => setCreating(true)}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold text-[var(--foreground)]/80 hover:bg-[var(--sidebar-accent)] transition-colors"
              >
                <Plus size={15} />
                Create workspace
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
