# Track 1ON1 — Revenue Intelligence OS: Full Scope Plan

## What This Is

Track 1ON1 is not a dashboard. It is a **Revenue Intelligence Operating System** for creator-led businesses. The core thesis: every piece of content a creator publishes should have a measurable dollar value attached to it.

The platform answers one question at every level:

> **"Why did I make money?"**

---

## Current State

**✅ COMPLETED - Phase 1 Foundation:**

The workspace is now a fully structured **npm workspaces monorepo**:

### Infrastructure (DONE)
- **`apps/marketing`** — Vite + React liquid-glass marketing landing page
- **`apps/dashboard`** — Next.js 15 App Router dashboard with 6 intelligence pages
- **`apps/backend`** — Hono high-speed redirect server with identity resolution & attribution
- **`packages/types`** — Shared TypeScript definitions (Platform, EventTypes, Attribution models)
- **`packages/db`** — PostgreSQL + Prisma ORM with full entity schema
- **`packages/clickhouse`** — ClickHouse analytics schemas and query APIs

### Backend Features (DONE)
- ✅ SmartLink redirect engine (<50ms target)
- ✅ Identity resolution (4-layer graph stitching)
- ✅ Attribution engine (first/last/linear/time-decay/position-based)
- ✅ DM webhook handler for Instagram/X/LinkedIn triggers
- ✅ ClickHouse event ingestion (async, non-blocking)

### Dashboard Pages (DONE)
- ✅ Overview — Revenue metrics, platform distribution, customer stitchings
- ✅ Customer Journeys — Multi-touch timeline maps
- ✅ YouTube Timestamps — Heatmap visualization
- ✅ DM Attribution — Keyword revenue leaderboard
- ✅ Reddit Intelligence — Subreddit revenue stats
- ✅ Content CRM — Bidirectional content↔customer lookup

### Marketing Site (PARTIAL)
- ✅ Hero, Features, Steps, Pricing, Integrations, FAQ components
- ⏳ **JourneyMap component** — Animated customer journey visualization (NOT BUILT)
- ⏳ **PillarShowcase component** — Tabbed 11-pillar showcase (NOT BUILT)
- ⏳ **Waitlist form** — Pricing needs functional waitlist capture (NOT BUILT)
- ⏳ **Live counter** — Hero trust row needs dynamic "$X tracked" (NOT BUILT)

---

## Scope Decision

> [!IMPORTANT]
> This plan is divided into **3 Phases**. Each phase is independently deployable. Phase 1 is the foundation that everything else builds on. Do not start Phase 2 until Phase 1 is complete and validated.

---

## Phase 1 — Foundation (Build This First)

Everything that must exist before any intelligence layer is possible.

### 1A. Marketing Site Upgrades (Existing Codebase)

The current React/Vite site needs these additions before Phase 2:

#### [MODIFY] Hero.tsx
- Rewrite headline to match "Revenue Intelligence OS" positioning
- Add animated journey visualization (Content → DM → Call → Revenue)
- Replace static trust row with live counter (e.g. "$4.2M revenue tracked")

#### [MODIFY] Features.tsx
- Replace placeholder feature cards with the 11 pillars
- Each card links to a dedicated pillar page (or expands inline)
- Add real screenshots/mockups (not `/assets/*.png` placeholders)

#### [MODIFY] Steps.tsx  
- Reframe from "5 setup steps" to the attribution flow:
  `Content → Engagement → Conversation → Click → Lead → Call → Sale → Revenue`

#### [NEW] JourneyMap.tsx
- Animated visualization of a full customer journey
- Shows Day 1 (YouTube) → Day 3 (Reel) → Day 8 (Landing Page) → Day 15 (Sale $2,500)
- This is the single most powerful sales tool on the page

#### [NEW] PillarShowcase.tsx
- Tabbed section showcasing each of the 11 pillars with live demo UI mockups
- Tabs: Revenue Attribution | Journey Intelligence | Instagram DM | YouTube Timestamps | Reddit | Content CRM | etc.

#### [MODIFY] Pricing.tsx
- Add "Waitlist" CTA state (pre-launch mode)
- Waitlist form captures: name, email, platform (YouTube/Instagram/X), monthly revenue

#### [MODIFY] Integrations.tsx
- Fix email from `hello@purply.com` → correct Track 1ON1 email
- Add Reddit, LinkedIn, TikTok, Podcast to logos

---

### 1B. Application Shell (New — Next.js 15)

A separate app repo (`/apps/dashboard`) scaffolded with:

```
/apps
  /marketing      ← existing Vite site (keep)
  /dashboard      ← new Next.js 15 app
/packages
  /db             ← Prisma schema + migrations
  /analytics-db   ← ClickHouse schema + queries  
  /types          ← shared TypeScript types
  /ui             ← shared component library (shadcn base)
```

