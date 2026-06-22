import crypto from 'crypto';

/**
 * Pure webhook-signature helpers. Extracted from index.ts so they can be unit
 * tested independently of the HTTP layer and the DB.
 *
 * Invariant: signatures are ALWAYS computed over the exact raw request body
 * bytes (the string the provider signed). Parsing the body into JSON/form data
 * happens separately and must never feed the verifier — otherwise re-serialized
 * JSON would diverge from the signed bytes and every signature would fail.
 */

export function timingSafeEqualString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function hmacSha256Hex(secret: string, value: string): string {
  return crypto.createHmac('sha256', secret).update(value).digest('hex');
}

/** Stripe-style `t=<ts>,v1=<hmac>` header over `${timestamp}.${rawBody}`. */
export function verifyStripeSignature(rawBody: string, signatureHeader: string | undefined, secret: string): boolean {
  if (!signatureHeader) return false;
  const parts = signatureHeader.split(',').map((part) => part.trim());
  const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
  const signatures = parts
    .filter((part) => part.startsWith('v1='))
    .map((part) => part.slice(3));
  if (!timestamp || signatures.length === 0) return false;

  const expected = hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
  return signatures.some((signature) => timingSafeEqualString(signature, expected));
}

/** Generic `sha256=<hmac>` (or bare hex) HMAC over the raw body. */
export function verifyGenericWebhookSignature(rawBody: string, signatureHeader: string | undefined, secret: string): boolean {
  if (!signatureHeader) return false;
  const provided = signatureHeader.replace(/^sha256=/i, '').trim();
  const expected = hmacSha256Hex(secret, rawBody);
  return timingSafeEqualString(provided, expected);
}

/**
 * Base64 HMAC-SHA256 over the raw body — used by Typeform and Tally.
 *   • Typeform : header `Typeform-Signature`, value `sha256=<base64>`
 *   • Tally    : header `Tally-Signature`, value `<base64>` (no prefix)
 * Both sign the EXACT raw request body with the per-webhook secret and
 * base64-encode the digest (NOT hex — the generic hex verifier would always
 * fail these). We strip an optional `sha256=` prefix to cover Typeform's form.
 */
export function verifyBase64HmacSignature(rawBody: string, signatureHeader: string | undefined, secret: string): boolean {
  if (!signatureHeader) return false;
  const provided = signatureHeader.replace(/^sha256=/i, '').trim();
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');
  return timingSafeEqualString(provided, expected);
}

/**
 * ClickFunnels 2.0 webhook signature.
 * Header  : X-Webhook-ClickFunnels-Signature (hex HMAC-SHA256)
 * Timestamp header : X-Webhook-ClickFunnels-Timestamp (unix seconds)
 * Signed  : "{timestamp}.{rawBody}"
 * Key     : the per-endpoint webhook_secret (shared secret, used as-is).
 */
export function verifyClickFunnelsSignature(
  rawBody: string,
  timestamp: string | undefined,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader || !timestamp) return false;
  const expected = hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
  return timingSafeEqualString(signatureHeader.trim(), expected);
}

/** ClickFunnels timestamp freshness (docs specify a 600-second tolerance). */
export function isClickFunnelsTimestampFresh(timestamp: string | undefined, toleranceSec = 600, nowMs = Date.now()): boolean {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  return Math.abs(nowMs / 1000 - ts) <= toleranceSec;
}

/**
 * Close CRM webhook signature.
 * Headers : close-sig-hash (hex HMAC-SHA256), close-sig-timestamp (unix seconds)
 * Signed  : timestamp + rawBody   (concatenation, no separator)
 * Key     : the subscription signature_key, which is HEX-ENCODED — it must be
 *           decoded to raw bytes before being used as the HMAC key.
 */
export function verifyCloseSignature(
  rawBody: string,
  timestamp: string | undefined,
  signatureHeader: string | undefined,
  hexSecret: string,
): boolean {
  if (!signatureHeader || !timestamp) return false;
  const keyBytes = Buffer.from(hexSecret, 'hex');
  const expected = crypto.createHmac('sha256', keyBytes).update(`${timestamp}${rawBody}`).digest('hex');
  return timingSafeEqualString(signatureHeader.trim(), expected);
}

/** Close timestamp freshness (use a 300-second default like Stripe). */
export function isCloseTimestampFresh(timestamp: string | undefined, toleranceSec = 300, nowMs = Date.now()): boolean {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  return Math.abs(nowMs / 1000 - ts) <= toleranceSec;
}

