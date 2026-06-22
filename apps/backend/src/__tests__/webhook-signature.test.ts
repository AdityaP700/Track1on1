import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  hmacSha256Hex,
  verifyStripeSignature,
  verifyGenericWebhookSignature,
  verifyStandardWebhooksSignature,
  verifyClickFunnelsSignature,
  verifyCloseSignature,
  verifyGoHighLevelSignature,
  verifyHubSpotV3Signature,
  verifyBase64HmacSignature,
  isStripeTimestampFresh,
  isStandardWebhooksTimestampFresh,
  isClickFunnelsTimestampFresh,
  isCloseTimestampFresh,
  isHubSpotTimestampFresh,
} from '../services/webhook-signature.js';

const secret = 'whsec_test_secret';

describe('Webhook signature verification (post-parsing-change)', () => {
  describe('generic HMAC over the exact raw body', () => {
    it('verifies a sha256= signature over a JSON raw body', () => {
      const rawBody = '{"type":"purchase","amount":100}';
      const sig = 'sha256=' + hmacSha256Hex(secret, rawBody);
      assert.equal(verifyGenericWebhookSignature(rawBody, sig, secret), true);
    });

    it('verifies a signature over a FORM-ENCODED raw body (the key invariant)', () => {
      // This is the case the parsing change must not break: HMAC is computed
      // over the urlencoded bytes, not the re-serialized object.
      const rawBody = 'contact%5Bemail%5D=a%40b.com&type=subscribe';
      const sig = hmacSha256Hex(secret, rawBody); // bare hex, no prefix
      assert.equal(verifyGenericWebhookSignature(rawBody, sig, secret), true);
    });

    it('fails when the body is tampered after signing', () => {
      const rawBody = 'amount=100';
      const sig = 'sha256=' + hmacSha256Hex(secret, rawBody);
      assert.equal(verifyGenericWebhookSignature('amount=999', sig, secret), false);
    });

    it('fails on a missing signature header', () => {
      assert.equal(verifyGenericWebhookSignature('x=1', undefined, secret), false);
    });
  });

  describe('Stripe signature scheme', () => {
    const rawBody = '{"id":"evt_1","type":"checkout.session.completed"}';

    function stripeHeader(ts: number, body: string, key = secret) {
      const v1 = hmacSha256Hex(key, `${ts}.${body}`);
      return `t=${ts},v1=${v1}`;
    }

    it('verifies a correctly signed Stripe payload', () => {
      const ts = Math.floor(Date.now() / 1000);
      assert.equal(verifyStripeSignature(rawBody, stripeHeader(ts, rawBody), secret), true);
    });

    it('fails with the wrong secret', () => {
      const ts = Math.floor(Date.now() / 1000);
      assert.equal(verifyStripeSignature(rawBody, stripeHeader(ts, rawBody, 'wrong'), secret), false);
    });

    describe('replay protection (timestamp freshness)', () => {
      it('accepts a fresh timestamp', () => {
        const ts = Math.floor(Date.now() / 1000);
        assert.equal(isStripeTimestampFresh(`t=${ts},v1=x`, 300), true);
      });
      it('rejects a stale timestamp (older than tolerance)', () => {
        const ts = Math.floor(Date.now() / 1000) - 10 * 60; // 10 min old
        assert.equal(isStripeTimestampFresh(`t=${ts},v1=x`, 300), false);
      });
      it('rejects a malformed/missing timestamp', () => {
        assert.equal(isStripeTimestampFresh('v1=x', 300), false);
        assert.equal(isStripeTimestampFresh(undefined, 300), false);
      });
    });
  });

  it('uses constant-time comparison (smoke: equal strings verify)', () => {
    const rawBody = 'a=1';
    const sig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    assert.equal(verifyGenericWebhookSignature(rawBody, sig, secret), true);
  });
});

/**
 * Standard Webhooks (Whop) signature tests.
 *
 * Algorithm (from https://docs.whop.com/developer/webhooks and the Standard Webhooks spec):
 *   signed_content = "{webhook-id}.{webhook-timestamp}.{rawBody}"
 *   key = Buffer.from(secret, 'base64')   ← secret is base64-encoded in the dashboard
 *   signature = base64( HMAC-SHA256(key, signed_content) )
 *   header: webhook-signature = "v1,<signature>"
 */