**Tech stack confirmed:**
- Next.js 15 + React + TypeScript
- Tailwind + shadcn/ui
- TanStack Query (server state)
- Zustand (client state)
- Clerk (auth)
- Hono + tRPC (API layer)
- BullMQ + Redis (job queue)
- Postgres via Supabase (relational data)
- ClickHouse Cloud (event analytics — NEVER mix with Postgres)
- S3 (storage)
- Stripe (billing)
- Vercel (frontend) + Railway (backend workers)

---

### 1C. Core Database Schema (Postgres)

The **entity model** everything revolves around:

```
Workspace
  └── ContentSource (YouTube / Instagram / X / Reddit / LinkedIn / etc.)
  └── Member (team members)
  
Visitor (identity-resolved across sessions)
  └── Session
  └── Journey
       └── JourneyEvent (touch point)
       └── Conversion
       └── RevenueEvent

Content (video / reel / tweet / post / etc.)
  └── CTA
  └── SmartLink (tracked redirect URL)
  └── DMCampaign
       └── DMKeyword
       └── DMSent / DMOpened / DMClicked

Customer
  └── Attribution (first/last/linear/time-decay/position)
  └── LTVScore

Call (booked call record)
Lead
```

**Key design rules:**
- Visitors are resolved by fingerprint + cookie + email (identity graph, not just cookies)
- Every SmartLink is content-source-aware
- Every revenue event traces back through journeys to a content piece
- Attribution is stored permanently and can be recalculated

---

### 1D. ClickHouse Event Schema

**Never put event data in Postgres.** ClickHouse handles:

```sql
-- Core event table (billions of rows, no problem)
CREATE TABLE events (
  event_id       UUID,
  workspace_id   UUID,
  visitor_id     UUID,
  session_id     UUID,
  journey_id     UUID,
  content_id     UUID,
  smart_link_id  UUID,
  event_type     Enum('page_view','click','scroll','video_play','video_pause',
                      'video_timestamp_click','form_submit','dm_sent','dm_opened',
                      'dm_clicked','call_booked','purchase','refund'),
  platform       Enum('youtube','instagram','twitter','linkedin','reddit',
                      'tiktok','blog','email','podcast','custom'),
  -- YouTube specific
  video_id       String,
  timestamp_sec  UInt32,        -- THE money field for Pillar #6
  -- Revenue
  revenue_usd    Decimal(10,2),
  currency       String,
  -- UTM + context
  utm_source     String,
  utm_medium     String,
  utm_campaign   String,
  utm_content    String,
  keyword        String,        -- DM keyword trigger
  subreddit      String,        -- Reddit attribution
  -- Device
  user_agent     String,
  country        String,
  -- Time
  occurred_at    DateTime64(3)
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(occurred_at)
ORDER BY (workspace_id, occurred_at, visitor_id);

-- Pre-aggregated revenue by content (materialized view, real-time)
CREATE MATERIALIZED VIEW content_revenue_mv ...

-- Pre-aggregated revenue by timestamp (YouTube intelligence)
CREATE MATERIALIZED VIEW youtube_timestamp_revenue_mv ...

-- Pre-aggregated revenue by keyword (DM intelligence)  
CREATE MATERIALIZED VIEW dm_keyword_revenue_mv ...

-- Pre-aggregated revenue by subreddit (Reddit intelligence)
CREATE MATERIALIZED VIEW reddit_revenue_mv ...
```

---

### 1E. Identity Resolution Engine

**Problem:** The same buyer watches a YouTube video (anonymous), then clicks an Instagram DM link (hashed ID), then books a call (email provided), then pays (Stripe customer ID). These must be stitched into ONE visitor.

**Solution — 4-layer identity graph:**

```
Layer 1: Device fingerprint (FingerprintJS Pro)
Layer 2: Persistent cookie / localStorage token  
Layer 3: Email (captured at form / checkout)
Layer 4: Platform ID (Stripe customer_id, Clerk user_id)

Resolution algorithm:
  1. Generate anonymous visitor_id on first touch
  2. Store all identifiers in identity_graph table
  3. On each new identifier capture: run merge job
  4. Merge collapses multiple visitor_ids into canonical visitor_id
  5. All historical events retroactively attributed to canonical visitor
```

This is what makes the full 15-day customer journey possible.

---

### 1F. Smart Link Architecture

Every tracked link is a `SmartLink`:

```
https://track1on1.io/l/{workspace_slug}/{link_id}

On hit:
1. Resolve workspace + content source
2. Fingerprint visitor
3. Merge identity graph
4. Write click event to ClickHouse (async, non-blocking)
5. 302 redirect to destination URL
6. Total latency target: <50ms
```

SmartLinks attach metadata:
- `content_id` — which post/video/reel generated this click
- `dm_campaign_id` — which DM campaign (if applicable)
- `keyword` — which trigger keyword (if applicable)
- `platform` — source platform
- `cta_position` — where in content the CTA appeared

