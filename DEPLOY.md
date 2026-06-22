# Deploying Track1on1 (Vercel + managed PaaS)

For the full key/service checklist, see `PRODUCTION_LAUNCH_CHECKLIST.md`.

Track1on1 is a monorepo with three deployables and three stateful backing
services. The recommended managed-PaaS topology:

| Component | Host | Notes |
|---|---|---|
| `apps/marketing` | **Vercel** (static) | Vite SPA. Build → static assets. |
| `apps/dashboard` | **Vercel** (Next.js) | Next 15 app, Clerk auth. |
| `apps/backend` (API) | **Railway / Render / Fly** | Long-running Node (Hono). Serves `/l/:slug`, `/collect`, `/t.js`, API, webhooks. |
| `apps/backend` (worker) | same host, separate service | Runs BullMQ workers (`npm run worker:start`). |
| PostgreSQL | Railway/Render/Neon/Supabase | `DATABASE_URL`. |
| Redis | Railway/Render/Upstash | `REDIS_URL` (BullMQ queues and rate limiting). |
| ClickHouse | ClickHouse Cloud / self-host | analytics events. |

RabbitMQ is not required for production; the app uses BullMQ on Redis.

> The API process also runs the workers in-process, so for a minimal launch you
> can deploy **just the API service** and skip the separate worker. Split them
> out when event/DM/attribution volume grows — BullMQ distributes jobs across
> all connected workers automatically.

---

## 1. Backing services

1. Provision Postgres, Redis, and ClickHouse; collect their connection strings.
2. Apply the Postgres schema (from a machine with `DATABASE_URL` set to prod):
   ```bash
   npm run db:migrate            # prisma migrate deploy
   ```
3. Apply the ClickHouse schema: run `packages/clickhouse/clickhouse-init.sql`
   against your ClickHouse instance (ClickHouse Cloud SQL console or `clickhouse-client`).

---

## 2. Backend API service (Railway / Render / Fly)

- **Build:** `npm install && npm run build` (root build compiles packages + backend).
- **Start (API):** `npm run start --workspace=apps/backend`  → `node dist/index.js`
- **Start (worker, optional separate service):** `npm run worker:start --workspace=apps/backend`
- **Health check:** `GET /health`
- **Port:** respects `PORT` (default 3001).

### Required env (production)

```
NODE_ENV=production
PORT=3001
DATABASE_URL=postgresql://...
REDIS_URL=redis://...
CLICKHOUSE_HOST=https://...:8443
CLICKHOUSE_USER=...
CLICKHOUSE_PASSWORD=...
CLICKHOUSE_DATABASE=track1on1

# Public URLs
PUBLIC_APP_URL=https://app.track1on1.com           # dashboard origin (Stripe redirects, DSAR links)
PUBLIC_TRACKING_BASE_URL=https://api.track1on1.com # where /t.js + /l live

# Security (the server refuses unsafe production config)
FORCE_HTTPS=true
REQUIRE_AUTH=true
API_KEY=<long-random-string>                       # service-to-service + admin
ENCRYPTION_SECRET=<32+ char random>                # encrypts stored integration tokens
CORS_ALLOWED_ORIGINS=https://app.track1on1.com,https://track1on1.com
WEBHOOK_REQUIRE_SIGNATURE=true

# Auth
CLERK_SECRET_KEY=sk_live_...

# Billing (Stripe) — see §4
STRIPE_SECRET_KEY=sk_live_...
STRIPE_PRICE_STARTER=price_...
STRIPE_PRICE_PRO=price_...
STRIPE_PRICE_AGENCY=price_...
STRIPE_BILLING_WEBHOOK_SECRET=whsec_...

# Optional integrations
YOUTUBE_API_KEY=...
OPENAI_API_KEY=...
ZERNIO_API_KEY=...          # Auto-DM gateway
```

See `apps/backend/.env.example` for the complete, commented list.

---

## 3. Frontends (Vercel)

### Dashboard (`apps/dashboard`)
- Root directory: `apps/dashboard`
- Build command: `npm run build` · Output: `.next`
- Env:
  ```
  NEXT_PUBLIC_API_BASE_URL=https://api.track1on1.com
  NEXT_PUBLIC_TRACKING_BASE_URL=https://api.track1on1.com
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_live_...
  CLERK_SECRET_KEY=sk_live_...
  ```

### Marketing (`apps/marketing`)
- Root directory: `apps/marketing`
- Framework preset: Vite · Build: `npm run build` · Output: `dist`

> Because the dashboard and API are on different origins, the backend's
> `CORS_ALLOWED_ORIGINS` **must** include the dashboard origin. The on-site
> tracking script (`/t.js`, `/collect`, `/api/identify`) works on arbitrary
> customer domains — those endpoints reflect the caller's origin automatically.

---

## 4. Stripe billing setup

Current public plan names are **Pro**, **Max**, and **Agency**. Internal billing
keys are historical: `starter` means public Pro, and `pro` means public Max.

1. In the Stripe dashboard create **recurring Prices** for each plan, both
   intervals (the pricing page has a monthly/yearly toggle):
   - Monthly: Starter $149, Pro $298, Agency $908 →
     `STRIPE_PRICE_STARTER/PRO/AGENCY`
   - Yearly (~20% off, billed annually): Starter $119/mo, Pro $238/mo,
     Agency $726/mo → `STRIPE_PRICE_STARTER_YEARLY/PRO_YEARLY/AGENCY_YEARLY`
   For yearly, set the Stripe Price to a **yearly** billing period with the
   annual total (e.g. Starter = $1,428/yr). Copy each `price_…` ID.
2. Add a webhook endpoint pointing at:
   ```
   https://api.track1on1.com/webhooks/billing/stripe
   ```
   Subscribe to: `checkout.session.completed`,
   `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`. Copy the signing secret into
   `STRIPE_BILLING_WEBHOOK_SECRET`.
3. Users upgrade from **Dashboard → Settings → Plans & Billing** (Stripe
   Checkout). The webhook flips `planKey`/`planStatus`. Self-serve `POST /plan`
   is locked to the admin API key — users cannot grant themselves a paid tier.
4. "Manage billing" opens the Stripe Billing Portal (cancel / change card).

> The Stripe billing webhook is separate from the **attribution** webhooks
> (`/webhooks/:workspaceId/stripe`), which match customer purchases to content.

---

## 5. Post-deploy smoke checks

```bash
curl https://api.track1on1.com/health                       # → ok
curl https://api.track1on1.com/t.js | head                  # → tracking script JS
# Sign in to the dashboard, open Settings → Plans & Billing → Choose Pro
#   → redirects to Stripe Checkout. Complete a test-mode payment
#   → return to Settings shows the new plan active.
```
