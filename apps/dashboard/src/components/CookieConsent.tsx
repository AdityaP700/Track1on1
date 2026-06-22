'use client';

import { useEffect, useState } from 'react';

/**
 * GDPR cookie-consent banner. Shows once until the visitor accepts or declines.
 * The choice is stored in localStorage + a first-party cookie (`t1o1_consent`)
 * which the on-site tracking script (/t.js) reads to decide whether to track.
 *
 * If the browser sends Do Not Track or Global Privacy Control, we treat that as
 * an implicit decline and never show the banner (the signal already answers it).
 */
const CONSENT_KEY = 't1o1_consent';

function hasPrivacySignal(): boolean {
  const dnt =
    (navigator as unknown as { doNotTrack?: string }).doNotTrack ||
    (window as unknown as { doNotTrack?: string }).doNotTrack;
  const gpc = (navigator as unknown as { globalPrivacyControl?: boolean }).globalPrivacyControl;
  return dnt === '1' || dnt === 'yes' || gpc === true;
}

function persistConsent(value: 'granted' | 'denied') {
  try {
    localStorage.setItem(CONSENT_KEY, value);
  } catch {
    /* ignore */
  }
  document.cookie = `${CONSENT_KEY}=${value}; path=/; max-age=7776000; SameSite=Lax${
    location.protocol === 'https:' ? '; Secure' : ''
  }`;
}

export function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let decided = false;
    try {
      decided = Boolean(localStorage.getItem(CONSENT_KEY));
    } catch {
      decided = false;
    }
    if (!decided && hasPrivacySignal()) {
      persistConsent('denied');
      decided = true;
    }
    // Consent state can only be read client-side (localStorage), so it must be
    // resolved after mount to avoid a hydration mismatch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisible(!decided);
  }, []);

  if (!visible) return null;

  const decide = (value: 'granted' | 'denied') => {
    persistConsent(value);
    setVisible(false);
  };

  return (
    <div
      role="dialog"
      aria-label="Cookie consent"
      className="fixed bottom-4 left-1/2 z-50 w-[min(640px,calc(100%-2rem))] -translate-x-1/2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 shadow-md"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-[var(--foreground)]/80">
          We use first-party cookies to measure which content drives revenue. We never set
          third-party cookies or sell your data. See our{' '}
          <a href="/privacy" className="underline hover:text-[var(--foreground)]">
            Privacy Policy
          </a>
          .
        </p>
        <div className="flex flex-none gap-2">
          <button
            onClick={() => decide('denied')}
            className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium text-[var(--foreground)]/80 hover:bg-[var(--sidebar-accent)]"
          >
            Decline
          </button>
          <button
            onClick={() => decide('granted')}
            className="rounded-md bg-[var(--primary)] px-3 py-1.5 text-sm font-semibold text-[var(--primary-foreground)] hover:opacity-90"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  );
}