describe('Standard Webhooks signature (Whop)', () => {
  // Whop stores the raw bytes as a base64 string in the dashboard;
  // we simulate that by using a known raw secret and encoding it.
  const rawSecret = 'whop-test-secret-bytes';
  const b64Secret = Buffer.from(rawSecret).toString('base64');

  function buildSignature(id: string, ts: string, body: string): string {
    const signed = `${id}.${ts}.${body}`;
    const sig = crypto.createHmac('sha256', Buffer.from(b64Secret, 'base64')).update(signed).digest('base64');
    return `v1,${sig}`;
  }

  const webhookId = 'msg_test_001';
  const webhookTimestamp = String(Math.floor(Date.now() / 1000));
  const rawBody = '{"type":"payment.succeeded","data":{"id":"pay_1","final_amount":49.99}}';

  it('verifies a correctly signed Whop webhook', () => {
    const sig = buildSignature(webhookId, webhookTimestamp, rawBody);
    assert.equal(verifyStandardWebhooksSignature(rawBody, webhookId, webhookTimestamp, sig, b64Secret), true);
  });

  it('fails with a tampered body', () => {
    const sig = buildSignature(webhookId, webhookTimestamp, rawBody);
    assert.equal(verifyStandardWebhooksSignature('tampered', webhookId, webhookTimestamp, sig, b64Secret), false);
  });

  it('fails with a wrong secret', () => {
    const wrongSecret = Buffer.from('different-secret').toString('base64');
    const sig = buildSignature(webhookId, webhookTimestamp, rawBody);
    assert.equal(verifyStandardWebhooksSignature(rawBody, webhookId, webhookTimestamp, sig, wrongSecret), false);
  });

  it('fails when webhook-id is missing', () => {
    const sig = buildSignature(webhookId, webhookTimestamp, rawBody);
    assert.equal(verifyStandardWebhooksSignature(rawBody, undefined, webhookTimestamp, sig, b64Secret), false);
  });

  it('fails when webhook-timestamp is missing', () => {
    const sig = buildSignature(webhookId, webhookTimestamp, rawBody);
    assert.equal(verifyStandardWebhooksSignature(rawBody, webhookId, undefined, sig, b64Secret), false);
  });

  it('accepts multi-signature header (space-separated v1,<sig>)', () => {
    const sig1 = buildSignature(webhookId, webhookTimestamp, rawBody);
    const sig2 = 'v1,invalidsig==';
    const header = `${sig2} ${sig1}`; // valid sig is second in list
    assert.equal(verifyStandardWebhooksSignature(rawBody, webhookId, webhookTimestamp, header, b64Secret), true);
  });

  describe('timestamp freshness', () => {
    it('accepts a fresh timestamp', () => {
      const ts = String(Math.floor(Date.now() / 1000));
      assert.equal(isStandardWebhooksTimestampFresh(ts, 300), true);
    });
    it('rejects a stale timestamp', () => {
      const ts = String(Math.floor(Date.now() / 1000) - 600); // 10 min old
      assert.equal(isStandardWebhooksTimestampFresh(ts, 300), false);
    });
    it('rejects a malformed timestamp', () => {
      assert.equal(isStandardWebhooksTimestampFresh('notanumber', 300), false);
      assert.equal(isStandardWebhooksTimestampFresh(undefined, 300), false);
    });
  });
});

/**
 * ClickFunnels 2.0 — HMAC-SHA256 hex over "{timestamp}.{rawBody}".
 * Headers: X-Webhook-ClickFunnels-Signature / -Timestamp. 600s tolerance.
 */