---

## Phase 2 — Intelligence Layer (Build After Phase 1)

The 11 pillars, in priority order:

### Priority 1: Revenue Attribution Dashboard
- Connect content → revenue
- First/Last/Linear/Time-decay attribution models
- Per-content revenue cards
- Attribution recalculation engine

### Priority 2: Customer Journey Intelligence  
- Full timeline per customer
- Visual journey map (Day N → Event → Day N+M → Event → Purchase)
- Journey comparison (which journeys close fastest?)
- Journey LTV scoring

### Priority 3: Instagram Auto-DM Attribution
- Keyword → DM → Click → Lead → Sale
- DM campaign revenue dashboard
- Keyword revenue leaderboard
- Integration with ManyChat / Manychat API

### Priority 4: YouTube Timestamp Intelligence
- Chrome Extension for timestamp capture
- Heatmap overlay on video timeline
- Revenue by timestamp
- Calls booked by timestamp
- "Best moment" detection

### Priority 5: Content CRM
- Click customer → see journey + content consumed + revenue
- Click content → see all customers it generated + revenue
- Bi-directional content ↔ customer graph

### Priority 6: Content Value Scoring
- Revenue Score, Influence Score, Lead Score, Customer Score, LTV Score
- Scored weekly via background job
- Displayed on content cards

### Priority 7: Reddit Revenue Intelligence  
- Subreddit revenue leaderboard
- Post-level attribution
- Community comparison

### Priority 8: X (Twitter) Auto-DM Attribution
- Same model as Instagram
- Tweet → Reply → Keyword → DM → Revenue

### Priority 9: LinkedIn Auto-DM Attribution
- Comment-triggered DM flows
- Post → Comment → Keyword → DM → Revenue

### Priority 10: Smart Exit Personalization
- Behavior triggers (watched 80% VSL, visited pricing twice, etc.)
- Personalized overlays
- Revenue/conversion tracking per variant

### Priority 11: Content Intelligence (Competitor Research)
- Enter any channel/account
- Surface top content by engagement
- Generate content blueprints / hooks / CTAs
- Hook library, CTA library

---

## Phase 3 — Scale & Moat (Build After Phase 2)

| Feature | Description |
|---|---|
| **API Platform** | Public API for agency integrations |
| **White-label** | Agency clients get branded dashboards |
| **Programmatic SEO** | Astro migration of marketing site, 10K+ landing pages |
| **Content Intelligence ML** | Train model on winning content patterns |
| **Attribution ML** | Probabilistic multi-touch attribution |
| **Predictive LTV** | Predict customer LTV at lead stage |
| **Recommendation Engine** | "Create more of this" content suggestions |

---

## Open Questions

> [!IMPORTANT]
> These need your answers before implementation begins:

1. **Which Phase 1 component do you want built first?**
   - (A) Marketing site upgrades — JourneyMap, PillarShowcase, waitlist form
   - (B) App scaffold — Next.js dashboard shell with auth (Clerk) + Postgres schema
   - (C) Both in parallel (if you have capacity to review both)

2. **Is the existing marketing site URL / branding finalized?**
   - The Integrations component still has `hello@purply.com`. Is "Purply" a previous brand name?

3. **Do you have a Clerk account, Supabase project, and ClickHouse Cloud instance already set up?** Or should I scaffold everything locally first?

4. **ManyChat integration for Instagram Auto-DM** — are you using ManyChat, or a custom webhook-based DM automation?

5. **YouTube Timestamp Chrome Extension** — build in Phase 1 or Phase 2? It's a hard dependency for Pillar #6 but requires separate Chrome Web Store submission.

6. **Waitlist mode vs. live app** — is the product currently pre-launch (waitlist only) or do you have beta users who need a working dashboard now?

---

## Verification Plan

After each phase:
- Marketing site: Visual review in browser, Lighthouse score ≥ 90
- Database: Run seed scripts, verify join queries return correct attribution
- ClickHouse: Insert 1M synthetic events, verify materialized views update in real-time
- SmartLink: End-to-end click → ClickHouse event → dashboard display < 2 seconds
- Attribution: Verify all 5 attribution models return mathematically correct results

---

## What I'll Build When You Approve

**If you say "start with marketing site":**
→ I rewrite Hero, Features, Steps, add JourneyMap + PillarShowcase, fix Integrations email, upgrade Pricing to waitlist mode. All within the existing Vite codebase. Ready to run in 1 command.

**If you say "start with the app":**
→ I scaffold the Next.js 15 monorepo, set up Clerk auth, Prisma schema with full entity model, ClickHouse schema, tRPC API layer, and the dashboard shell. No UI yet — pure architecture foundation.

**If you say "both":**
→ I'll work on the marketing site first (faster, more visual feedback), then the app scaffold.
