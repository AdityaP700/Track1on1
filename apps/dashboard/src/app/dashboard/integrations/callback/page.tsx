'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { authedFetch, currentWorkspace } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/workspace-store';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3001';
const workspaceSlug = () => useWorkspaceStore.getState().activeSlug ?? currentWorkspace();

function closeOrReturn(provider: string | null) {
  window.opener?.postMessage({ type: 't1o1:integration-connected', provider }, window.location.origin);
  window.setTimeout(() => {
    if (window.opener) {
      window.close();
      return;
    }
    window.location.replace('/dashboard/integrations');
  }, 400);
}

function closeSocialOrReturn(platform: string | null, returnTo: string | null) {
  window.opener?.postMessage({ type: 't1o1:social-connected', platform }, window.location.origin);
  window.setTimeout(() => {
    if (window.opener) {
      window.close();
      return;
    }
    window.location.replace(returnTo && returnTo.startsWith('/dashboard') ? returnTo : '/dashboard/integrations');
  }, 400);
}

export default function IntegrationCallbackPage() {
  const [message, setMessage] = useState('Finalizing connection...');
  const provider = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('provider');
  }, []);
  const social = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('social');
  }, []);
  const returnTo = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('returnTo');
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function finalize() {
      if (social) {
        try {
          const response = await authedFetch(
            `${API_BASE}/api/workspaces/${workspaceSlug()}/social/accounts/sync`,
            { method: 'POST' },
          );
          if (!cancelled) {
            setMessage(response.ok ? 'Social account synced. Returning to integrations...' : 'Social account connected. Returning to integrations...');
          }
        } catch {
          if (!cancelled) setMessage('Social account connected. Returning to integrations...');
        } finally {
          if (!cancelled) closeSocialOrReturn(social, returnTo);
        }
        return;
      }

      if (!provider) {
        setMessage('Connection complete. Returning to integrations...');
        closeOrReturn(null);
        return;
      }

      try {
        const response = await authedFetch(
          `${API_BASE}/api/workspaces/${workspaceSlug()}/integrations/${provider}/pipedream/sync`,
          { method: 'POST' },
        );
        if (!cancelled) {
          setMessage(response.ok ? 'Connection synced. Returning to integrations...' : 'Connection saved. Returning to integrations...');
        }
      } catch {
        if (!cancelled) setMessage('Connection saved. Returning to integrations...');
      } finally {
        if (!cancelled) closeOrReturn(provider);
      }
    }

    void finalize();
    return () => {
      cancelled = true;
    };
  }, [provider, returnTo, social]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 text-slate-700">
      <Loader2 className="animate-spin text-violet-600" size={28} />
      <p className="text-sm font-semibold">{message}</p>
    </div>
  );
}