describe('ClickFunnels signature', () => {
  const cfSecret = 'cf_webhook_secret';
  const rawBody = '{"event_type":"order.completed","data":{"id":"o1"}}';
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = () => hmacSha256Hex(cfSecret, `${ts}.${rawBody}`);

  it('verifies a correct signature', () => {
    assert.equal(verifyClickFunnelsSignature(rawBody, ts, sig(), cfSecret), true);
  });
  it('fails on tampered body', () => {
    assert.equal(verifyClickFunnelsSignature('tampered', ts, sig(), cfSecret), false);
  });
  it('fails with wrong secret', () => {
    assert.equal(verifyClickFunnelsSignature(rawBody, ts, sig(), 'wrong'), false);
  });
  it('fails without timestamp', () => {
    assert.equal(verifyClickFunnelsSignature(rawBody, undefined, sig(), cfSecret), false);
  });
  it('timestamp freshness: fresh ok, stale rejected (600s)', () => {
    assert.equal(isClickFunnelsTimestampFresh(ts, 600), true);
    assert.equal(isClickFunnelsTimestampFresh(String(Math.floor(Date.now() / 1000) - 700), 600), false);
  });
});

/**
 * Close CRM — HMAC-SHA256 hex over "{timestamp}{rawBody}" with a HEX-DECODED key.
 * Headers: close-sig-hash / close-sig-timestamp.
 */
describe('Close CRM signature', () => {
  // signature_key is hex-encoded in Close; simulate that.
  const hexKey = Buffer.from('close-signing-key-bytes').toString('hex');
  const rawBody = '{"event":{"object_type":"opportunity","action":"updated"}}';
  const ts = String(Math.floor(Date.now() / 1000));
  const sign = () => crypto.createHmac('sha256', Buffer.from(hexKey, 'hex')).update(`${ts}${rawBody}`).digest('hex');

  it('verifies a correct signature (hex-decoded key, no separator)', () => {
    assert.equal(verifyCloseSignature(rawBody, ts, sign(), hexKey), true);
  });
  it('fails on tampered body', () => {
    assert.equal(verifyCloseSignature('tampered', ts, sign(), hexKey), false);
  });
  it('fails with wrong key', () => {
    const wrong = Buffer.from('nope').toString('hex');
    assert.equal(verifyCloseSignature(rawBody, ts, sign(), wrong), false);
  });
  it('timestamp freshness', () => {
    assert.equal(isCloseTimestampFresh(ts, 300), true);
    assert.equal(isCloseTimestampFresh(String(Math.floor(Date.now() / 1000) - 600), 300), false);
  });
});

/**
 * GoHighLevel — Ed25519 public-key verification (no shared secret).
 * We generate an Ed25519 keypair, sign the raw body with the private key, and
 * verify with the public key (mirrors HighLevel signing with its private key).
 */
describe('GoHighLevel Ed25519 signature', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const rawBody = '{"type":"OrderStatusUpdate","amount":150.1}';
  const sign = (body: string) => crypto.sign(null, Buffer.from(body), privateKey).toString('base64');

  it('verifies a correctly signed body', () => {
    assert.equal(verifyGoHighLevelSignature(rawBody, sign(rawBody), publicKeyPem), true);
  });
  it('fails on tampered body', () => {
    assert.equal(verifyGoHighLevelSignature('tampered', sign(rawBody), publicKeyPem), false);
  });
  it('fails on missing signature', () => {
    assert.equal(verifyGoHighLevelSignature(rawBody, undefined, publicKeyPem), false);
  });
  it('fails with a different public key', () => {
    const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString();
    assert.equal(verifyGoHighLevelSignature(rawBody, sign(rawBody), other), false);
  });
});

/**
 * HubSpot v3 — HMAC-SHA256 base64 over "{METHOD}{fullUri}{rawBody}{timestamp_ms}".
 * Headers: X-HubSpot-Signature-v3 / X-HubSpot-Request-Timestamp (ms). 5-min window.
 */
