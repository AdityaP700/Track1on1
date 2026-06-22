# Product Feature Audit And Streamline Plan

Date: 2026-06-20

This audit is based on the current repository, especially:

- Dashboard nav/pages: `apps/dashboard/src/app/dashboard/*`
- Dashboard API client: `apps/dashboard/src/lib/api.ts`
- Backend routes: `apps/backend/src/index.ts`, `apps/backend/src/routes-features.ts`
- Tracking script: `apps/backend/src/services/tracking-script.ts`
- Zernio wrapper/inbox: `apps/backend/src/services/zernio.ts`, `apps/backend/src/services/zernio-inbox.ts`
- Lead pipeline: `apps/backend/src/services/buyer-detection.ts`, `apps/backend/src/services/lead-management.ts`
- Prisma schema: `packages/db/prisma/schema.prisma`
- Local Zernio docs: `ZERNIO.txt`

## Executive Summary

The product foundation is stronger than the current UI suggests. The backend already has most of the primitives required for a multi-tenant creator attribution SaaS:

- Content and content sources
- Smart tracking links
- Visitor identities
- Journeys
- Conversions
- Conversion touches
- Pipedream integration/webhook ingestion
- Zernio social account connection and Instagram/Facebook comment-to-DM automation
- YouTube comment sync and buyer intent classification
- Email/open/click tracking
- On-site behavior tracking: page views, clicks, scroll, watch time, hover, exit intent
- Plan limits, team limits, click limits, Smart Link limits, DM usage counters

The core problem is fragmentation. Data lands in multiple places, and several UI screens fill gaps with frontend guesses. To make the product match the pricing promise, everything must stream into one content-first event graph:

`Content -> SmartLink -> Visitor -> IdentityNode -> Journey -> ConversionTouch -> Conversion`

Social comments, DMs, Pipedream webhooks, email pixels, custom tracking links, and browser behavior events should all become normalized events tied to:

- `workspaceId`
- `visitorId` or resolvable identity
- `contentId`
- `smartLinkId`
- source platform
- source account
- event type
- timestamp
- raw provider payload
- attribution metadata

The existing models are close, but the product needs a canonical event layer, stronger identity resolution, and page APIs that expose real values only.

## Zernio: What It Gives Us

### Instagram

Zernio can be used for:

- OAuth/social account connection through the platform-wide Zernio API key.
- Instagram DMs through the unified Inbox API.
- Instagram comments through the unified Inbox API.
- Instagram comment-to-DM automations.
- Story-reply automations.
- Reply/delete/hide comments. It cannot create top-level Instagram comments.
- Account-level analytics: reach, views, accounts engaged, interactions, follows/unfollows, profile link taps.
- Follower history.
- Demographics by age, city, country, gender, if the account has at least 100 followers.
- Active stories and story insights while/cached after stories expire, if webhook payloads are captured.
- Webhooks for messages, comments, conversation lifecycle, message reads, failures where supported, account disconnects, and related inbox events.

What this means for our leads page:

- Instagram can contribute lead source, comment text, DM events, read status, automation logs, and account-level demographic context.
- Instagram cannot reliably tell us every individual lead's country by itself. Country on a lead should come from our Smart Link click/session geo enrichment, form/payment identity, or a provider payload if available.
- Instagram demographics are audience aggregates, not guaranteed per-lead demographics.

### YouTube

Zernio can be used for:

- YouTube account connection.
- Listing/replying/deleting comments. No YouTube DMs.
- Updating metadata for published videos, including description replacement, when we know the connected Zernio YouTube `accountId`.
- Publishing/scheduling/uploading videos and Shorts.
- YouTube analytics through Zernio:
  - post/video metrics such as views, likes, comments, shares where available
  - daily views
  - watch time
  - subscriber changes
  - channel insights
  - audience demographics: age, gender, country breakdowns
- YouTube analytics has a 2-3 day delay.
- YouTube Studio impressions and thumbnail CTR are not exposed through the documented Zernio analytics surface.

What this means for our YouTube page:

- YouTube automation should mean "find a URL in connected videos' descriptions and replace it with a Smart Link", not DM automation.
- To make bulk description replacement reliable for multi-account workspaces, each imported `Content` row must be tied to the connected Zernio account/channel that owns it.
- YouTube demographic data should be stored as aggregate content/channel analytics, not treated as individual lead country.

### Zernio Work We Have Already Wrapped

Current backend wrapper covers:

