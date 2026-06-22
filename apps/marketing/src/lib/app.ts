/**
 * Base URL of the creator dashboard (Clerk signup → onboarding → checkout).
 * Configurable via VITE_APP_URL for different environments; defaults to the
 * production dashboard host.
 */
export const APP_URL: string =
  (import.meta.env.VITE_APP_URL as string | undefined)?.replace(/\/+$/, '') ||
  'https://app.track1on1.com';

/**
 * URL that starts the real signup flow. Lands on the dashboard sign-up page;
 * an optional plan key is carried through so onboarding can preselect it for
 * checkout.
 */
export function signupUrl(plan?: string): string {
  const base = `${APP_URL}/sign-up`;
  return plan ? `${base}?plan=${encodeURIComponent(plan)}` : base;
}
