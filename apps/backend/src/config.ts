import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production']).default('development'),
  PORT: z.string().transform(Number).default('3001'),
  PUBLIC_TRACKING_BASE_URL: z.string().url().optional(),

  // Comma-separated list of origins allowed to call the authenticated dashboard
  // API (/api/me, /api/workspaces, ...) with credentials. Public tracking
  // endpoints (/collect, /api/identify, /t.js, /l/*) always reflect the caller's
  // origin since they run on arbitrary customer domains. Empty = allow all (dev).
  CORS_ALLOWED_ORIGINS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
  
  // Database
  DATABASE_URL: z.string().url(),
  
  // Redis
  REDIS_URL: z.string().default('redis://localhost:6379'),
  
  // ClickHouse
  CLICKHOUSE_HOST: z.string().default('http://localhost:8123'),
  CLICKHOUSE_USER: z.string().default('default'),
  CLICKHOUSE_PASSWORD: z.string().default(''),
  CLICKHOUSE_DATABASE: z.string().default('track1on1'),
  
  // Clerk Auth (optional for development)
  CLERK_SECRET_KEY: z.string().optional(),
  
  // External APIs (Phase 2)
  YOUTUBE_API_KEY: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_CLIENT_ID: z.string().optional(),
  STRIPE_CLIENT_SECRET: z.string().optional(),
  STRIPE_OAUTH_REDIRECT_URL: z.string().url().optional(),
  HUBSPOT_CLIENT_ID: z.string().optional(),
  HUBSPOT_CLIENT_SECRET: z.string().optional(),
  HUBSPOT_OAUTH_REDIRECT_URL: z.string().url().optional(),
  WHOP_CLIENT_ID: z.string().optional(),
  WHOP_CLIENT_SECRET: z.string().optional(),
  WHOP_OAUTH_REDIRECT_URL: z.string().url().optional(),
  TEACHABLE_OAUTH_REDIRECT_URL: z.string().url().optional(),
  KIT_CLIENT_ID: z.string().optional(),
  KIT_CLIENT_SECRET: z.string().optional(),
  KIT_OAUTH_REDIRECT_URL: z.string().url().optional(),
  TYPEFORM_CLIENT_ID: z.string().optional(),
  TYPEFORM_CLIENT_SECRET: z.string().optional(),
  TYPEFORM_OAUTH_REDIRECT_URL: z.string().url().optional(),
  GOHIGHLEVEL_CLIENT_ID: z.string().optional(),
  GOHIGHLEVEL_CLIENT_SECRET: z.string().optional(),
  GOHIGHLEVEL_OAUTH_REDIRECT_URL: z.string().url().optional(),
  SLACK_CLIENT_ID: z.string().optional(),
  SLACK_CLIENT_SECRET: z.string().optional(),
  SLACK_OAUTH_REDIRECT_URL: z.string().url().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_OAUTH_REDIRECT_URL: z.string().url().optional(),
  CALENDLY_CLIENT_ID: z.string().optional(),
  CALENDLY_CLIENT_SECRET: z.string().optional(),
  CALENDLY_OAUTH_REDIRECT_URL: z.string().url().optional(),
  ZOOM_CLIENT_ID: z.string().optional(),
  ZOOM_CLIENT_SECRET: z.string().optional(),
  ZOOM_OAUTH_REDIRECT_URL: z.string().url().optional(),
  SALESFORCE_CLIENT_ID: z.string().optional(),
  SALESFORCE_CLIENT_SECRET: z.string().optional(),
  SALESFORCE_OAUTH_REDIRECT_URL: z.string().url().optional(),
  PIPEDRIVE_CLIENT_ID: z.string().optional(),
  PIPEDRIVE_CLIENT_SECRET: z.string().optional(),
  PIPEDRIVE_OAUTH_REDIRECT_URL: z.string().url().optional(),
  OPENAI_API_KEY: z.string().optional(),
  BUYER_DETECTION_AI_MODEL: z.string().default('gpt-4o-mini'),

  // Stripe billing (workspace subscriptions). Distinct from STRIPE_SECRET_KEY's
  // attribution use: these gate the plan a workspace is on. Price IDs come from
  // the Stripe dashboard (recurring prices). The billing webhook secret is the
  // signing secret for the billing endpoint (separate from attribution webhooks).
  // Monthly recurring prices.
  STRIPE_PRICE_STARTER: z.string().optional(),
  STRIPE_PRICE_PRO: z.string().optional(),
  STRIPE_PRICE_AGENCY: z.string().optional(),
  // Yearly recurring prices (the pricing page offers a monthly/yearly toggle).
  STRIPE_PRICE_STARTER_YEARLY: z.string().optional(),
  STRIPE_PRICE_PRO_YEARLY: z.string().optional(),
  STRIPE_PRICE_AGENCY_YEARLY: z.string().optional(),
  STRIPE_BILLING_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PUBLISHABLE_KEY: z.string().optional(),

  // Zernio — unified social publishing/DM gateway. One platform-wide key lets
  // creators connect their socials through Zernio's approved app, so Track1on1
  // never has to pass Meta/X/Reddit app review itself.
  ZERNIO_API_KEY: z.string().optional(),
  ZERNIO_BASE_URL: z.string().url().default('https://zernio.com/api/v1'),
  // Automatic Zernio analytics ingestion cadence. Set to 0 to disable the
  // repeatable social-analytics job while keeping manual sync enabled.
  ZERNIO_ANALYTICS_SYNC_EVERY_MINUTES: z.string().transform(Number).default('360'),
  // Signing secret for inbound Zernio webhooks (X-Zernio-Signature = hex
  // HMAC-SHA256 of the raw body). Set this to the secret configured on the
  // Zernio webhook; when unset, inbound webhooks are rejected in production.
  ZERNIO_WEBHOOK_SECRET: z.string().optional(),

  // Pipedream Connect is the SaaS integration/OAuth broker. It stores and
  // refreshes customer OAuth/API-key credentials for non-social apps.
  PIPEDREAM_CLIENT_ID: z.string().optional(),
  PIPEDREAM_CLIENT_SECRET: z.string().optional(),
  PIPEDREAM_PROJECT_ID: z.string().optional(),
  PIPEDREAM_ENVIRONMENT: z.enum(['development', 'production']).default('development'),
  PIPEDREAM_API_BASE_URL: z.string().url().default('https://api.pipedream.com'),
  PIPEDREAM_WEBHOOK_SIGNING_KEY: z.string().optional(),
  // Optional JSON map of provider -> Pipedream trigger component configs. Example:
  // {"calendly":[{"id":"calendly-new-event","configuredProps":{}}]}
  // Component ids must come from Pipedream's official trigger/component catalog.
  PIPEDREAM_TRIGGER_CONFIG_JSON: z.string().optional(),

  // Production hardening (all optional, dev-friendly defaults)
  // When set, workspace API routes require `Authorization: Bearer <key>` or `x-api-key`.
  API_KEY: z.string().optional(),
  RATE_LIMIT_ENABLED: z.string().transform((v) => v !== 'false').default('true'),
  RATE_LIMIT_WINDOW_MS: z.string().transform(Number).default('60000'),
  RATE_LIMIT_MAX: z.string().transform(Number).default('300'),

  // Encryption
  ENCRYPTION_SECRET: z.string().default('a-secure-default-encryption-key-for-t1o1-development-purposes'),

  // Rate Limiting Webhooks (per-IP)
  RATE_LIMIT_WEBHOOKS_MAX: z.string().transform(Number).default('1000'),
  RATE_LIMIT_WEBHOOKS_WINDOW_MS: z.string().transform(Number).default('60000'),
  // Per-workspace webhook ceiling (defends an unauth write path from a single
  // tenant being flooded regardless of source IP). 0 disables.
  RATE_LIMIT_WEBHOOKS_WORKSPACE_MAX: z.string().transform(Number).default('600'),

  // Webhook signature policy. When true, a webhook with NO configured signing
  // secret is rejected (fail closed). Off in dev for frictionless local testing;
  // forced on in production below unless explicitly set.
  WEBHOOK_REQUIRE_SIGNATURE: z.string().transform((v) => v === 'true').default('false'),

  // Optional outbound CRM push target (generic webhook).
  CRM_WEBHOOK_URL: z.string().url().optional(),

  // Data retention: comments/analyses older than this are eligible for purge.
  DATA_RETENTION_DAYS: z.string().transform(Number).default('365'),

  // Raw webhook payloads (WebhookEvent.payload) can contain buyer PII. Purge them
  // sooner than general data; they're only needed for short-term debugging/replay.
  WEBHOOK_PAYLOAD_RETENTION_DAYS: z.string().transform(Number).default('90'),

  /* ----------------------------- Privacy & compliance ---------------------- */
  // First-party tracking cookie. 90-day expiry per the compliance guide.
  TRACKING_COOKIE_NAME: z.string().default('t1o1_vid'),
  TRACKING_COOKIE_MAX_AGE_DAYS: z.string().transform(Number).default('90'),
  // Cookie domain for first-party cookies (e.g. ".track1on1.com"). Optional.
  TRACKING_COOKIE_DOMAIN: z.string().optional(),

  // Event-data retention (clicks/conversions in ClickHouse): 12 months.
  EVENT_RETENTION_DAYS: z.string().transform(Number).default('365'),
  // Days after a creator disconnects a source before its data is purged.
  YOUTUBE_DISCONNECT_PURGE_DAYS: z.string().transform(Number).default('7'),
  // Run the automatic retention sweep on a daily schedule.
  RETENTION_SWEEP_ENABLED: z.string().transform((v) => v !== 'false').default('true'),

  // Require explicit consent before setting any cookie for EU/EEA/UK visitors.
  EU_CONSENT_REQUIRED: z.string().transform((v) => v !== 'false').default('true'),

  // Public base URL for building DSAR verification links sent to end users.
  PUBLIC_APP_URL: z.string().url().optional(),

  // Transactional email (Resend). When RESEND_API_KEY is unset, email sending
  // is a graceful no-op (links are logged in dev) so the app runs without it.
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('Track1on1 <onboarding@resend.dev>'),

  // When true, requests arriving over plain HTTP (per x-forwarded-proto) are
  // 301-redirected to HTTPS. Enable in production behind a TLS-terminating proxy.
  FORCE_HTTPS: z.string().transform((v) => v === 'true').default('false'),

  // Master switch for the /api/workspaces auth guard. Off in dev so the local
  // dashboard works without seeding memberships; forced on in production.
  REQUIRE_AUTH: z.string().transform((v) => v === 'true').default('false'),
});