- Profiles
- Connect URLs
- Account listing
- Comment-to-DM automation create/list/get/update/delete
- Automation logs
- Comment private reply
- Conversation message
- Post create/list/get/delete
- Reddit subreddit list
- Daily metrics
- Follower stats
- Webhook settings
- YouTube metadata update
- Inbound social webhook normalization for lead journeys:
  - comments
  - inbound messages
  - conversation starts
  - outgoing message sent/read/delivered/failed lifecycle
  - reactions
  - lead forms
  - account connect/disconnect
  - native external post created/updated/deleted

Multi-tenant model:

- Track1on1 owns one platform-level Zernio API key.
- Each Track1on1 workspace maps to one Zernio profile.
- Each creator social account connected by a user becomes a Zernio account under that workspace profile.
- We store the Zernio `profileId` and per-account `accountId` values in the workspace's `IntegrationConnection.metadata`.
- Inbound Zernio webhooks resolve `accountId -> workspaceId`, then write journey events only into that owning workspace.
- Frontend copy should never ask the creator for Zernio credentials or show Zernio as the user-facing product. The user action is "Connect YouTube" or "Connect Instagram"; Zernio is infrastructure.

Missing/remaining wrapper coverage:

- YouTube demographics
- Instagram account insights
- Instagram demographics
- Instagram follower history
- Instagram story insights
- Post timeline
- Content decay
- Best time to post
- Inbox comment listing by post/account for Instagram/YouTube through the documented Inbox endpoints
- Message/conversation list APIs for an actual inbox UI

Newly wrapped/implemented:

- Generic post analytics through `/v1/analytics`.
- Zernio daily metrics and follower stats are ingested per connected account.
- YouTube daily views are wrapped and ingested for locally tracked videos.
- YouTube channel insights are wrapped and ingested as channel-level snapshots.
- Connected Zernio accounts now upsert durable `ContentSource` records with provider profile/account metadata.
- `Content.contentSourceId` links imported YouTube videos to their owning source when channel/account mapping is available.
- YouTube bulk description replacement now resolves the Zernio account per video; multi-account workspaces fail only unmapped videos with `account_mapping_missing`.

## Pricing Feature Checklist

Status legend:

- Exists: backend and UI are meaningfully present.
- Partial: some backend/UI exists, but it is incomplete, scattered, or not reliable end to end.
- Missing: no real implementation found.
- UI-only/dummy: visual or frontend-generated behavior exists without real backing data.

### Pro, $149/month

| Feature | Status | Notes |
|---|---:|---|
| 1 YouTube channel | Exists | Plan limit exists as `starter.maxYoutube = 1`, display name is Pro. Internal key naming is confusing. |
| 1 Instagram account | Exists | Plan limit exists as `starter.maxInstagram = 1`. Social connection uses Zernio. |
| Up to 5,000 clicks/month | Exists | `WorkspaceUsage.clicks`, `hasClickQuota`, `incrementClicks`. Redirect is not broken when over quota; capture stops. |
| 150 Smart Tracking Links | Exists | `assertCanCreateSmartLink`. |
| Up to 3 team members | Exists | `assertCanAddMember`, members/invites UI in Workspace. |
| Auto-deployed Smart Links, no setup needed | Partial | Default destination exists and YouTube import can create links, but the user flow is not yet fully automatic across all sources. |
| 15,000 Instagram Auto DMs/month | Partial | DM usage counters and Zernio automations exist. Need confirmed incrementing for automation-sent DMs via logs/webhooks, not only manual sends. |
| Full revenue attribution per post | Partial | Attribution models and conversion touches exist. SmartLink, email, `/collect`, and conversion webhooks now write through canonical enriched event fields; Zernio social analytics and broader provider QA remain. |
| YouTube click timestamp tracking | Exists | Timestamp click route and YouTube timestamp stats exist. |
| Visitor behavior tracking: scroll, watch time, hover | Exists | Tracking script captures these and `/collect` now persists URL, page title, element, scroll/watch/hover, device/browser/OS, country, and metadata fields for lead journeys. |
| Multi-video buyer journey tracking | Partial | Visitor/Journey/ConversionTouch exist. Lead page still relies heavily on comment-profile activity, not full visitor journey. |
| Per-video financial reports | Partial | Funnel/content detail and video performance exist. Needs richer report/export UX and reliable conversion touch population. |
| Basic reporting dashboard | Exists | Overview and Funnel pages exist. Some segments are synthesized. |
| Exportable reports | Partial | Content-performance CSV and printable report are now backend-generated from the same dataset as Overview/Funnel. Lead journey, per-video, campaign, and agency report packs still need productization. |
| Exit-intent intelligence | Exists | Exit popup model, tracking script, routes exist. UI is hidden/not prominent. |
| Lead source tagging | Partial | Content/smartLink/link params exist. Lead list uses unified first/last touch where available; journey modal is now backed by real ClickHouse/identity/conversion/comment data. |

