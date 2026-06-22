# Track1on1 Feature Inventory

Last updated: June 18, 2026

Track1on1 is a multi-tenant attribution SaaS for creators, coaches, course sellers, and agencies. The core job is to connect content, links, audience behavior, leads, DMs, and revenue so a creator can see which post, video, reel, email, or DM produced business outcomes.

## Platform Shell

- Multi-workspace dashboard with workspace switching.
- Static dashboard sidebar with the main product entities: Overview, Funnel, Leads, Comment Pipeline, DM Closer, Integrations, and Workspace.
- Team and member management with invite limits by plan.
- Plan usage tracking for clicks, Smart Links, team members, DMs, and connected YouTube channels.
- Stripe billing flow for plan upgrades and subscription status.
- Plan limits:
  - Pro: 1 YouTube channel, 1 Instagram account, 1 X account, 5,000 clicks/month, 150 Smart Links.
  - Max: up to 3 YouTube channels, 2 Instagram accounts, 2 X accounts, 25,000 clicks/month, 350 Smart Links.
  - Agency: multi-client/white-label tier with higher or unlimited account limits.

## Smart Links

- Workspace-scoped Smart Links that redirect through Track1on1 before sending the visitor to the destination.
- Destination can be a form, checkout, booking page, offer page, product page, community, course, or custom URL.
- Smart Link click capture with visitor/session identifiers.
- Automatic `t1o1_*` attribution parameters appended to the destination URL.
- UTM support for source, medium, campaign, and platform attribution.
- Per-content Smart Links for YouTube videos and social posts.
- Per-video YouTube Smart Links for use in video descriptions.
- Smart Links usable in YouTube descriptions, Instagram bio, auto-DMs, email campaigns, and normal social posts.
- Plan-based Smart Link creation limits.

## Attribution

- Multi-touch attribution engine for journeys from click to conversion.
- Revenue attribution back to content, source, campaign, Smart Link, and visitor journey.
- Attribution models including first-touch, last-touch, linear, time-decay, and position-based logic.
- Conversion touch records connecting provider webhook events to the visitor journey.
- Revenue, conversion, and click aggregation by platform/source/content.
- Funnel analytics for content performance and downstream conversion.
- Video/reel analytics detail pages opened from Funnel Analytics.
- Booking, form, purchase, refund, and CRM/deal events mapped into attribution.

## Tracking Pixel And Behavioral Analytics

- Hosted tracking script at `/t.js`.
- Page view tracking.
- Scroll-depth tracking.
- Click tracking.
- Hover/CTA intent tracking.
- Exit-intent tracking.
- Video play, pause, and watch-time tracking on instrumented pages.
- VSL drop-off reporting.
- Hidden-field stamping for forms.
- Checkout and booking URL rewriting for supported platforms so visitor IDs survive into webhooks.
- Bot, privacy, opt-out, DNT/GPC, and EU consent-aware tracking controls.
- ClickHouse-backed analytics event storage.

## YouTube Intelligence

- YouTube channel connection by channel ID, handle, or channel URL.
- Paid plan enforcement for connected YouTube channel count.
- YouTube video metadata sync: title, thumbnail, duration, views, likes, comments, publish date.
- YouTube video tracking by URL or video ID.
- YouTube comments sync with resumable queue state.
- Top-level comments and replies support.
- Realtime/polling comment sync queue.
- Sync status, coverage, queue counts, and latest sync error reporting.
- Buyer-intent analysis on YouTube comments.
- Comment pipeline for classifying and acting on buyer-intent comments.
- Per-video financial and engagement reporting.
- Exact timestamp click capture for instrumented WatchLink/player CTA clicks.
- Retention-based estimated click-intent heatmaps for normal YouTube description-link clicks when YouTube Analytics OAuth scope is connected.
- Reconnect notice when a YouTube OAuth connection is missing `yt-analytics.readonly`.
- YouTube disconnect flow with Google token revocation and scheduled data purge.

## Instagram, Social, And Auto-DM

- Social account connection through Zernio for platforms such as Instagram, X/Twitter, Facebook, TikTok, LinkedIn, Reddit, and YouTube where supported.
- Auto-DM campaign model with keywords, reply messages, post/reel scoping, and attached Smart Links.
- DM attribution for Smart Links sent from automated DMs.
- DM Closer pages for inbox/conversation workflows.
- Zernio webhook handling for inbound social and inbox events.
- Monthly DM limits by plan/platform.
- Social publishing and scheduled post routes through Zernio.
- Social account sync from Zernio into workspace metadata.

## Leads And Comment Pipeline

