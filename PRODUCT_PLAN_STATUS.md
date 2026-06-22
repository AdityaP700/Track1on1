# Track1on1 Product Plan And Progress

Last updated: 2026-06-19

## Original Direction You Gave

Track1on1 should be a multi-tenant SaaS for content-first attribution.

The core product should answer questions like:

- Which YouTube video, email, Instagram reel, Instagram bio link, or other content source created clicks, opt-ins, booked calls, purchases, and revenue.
- Which content/source produced the best conversion rate, booking rate, opt-in rate, revenue per view, and revenue per traffic/click.
- Which leads came from which content, what they did next, and where they are in their journey.

The product should not be platform-wise first. It should be content/source-wise first:

- YouTube video 1
- YouTube video 2
- Instagram reel 1
- Instagram bio
- Email campaign
- Other creator/source content

Integrations are support infrastructure. They should feed conversion events into the attribution system, but the dashboard should focus on content performance and lead journeys.

## Integration Direction

Non-social integrations should use Pipedream Connect as the integration broker.

Social/DM integrations should stay on Zernio.

The SaaS owner/platform config should hold broker credentials. Customers of the SaaS should connect their own provider accounts from the Track1on1 UI.

The end-user UX should not expose Pipedream branding or ask users for Track1on1/Pipedream credentials. Buttons should say normal product language like Connect, Reconnect, Refresh account, Disconnect.

## Integrations Listed For Pipedream

The dashboard integrations page was wired toward Pipedream for:

- Stripe
- Whop
- Calendly
- GoHighLevel
- Kajabi
- ClickFunnels
- Teachable
- Kit/ConvertKit
- HubSpot
- Close
- Salesforce
- Tally
- Typeform
- Cal.com

## Dashboard Plan You Shared

The desired content-first dashboard includes:

- Dashboard chart segmented by metric: cash, bookings, forms, deeplink clicks, non-deeplink visits.
- Content table with views, conversions, CTR%, OPTIN%, BOOK%, $/VIEW, $/TRAFFIC.
- Sort dropdown for conversions, revenue, bookings, form submissions, clicks, visits.
- Filter modal with source checkboxes and date range.
- Row detail modal showing cash, bookings, forms, clicks, performance over time, recent leads.
- Export menu with CSV and PDF report.
- Settings for first touch vs last touch and detailed vs grouped content view.
- Leads table sorted by recency/intent.
- Lead detail modal with journey, identifiers, transactions, notes.

You also referenced Trakyo-style behavior:

- SmartLink creation around content.
- Tracking content sources instead of individual platforms first.
- Ability to understand which content drove downstream outcomes.
- First-touch and last-touch attribution concepts.
- Lead journey timeline after clicking into a lead.

## What Has Been Implemented So Far

### Pipedream Backend Support

Backend config support exists for:

- `PIPEDREAM_CLIENT_ID`
- `PIPEDREAM_CLIENT_SECRET`
- `PIPEDREAM_PROJECT_ID`
- `PIPEDREAM_ENVIRONMENT`
- `PIPEDREAM_API_BASE_URL`
- `PIPEDREAM_WEBHOOK_SIGNING_KEY`
- `PIPEDREAM_TRIGGER_CONFIG_JSON`

Backend Pipedream routes exist:

- `GET /api/workspaces/:workspaceId/integrations/:provider/pipedream/connect`
- `POST /api/workspaces/:workspaceId/integrations/:provider/pipedream/sync`
- `DELETE /api/workspaces/:workspaceId/integrations/:provider/pipedream/connection`
- `POST /webhooks/pipedream`
- `POST /webhooks/pipedream/connect`
- `POST /webhooks/pipedream/events`
- `POST /webhooks/pipedream/events/:workspaceId/:provider`

Backend behavior added:

- Creates Pipedream Connect tokens.
- Opens Pipedream Connect Link with the provider app slug.
- Stores connection status in `IntegrationConnection`.
- Syncs Pipedream accounts back into Track1on1.
- Handles Pipedream connection webhooks.
- Handles Pipedream event webhooks.
- Attempts to deploy Pipedream triggers if `PIPEDREAM_TRIGGER_CONFIG_JSON` is configured.
- Maps Pipedream-delivered provider events into the existing webhook attribution pipeline.