### Max, $298/month

| Feature | Status | Notes |
|---|---:|---|
| Up to 3 YouTube channels | Exists | `pro.maxYoutube = 3`, display name Max. |
| Up to 2 Instagram accounts | Exists | `pro.maxInstagram = 2`. |
| 30,000 Instagram Auto DMs/month | Partial | Limit exists. Need automation log/webhook metering. |
| Up to 25,000 clicks/month | Exists | Plan limit exists. |
| 350 Smart Tracking Links | Exists | Plan limit exists. |
| Up to 10 team members | Exists | Plan limit exists. |
| Advanced reporting dashboard | Partial | Many analytics routes exist, but not unified and not all real Zernio/Pipedream data is surfaced. |
| Revenue trends over time | Partial | Attribution timeseries exists. Needs stronger conversion source completeness. |
| Top-performing content insights across all platforms | Partial | Content table and funnel groups exist. Needs non-YouTube/social analytics ingestion and consistent content creation for all sources. |
| Lead journey depth analysis | Partial | `GET /api/workspaces/:workspaceId/leads/:leadId/journey` now merges visitor events, identifiers, conversions/transactions, comments, activities, first touch, and last touch. Zernio social webhooks now write normalized journey events; scheduled social analytics ingestion still needs expansion. |
| Competitor content intelligence | Partial | Backend competitor routes/model exist. Not in sidebar. Need actual data provider/Zernio/source integration. |
| Content Outliner | Exists/Partial | Backend model/routes exist using OpenAI-style outline generation. UI is hidden/not in sidebar. |
| Priority tracking processing | Partial | Plan `queuePriority` exists. Need audit that all queues use it consistently. |
| Audience segmentation: buyers vs hesitant vs wrong fit | Partial | Audience page and buyer scoring exist. Needs production-grade classification labels and real journey/conversion enrichment. |
| VSL drop-off map | Partial | Tracking script captures watch time and VSL route exists. UI hidden and needs content selection/report integration. |

### Agency, $908/month

| Feature | Status | Notes |
|---|---:|---|
| 10+ YouTube channels | Exists | Agency uses unlimited-ish `maxYoutube = -1`. |
| Unlimited Instagram accounts | Exists | Agency uses `maxInstagram = -1`. |
| 100,000+ clicks/month | Partial | Limit is exactly 100,000 in seed, not `100,000+`. |
| 500-2,000+ Smart Tracking Links | Partial | Agency max is 2,000. No 500-2,000 packaging logic. |
| 5-20 team members | Exists | Agency max is 20. |
| Multi-client dashboard | Partial | `multiClient` flag and agency route exist. Need sidebar/product polish. |
| 45,000 Instagram Auto DMs/month | Partial | Limit exists. Need automated Zernio usage metering. |
| Agency view across all accounts | Partial | Agency page exists but not visible in sidebar. |
| Advanced filtering and attribution | Partial | Backend supports filters in several places; UI is inconsistent. |
| Historical performance tracking | Partial | Data model supports history. Need scheduled ingestion for Zernio analytics and unified reports. |
| White-label reporting | Partial | Branding/custom domain routes exist. White-label page is hidden and still has placeholder copy such as Acme. |
| Custom Smart Link domains | Exists/Partial | Custom domain model/routes exist. Need complete branded link routing validation. |
| Dedicated onboarding call | Missing | Product/service process, not code. |
| Priority support within 2 hours | Missing | Product/service process, not code. |
| Quarterly strategy review call | Missing | Product/service process, not code. |
| Early access to all new features | Missing | Product/flag system needed. |

## Current Sidebar Pages

Visible sidebar source of truth: `apps/dashboard/src/app/dashboard/nav.ts`

1. Overview: `/dashboard`
2. Funnel Analytics: `/dashboard/funnel`
3. Youtube tracking: `/dashboard/youtube`
4. Custom Tracking: `/dashboard/custom-tracking`
5. Comment Pipeline: `/dashboard/comments`
6. DM Closer: `/dashboard/dm`
7. Leads: `/dashboard/leads`
8. Integrations: `/dashboard/integrations`
9. Workspace: `/dashboard/settings`

Hidden routes also exist:

- `/dashboard/agency`
- `/dashboard/attribution`
- `/dashboard/attribution-sources`
- `/dashboard/audience`
- `/dashboard/behavior`
- `/dashboard/buyer-detection`
- `/dashboard/comments/automations`
- `/dashboard/content-performance`
- `/dashboard/conversion-reports`
- `/dashboard/crm`
- `/dashboard/dm/analytics`
- `/dashboard/dm/automations`
- `/dashboard/dm/inbox`
- `/dashboard/dm/sequences`
- `/dashboard/dm/templates`
- `/dashboard/dm-attribution`
- `/dashboard/journeys`
- `/dashboard/privacy`
- `/dashboard/profile`
- `/dashboard/reports`
- `/dashboard/vsl`
- `/dashboard/webhooks`
- `/dashboard/white-label`