- Lead records derived from comments, conversions, forms, CRM events, and manual verification sources.
- Lead list creation and list membership.
- Lead activity timeline.
- Lead filtering by status, classification, source, score, and verification.
- Buyer intent scoring from comment text.
- Buyer profiles aggregated by author/channel identity.
- Outreach status, owner, notes, and review workflow.
- Lead export and CRM push hooks.
- Verification source support for Stripe, HubSpot, Salesforce, Pipedrive, Kajabi, Teachable, Skool, Circle, manual, and webhook events.

## Integrations And OAuth

- Native OAuth connection records for supported providers.
- OAuth connect/callback flow with encrypted token storage.
- OAuth integrations include Stripe, HubSpot, Whop, Teachable, Kit, Typeform, GoHighLevel, Slack, YouTube/Google, Calendly, Zoom, Salesforce, and Pipedrive.
- Teachable tenant credential setup flow for school-specific OAuth.
- Provider connection status, setup status, webhook endpoint, provider account ID/name, and metadata.
- Disconnect flow for native OAuth integrations.
- Integration secrets for webhook signature verification.
- Provider setup endpoints for OAuth/manual configuration.
- OAuth token encryption at rest.

## Webhooks And Conversion Capture

- Provider webhook ingestion for purchases, bookings, forms, refunds, CRM deals, and verification events.
- Signature verification helpers for Stripe, Standard Webhooks, ClickFunnels, Close, GoHighLevel, HubSpot v3, generic HMAC, and base64 HMAC patterns.
- Provider payload mapping for Stripe, Whop, Paddle, Gumroad, LemonSqueezy, Skool, Kajabi, Teachable, ClickFunnels, GoHighLevel, Close, HubSpot, Salesforce, Pipedrive, Calendly, Cal.com, Typeform, Tally, Kit, ActiveCampaign, Zapier, Make, and more.
- Webhook replay/idempotency protection through provider event IDs.
- Raw webhook payload retention controls.
- Workspace-level webhook rate limiting.
- Preview/mapping endpoint for provider payload testing.

## Email Attribution

- Smart Links can be used inside creator email campaigns.
- Email click tracking through the same Smart Link redirect path.
- Optional recipient email or hashed email metadata support for email tracking links.
- Visitor journey stitching from email click to page behavior to conversion webhook.
- Browser, referrer, time, country, device, and session context captured when available.

## Reporting And Analytics

- Overview dashboard for high-level revenue, conversions, clicks, and performance.
- Funnel Analytics for content-to-conversion flows.
- Content/video performance tables.
- Attribution by source.
- Customer journey view.
- Reports page with top channels and source breakdowns.
- Audience segments.
- Visitor behavior analytics.
- VSL drop-off analytics.
- Booking attribution panel.
- CSV export helpers.
- ClickHouse health/status reporting for analytics features.

## Agency And Workspace Features

- Agency dashboard for multi-client workspaces.
- Agency tier gating.
- White-label branding fields: brand name, logo URL, and brand color.
- Custom domain model with verification token and verification status.
- Workspace privacy/data tools.
- Multi-client reporting foundation.

## Privacy, Security, And Compliance

- Clerk-based user authentication support.
- Workspace auth guard for protected workspace APIs.
- API key fallback for service access.
- HTTPS enforcement option.
- CORS origin allowlist.
- Rate limiting for dashboard APIs and webhooks.
- Encryption secret validation in production.
- Webhook signature fail-closed mode in production.
- Privacy opt-out records.
- DSAR export/delete/status request support.
- Privacy verification emails through Resend.
- Data retention sweep support.
- YouTube data deletion within configured disconnect purge window.
- Audit logging for governance actions.

## Infrastructure

- Monorepo with backend, dashboard, marketing app, database package, ClickHouse package, and shared types.
- Backend API built with Hono.
- Dashboard built with Next.js.
- Marketing site built with React/Vite.
- PostgreSQL with Prisma schema.
- ClickHouse event analytics store.
- Redis and BullMQ queues.
- Background workers for events, attribution, scoring, buyer detection, DM webhooks, YouTube comment sync, and retention.
- Docker Compose services for local infrastructure.

## Current Product Caveats

- Normal YouTube description-link clicks do not expose the exact playback timestamp. Track1on1 supports exact timestamp capture only through instrumented WatchLink/player CTA clicks. For normal description links, the platform provides a retention-based estimate using YouTube Analytics plus Track1on1 click timing.
- Existing YouTube OAuth connections may need a one-time reconnect to grant `yt-analytics.readonly` for estimated click-intent heatmaps.
- Some integrations can connect through OAuth but still require provider-side webhook permissions or app approval depending on the provider.
