# Webhook Ingestion — Coverage Report

_Scope: the conversion-webhook ingestion layer (`POST /webhooks/:workspaceId/:provider`),
its content-type parsing, signature verification, and provider→canonical mapping
(`mapWebhookPayload`)._ Last updated alongside the form-encoded ingestion hardening.

## Test layers

| Layer | Where | What it proves |
|---|---|---|
| Body parsing | `services/webhook-body.ts` + `__tests__/webhook-body.test.ts` | JSON / urlencoded / multipart / size-limit / invalid handling |
| Signature | `services/webhook-signature.ts` + `__tests__/webhook-signature.test.ts` | HMAC over raw body (incl. form-encoded), Stripe scheme, replay freshness |
| Mapping | `services/webhook-attribution.ts` + `__tests__/webhook-attribution.test.ts`, `webhook-real-payloads.test.ts` | provider payload → canonical conversion (eventType, revenue, email, attribution) |
| End-to-end | `__tests__/e2e/webhook-e2e.ts` (`npm run test:e2e`, stack-gated) | HTTP → parse → signature → DB persistence → attribution → idempotency |

Unit suite: **120 tests** green. E2E: **16 checks** green against a live stack.

## Provider coverage (43 supported)

### ✅ Tested with REAL documented payloads
Payload shape taken from the provider's own webhook docs (not simplified).

| Provider | Event(s) | Notes |
|---|---|---|
| **Calendly** | `invitee.created` | email at `payload.email`; attribution via `tracking.salesforce_uuid` / `utm_content` |
| **Kajabi** | `payment.succeeded`, `purchase.created` | `{event,payload}` envelope; `payload.member.email`; amounts in **cents** under `payment_transaction` |
| **Cal.com** | `BOOKING_CREATED` | guest email in `payload.attendees[0].email`; attribution via `payload.metadata` |
| **ActiveCampaign** | form-encoded `contact[...]` | `application/x-www-form-urlencoded` + bracket-notation → nested object |

### ✅ Tested with synthetic/simplified payloads
Mapping asserted, but payloads are hand-built, not lifted from docs.

`stripe` (checkout + refund + email-only), `paddle`, `gumroad`, `lemonsqueezy`,
`whop`, `skool`, `hubspot` (deal), `typeform`, `tally`, `zapier`.

### ⚠️ Generic mapping only (dedicated branch, NO test yet)
These have provider-specific logic in `inferEventType`/`pickRevenueUsd` but no payload test.
Should be validated against real docs before being advertised as supported.

`teachable`, `thinkific`, `podia`, `clickfunnels`, `gohighlevel`, `kit`, `convertkit`,
`mailchimp`, `iclosed`, `acuity`, `close`, `pipedrive`, `salesforce`, `webinarjam`,
`zoom`, `demio`, `jotform`, `telegram`, `discord`, `slack`, `whatsapp`,
`youtube`, `instagram`, `twitter`, `x`.

### ⚙️ Pure generic fallback (no provider-specific logic)
Rely entirely on generic field/keyword extraction.

`cloudflare`, `framer`, `make`, `custom`.

## Provider-specific assumptions (verify before scaling)

- **Revenue units differ by provider.** Cents (÷100): `stripe`, `paddle`, `gumroad`,
  `lemonsqueezy`, `kajabi.payment_transaction`. Whole dollars: most CRM/booking
  providers. Misclassifying a provider's unit yields 100× revenue errors.
- **Event-type inference is keyword-based** (`inferEventType`). E.g. `close` opportunity
  "won/closed" → purchase; booking providers → always `call_booked`; course providers
  default to `purchase`. Edge cases (partial refunds, subscription renewals, disputes)
  are not specifically modeled.
- **Attribution id sources**: `t1o1_smart_link_id` / `t1o1_content_id` anywhere in the
  payload, else Calendly `salesforce_uuid`, else `utm_content`. Bogus values fail safe
  (validated against the DB; falls back to email/identity-graph).
- **Idempotency** is keyed on `extractProviderEventId` → `workspaceId:provider:eventId`.
  Providers that omit a stable event id get no dedupe (replays create duplicates).
- **Refund detection** keys on the string `refund`/`cancel(l)ed` in the event type and
  negates revenue. Providers using other words for refunds are not caught.

## Known ingestion limitations

- **multipart/form-data cannot be signature-verified** (no canonical raw bytes). If a
  signing secret is configured for the provider, multipart is rejected `415`.
- The size limit is **1 MB** (`MAX_WEBHOOK_BYTES`), enforced via `Content-Length` and
  the actual read length.
- The sibling routes `POST /webhooks/stripe/connect` and
  `POST /webhooks/:workspaceId/verification/:source` still `JSON.parse` directly — they
  have NOT been migrated to the content-type-aware reader (Stripe is always JSON, so
  low risk, but noted).