Several hidden routes are still `ComingSoon`, which means they should either be removed from production routing or built before being exposed.

## Page-By-Page Audit

### Overview

Frontend: `apps/dashboard/src/app/dashboard/page.tsx`

Backend/API used:

- `getAttributionTimeseries`
- `getVideoPerformance`
- `getTeam`
- `getFunnelContentPerformance`
- `getFunnelContentDailyPerformance`
- `getActivityTimeline`
- `getContentLeads`

Real value:

- Content-first dashboard chart with cash, bookings, forms, deeplink clicks, non-deeplink visits.
- Content table with views, conversions, CTR, OPTIN, BOOK, dollar per view, dollar per traffic.
- Content-performance export is backend-generated from real report data.
- Row detail modal pulls activity timeline and content leads.

Partial/dummy risk:

- `SOURCE_SEGMENTS` are metric segments, not actual sources.
- Some chart/source breakdown behavior depends on whatever `/funnel/content-daily` can aggregate today.
- Heatmap-style values and some lower dashboard panels are derived/synthesized from available aggregate data, not necessarily direct real events.
- Empty backend responses are converted into empty states in API helpers, which can hide missing data.

Recommendation:

- Make Overview the canonical content performance page.
- Remove the separate `/dashboard/content-performance` route or redirect it.
- Every displayed number should include a `sourceStatus`: `real`, `estimated`, `unavailable`.
- Overview content chart/table now shows real/estimated/unavailable data-status labels from backend response metadata.
- Drill-down should show all normalized events for that content: clicks, visits, forms, bookings, payments, comments, DMs, emails, behavior, and identity links.

### Funnel Analytics

Frontend: `apps/dashboard/src/app/dashboard/funnel/page.tsx`

Backend/API used:

- `getFunnelContentPerformance`
- `/api/workspaces/:workspaceId/funnel/content`
- detail page `/dashboard/funnel/:contentId` uses video detail, activity timeline, link performance

Real value:

- Content grouped by platform.
- Revenue/click/conversion sorting.
- Detail view can show activity and link performance.

Partial/dummy risk:

- It is content-funnel focused but not yet a complete buyer journey explorer.
- It depends on conversion touches being correctly generated by webhooks/tracking.

Recommendation:

- Keep this as the operational funnel page.
- Overview should be "what content is winning"; Funnel should be "where people drop off and what event path converts".
- Add filters by event type, source platform, provider, attribution model, and date range.

### YouTube Tracking

Frontend: `apps/dashboard/src/app/dashboard/youtube/page.tsx`

Backend/API used:

- `getYouTubeDashboard`
- `getYouTubeStatus`
- `syncYouTubeMetadata`
- `syncYouTubeComments`
- `createYouTubeSmartLink`
- `bulkReplaceYouTubeDescriptions`
- `addYouTubeVideo`
- `connectYouTubeChannel`

Real value:

- Can add a YouTube channel/video.
- Can sync metadata.
- Can sync comments.
- Can create Smart Links for videos.
- Can bulk replace a URL in video descriptions through Zernio metadata update when account mapping is available.

Partial/dummy risk:

- Existing videos imported before the content-source migration may need a resync/backfill before every row has `contentSourceId`.
- YouTube demographics are not ingested into local analytics yet.
- Analytics sync is available as a backend route but not yet scheduled or surfaced with UI last-sync status.

Recommendation:

- Backfill `Content.contentSourceId` for existing videos after users sync accounts.
- Add scheduled ingestion for Zernio YouTube demographics and social analytics refresh.
- Keep YouTube automation focused on URL discovery/replacement, Smart Link deployment, comments, and analytics.

### Custom Tracking

Frontend: `apps/dashboard/src/app/dashboard/custom-tracking/page.tsx`

Backend/API used:

- `getCustomTrackingContent`
- `createCustomTrackingContent`
- `createContentSmartLink`
- `createEmailTrackingLinks`

Real value:

- Lets users create content tracking for Email, Twitter/X, TikTok, Setters, Discord, Instagram, Custom.
- Creates Smart Links for arbitrary content.
- Creates email open/click tracking links.

Partial/dummy risk:

- It includes Instagram even though Instagram also has its own Zernio-powered social connection and DM pipeline. That can confuse users unless "Custom Tracking" means manual content links only.
- The page creates tracked links, but downstream analytics are not shown in the same page.
- Email tracking exists, but email events need to appear in the same lead journey and content attribution views.