/**
 * GoHighLevel (HighLevel) marketplace/API webhook signature.
 *
 * Asymmetric (public-key) verification — NOT HMAC, and there is NO per-tenant
 * shared secret. HighLevel signs the raw body with its private key; we verify
 * with HighLevel's published public key.
 *   • X-GHL-Signature  → Ed25519   (current)
 *   • X-WH-Signature   → RSA-SHA256 (legacy, deprecates 2026-07-01)
 * Signature values are base64. Verify against the EXACT raw request body.
 */
export const GHL_ED25519_PUBLIC_KEY =
  '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAi2HR1srL4o18O8BRa7gVJY7G7bupbN3H9AwJrHCDiOg=\n-----END PUBLIC KEY-----';

export function verifyGoHighLevelSignature(
  rawBody: string,
  ed25519Signature: string | undefined,
  publicKeyPem: string = GHL_ED25519_PUBLIC_KEY,
): boolean {
  if (!ed25519Signature) return false;
  try {
    return crypto.verify(
      null, // Ed25519 uses no separate hash algorithm
      Buffer.from(rawBody),
      publicKeyPem,
      Buffer.from(ed25519Signature.trim(), 'base64'),
    );
  } catch {
    return false;
  }
}

/**
 * HubSpot v3 webhook signature.
 * Header    : X-HubSpot-Signature-v3 (base64 HMAC-SHA256)
 * Timestamp : X-HubSpot-Request-Timestamp (unix MILLISECONDS)
 * Key       : the app client secret
 * Signed    : `${method}${fullUri}${rawBody}${timestamp}`
 *   - method is uppercase (e.g. POST)
 *   - fullUri is the exact request URL including scheme/host/path/query
 *   - rawBody is the exact bytes received
 * Replay    : reject timestamps older than 5 minutes.
 */
export function verifyHubSpotV3Signature(
  method: string,
  fullUri: string,
  rawBody: string,
  timestamp: string | undefined,
  signatureHeader: string | undefined,
  clientSecret: string,
): boolean {
  if (!signatureHeader || !timestamp) return false;
  const signed = `${method.toUpperCase()}${fullUri}${rawBody}${timestamp}`;
  const expected = crypto.createHmac('sha256', clientSecret).update(signed, 'utf8').digest('base64');
  return timingSafeEqualString(signatureHeader.trim(), expected);
}

/** HubSpot v3 timestamp freshness — header is in MILLISECONDS, 5-minute window. */
export function isHubSpotTimestampFresh(timestampMs: string | undefined, toleranceMs = 300_000, nowMs = Date.now()): boolean {
  const ts = Number(timestampMs);
  if (!Number.isFinite(ts)) return false;
  return Math.abs(nowMs - ts) <= toleranceMs;
}

/**
 * Standard Webhooks (https://www.standardwebhooks.com) — used by Whop.
 *
 * Signed content : "{webhook-id}.{webhook-timestamp}.{rawBody}"
 * Key            : base64-decoded secret
 * Digest         : HMAC-SHA256, base64-encoded
 * Header         : webhook-signature = "v1,<base64sig>"  (may have multiple
 *                  comma-separated values; any match is a pass)
 */
export function verifyStandardWebhooksSignature(
  rawBody: string,
  webhookId: string | undefined,
  webhookTimestamp: string | undefined,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader || !webhookId || !webhookTimestamp) return false;
  const signingKey = Buffer.from(secret, 'base64');
  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const expected = crypto.createHmac('sha256', signingKey).update(signedContent).digest('base64');
  // Header may contain multiple signatures: "v1,<sig1> v1,<sig2>"
  return signatureHeader
    .split(' ')
    .some((part) => {
      const sig = part.startsWith('v1,') ? part.slice(3) : part;
      return sig.length > 0 && timingSafeEqualString(sig, expected);
    });
}

/** Standard Webhooks timestamp freshness check (same 5-minute window as Stripe). */
export function isStandardWebhooksTimestampFresh(webhookTimestamp: string | undefined, toleranceSec = 300, nowMs = Date.now()): boolean {
  const ts = Number(webhookTimestamp);
  if (!Number.isFinite(ts)) return false;
  return Math.abs(nowMs / 1000 - ts) <= toleranceSec;
}

/**
 * Stripe signatures embed a timestamp; reject ones older than `toleranceSec`
 * to blunt replay attacks. Returns false if the header is malformed.
 */
export function isStripeTimestampFresh(signatureHeader: string | undefined, toleranceSec = 300, nowMs = Date.now()): boolean {
  if (!signatureHeader) return false;
  const tsPart = signatureHeader.split(',').map((p) => p.trim()).find((p) => p.startsWith('t='))?.slice(2);
  const ts = Number(tsPart);
  if (!Number.isFinite(ts)) return false;
  return Math.abs(nowMs / 1000 - ts) <= toleranceSec;
}
