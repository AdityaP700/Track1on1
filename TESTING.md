# Local Testing Playbook

How to run Track1on1 locally and test the major features end-to-end. Commands
assume the repo root and a bash-like shell.

---

## 0. Prerequisites

- **Docker Desktop running** (the daemon must be up — start the app first).
- Node 20+ and `npm install` already run at the repo root.

---

## 1. Bring up infrastructure

```bash
docker compose up -d            # postgres, redis, clickhouse, rabbitmq
docker compose ps               # all should be healthy
```

Apply schemas:

```bash
npm run db:migrate              # Postgres (Prisma)
npm run db:seed                 # creates the 'acme' workspace
# ClickHouse: run packages/clickhouse/clickhouse-init.sql against :8123 if not auto-applied
```

---

## 2. Configure & start the backend

Copy `apps/backend/.env.example` → `apps/backend/.env` and set at least:

```
DATABASE_URL=postgresql://track1on1:track1on1_secure_password@localhost:5432/track1on1
REDIS_URL=redis://localhost:6379
CLICKHOUSE_HOST=http://localhost:8123
CLICKHOUSE_PASSWORD=track1on1_clickhouse_password
ZERNIO_API_KEY=sk_...            # your Zernio key (for the Instagram DM feature)
```

`REQUIRE_AUTH` defaults off in dev, so API calls below need no auth header.

```bash
npm run dev:backend             # API on http://localhost:3001 (also runs workers in-process)
curl http://localhost:3001/health   # → ok
```

Grab the seeded workspace id (the slug is `acme`):

```bash
WS=acme                         # routes accept the slug or the uuid
```

---

## 3. Instagram Auto-DM (Zernio comment-to-DM automation)

This is the real Instagram flow. Track1on1 registers a **native Zernio
comment-to-DM automation**: Zernio watches comments on your IG post and DMs the
commenter itself.

### 3a. Connect an Instagram account through Zernio

```bash
# 1. Get the Instagram OAuth URL (this also auto-creates the workspace's Zernio
#    profile on first call) and open the returned url in a browser to authorize.
curl -s http://localhost:3001/api/workspaces/$WS/zernio/instagram/connect
#   → { "platform":"instagram", "profileId":"...", "url":"https://www.instagram.com/oauth/authorize?...manage_comments,manage_messages..." }

# 2. After authorizing in the browser, sync the connected accounts into Track1on1
curl -s -X POST http://localhost:3001/api/workspaces/$WS/zernio/accounts/sync
```

> The OAuth URL requests `instagram_business_manage_comments` and
> `instagram_business_manage_messages` — the scopes the auto-DM needs. You need
> an **Instagram Business/Creator** account (personal accounts can't use the
> messaging API).

### 3b. Create a DM campaign → registers the Zernio automation

```bash
curl -s -X POST http://localhost:3001/api/workspaces/$WS/dm-campaigns \
  -H 'Content-Type: application/json' \
  -d '{
        "platform": "INSTAGRAM",
        "name": "Lead Magnet",
        "platformPostId": "<your IG post/reel id>",
        "keywords": [
          { "keyword": "info", "replyMessage": "Here is the link you asked for:", "linkAttached": "https://example.com" }
        ]
      }'
```

Response includes an `automation` field:
- `{ "status": "created", "automationId": "..." }` → live on Zernio. Comment
  "info" on that IG post from another account → you receive the DM.
- `{ "status": "skipped", "reason": "no_connected_account" }` → finish step 3a.
- `reason: "zernio_unconfigured"` → set `ZERNIO_API_KEY`.

Omit `platformPostId` to make it **account-wide** (fires on every comment on the
account).

### 3c. Verify

- Comment the keyword on the post from a different IG account.
- Check the DM arrives, and the automation log:
  `GET /api/workspaces/$WS/dm-campaigns` shows the campaign with its
  `zernioAutomationId`.
- Deleting the campaign tears down the Zernio automation.

> **Platform note:** comment-to-DM is **Instagram + Facebook only** (Zernio +
> Meta policy). Twitter/X auto-DM-on-comment is not available through Zernio.

---

## 4. On-site tracking script + behavior (no Zernio needed)

```bash
curl http://localhost:3001/t.js | head        # the tracking script

# Simulate a behavior event the script would send:
curl -s -X POST http://localhost:3001/collect \
  -H 'Content-Type: application/json' \
  -d '{
        "workspaceSlug":"acme","visitorId":"v_test","sessionId":"s_test",
        "eventType":"scroll","url":"https://example.com/sales","metadata":{"depth":50}
      }'

# Then view the rollups in the dashboard → Visitor Behavior, or:
curl http://localhost:3001/api/workspaces/acme/behavior/summary
```

---

## 5. Billing (Stripe test mode)

Needs Stripe test keys + price ids in `.env` (see DEPLOY.md §4). Then:
Dashboard → Settings → Plans & Billing → toggle Monthly/Yearly → Choose a plan →
redirects to Stripe Checkout. Complete a test card (`4242 4242 4242 4242`) →
return to Settings shows the plan active (driven by the billing webhook).

---

## 6. Dashboard

```bash
# apps/dashboard/.env: NEXT_PUBLIC_API_URL=http://localhost:3001
npm run dev:dashboard           # http://localhost:3000
```