Recommendation:

- Keep this page as "manual source/content tracking", not a second YouTube/social automation page.
- Add an explicit output after creating tracking: Smart Link, pixel URL, tracked CTA URL, install snippet.
- Add per-item mini analytics: clicks, opens, forms, bookings, payments, latest leads.

### Comment Pipeline

Frontend: `apps/dashboard/src/app/dashboard/comments/page.tsx`

Backend/API used:

- `getBuyerDetectionOverview`
- `syncYouTubeCommentsForBuyerDetection`
- `getBuyerDetectionExportUrl`

Progress checklist:

- [x] Added a real comment-pipeline API over `YouTubeComment`, `BuyerDetectionAnalysis`, and `BuyerDetectionProfile`.
- [x] Added backend filters for video, date range, category, search, and limit.
- [x] Added AI-backed reply draft endpoint with deterministic fallback when OpenAI is unavailable.
- [x] Added public comment reply endpoint through the connected social provider and lead-journey audit logging.
- [x] Rebuilt `/dashboard/comments` around real synced/analyzed comments instead of frontend-only dummy queues.
- [x] Added category tabs: all, buyer intent, questions, objections, praise, spam.
- [x] Added per-comment AI reply workflow: generate, edit, regenerate, post reply.
- [x] Added hot/warm/cold lead temperature based on AI score and profile activity.
- [x] Wired Leads transactions to real attributed conversion/verification data instead of synthesized UI rows.
- [x] Changed Leads list API toward a unified prospect feed from visitor activity, SmartLink clicks, email events, conversions, and optional social/comment profiles.
- [ ] Add persistent replied/hidden/moderation state so the queue can show exact handled status after refresh.
- [ ] Extend the same pipeline beyond YouTube into a generic social interaction store for Instagram/Facebook comments from Zernio.
- [ ] Backfill/merge identities automatically when a webhook conversion arrives before a lead is verified.

Real value:

- Uses real buyer detection overview from YouTube comments.
- Can trigger YouTube comment sync.
- Can export buyer detection CSV.

Partial/dummy risk:

- Draft reply/regenerate behavior is frontend-only unless a send action is explicitly wired.
- Hide/queue moderation style actions need backend persistence if they remain.
- Current buyer detection model is YouTube-comment-first. Zernio Instagram comments/messages create buyer profiles via `zernio-inbox`, but not all comment details are stored in a generic comment model.

Recommendation:

- Rename internally as "Social Intent Queue" or keep UI copy as Comment Pipeline.
- Add a generic `SocialInteraction` model or extend the comment model beyond YouTube.
- Feed YouTube comments and Zernio Instagram/Facebook comments/messages into the same classifier.
- All actions must persist: hide, assign, mark reviewed, reply, create DM automation, convert to lead list.

### DM Closer

Frontend: `apps/dashboard/src/app/dashboard/dm/page.tsx`

Backend/API used:

- `getDMCampaigns`
- `getLeads`
- `getBuyerDetectionOverview`
- `getSocialAccounts`
- `getDMKeywords`
- `createDMCampaign`
- `updateDMCampaign`
- `syncDMCampaignAutomation`
- `addDMKeyword`
- `deleteDMKeyword`

Real value:

- Creates/updates local DM campaigns.
- Syncs Instagram/Facebook comment-to-DM automation to Zernio.
- Uses connected social accounts.
- Supports tracked link attached to DM keyword.

Partial/dummy risk:

- Automation-sent DMs must be metered through Zernio logs/webhooks, not only local manual sends.
- Campaign performance needs to join automation logs, Smart Link clicks, forms/bookings/payments, and lead records.
- The UI must not expose internal vendor names. Users should see "Connect Instagram", "Sync automation", "Connected", not vendor-specific errors.

Recommendation:

- Add a backend sync job that imports Zernio automation logs and writes:
  - DM sent/read/clicked events where available
  - `LeadActivity`
  - usage counters
  - Smart Link touches
- Add campaign detail: comments matched, DMs sent, DM read rate, link clicks, forms, bookings, revenue, leads.

### Leads

Frontend: `apps/dashboard/src/app/dashboard/leads/page.tsx`

Backend/API used:

- `getLeads`
- `getLeadActivity`
- `getLeadComments`
- `updateLead`
- `verifyLead`

Real value:

- Real buyer detection profiles.
- Real lead activity.
- Real lead comments for YouTube.
- Real verification/notes/status.
- Lead scoring and classification exist.

UI-only/dummy risk:

