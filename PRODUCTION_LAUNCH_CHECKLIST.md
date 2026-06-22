# Track1on1 Production Launch Checklist

This is the launch sheet. Fill these before exposing a real multi-tenant SaaS.

## Critical Security Bugs Fixed In This Pass

- Public diagnostics were exposed at `/api/diagnostics` and `/api/diagnostics/failed-jobs`. They are now service-key protected in production.
- Legacy analytics aliases (`/buyer-detection`, `/intelligence`) could leak tenant analytics by workspace slug. They are now service-key protected in production.
- Public verification webhooks could mark leads as verified/customer without provider signature verification. They now use the same signature/token policy as provider webhooks.
- Unsigned providers such as Kit/Teachable/ActiveCampaign no longer pass on URL secrecy alone in production. They must send the workspace secret as `x-t1o1-webhook-token` or `?t1o1_token=...`.
- Legacy `/webhooks/:platform/comment` could queue social DM jobs by workspace id. It is now service-key protected in production.
- Stored integration tokens/secrets now use authenticated AES-256-GCM encryption for new writes, while legacy CBC secrets remain readable.
- Zernio inbound webhook now uses the size-guarded webhook body reader.

## Launch Blockers

- Do not launch with `NODE_ENV=development`.
- Do not launch without Clerk user auth and real workspace memberships.
- Do not launch without `WEBHOOK_REQUIRE_SIGNATURE=true`.
- Do not launch without `ENCRYPTION_SECRET` set to a long random value.
- Do not launch with dashboard/API CORS open to every origin.
- Do not claim Typeform OAuth auto-installs webhooks yet. OAuth config exists, but the product still needs the form picker + auto webhook install flow.
- Do not enable a provider card as "fully automatic" unless its OAuth callback also creates/subscribes webhooks or clearly shows the exact manual step.

## Production Services

Use this minimum stack:

| Need | Recommended | Env |
|---|---|---|
| Backend API | Railway, Render, Fly, or similar long-running Node host | `PORT`, all backend env |
| Dashboard | Vercel Next.js | dashboard env |
| Marketing site | Vercel static/Vite | marketing env |
| Postgres | Neon, Supabase, Railway Postgres, Render Postgres | `DATABASE_URL` |
| Redis | Upstash Redis, Railway Redis, Render Redis | `REDIS_URL` |
| ClickHouse | ClickHouse Cloud | `CLICKHOUSE_HOST`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE` |
| Auth | Clerk | Clerk keys |
| Billing | Stripe | Stripe secret, price IDs, billing webhook secret |
| Transaction email | Resend | `RESEND_API_KEY`, `EMAIL_FROM` |
| Social OAuth/DM gateway | Zernio | `ZERNIO_API_KEY`, `ZERNIO_WEBHOOK_SECRET` |
| SaaS integration OAuth broker | Pipedream Connect | `PIPEDREAM_CLIENT_ID`, `PIPEDREAM_CLIENT_SECRET`, `PIPEDREAM_PROJECT_ID`, `PIPEDREAM_WEBHOOK_SIGNING_KEY` |
| AI comment classification | OpenAI or Groq-compatible code after adapter | `OPENAI_API_KEY` currently |

RabbitMQ is not required. The code uses BullMQ on Redis.

## Backend Required Env

```env
NODE_ENV=production
PORT=3001

DATABASE_URL=postgresql://...
REDIS_URL=rediss://...
CLICKHOUSE_HOST=https://...
CLICKHOUSE_USER=...
CLICKHOUSE_PASSWORD=...
CLICKHOUSE_DATABASE=track1on1

PUBLIC_APP_URL=https://app.track1on1.com
PUBLIC_TRACKING_BASE_URL=https://api.track1on1.com
CORS_ALLOWED_ORIGINS=https://app.track1on1.com,https://track1on1.com

FORCE_HTTPS=true
REQUIRE_AUTH=true
WEBHOOK_REQUIRE_SIGNATURE=true
API_KEY=<64+ char random service key>
ENCRYPTION_SECRET=<64+ char random secret>

CLERK_SECRET_KEY=sk_live_...