### Provider Webhook Mapping

Webhook attribution mapping exists for major conversion types:

- Payments/purchases
- Refunds
- Booked calls
- Form submissions

Provider payload support exists in tests/mappers for:

- Stripe
- Calendly
- Kajabi
- Paddle
- LemonSqueezy
- Gumroad
- Typeform
- Tally
- HubSpot
- Whop
- Close
- GoHighLevel
- ClickFunnels
- Salesforce
- Kit/ConvertKit
- Teachable
- ActiveCampaign
- generic/Zapier-style events

### Content Performance UI

`/dashboard/content-performance` exists and is content-first.

Implemented UI pieces include:

- Metric segmented controls.
- Content performance table.
- Metrics for views, conversions, CTR, opt-ins, bookings, revenue per view, revenue per traffic/click.
- First-touch vs last-touch control.
- Grouped vs detailed view control.
- Sort controls.
- Filter affordances.
- CSV/PDF export controls.
- SmartLink creation UI.
- Content row detail modal.
- Recent leads.
- Lead journey style panel.
- Tracked links and recent event surfaces.

### Backend Content/SmartLink APIs

Added or verified APIs include:

- `POST /api/workspaces/:workspaceId/content/:contentId/smart-link`
- `GET /api/workspaces/:workspaceId/content/:contentId/leads`
- YouTube SmartLink creation/read endpoints.
- SmartLink analytics endpoint.
- SmartLink redirect engine.
- Conversion capture endpoint.

### Lead Journey / Leads

Lead management and journey-related backend support exists:

- Lead querying.
- Lead activity.
- Lead comments.
- Verification/customer mapping.
- Composite lead score.
- Buyer intent classification.
- Recent leads surfaced in content performance.

The UI has lead journey panels, but this is still not final product quality.

### Social / DM Side

Zernio remains the social/DM path.

Existing support includes:

- Zernio API config.
- Social account connection URLs.
- Account sync.
- Webhook signature verification.
- Inbox/comment event handling.
- DM automation plumbing.

## Verification Completed

Current verified commands:

- Backend build passed.
- Dashboard build passed.
- Backend tests passed: 205/205.

Current local runtime from the last restart:

- Frontend: `http://127.0.0.1:3000`
- Backend: `http://127.0.0.1:3001`
- Backend health: Redis OK, ClickHouse OK.

## Known Issues / Gaps

### Pipedream OAuth vs API-Key Apps

A major unresolved issue is that some Pipedream public app slugs are API-key based, even though the product expects OAuth-style customer connection.

Live Pipedream metadata checks showed:

- `stripe` asks for a Restricted API Key.
- `whop` asks for an API Key.
- `gohighlevel` public slug asks for API Key, while a separate `highlevel_oauth` slug exists.
- `clickfunnels` asks for API Access Token and subdomain.
- `teachable` asks for API key.
- `convertkit` asks for API key and API secret.
- `close` asks for API key.
- `cal_com` asks for API key and domain.
- `kajabi` was not found in the checked Pipedream Connect app search.

OAuth-capable or no-key public metadata was seen for:

- `calendly_v2`
- `typeform`
- `hubspot`
- `tally` had empty custom fields

This means the app can currently open Pipedream Connect, but some providers may still show key-entry screens unless the correct Pipedream OAuth/private app setup is resolved.

Important: the reverted last edit had added a proposed guard/override mechanism for this, but it was reverted at your request.

### Integration UX Is Not Final

Known UX issues you called out:

- UI still feels too dummy in places.
- Some toggle buttons were dummy or confusing.
- Disconnect should ask for confirmation.
- Connected account status must reflect immediately after the popup flow.
- Connection currently can open in a popup/new tab and needs smoother current-page status refresh.
- The right-side setup/details area can feel like developer docs instead of product UX.
- Users should not see "Connect with Pipedream" or similar broker branding.
- Integration logos should be actual logos and should be checked visually.