- `leadCountry` is currently inferred in frontend.
- `leadEmail` is generated in frontend.
- `buildLeadTransactions` creates synthetic transactions from lead score.
- First/last touch display is not yet backed by actual visitor/conversion journey data.
- Lead journey modal uses a combination of comments/activity/verification, not the full cross-platform visitor journey.

Recommendation:

- Remove generated country/email/transaction values.
- Add a backend endpoint `GET /api/workspaces/:workspaceId/leads/:leadId/journey` that returns a single canonical journey:
  - first touch content and platform
  - last touch content and platform
  - all comments/DMs
  - all Smart Link clicks
  - all page views/clicks/scroll/watch/hover events
  - all email opens/clicks
  - all form submissions
  - all bookings
  - all payments/refunds
  - all identities and confidence level
- Add real country from click/session geo enrichment or provider payload, and mark unknown when unavailable.

### Integrations

Frontend: `apps/dashboard/src/app/dashboard/integrations/page.tsx`

Backend/API used:

- Social/Zernio connect and accounts sync.
- Integration status.
- Integration secrets.
- Pipedream connect/sync/delete.
- Provider setup.

Real value:

- Pipedream OAuth connect routes exist.
- Zernio social connect routes exist.
- Provider status and secret storage exist.
- Webhook ingestion exists.

Partial/dummy risk:

- Some providers are true OAuth-through-Pipedream; others may still depend on manual webhook setup or setup instructions.
- User-facing copy must not mention internal vendors.
- "Connected" should mean account connection plus usable event ingestion, not only that a connection record exists.

Recommendation:

- Provider card states should be:
  - Not connected
  - Connecting
  - Connected, waiting for first event
  - Live, last event received
  - Error, reconnect required
- Hide manual API key fields except for providers that truly require creator-owned keys.
- Every connected provider should show "How to test" with a real event path: submit Typeform, book Calendly, pay Stripe, etc.

### Workspace

Frontend: `apps/dashboard/src/app/dashboard/settings/page.tsx`

Backend/API used:

- `getPlanUsage`
- `getTeam`
- `getBillingStatus`
- `getAllPlans`
- `startCheckout`
- `openBillingPortal`
- `inviteMember`
- `updateMemberRole`
- `removeMember`

Real value:

- Plan usage, billing, team members, invites.

Partial/dummy risk:

- Internal plan keys are confusing:
  - `starter` is displayed as Pro
  - `pro` is displayed as Max
  - `agency` is displayed as Agency/Enterprise
- This will cause product, analytics, support, and gating confusion.

Recommendation:

- Migrate or alias plan keys to `pro`, `max`, `agency`.
- Keep backwards compatibility, but stop exposing old keys in UI/client code.

## Hidden/Extra Pages Audit

| Route | Status | Recommendation |
|---|---:|---|
| `/dashboard/content-performance` | Duplicate/legacy | Merge into Overview or redirect. |
| `/dashboard/buyer-detection` | Older/alternate comments UI | Merge useful pieces into Comment Pipeline and Leads. |
| `/dashboard/dm/automations` | Older/alternate DM UI | Merge into DM Closer or remove from production route map. |
| `/dashboard/dm/inbox` | ComingSoon | Build only after Zernio conversation list APIs are wrapped. |
| `/dashboard/dm/sequences` | ComingSoon | Keep hidden until backend model exists. |
| `/dashboard/dm/templates` | ComingSoon | Keep hidden until templates are real. |
| `/dashboard/dm/analytics` | ComingSoon | Replace with real DM campaign analytics. |
| `/dashboard/webhooks` | ComingSoon | Build if exposing webhook diagnostics; otherwise remove. |
| `/dashboard/audience` | Partial | Should use real BuyerDetectionProfile, conversions, demographics, and journeys. |
| `/dashboard/behavior` | Partial | Good feature exists; promote only if it shows real event summaries. |
| `/dashboard/vsl` | Partial | Use tracking-script watch-time events; needs content picker and real drop-off map. |
| `/dashboard/reports` | Partial | Should be export/report center, not separate static dashboard. |
| `/dashboard/agency` | Partial | Expose only for Agency plan after real multi-client data is reliable. |
| `/dashboard/white-label` | Partial | Remove placeholder Acme copy; expose only for Agency plan. |
| `/dashboard/journeys` | Partial | Should become canonical journey explorer using normalized events. |
| `/dashboard/crm` | Partial | Could be lead CRM, but should not duplicate Leads unless intentionally separate. |
| `/dashboard/attribution` | Partial | Keep for model comparison/admin, but Overview should be primary product surface. |
| `/dashboard/attribution-sources` | Partial | Useful diagnostic page; hide from normal users unless polished. |
| `/dashboard/conversion-reports` | Partial | Fold into Reports or Overview exports. |
| `/dashboard/privacy` | Real utility | Keep accessible from settings/legal, not primary sidebar. |
| `/dashboard/profile` | Utility | Keep account page if needed. |

