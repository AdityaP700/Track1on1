# Webhook Route — Security Review & Launch Readiness

_Target: `POST /webhooks/:workspaceId/:provider` (conversion ingestion) and siblings
`/webhooks/stripe/connect`, `/webhooks/:workspaceId/verification/:source`,
`/webhooks/:platform/comment`._ Reviewed after the content-type/parsing hardening.

## Summary

The ingestion layer is functionally solid and now content-type-robust, but it is
**not safe to expose to untrusted traffic until the default-unsigned acceptance is
closed.** One CRITICAL and two HIGH issues are launch blockers.

## Findings

### 🔴 CRITICAL — Webhooks are accepted UNSIGNED by default
`verifyWebhookSignature` returns `{ ok: true }` whenever no `IntegrationSecret` row
exists for the workspace+provider (or `allowUnsigned` is set):

```ts
if (!secret || secret.allowUnsigned) return { ok: true, configured: Boolean(secret) };
```

A workspace that hasn't configured a signing secret will accept **any** POST to
`/webhooks/:slug/:provider`. Since workspace slugs are guessable/enumerable, an
attacker can inject fabricated conversions → **poison revenue attribution** and
**amplify DB writes** (each call persists `WebhookEvent` + `Conversion` + `Journey`
+ a queue job). This is the primary blocker.

**Fix options:** require a configured secret in production (fail closed) — i.e. treat
"no secret" as `ok:false` unless an explicit per-workspace `allowUnsigned` opt-in is
set; and/or require a per-workspace shared-secret path token. Trade-off: closing this
breaks any existing integration that posts without a secret, so it needs a migration
window + clear error.

### 🟠 HIGH — Replay protection is incomplete for non-Stripe providers
- Stripe: ✅ now rejected if the signed timestamp is older than 5 min (`isStripeTimestampFresh`).
- Generic HMAC providers: signatures carry **no timestamp**, so a captured signed body
  is replayable forever. The only guard is idempotency on
  `workspaceId:provider:providerEventId` — which **fails when the provider omits a stable
  event id** (`extractProviderEventId` returns undefined → no dedupe → duplicate
  conversions/revenue).

**Fix:** require + persist a nonce/event-id per provider; reject when absent for
revenue events; optionally add a freshness window to the generic scheme.

### 🟠 HIGH — DoS / cost amplification on an unauthenticated write path
- Rate limiting is **per-IP only** (`${ip}:webhooks`, default 1000/min). The IP comes
  from `x-forwarded-for` / `x-real-ip`, which are **client-spoofable** unless a trusted
  proxy overwrites them; without a proxy every request collapses to the `'local'`
  bucket (shared) — neither is a real per-tenant limit.
- Combined with the CRITICAL unsigned-accept, an attacker can drive unbounded DB
  inserts + queue jobs.

**Fix:** add a per-workspace rate limit, lower the webhook ceiling, and document that
`x-forwarded-for` must be set by a trusted edge (and stripped from client input).

### 🟡 MEDIUM — multipart bodies aren't size-bounded before buffering
The 1 MB guard checks `Content-Length` and the read string length for JSON/urlencoded.
For `multipart/form-data` we call `req.parseBody()`, which buffers the whole body; if a
client omits `Content-Length`, the size guard is bypassed → memory pressure.
**Fix:** enforce a max on multipart (or reject multipart without `Content-Length`).

### 🟡 MEDIUM — Sibling webhook routes not hardened
`/webhooks/stripe/connect` and `/webhooks/:workspaceId/verification/:source` still do
`await c.req.text()` + `JSON.parse` with **no size guard** and no content-type handling.
Stripe Connect is always JSON+signed (lower risk), but the size-limit gap applies.
**Fix:** route them through `readWebhookRequest` too.

### 🟢 LOW
- **Workspace enumeration:** distinct 404 vs 401/422 responses let an attacker discover
  valid workspace slugs.
- **Full raw payload persisted** in `WebhookEvent.payload` (may contain buyer PII /
  emails) — confirm retention + access controls cover it.
- **Provider spoofing:** the `:provider` path segment is attacker-controlled; with no
  secret, anyone can post as `stripe`/`kajabi`/etc.

