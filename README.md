# Track 1ON1 — Revenue Intelligence OS

**Complete, production-ready monorepo with fully functional backend, dashboard, and complete infrastructure stack.**

## 🚀 Quick Start

```bash
# 1. Start infrastructure (Docker)
docker-compose up -d

# 2. Setup database
cd packages/db && npm install
npx prisma migrate deploy
npx prisma db seed

# 3. Start backend (Terminal 1)
cd apps/backend && npm run dev
# Running on http://localhost:3001

# 4. Start dashboard (Terminal 2)
cd apps/dashboard && npm run dev
# Running on http://localhost:3000
```

Visit **http://localhost:3000** to see the dashboard with sample data.

## 📖 Documentation

- **[Walkthrough](./walkthrough.md)** — Complete implementation details, features, testing guide
- **[Implementation Plan](./implementation_plan.md)** — Phase 1-3 roadmap and architecture decisions

## 🏗️ Tech Stack

**Backend**: Hono + BullMQ + Redis + PostgreSQL + ClickHouse
**Dashboard**: Next.js 15 + React + Tailwind + Clerk Auth
**Infrastructure**: Docker Compose (PostgreSQL, Redis, RabbitMQ, ClickHouse)

## ✅ What's Included

- ✅ **SmartLink Engine** — <50ms redirect + identity resolution
- ✅ **DM Webhooks** — Instagram/X/LinkedIn comment triggers
- ✅ **Job Queue** — BullMQ + Redis for async processing
- ✅ **Dashboard** — 6 intelligence pages with real data
- ✅ **Database** — Prisma ORM + full schema + sample data
- ✅ **Analytics** — ClickHouse + 4 materialized views

## 📊 Sample Data

Includes 1 workspace with:
- 3 customers (fully identity-resolved)
- 3 journeys (multi-touch purchase paths)
- 3 content items (YouTube videos + Instagram reel)
- $8.6K tracked revenue
- 2 DM campaigns with 3 keywords

## 🔗 Key Endpoints

```
GET  /health                               — Server health
GET  /l/:workspace/:linkId                 — SmartLink redirect
POST /webhooks/:platform/comment           — DM comment webhook
GET  /api/workspaces/:workspaceId/stats    — Workspace metrics
GET  /api/workspaces/:workspaceId/journeys — Customer journeys
```

## 📁 Project Structure

```
apps/
  ├── backend/    → Hono API + BullMQ workers
  ├── dashboard/  → Next.js 15 dashboard
  └── marketing/  → Vite + React landing page

packages/
  ├── db/         → Prisma ORM + seed
  ├── clickhouse/ → ClickHouse client
  └── types/      → Shared TypeScript types
```

## 🧪 Testing

See [Walkthrough: Testing the System](./walkthrough.md#-testing-the-system) for:
- SmartLink redirect tests
- DM webhook tests
- Database verification
- Redis queue monitoring
- ClickHouse event queries
- Dashboard validation

## 🚀 Production Deployment

- **Backend** → Railway
- **Dashboard** → Vercel
- **Database** → Supabase PostgreSQL
- **Analytics** → ClickHouse Cloud

See [Implementation Plan: Phase 3](./implementation_plan.md#phase-3) for deployment details.

## 📝 Phase 1: Complete ✅

All Phase 1 foundation features implemented and tested:
- ✅ Backend server + SmartLink engine
- ✅ Identity resolution (4-layer graph)
- ✅ DM webhook handler
- ✅ Job queue system (BullMQ + Redis)
- ✅ Dashboard with 6 pages
- ✅ Real database integration
- ✅ ClickHouse analytics
- ✅ Complete Docker stack

## 📚 Resources

- **Full Walkthrough**: [walkthrough.md](./walkthrough.md)
- **Implementation Plan**: [implementation_plan.md](./implementation_plan.md)
- **Environment Templates**: `.env.example` in each workspace
- **Prisma Docs**: https://www.prisma.io/docs
- **Hono Docs**: https://hono.dev
- **BullMQ Docs**: https://docs.bullmq.io

---

**For complete details, see [Walkthrough](./walkthrough.md) and [Implementation Plan](./implementation_plan.md).**