## Unified Data Plan

### Add A Canonical Event Layer

Current models can support attribution, but events are scattered. Add a model such as:

```text
TrackedEvent
  id
  workspaceId
  visitorId?
  identityKey?
  contentId?
  smartLinkId?
  provider
  sourcePlatform
  sourceAccountId?
  eventType
  eventGroup: content | traffic | behavior | email | comment | dm | form | booking | payment | lead | system
  occurredAt
  url?
  referrer?
  country?
  city?
  device?
  metadata Json
  rawPayload Json?
```

Every inbound path writes one row:

- Smart Link redirects
- `/collect` behavior events
- `/api/identify`
- email open/click endpoints
- Pipedream webhook events
- Zernio webhooks
- YouTube comment sync
- DM automation log sync
- manual verification

Do not replace existing models immediately. Use `TrackedEvent` as the normalized read layer, then keep specialized tables for details.

### Identity Resolution

The lead journey depends on identity resolution, not only comments.

Current identity foundation:

- `Visitor`
- `IdentityNode`
- `resolveIdentity`
- email capture in tracking script
- lead verification linking YouTube channel id to email/Stripe customer id

Needed identity inputs:

- Cookie visitor id
- Email
- Phone
- Stripe customer id
- Checkout session id
- Calendly invitee email
- Typeform/Tally respondent email
- Instagram username/id
- YouTube channel id
- DM conversation participant id
- CRM contact id

Each event should attempt to resolve identity. If no identity is known, keep the event anonymous but attach it later when an identity appears.

### Lead Journey Definition

A lead journey should not be a frontend reconstruction. It should be a backend endpoint that returns:

```text
lead
identities[]
firstTouch
lastTouch
timeline[]
transactions[]
attributionSummary
confidence
missingDataWarnings[]
```

Timeline item examples:

- Viewed YouTube video
- Clicked Smart Link in video description
- Landed on creator page
- Scrolled 75%
- Watched VSL 62%
- Hovered over pricing CTA
- Submitted Typeform
- Booked Cal.com call
- Replied to Instagram DM
- Paid through Stripe
- Added note/status by team member

### Content Table Metrics

These should be backend computed, not frontend guessed:

- `views`: from platform analytics when available; fallback to Smart Link visits should be labeled separately.
- `conversions`: forms + bookings + payments, configurable.
- `CTR%`: clicks / platform views. If platform views unavailable, use "tracked CTR" with clear denominator.
- `OPTIN%`: form submissions / visits or clicks.
- `BOOK%`: bookings / visits or clicks.
- `$/VIEW`: revenue / platform views.
- `$/TRAFFIC`: revenue / tracked visits/clicks.

For YouTube and Instagram, platform views come from Zernio analytics with delays and limitations. For email/custom/manual sources, views may mean opens/impressions only when available; otherwise use tracked visits.

## Concrete Engineering Backlog

### Phase 1: Remove Fake UI And Dead Controls

- Remove generated lead email/country/transactions from Leads.
- Replace unknown values with `Unknown` or `Not captured yet`.
- Remove or hide ComingSoon routes from production navigation and direct links.
- Ensure every button either works, has a disabled reason, or is removed.
- Remove internal vendor names from user-facing errors/copy.
- Fix plan key naming in frontend copy.

### Phase 2: Normalize Events

- [x] Add canonical enriched event fields to ClickHouse events: URL, referrer, page title, device/browser/OS, element label/href, scroll/watch/hover details, provider IDs, metadata JSON.
- [x] Add startup-safe ClickHouse column guard before event inserts.
- [x] Make `/collect` write normalized behavior events.
- [x] Make Smart Link redirect write normalized click events.
- [x] Make email open/click endpoints write normalized email events.
- [x] Make conversion webhook processing write normalized provider events.
- [x] Make Zernio webhook processing write normalized social events beyond current lead/comment profile updates.
- [ ] Backfill recent WebhookEvent, Conversion, YouTubeComment, LeadActivity rows into enriched event history where useful.

### Phase 3: Real Lead Journey API

- [x] Add `GET /api/workspaces/:workspaceId/leads/:leadId/journey`.
- [x] Resolve by direct visitor ID or legacy BuyerDetectionProfile/IdentityNode links.
- [x] Return timeline, identifiers, transactions, notes, first touch, last touch.
- [x] Update Leads modal to use the unified journey endpoint for journey, identifiers, and transaction data.

### Phase 4: Zernio Analytics Ingestion

