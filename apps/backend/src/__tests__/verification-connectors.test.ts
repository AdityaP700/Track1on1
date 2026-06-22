import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapGenericPayload,
  mapStripeEvent,
  mapVerificationWebhook,
} from '../services/verification-connectors.js';

describe('mapStripeEvent', () => {
  it('maps a paid checkout session to a customer verification', () => {
    const result = mapStripeEvent({
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_1',
          customer: 'cus_123',
          customer_details: { email: 'buyer@example.com' },
          amount_total: 49900,
          metadata: { authorChannelId: 'UC_abc' },
        },
      },
    });
    assert.ok(result);
    assert.equal(result!.authorChannelId, 'UC_abc');
    assert.equal(result!.source, 'stripe');
    assert.equal(result!.status, 'customer');
    assert.equal(result!.externalId, 'cus_123');
    assert.equal(result!.email, 'buyer@example.com');
    assert.equal(result!.revenueUsd, 499);
  });

  it('maps a refund event to refunded status', () => {
    const result = mapStripeEvent({
      type: 'charge.refunded',
      data: { object: { id: 'ch_1', amount_refunded: 49900, metadata: { authorChannelId: 'UC_abc' } } },
    });
    assert.equal(result!.status, 'refunded');
    assert.equal(result!.revenueUsd, 499);
  });

  it('falls back to client_reference_id for the channel id', () => {
    const result = mapStripeEvent({
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_2', client_reference_id: 'UC_ref', amount_total: 1000 } },
    });
    assert.equal(result!.authorChannelId, 'UC_ref');
  });

  it('returns null when no channel id can be resolved', () => {
    const result = mapStripeEvent({ type: 'checkout.session.completed', data: { object: { id: 'cs_3' } } });
    assert.equal(result, null);
  });
});

describe('mapGenericPayload', () => {
  it('maps a CRM payload with explicit fields', () => {
    const result = mapGenericPayload('hubspot', {
      authorChannelId: 'UC_x',
      email: 'lead@co.com',
      status: 'customer',
      revenue: 1200,
      contactId: 'hs_99',
    });
    assert.equal(result!.source, 'hubspot');
    assert.equal(result!.status, 'customer');
    assert.equal(result!.revenueUsd, 1200);
    assert.equal(result!.externalId, 'hs_99');
  });

  it('defaults to verified status for unknown status values', () => {
    const result = mapGenericPayload('skool', { authorChannelId: 'UC_y', status: 'banana' });
    assert.equal(result!.status, 'verified');
  });

  it('returns null without a channel id', () => {
    assert.equal(mapGenericPayload('manual', { email: 'x@y.com' }), null);
  });
});

describe('mapVerificationWebhook routing', () => {
  it('routes stripe to the stripe mapper', () => {
    const result = mapVerificationWebhook('stripe', {
      type: 'checkout.session.completed',
      data: { object: { id: 'cs', client_reference_id: 'UC_a', amount_total: 500 } },
    });
    assert.equal(result!.revenueUsd, 5);
  });

  it('routes other sources to the generic mapper', () => {
    const result = mapVerificationWebhook('teachable', { authorChannelId: 'UC_b', revenue: 30 });
    assert.equal(result!.source, 'teachable');
    assert.equal(result!.revenueUsd, 30);
  });
});