PIPEDREAM_CLIENT_ID=...
PIPEDREAM_CLIENT_SECRET=...
PIPEDREAM_PROJECT_ID=proj_...
PIPEDREAM_ENVIRONMENT=production
PIPEDREAM_API_BASE_URL=https://api.pipedream.com
PIPEDREAM_WEBHOOK_SIGNING_KEY=...
```

Generate `API_KEY` and `ENCRYPTION_SECRET` locally:

```powershell
[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
```

Run that twice. Use one output for `API_KEY`, one for `ENCRYPTION_SECRET`.

## Dashboard Env

```env
NEXT_PUBLIC_API_BASE_URL=https://api.track1on1.com
NEXT_PUBLIC_API_URL=https://api.track1on1.com
NEXT_PUBLIC_TRACKING_BASE_URL=https://api.track1on1.com
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_live_...
CLERK_SECRET_KEY=sk_live_...
```

## Marketing Env

```env
VITE_APP_URL=https://app.track1on1.com
```

## Database Setup

1. Create Postgres in Neon/Supabase/Railway/Render.
2. Put the connection string in `DATABASE_URL`.
3. Run:

```powershell
& 'C:\Program Files\nodejs\npm.cmd' run db:migrate
```

4. Create ClickHouse Cloud service.
5. Run `packages/clickhouse/clickhouse-init.sql` in the ClickHouse SQL console.

## Clerk

Get keys:

1. Clerk Dashboard -> create production application.
2. Configure domains:
   - Dashboard: `https://app.track1on1.com`
   - API/backend origin as allowed redirect/origin if Clerk asks.
3. Copy:
   - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
   - `CLERK_SECRET_KEY`

Required behavior:

- Dashboard calls `/api/me/bootstrap` after sign-in.
- Every `/api/workspaces/:workspaceId/*` call must carry the Clerk bearer token.
- A user can only access workspaces where they have a `Member` row.

## Stripe Billing

Get keys:

1. Stripe Dashboard -> Developers -> API keys:
   - `STRIPE_SECRET_KEY=sk_live_...`
   - `STRIPE_PUBLISHABLE_KEY=pk_live_...`
2. Stripe Dashboard -> Product catalog -> create recurring prices.
3. Copy price IDs:
   - `STRIPE_PRICE_STARTER` = public **Pro** monthly price
   - `STRIPE_PRICE_PRO` = public **Max** monthly price
   - `STRIPE_PRICE_AGENCY` = public **Agency** monthly price
   - same for yearly: `*_YEARLY`
4. Stripe Dashboard -> Developers -> Webhooks -> Add endpoint:
   - URL: `https://api.track1on1.com/webhooks/billing/stripe`
   - Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
   - Copy signing secret to `STRIPE_BILLING_WEBHOOK_SECRET`.

## Zernio

Needed for Instagram/X/Reddit/LinkedIn social connect, comment ingestion, and Auto DM.

Get keys from Zernio:

- `ZERNIO_API_KEY`
- `ZERNIO_BASE_URL` if not default
- `ZERNIO_WEBHOOK_SECRET`

Backend route:

```text
https://api.track1on1.com/webhooks/zernio
```

In production this route rejects events unless the HMAC signature matches `ZERNIO_WEBHOOK_SECRET`.

## Pipedream Connect

Needed for one-click OAuth/API-key onboarding for supported non-social SaaS tools. Pipedream stores and refreshes customer credentials; Track1on1 still owns attribution capture through SmartLinks, webhooks, hidden fields, tracking script, and ClickHouse/DB events.

Get keys:

1. Create or open a Pipedream project at `https://pipedream.com/projects`.
2. Project Settings -> copy Project ID -> `PIPEDREAM_PROJECT_ID`.
3. Workspace API settings -> New OAuth Client -> copy:
   - `PIPEDREAM_CLIENT_ID`
   - `PIPEDREAM_CLIENT_SECRET`
4. Set `PIPEDREAM_ENVIRONMENT=production`.
5. Add connection webhook URL:

```text
https://api.track1on1.com/webhooks/pipedream
```

6. Copy the returned webhook signing key -> `PIPEDREAM_WEBHOOK_SIGNING_KEY`.

Pipedream app slug matrix checked against Pipedream docs/registry on 2026-06-18:

| Track1on1 provider | Pipedream app slug | Auth mode | Launch status |
|---|---|---|---|
| Stripe Connect | `stripe` | OAuth | Connect supported. Keep billing webhooks in Track1on1. |
| Whop | `whop` | OAuth | Connect supported. Payment/membership attribution still needs event delivery. |
| Calendly | `calendly_v2` | OAuth | Connect supported. Booking events still need webhook/trigger mapping. |
| GoHighLevel | `gohighlevel` | OAuth | Connect supported. Funnel/appointment/opportunity events still need mapping. |
| Kajabi | `kajabi` | OAuth | Connect supported. Purchases/forms still need hidden fields and events. |
| ClickFunnels | `clickfunnels` | OAuth | Connect supported. Funnel attribution still needs hidden fields/events. |
| Teachable | `teachable` | OAuth | Connect supported. Enrollment/payment attribution still needs events. |
| Kit / ConvertKit | `convertkit` | OAuth | Connect supported. Subscriber/purchase attribution still needs custom fields/events. |
| HubSpot | `hubspot` | OAuth | Connect supported. Deal/contact events need webhook or sync function. |
| Close CRM | `close` | OAuth | Connect supported. Opportunity events need webhook/sync mapping. |
| Salesforce | `salesforce_rest_api` | OAuth | Connect supported. Opportunity attribution needs object sync/webhook mapping. |
| Typeform | `typeform` | OAuth | Connect supported. Still needs form picker + webhook install for full self-serve. |
| Tally | `tally` | API key | Connect supported via key-style auth. Hidden fields/webhooks carry attribution. |
| Cal.com | `cal_com` | OAuth | Connect supported. Booking events still need webhook mapping. |

Do not claim "OAuth complete = attribution complete." Pipedream solves account auth. Conversion attribution still requires SmartLinks plus one of: hidden fields, checkout metadata, provider webhook/trigger delivery, or the on-site tracking script.

## YouTube

Needed for channel connect, video import, comment sync, and retention-based timestamp estimates.

Google Cloud steps:

1. Create Google Cloud project.
2. Enable YouTube Data API v3.
3. Create API key -> `YOUTUBE_API_KEY`.
4. Configure OAuth consent screen.
5. Create OAuth Web client:
   - Redirect URI: `https://api.track1on1.com/api/integrations/youtube/callback`
6. Copy:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_OAUTH_REDIRECT_URL=https://api.track1on1.com/api/integrations/youtube/callback`

Note: exact "viewer clicked at timestamp while watching on youtube.com" is not exposed by YouTube. The system supports exact timestamp only through WatchLink, and estimated timestamp heatmaps using retention + click totals when YouTube Analytics retention is available.

## Email

Resend:

1. Verify `track1on1.com` in Resend.
2. Add DNS records Resend gives you.
3. Create API key -> `RESEND_API_KEY`.
4. Set:

```env
EMAIL_FROM="Track1on1 <support@track1on1.com>"
```

Zoho inbox ownership is fine, but Resend still needs domain DNS verification to send reliably.

## AI

Currently the backend calls OpenAI for buyer-intent classification when configured.

```env
OPENAI_API_KEY=sk-...
BUYER_DETECTION_AI_MODEL=gpt-4o-mini
```

Groq can be added, but the current code path is OpenAI-specific unless an adapter has been added.

## Native OAuth Provider Keys

Add only the providers you want users to connect on day one.

| Provider | Required env | Where to get it | Launch note |
|---|---|---|---|
| Typeform | `TYPEFORM_CLIENT_ID`, `TYPEFORM_CLIENT_SECRET`, `TYPEFORM_OAUTH_REDIRECT_URL` | Typeform developer app | OAuth exists, but automatic form picker/webhook install is still required for full self-serve UX. |
| Calendly | `CALENDLY_CLIENT_ID`, `CALENDLY_CLIENT_SECRET`, `CALENDLY_OAUTH_REDIRECT_URL` | Calendly developer app | Auto webhook setup exists in backend. |
| Stripe Connect | `STRIPE_CLIENT_ID`, `STRIPE_CLIENT_SECRET`, `STRIPE_OAUTH_REDIRECT_URL` | Stripe Connect OAuth settings | Connected-account attribution webhook still needs Stripe signing secret handling per workspace/platform route. |
| Whop | `WHOP_CLIENT_ID`, `WHOP_CLIENT_SECRET`, `WHOP_OAUTH_REDIRECT_URL` | Whop developer dashboard | OAuth config exists; webhook subscription UX must be verified before claiming one-click setup. |
| HubSpot | `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET`, `HUBSPOT_OAUTH_REDIRECT_URL` | HubSpot developer app | OAuth config exists; app scopes/webhook subscription must be verified. |
| Kit | `KIT_CLIENT_ID`, `KIT_CLIENT_SECRET`, `KIT_OAUTH_REDIRECT_URL` | Kit developer app | Webhooks are treated as unsigned-by-design, so user/provider must include the Track1on1 token. |
| GoHighLevel | `GOHIGHLEVEL_CLIENT_ID`, `GOHIGHLEVEL_CLIENT_SECRET`, `GOHIGHLEVEL_OAUTH_REDIRECT_URL` | GHL marketplace app | Uses GHL signature verification where headers are present. |
| Teachable | `TEACHABLE_OAUTH_REDIRECT_URL` plus per-school setup | School owner creates OAuth app in Teachable admin | Teachable requires school-specific app credentials; not a normal single global SaaS OAuth unless marketplace/app flow is approved. |
| Salesforce | `SALESFORCE_CLIENT_ID`, `SALESFORCE_CLIENT_SECRET`, `SALESFORCE_OAUTH_REDIRECT_URL` | Salesforce connected app | OAuth config exists; webhook/event setup needs productized UX. |
| Pipedrive | `PIPEDRIVE_CLIENT_ID`, `PIPEDRIVE_CLIENT_SECRET`, `PIPEDRIVE_OAUTH_REDIRECT_URL` | Pipedrive app | Optional. |
| Zoom | `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`, `ZOOM_OAUTH_REDIRECT_URL` | Zoom marketplace app | Optional. |
| Slack | `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_OAUTH_REDIRECT_URL` | Slack app | Optional. |

Production redirect URL pattern:

```text
https://api.track1on1.com/api/integrations/<provider>/callback
```

## Webhook Security Rules For Launch

- Keep `WEBHOOK_REQUIRE_SIGNATURE=true`.
- For signed providers, store each workspace/provider signing secret through the Integrations page/API.
- For unsigned providers, use the generated workspace secret as a bearer token:

```text
https://api.track1on1.com/webhooks/<workspaceSlug>/<provider>?t1o1_token=<secret>
```

or header:

```text
x-t1o1-webhook-token: <secret>
```

- Do not expose `allowUnsigned=true` in production UX unless it still requires the token.

## What I Still Need From You

Send these values when ready:

- Final domains:
  - Dashboard domain
  - API/tracking domain
  - Marketing domain
- Production Postgres `DATABASE_URL`
- Production Redis `REDIS_URL`
- ClickHouse Cloud host/user/password/database
- Clerk publishable key + secret key
- Stripe live secret key, publishable key, six price IDs, billing webhook secret
- Resend API key and verified sender
- Zernio API key and webhook secret
- YouTube API key, Google OAuth client id/secret
- OpenAI API key
- OAuth credentials for whichever providers you want live on day one

## Final Smoke Test

After deploy:

```powershell
Invoke-RestMethod https://api.track1on1.com/health
Invoke-WebRequest https://api.track1on1.com/t.js
```

Then test:

- Sign up through Clerk.
- Bootstrap workspace.
- Create or import one YouTube video.
- Generate one SmartLink.
- Click it from a real browser.
- Submit a Typeform/Tally/Calendly/Stripe test event with Track1on1 fields.
- Confirm analytics, lead, activity timeline, webhook event, and attribution update.