- Add wrappers:
  - [x] generic post analytics
  - [x] daily metrics by account/platform
  - [x] follower stats
  - [x] YouTube daily views
  - [x] YouTube channel insights
  - [x] YouTube demographics
  - [x] Instagram account insights
  - [x] Instagram follower history
  - [x] Instagram demographics
  - Instagram story insights
  - post timeline/content decay/best time
- [x] Add storage for account/content analytics snapshots.
- [x] Add manual per-workspace sync route: `POST /api/workspaces/:workspaceId/social/analytics/sync`.
- [x] Add scheduled sync jobs per connected account.
- [ ] Add UI status for "last synced", "data delayed by provider", "demographics unavailable".

Implementation note:

- Zernio analytics sync is now available as a BullMQ repeatable job every `ZERNIO_ANALYTICS_SYNC_EVERY_MINUTES` minutes, default `360`.
- The scheduled job iterates connected Zernio workspaces/accounts and writes `ContentAnalyticsSnapshot` rows.
- YouTube demographics are stored as account snapshots with `externalContentId = "__youtube_demographics__"`.
- Instagram demographics are stored as account snapshots with `externalContentId = "__instagram_demographics__"`.
- Instagram account insights and follower history are stored as `__instagram_account_insights__` and `__instagram_follower_history__`.
- Source files: `apps/backend/src/services/zernio.ts`, `apps/backend/src/services/social-analytics.ts`, `apps/backend/src/queues.ts`, `apps/backend/src/workers/index.ts`.

### Phase 5: Content Source Mapping

- [x] Add durable mapping from content to source/account:
  - `Content.contentSourceId`
  - `ContentSource.providerAccountId`, `providerProfileId`, `providerUsername`, `metadata`
- [x] Use this for YouTube bulk description replacement and multi-account analytics.
- [ ] Ensure imported Instagram reels/posts, emails, custom links, and YouTube videos all become `Content`.

### Phase 6: Attribution Completeness

- Update webhook attribution so each form/booking/payment creates:
  - normalized event
  - conversion where appropriate
  - conversion touches from journey history
  - lead verification/activity when identity matches a lead
- Add first-touch, last-touch, linear, time-decay, position-based reporting to Overview/Funnel.

### Phase 7: Productize Reports

- [x] Backend-generated content-performance CSV/report export.
- [ ] Reports page should produce CSV/PDF exports for:
  - lead journeys
  - per-video financial report
  - campaign attribution
  - agency/white-label client report
- [x] Overview content-performance export is generated from backend data, not DOM snapshots.
- [ ] Full reports center export packs should be generated from backend data, not DOM snapshots.

## Recommended Product Shape

The product should feel content-first:

1. User connects social accounts and conversion apps.
2. User imports/syncs content or creates manual content tracking.
3. System auto-generates Smart Links.
4. System deploys/recommends replacement of raw destination URLs with Smart Links.
5. Tracking script and URL stamping follow visitor behavior after the click.
6. Pipedream receives forms, bookings, payments, course events, CRM events.
7. Zernio receives social comments, DMs, social analytics, and account events.
8. Backend normalizes everything into events and identities.
9. Dashboard answers:
   - Which content made money?
   - Which content generated calls?
   - Which content generated form fills?
   - Which content generated qualified leads?
   - Who is the lead?
   - What exactly did they do before buying or dropping off?
   - What should the creator do next?

## Highest-Risk Gaps

1. Lead details currently show some frontend-generated values. That is dangerous for trust and must be removed first.
2. Zernio analytics are underused. We are paying for a broad social API but currently use only a narrow slice.
3. Multi-account YouTube automation needs durable account mapping before it is safe at Agency scale.
4. DM automation usage limits need to be metered from Zernio automation logs/webhooks.
5. Pipedream connections must be tested provider by provider, with "connected" separated from "events are flowing".
6. The product has too many hidden/duplicate pages. The sidebar should stay focused; hidden pages should either be removed, gated, or merged.

## Immediate Next Build Order

1. Remove fake lead country/email/transaction generation and replace with real/unknown fields.
2. Add enriched canonical event fields and write to them from `/collect`, Smart Links, email tracking, and conversion webhooks. [done]
3. Build the real lead journey endpoint and wire the Leads modal to it. [done]
4. Add Zernio analytics wrappers and scheduled ingestion for YouTube/Instagram.
5. Normalize Zernio webhook/social events into the same event stream.
6. Add content-source/account mapping and make YouTube description replacement multi-account safe.
7. Update Overview/Funnel metrics to read from normalized events and show data availability labels. [partially done: Overview/Funnel content-performance responses now include dataStatus and UI labels]
8. Clean hidden routes and duplicate pages.