Some fixes were made earlier, including disconnect confirmation and safer copy in places, but the integrations UX still needs another review pass.

### Connecting An Integration Is Not Enough

The missing product step is not just account connection. The platform also needs a complete event ingestion/configuration path:

- Account connected.
- Correct provider event triggers/webhooks configured.
- SmartLink ID or visitor/session identity passed into the destination app.
- Provider event returns that attribution identity.
- Track1on1 maps the provider event to a conversion.
- Content performance and lead journey update.

Pipedream connection only solves credential/account access. It does not automatically guarantee attribution unless event triggers and identity propagation are also configured.

### Tracking Script / SmartLink Flow Needs Productization

Implemented tracking pieces exist, but the full user flow still needs to be made obvious:

- Create a SmartLink for a content source.
- Put that SmartLink in the YouTube description, email, bio link, reel CTA, etc.
- Visitor clicks the SmartLink.
- Tracking cookie/session/visitor identity is created.
- Destination URL receives attribution params.
- Forms/bookings/payments carry the SmartLink/session data into their submission/payment metadata.
- Provider webhook/Pipedream event returns those fields.
- Conversion is attributed back to the content/source.

This flow should be visible and testable from the UI, not buried in setup text.

### Lead Journey Is Partially There

Lead journey requirements:

- Show first touch, last touch, conversion events, source content, identifiers, transactions, notes.
- Sort leads by recency and intent.
- Click a lead to see the journey timeline.

Current state:

- Lead and activity data exists.
- UI panels exist.
- Needs stronger real-data wiring, cleaner modal UX, and validation against real test journeys.

### Dashboard Metrics Need Real-Data Validation

The table/chart fields exist conceptually, but they still need validation against real tracking data:

- Views
- Conversions
- CTR%
- OPTIN%
- BOOK%
- Revenue
- $/VIEW
- $/TRAFFIC
- Traffic/clicks
- First-touch vs last-touch switching
- Grouped vs detailed content view

The next step should be testing with a real SmartLink click plus a real or simulated provider conversion event.

## Immediate Next Testing Flow

To test the core product, use a provider that can return events cleanly or use a generic webhook first.

Recommended core-flow test:

1. Create/select a content source in Content Performance.
2. Create a SmartLink for that content.
3. Open/click the SmartLink.
4. Submit a test conversion event containing `t1o1_smart_link_id` or a supported equivalent field.
5. Confirm the event appears in:
   - integration event count,
   - content performance row,
   - row detail,
   - recent leads,
   - lead journey.

For provider testing:

1. Connect a provider from `/dashboard/integrations`.
2. Confirm connection status becomes connected.
3. Confirm whether event trigger setup is configured or still marked manual required.
4. Send one real provider event carrying SmartLink attribution fields.
5. Check content and lead updates.

## Files Most Relevant To This Work

- `apps/backend/src/index.ts`
- `apps/backend/src/config.ts`
- `apps/backend/src/services/webhook-attribution.ts`
- `apps/backend/src/services/tracking-script.ts`
- `apps/backend/src/services/video-performance.ts`
- `apps/dashboard/src/app/dashboard/integrations/page.tsx`
- `apps/dashboard/src/app/dashboard/integrations/callback/page.tsx`
- `apps/dashboard/src/app/dashboard/content-performance/page.tsx`
- `apps/dashboard/src/app/dashboard/leads/page.tsx`
- `packages/db/prisma/schema.prisma`
- `packages/clickhouse/src/index.ts`

## Current State Summary

The project now has the broad skeleton for:

- Pipedream brokered non-social integrations.
- Zernio social/DM integrations.
- SmartLinks.
- Tracking script.
- Webhook attribution.
- Content-first performance dashboard.
- Lead journey and buyer intent surfaces.

The biggest remaining work is making the real customer flow coherent and reliable:

- connect account,
- create SmartLink,
- place/use SmartLink,
- capture real conversion event,
- attribute conversion to content,
- show the result clearly in content and lead journey views.