export const config = envSchema.parse(process.env);

// Secure-by-default in production: enforce HTTPS + auth unless explicitly set.
if (config.NODE_ENV === 'production') {
  if (process.env.FORCE_HTTPS === undefined) config.FORCE_HTTPS = true;
  if (process.env.REQUIRE_AUTH === undefined) config.REQUIRE_AUTH = true;
  // Fail closed on unsigned webhooks in production unless explicitly opted out.
  if (process.env.WEBHOOK_REQUIRE_SIGNATURE === undefined) config.WEBHOOK_REQUIRE_SIGNATURE = true;
}

// Fail closed: refuse to boot a production server with insecure defaults rather
// than silently running unauthenticated / with a publicly-known encryption key.
if (config.NODE_ENV === 'production') {
  const fatal: string[] = [];
  if (config.ENCRYPTION_SECRET.startsWith('a-secure-default')) {
    fatal.push('ENCRYPTION_SECRET is the public dev default — set a strong, unique 32+ char value.');
  }
  if (config.REQUIRE_AUTH && !config.API_KEY && !config.CLERK_SECRET_KEY) {
    fatal.push('Auth required but no credentials configured — set CLERK_SECRET_KEY (dashboard user auth) and/or API_KEY (service auth).');
  }
  if (fatal.length > 0) {
    throw new Error(
      `Refusing to start in production with insecure configuration:\n  - ${fatal.join('\n  - ')}\n` +
      'See policy.md §6. Set these env vars and restart.',
    );
  }
}

export default config;