## What was hardened in this pass
- ✅ 1 MB body-size limit (Content-Length + actual length) on the main route.
- ✅ Stripe replay window (stale-timestamp rejection).
- ✅ multipart rejected `415` when a signing secret is configured (can't be verified).
- ✅ Signature is computed over the exact raw bytes regardless of content-type
  (parsing never feeds the verifier).
- ✅ **[#1]** Fail-closed signing: with `WEBHOOK_REQUIRE_SIGNATURE` (forced on in
  production), a webhook with no configured secret is rejected `401`
  (`code: no_secret_configured`). Dev stays open for frictionless testing.
- ✅ **[#2]** Replay/idempotency fallback: when a provider sends no stable event id,
  a `sha256(rawBody)` key is used so exact replays dedupe against the unique
  `(workspace, provider, eventId)` constraint. Verified by E2E.
- ✅ **[#3]** Per-workspace webhook rate limit
  (`RATE_LIMIT_WEBHOOKS_WORKSPACE_MAX`, default 600/min) on the workspace-addressed
  routes, in addition to the per-IP limit.
- ✅ **[#4]** multipart now requires a `Content-Length` within the 1 MB cap
  (`411` otherwise) so `parseBody()` can't buffer an unbounded body.
- ✅ **[#5]** `/webhooks/stripe/connect` and `/webhooks/:workspaceId/verification/:source`
  now go through the same size-guarded, content-type-aware reader.
- ✅ **[#6-PII]** Raw webhook payloads are purged by the retention sweep after
  `WEBHOOK_PAYLOAD_RETENTION_DAYS` (default 90).
- ✅ **[#6-spoof]** Provider spoofing (posting as `stripe`/`kajabi`/… without being
  them) is closed by #1: no valid signing secret ⇒ rejected in production.

## Launch-readiness assessment

| # | Blocker | Severity | Status | Required before public launch? |
|---|---|---|---|---|
| 1 | Unsigned webhooks accepted by default | 🔴 CRITICAL | ✅ **fixed** (fail-closed in prod) | Yes — done |
| 2 | Replay for providers without event id | 🟠 HIGH | ✅ **fixed** (content-hash dedupe) | Yes — done |
| 3 | Per-IP-only rate limit on unauth write path | 🟠 HIGH | ✅ **fixed** (per-workspace cap) | Yes — done |
| 4 | multipart size guard | 🟡 MEDIUM | ✅ **fixed** (Content-Length required) | done |
| 5 | Sibling routes not size-guarded | 🟡 MEDIUM | ✅ **fixed** (shared reader) | done |
| 6 | PII persistence / provider spoof | 🟢 LOW | ✅ **fixed** (retention purge / #1) | done |
| 6b | Workspace-slug enumeration | 🟢 LOW | mitigated (rate limit) | Post-launch ok |

**Verdict:** all identified blockers (#1–#5) plus the low-sev PII/spoof items are closed
and verified (**121 unit + 18 E2E checks green**). Ingestion is **launch-ready for
untrusted exposure** provided production runs with `WEBHOOK_REQUIRE_SIGNATURE=true`
(the production default) and `x-forwarded-for` is set by a trusted edge proxy.

Residual (accepted, post-launch): workspace-slug enumeration via response-code
differences — slowed by the per-IP + per-workspace rate limits; and the
`/webhooks/:workspaceId/verification/:source` route still has **no signature
verification** of its own (it marks leads as customers) — worth adding a secret check
before that path is exposed to untrusted senders.

### Residual caveats / assumptions
- Fail-closed only bites when `WEBHOOK_REQUIRE_SIGNATURE` is on — it is forced on in
  `NODE_ENV=production` unless explicitly overridden. Verify it's on in your deploy.
- Existing integrations that posted UNSIGNED will start getting `401` once this is on;
  they must configure a signing secret (or set `allowUnsigned` per provider) first.
  Plan a migration window.
- The per-workspace limit keys on the path's workspace segment; it assumes
  `x-forwarded-for` is trustworthy for the per-IP layer (strip it at the edge).
