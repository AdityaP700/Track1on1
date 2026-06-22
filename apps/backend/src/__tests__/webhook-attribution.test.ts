import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import config from '../config.js';
import {
  encryptSecret,
  decryptSecret,
  mapWebhookPayload,
} from '../services/webhook-attribution.js';
import { normalizePhoneToE164 } from '../identity.js';

describe('Webhook Attribution Core', () => {
  const smartLinkId = 'c2c1b3f9-715c-44bf-a916-d3c5f2123456';

  describe('Secret Encryption Helpers', () => {
    it('encrypts and decrypts a secret token correctly', () => {
      const plaintext = 'whsec_test_secret_12345';
      const encrypted = encryptSecret(plaintext);
      assert.notEqual(encrypted, plaintext);
      assert.match(encrypted, /^v2:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/);

      const decrypted = decryptSecret(encrypted);
      assert.equal(decrypted, plaintext);
    });

    it('rejects tampered v2 encrypted secrets', () => {
      const encrypted = encryptSecret('whsec_test_secret_12345');
      const tampered = encrypted.slice(0, -1) + (encrypted.endsWith('0') ? '1' : '0');
      assert.throws(() => decryptSecret(tampered));
    });

    it('still decrypts legacy CBC secrets for existing installs', () => {
      const key = crypto.scryptSync(config.ENCRYPTION_SECRET, 't1o1_salt', 32);
      const iv = crypto.randomBytes(16);
      const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
      let ciphertext = cipher.update('legacy-secret', 'utf8', 'hex');
      ciphertext += cipher.final('hex');
      const legacyCiphertext = `${iv.toString('hex')}:${ciphertext}`;
      assert.equal(decryptSecret(legacyCiphertext), 'legacy-secret');
    });

    it('falls back to plaintext if the secret is legacy (unencrypted)', () => {
      const legacySecret = 'whsec_legacy_plaintext';
      const decrypted = decryptSecret(legacySecret);
      assert.equal(decrypted, legacySecret);
    });
  });

  describe('mapWebhookPayload Mapping Logic', () => {
    it('successfully maps Stripe checkout.session.completed via client_reference_id', () => {
      const payload = {
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_123',
            client_reference_id: smartLinkId,
            customer_details: {
              email: 'buyer@example.com',
            },
            amount_total: 4900,
            currency: 'usd',
          },
        },
      };

      const mapped = mapWebhookPayload('stripe', payload);
      assert.ok(mapped);
      assert.equal(mapped.provider, 'stripe');
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.smartLinkId, smartLinkId);
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 49.00);
      assert.equal(mapped.currency, 'USD');
    });

    it('negates revenue for stripe refunds', () => {
      const payload = {
        type: 'charge.refunded',
        data: {
          object: {
            id: 'ch_test_refund',
            customer_details: {
              email: 'buyer@example.com',
            },
            amount_refunded: 2900,
            currency: 'usd',
            metadata: {
              t1o1_smart_link_id: smartLinkId,
            },
          },
        },
      };

      const mapped = mapWebhookPayload('stripe', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'refund');
      assert.equal(mapped.revenueUsd, -29.00);
    });

    it('allows mapping if email is present even without smartLinkId/contentId', () => {
      const payload = {
        type: 'member.joined',
        email: 'member@skool.com',
        id: 'user_skool_123',
      };

      const mapped = mapWebhookPayload('skool', payload);
      assert.ok(mapped);
      assert.equal(mapped.provider, 'skool');
      assert.equal(mapped.email, 'member@skool.com');
      assert.equal(mapped.smartLinkId, undefined);
      assert.equal(mapped.contentId, undefined);
    });

    it('normalizes phone numbers to E.164', () => {
      assert.equal(normalizePhoneToE164('+1 (555) 123-4567'), '+15551234567');
      assert.equal(normalizePhoneToE164('(555) 123-4567'), '+15551234567');
      assert.equal(normalizePhoneToE164('1-555-123-4567 x99'), '+15551234567');
      assert.equal(normalizePhoneToE164('555'), null);
      assert.equal(normalizePhoneToE164('442071838750'), null);
    });

    it('maps GoHighLevel workflow payload with email and phone only', () => {
      const mapped = mapWebhookPayload('gohighlevel', {
        email: 'User@Example.com',
        phone: '(555) 123-4567',
        event: 'AppointmentCreate',
      });

      assert.ok(mapped);
      assert.equal(mapped.provider, 'gohighlevel');
      assert.equal(mapped.eventType, 'call_booked');
      assert.equal(mapped.email, 'user@example.com');
      assert.equal(mapped.phone, '+15551234567');
      assert.equal(mapped.smartLinkId, undefined);
      assert.equal(mapped.contentId, undefined);
    });

    it('maps GoHighLevel workflow payload with phone only', () => {
      const mapped = mapWebhookPayload('gohighlevel', {
        phone: '+15551234567',
        event: 'ContactCreate',
      });

      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.phone, '+15551234567');
      assert.equal(mapped.email, undefined);
    });

    it('maps email-only Stripe checkout events for identity-graph attribution fallback', () => {
      const payload = {
        id: 'evt_checkout_email_only',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_email_only',
            customer: 'cus_email_only',
            customer_details: {
              email: 'sarah@example.com',
            },
            amount_total: 49700,
            currency: 'usd',
          },
        },
      };

      const mapped = mapWebhookPayload('stripe', payload);
      assert.ok(mapped);
      assert.equal(mapped.provider, 'stripe');
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'sarah@example.com');
      assert.equal(mapped.externalId, 'evt_checkout_email_only');
      assert.equal(mapped.revenueUsd, 497);
      assert.equal(mapped.smartLinkId, undefined);
      assert.equal(mapped.contentId, undefined);
    });

    it('returns null if there are no attribution variables nor email', () => {
      const payload = {
        type: 'some.unknown.event',
        id: 'evt_123',
      };

      const mapped = mapWebhookPayload('stripe', payload);
      assert.equal(mapped, null);
    });

    it('maps Calendly invitee.created with tracking metadata', () => {
      const mapped = mapWebhookPayload('calendly', {
        event: 'invitee.created',
        payload: {
          event: 'https://api.calendly.com/scheduled_events/evt_123',
          invitee: {
            uri: 'https://api.calendly.com/scheduled_events/evt_123/invitees/inv_123',
            email: 'sarah@example.com',
          },
          tracking: {
            utm_content: smartLinkId,
            t1o1_smart_link_id: smartLinkId,
          },
        },
      });

      assert.ok(mapped);
      assert.equal(mapped.eventType, 'call_booked');
      assert.equal(mapped.email, 'sarah@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('maps HubSpot deal property change as purchase revenue', () => {
      const mapped = mapWebhookPayload('hubspot', {
        eventId: 99,
        eventType: 'deal.propertyChange',
        object: {
          objectId: 'deal_123',
          properties: {
            amount: '1200',
            email: 'buyer@example.com',
            t1o1_smart_link_id: smartLinkId,
          },
        },
      });

      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 1200);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('maps Typeform form_response hidden fields and email answer', () => {
      const mapped = mapWebhookPayload('typeform', {
        event_id: '01H_TYPEFORM',
        event_type: 'form_response',
        form_response: {
          answers: [
            { field: { ref: 'email' }, email: 'lead@example.com' },
            { field: { ref: 't1o1_smart_link_id' }, text: smartLinkId },
          ],
        },
      });

      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'lead@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('maps Tally form payload with hidden fields', () => {
      const mapped = mapWebhookPayload('tally', {
        eventId: 'tally_evt_1',
        eventType: 'FORM_RESPONSE',
        data: {
          email: 'lead@example.com',
          fields: {},
          t1o1_smart_link_id: smartLinkId,
        },
      });

      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'lead@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('maps Paddle payment in cents with passthrough attribution', () => {
      const mapped = mapWebhookPayload('paddle', {
        event_type: 'transaction.completed',
        data: {
          id: 'txn_123',
          amount_total: 9900,
          customer: { email: 'buyer@example.com' },
          passthrough: JSON.stringify({ t1o1_smart_link_id: smartLinkId }),
        },
      });

      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 99);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('maps Gumroad sale payload', () => {
      const mapped = mapWebhookPayload('gumroad', {
        sale_id: 'sale_123',
        event: 'sale.created',
        email: 'buyer@example.com',
        price: 4900,
        t1o1_smart_link_id: smartLinkId,
      });

      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.revenueUsd, 49);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('maps LemonSqueezy order payload with custom_data', () => {
      const mapped = mapWebhookPayload('lemonsqueezy', {
        meta: { event_name: 'order_created' },
        data: {
          id: 'order_123',
          attributes: {
            user_email: 'buyer@example.com',
            total: 2500,
            custom_data: { t1o1_smart_link_id: smartLinkId },
          },
        },
      });

      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 25);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('maps Whop payment payload', () => {
      // Real Whop Payment resource: settlement_amount (decimal dollars), user.email.
      const mapped = mapWebhookPayload('whop', {
        type: 'payment.succeeded',
        data: {
          id: 'pay_123',
          settlement_amount: 149,
          currency: 'usd',
          user: { email: 'buyer@example.com' },
          metadata: { t1o1_smart_link_id: smartLinkId },
        },
      });

      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.revenueUsd, 149);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('maps Skool membership payment by email and attribution field', () => {
      const mapped = mapWebhookPayload('skool', {
        event: 'payment.completed',
        id: 'skool_payment_1',
        email: 'member@example.com',
        amount: 97,
        t1o1_smart_link_id: smartLinkId,
      });

      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'member@example.com');
      assert.equal(mapped.revenueUsd, 97);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('maps Zapier bridge payloads', () => {
      const mapped = mapWebhookPayload('zapier', {
        event_type: 'purchase',
        email: 'buyer@example.com',
        revenue_usd: 300,
        t1o1_smart_link_id: smartLinkId,
      });

      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 300);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('maps Teachable native email-only sale with top-level amount', () => {
      const mapped = mapWebhookPayload('teachable', {
        type: 'Sale.created',
        amount: 100,
        object: {
          id: 'sale_1',
          user: { email: 'buyer@example.com' },
        },
      });

      assert.ok(mapped);
      assert.equal(mapped.provider, 'teachable');
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 100);
      assert.equal(mapped.smartLinkId, undefined);
      assert.equal(mapped.contentId, undefined);
    });
  });
});