describe('HubSpot v3 signature', () => {
  const clientSecret = 'hs_client_secret';
  const method = 'POST';
  const uri = 'https://app.example.com/webhooks/ws_1/hubspot';
  const rawBody = '[{"objectId":9001,"propertyName":"amount","propertyValue":"1500.00"}]';
  const tsMs = String(Date.now());
  const sign = (m: string, u: string, b: string, t: string) =>
    crypto.createHmac('sha256', clientSecret).update(`${m}${u}${b}${t}`, 'utf8').digest('base64');

  it('verifies a correctly signed request', () => {
    assert.equal(verifyHubSpotV3Signature(method, uri, rawBody, tsMs, sign(method, uri, rawBody, tsMs), clientSecret), true);
  });
  it('fails on tampered body', () => {
    assert.equal(verifyHubSpotV3Signature(method, uri, 'tampered', tsMs, sign(method, uri, rawBody, tsMs), clientSecret), false);
  });
  it('fails on wrong uri', () => {
    assert.equal(verifyHubSpotV3Signature(method, 'https://evil.com/x', rawBody, tsMs, sign(method, uri, rawBody, tsMs), clientSecret), false);
  });
  it('fails with wrong secret', () => {
    assert.equal(verifyHubSpotV3Signature(method, uri, rawBody, tsMs, sign(method, uri, rawBody, tsMs), 'wrong'), false);
  });
  it('fails without timestamp', () => {
    assert.equal(verifyHubSpotV3Signature(method, uri, rawBody, undefined, sign(method, uri, rawBody, tsMs), clientSecret), false);
  });
  it('timestamp freshness: fresh ok (ms), stale rejected (>5min)', () => {
    assert.equal(isHubSpotTimestampFresh(tsMs), true);
    assert.equal(isHubSpotTimestampFresh(String(Date.now() - 6 * 60 * 1000)), false);
    assert.equal(isHubSpotTimestampFresh('notanumber'), false);
  });
});

describe('Calendly signature (Stripe-style t=,v1=<hex> over `${ts}.${body}`)', () => {
  const key = 'calendly_signing_key';
  const rawBody = '{"event":"invitee.created","payload":{"email":"a@b.com"}}';
  const ts = Math.floor(Date.now() / 1000);
  const v1 = hmacSha256Hex(key, `${ts}.${rawBody}`);
  const header = `t=${ts},v1=${v1}`;

  it('verifies a correctly signed Calendly request', () => {
    assert.equal(verifyStripeSignature(rawBody, header, key), true);
    assert.equal(isStripeTimestampFresh(header), true);
  });
  it('fails on tampered body', () => {
    assert.equal(verifyStripeSignature('{"event":"tampered"}', header, key), false);
  });
  it('fails with wrong key', () => {
    assert.equal(verifyStripeSignature(rawBody, header, 'wrong'), false);
  });
});

describe('Cal.com signature (X-Cal-Signature-256 = hex HMAC-SHA256 of body)', () => {
  const key = 'cal_webhook_secret';
  const rawBody = '{"triggerEvent":"BOOKING_CREATED","payload":{"attendees":[{"email":"a@b.com"}]}}';
  const sig = hmacSha256Hex(key, rawBody);

  it('verifies a correctly signed Cal.com request (bare hex)', () => {
    assert.equal(verifyGenericWebhookSignature(rawBody, sig, key), true);
  });
  it('fails on tampered body', () => {
    assert.equal(verifyGenericWebhookSignature('{"x":1}', sig, key), false);
  });
  it('fails with wrong key', () => {
    assert.equal(verifyGenericWebhookSignature(rawBody, sig, 'wrong'), false);
  });
});

describe('Typeform / Tally signature (base64 HMAC-SHA256 of body)', () => {
  const key = 'form_signing_secret';
  const rawBody = '{"event_type":"form_response","form_response":{"hidden":{"t1o1_smart_link_id":"abc"}}}';
  const b64 = crypto.createHmac('sha256', key).update(rawBody).digest('base64');

  it('verifies Typeform `sha256=<base64>` form', () => {
    assert.equal(verifyBase64HmacSignature(rawBody, `sha256=${b64}`, key), true);
  });
  it('verifies Tally bare-base64 form', () => {
    assert.equal(verifyBase64HmacSignature(rawBody, b64, key), true);
  });
  it('rejects a hex digest (proves base64 ≠ hex — the bug this fixes)', () => {
    const hex = hmacSha256Hex(key, rawBody);
    assert.equal(verifyBase64HmacSignature(rawBody, hex, key), false);
  });
  it('fails on tampered body', () => {
    assert.equal(verifyBase64HmacSignature('{"x":1}', b64, key), false);
  });
  it('fails with wrong key', () => {
    assert.equal(verifyBase64HmacSignature(rawBody, b64, 'wrong'), false);
  });
});
