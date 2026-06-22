import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mapWebhookPayload } from '../services/webhook-attribution.js';

/**
 * These tests use payload shapes taken from the providers' ACTUAL webhook docs
 * (not simplified), to catch real-world mapping gaps:
 *   - Calendly: https://developer.calendly.com (invitee.created v2)
 *   - Kajabi:   https://help.kajabi.com (payment.succeeded / purchase.created)
 */

const smartLinkId = 'c2c1b3f9-715c-44bf-a916-d3c5f2123456';

describe('Real provider payloads', () => {
  describe('Calendly invitee.created (real v2 shape)', () => {
    // Real Calendly: invitee fields live directly under `payload`, attribution
    // rides in `payload.tracking` (utm_* + salesforce_uuid), NOT payload.invitee.
    const base = {
      created_at: '2024-06-01T12:00:00.000000Z',
      created_by: 'https://api.calendly.com/users/USER_UUID',
      event: 'invitee.created',
      payload: {
        cancel_url: 'https://calendly.com/cancellations/INVITEE_UUID',
        email: 'sarah@example.com',
        name: 'Sarah Lee',
        first_name: null,
        last_name: null,
        questions_and_answers: [],
        reschedule_url: 'https://calendly.com/reschedulings/INVITEE_UUID',
        rescheduled: false,
        status: 'active',
        scheduled_event: {
          name: '30 Minute Strategy Call',
          start_time: '2024-06-05T15:00:00.000000Z',
          end_time: '2024-06-05T15:30:00.000000Z',
          uri: 'https://api.calendly.com/scheduled_events/EVENT_UUID',
        },
        timezone: 'America/New_York',
        uri: 'https://api.calendly.com/scheduled_events/EVENT_UUID/invitees/INVITEE_UUID',
      },
    };

    it('maps email from payload.email and attributes via tracking.salesforce_uuid', () => {
      const payload = { ...base, payload: { ...base.payload, tracking: { utm_source: 'youtube', utm_campaign: 'vid_abc', utm_content: null, salesforce_uuid: smartLinkId } } };
      const mapped = mapWebhookPayload('calendly', payload);
      assert.ok(mapped, 'should map a real Calendly invitee.created payload');
      assert.equal(mapped.eventType, 'call_booked');
      assert.equal(mapped.email, 'sarah@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('attributes via tracking.utm_content when salesforce_uuid is absent', () => {
      const payload = { ...base, payload: { ...base.payload, tracking: { utm_source: 'youtube', utm_content: smartLinkId, salesforce_uuid: null } } };
      const mapped = mapWebhookPayload('calendly', payload);
      assert.ok(mapped);
      assert.equal(mapped.email, 'sarah@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });
  });

  describe('Kajabi (real { event, payload } envelope)', () => {
    it('maps payment.succeeded: nested member.email + amount_paid in cents', () => {
      const payload = {
        id: '8835245e-2c20-11ef-9232-1592e2d2f245',
        event: 'payment.succeeded',
        payload: {
          offer: { id: 'off_123', title: 'Coaching Program', internal_title: 'coaching', type: 'one-time' },
          member: { id: 'mem_1', email: 'buyer@example.com', name: 'Buyer One', first_name: 'Buyer', last_name: 'One' },
          payment_transaction: {
            id: 'txn_1',
            created_at: '2024-06-16T20:39:30.746+00:00',
            currency: 'usd',
            subtotal: 49700,
            discount_amount: 0,
            sales_tax: 0,
            amount_paid: 49700,
          },
          // hidden checkout field carrying the SmartLink id
          t1o1_smart_link_id: smartLinkId,
        },
      };
      const mapped = mapWebhookPayload('kajabi', payload);
      assert.ok(mapped, 'should map a real Kajabi payment.succeeded payload');
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 497);
      assert.equal(mapped.currency, 'USD');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('prefers payment_transaction cents over a flat field (no 100x inflation)', () => {
      // A flat `amount: 49700` looks like dollars to a naive parser; the real
      // money is payment_transaction.amount_paid (cents). Must resolve to $497,
      // never $49,700.
      const payload = {
        event: 'payment.succeeded',
        payload: {
          member: { email: 'buyer@example.com' },
          amount: 49700,
          payment_transaction: { currency: 'usd', amount_paid: 49700, subtotal: 49700 },
          t1o1_smart_link_id: smartLinkId,
        },
      };
      const mapped = mapWebhookPayload('kajabi', payload);
      assert.ok(mapped);
      assert.equal(mapped.revenueUsd, 497);
    });

    it('maps purchase.created with flattened contact fields', () => {
      const payload = {
        id: 'evt_purchase_1',
        event: 'purchase.created',
        payload: {
          offer: { id: 'off_9', title: 'Mini Course' },
          member: { email: 'student@example.com', name: 'Student X' },
          t1o1_smart_link_id: smartLinkId,
        },
      };
      const mapped = mapWebhookPayload('kajabi', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'student@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });
  });

  describe('Stripe checkout.session.completed (real shape)', () => {
    it('email from customer_details.email, amount_total cents, client_reference_id', () => {
      const payload = {
        id: 'evt_1Nxxxxx',
        object: 'event',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_a1', object: 'checkout.session',
            amount_subtotal: 2000, amount_total: 49700, currency: 'usd',
            client_reference_id: smartLinkId,
            customer_email: null,
            customer_details: { email: 'buyer@example.com', name: 'Jane Doe' },
            payment_status: 'paid', status: 'complete', mode: 'payment',
          },
        },
      };
      const mapped = mapWebhookPayload('stripe', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 497);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('charge.refunded: email from billing_details.email', () => {
      const payload = {
        id: 'evt_refund', type: 'charge.refunded',
        data: { object: { object: 'charge', amount: 49700, amount_refunded: 49700, currency: 'usd', refunded: true, billing_details: { email: 'buyer@example.com' }, metadata: { t1o1_smart_link_id: smartLinkId } } },
      };
      const mapped = mapWebhookPayload('stripe', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'refund');
      assert.equal(mapped.email, 'buyer@example.com');
    });
  });

  describe('Paddle Billing transaction.completed (real v2 shape)', () => {
    it('total at data.details.totals.total (cents string), email from custom_data', () => {
      const payload = {
        event_type: 'transaction.completed',
        data: {
          id: 'txn_01', status: 'completed', customer_id: 'ctm_01',
          currency_code: 'USD',
          details: { totals: { subtotal: '59900', tax: '5315', total: '65215', grand_total: '65215', currency_code: 'USD' } },
          custom_data: { t1o1_smart_link_id: smartLinkId, email: 'buyer@example.com' },
        },
      };
      const mapped = mapWebhookPayload('paddle', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.revenueUsd, 652.15);
      assert.equal(mapped.smartLinkId, smartLinkId);
      assert.equal(mapped.email, 'buyer@example.com');
    });
  });

  describe('LemonSqueezy order_created (real JSON:API shape)', () => {
    it('user_email + total cents in data.attributes, custom_data in meta', () => {
      const payload = {
        meta: { event_name: 'order_created', custom_data: { t1o1_smart_link_id: smartLinkId } },
        data: {
          type: 'orders', id: '1',
          attributes: { user_name: 'John Doe', user_email: 'john@example.com', currency: 'USD', total: 1199, total_usd: 1199, status: 'paid', refunded: false },
        },
      };
      const mapped = mapWebhookPayload('lemonsqueezy', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'john@example.com');
      assert.equal(mapped.revenueUsd, 11.99);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });
  });

  describe('Gumroad Ping (real form-encoded -> parsed shapes)', () => {
    it('sale: flat email + price cents, custom params under url_params', () => {
      const payload = {
        sale_id: 'abc123', product_name: 'My Course',
        email: 'buyer@example.com', price: 49700, currency: 'usd',
        refunded: 'false',
        url_params: { t1o1_smart_link_id: smartLinkId },
      };
      const mapped = mapWebhookPayload('gumroad', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 497);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('refund: refunded=true negates revenue', () => {
      const payload = {
        sale_id: 'abc123', email: 'buyer@example.com', price: 49700,
        refunded: 'true', url_params: { t1o1_smart_link_id: smartLinkId },
      };
      const mapped = mapWebhookPayload('gumroad', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'refund');
      assert.equal(mapped.revenueUsd, -497);
    });

    it('attribution via checkout custom_fields dictionary', () => {
      const payload = {
        sale_id: 'x', email: 'buyer@example.com', price: 1000,
        custom_fields: { t1o1_smart_link_id: smartLinkId },
      };
      const mapped = mapWebhookPayload('gumroad', payload);
      assert.ok(mapped);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('subscription cancellation ping is NOT attributed as a sale (skipped)', () => {
      const payload = {
        subscription_id: 'sub_1', user_email: 'buyer@example.com',
        cancelled: 'true', cancelled_at: '2024-06-01T00:00:00Z',
        custom_fields: { t1o1_smart_link_id: smartLinkId },
      };
      const mapped = mapWebhookPayload('gumroad', payload);
      assert.equal(mapped, null, 'churn/lifecycle pings must not create a purchase');
    });
  });

  describe('Typeform form_response (real shape: answers[] + hidden)', () => {
    it('email from answers[type=email].email, attribution from hidden', () => {
      const payload = {
        event_id: 'evt_1', event_type: 'form_response',
        form_response: {
          form_id: 'abc', token: 'tok',
          hidden: { t1o1_smart_link_id: smartLinkId },
          answers: [
            { type: 'text', text: 'Laura', field: { id: 'a', type: 'short_text', ref: 'name' } },
            { type: 'email', email: 'laura@example.com', field: { id: 'b', type: 'email', ref: 'email' } },
          ],
        },
      };
      const mapped = mapWebhookPayload('typeform', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'laura@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });
  });

  describe('Tally form submission (real data.fields[] shape)', () => {
    it('email from INPUT_EMAIL field, attribution from hidden field', () => {
      const payload = {
        eventId: 'evt_1', eventType: 'FORM_RESPONSE',
        data: {
          fields: [
            { key: 'q1', label: 'Name', type: 'INPUT_TEXT', value: 'Sam' },
            { key: 'q2', label: 'Email', type: 'INPUT_EMAIL', value: 'sam@example.com' },
            { key: 't1o1_smart_link_id', label: 't1o1_smart_link_id', type: 'HIDDEN_FIELDS', value: smartLinkId },
          ],
        },
      };
      const mapped = mapWebhookPayload('tally', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'sam@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });
  });

  describe('HubSpot (real JSON array of events)', () => {
    it('maps the first event in the batch array', () => {
      const payload = [
        {
          eventId: 220013470, subscriptionType: 'contact.propertyChange',
          objectId: 131132985037, propertyName: 'email', propertyValue: 'lead@example.com',
          t1o1_smart_link_id: smartLinkId,
        },
      ];
      const mapped = mapWebhookPayload('hubspot', payload);
      assert.ok(mapped);
      assert.equal(mapped.email, 'lead@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

  });

  describe('Explicit-only extraction (no heuristic deep-find)', () => {
    it('attributes via t1o1_smart_link_id even when email is in an unmapped nested path', () => {
      // The buyer email is buried in a structure no provider documents
      // (data.order.buyer.contact_info.email_address). With deep-find removed we
      // do NOT guess it — but the explicit t1o1_smart_link_id still attributes.
      const payload = { event: 'purchase.created', data: { order: { buyer: { contact_info: { email_address: 'deep@example.com' } } }, t1o1_smart_link_id: smartLinkId } };
      const mapped = mapWebhookPayload('custom', payload);
      assert.ok(mapped, 'still maps via the explicit smart-link id');
      assert.equal(mapped.smartLinkId, smartLinkId);
      assert.equal(mapped.email, undefined, 'email in an undocumented path is NOT guessed');
    });

    it('resolves a buyer email from a documented path (customer.email), ignoring system addresses elsewhere', () => {
      // real@example.com sits at the explicit customer.email path; no-reply@... at
      // data.from is never an email-bearing path, so it is naturally never picked.
      const payload = { event: 'x', data: { from: 'no-reply@stripe.com', customer: { email: 'real@example.com' }, t1o1_smart_link_id: smartLinkId } };
      const mapped = mapWebhookPayload('custom', payload);
      assert.ok(mapped);
      assert.equal(mapped.email, 'real@example.com');
    });

    it('returns null when neither attribution id nor a mapped email is present', () => {
      // Only a deeply-nested, undocumented email — nothing explicit to attribute on.
      const payload = { event: 'x', data: { order: { buyer: { contact_info: { email_address: 'deep@example.com' } } } } };
      const mapped = mapWebhookPayload('custom', payload);
      assert.equal(mapped, null, 'no guessing — undocumented-only payloads do not attribute');
    });
  });

  describe('Cal.com BOOKING_CREATED (real shape)', () => {
    it('maps attendee email from payload.attendees[0] and attributes via metadata', () => {
      const payload = {
        triggerEvent: 'BOOKING_CREATED',
        createdAt: '2024-06-01T12:00:00.000Z',
        payload: {
          type: '30 Min Meeting',
          title: '30 Min Meeting between Host and Guest',
          startTime: '2024-06-05T15:00:00Z',
          endTime: '2024-06-05T15:30:00Z',
          organizer: { email: 'host@example.com', name: 'Host', timeZone: 'America/New_York' },
          attendees: [{ email: 'guest@example.com', name: 'Guest', timeZone: 'America/New_York' }],
          uid: 'BOOKING_UID',
          metadata: { t1o1_smart_link_id: smartLinkId },
          responses: {},
        },
      };
      const mapped = mapWebhookPayload('cal', payload);
      assert.ok(mapped, 'should map a real Cal.com BOOKING_CREATED payload');
      assert.equal(mapped.eventType, 'call_booked');
      assert.equal(mapped.email, 'guest@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });
  });

  /**
   * Whop — Standard Webhooks envelope: { type, data: <Payment|Membership|...> }
   *
   * From: https://docs.whop.com/api-reference/payments/payment (Payment object)
   * and .../payment-succeeded. Amounts are DECIMAL dollars (not cents):
   * settlement_amount = total charged to customer; refunded_amount on refunds.
   * Buyer email is data.user.email. Signature is NOT tested here (needs real
   * headers + secret); see webhook-signature.test.ts for the HMAC unit tests.
   */
  describe('Whop (Standard Webhooks envelope)', () => {
    // payment.succeeded: buyer email in data.user.email, settlement_amount decimal USD
    it('payment.succeeded: email from data.user.email, settlement_amount USD, t1o1 in metadata', () => {
      const payload = {
        type: 'payment.succeeded',
        data: {
          id: 'pay_abc123',
          status: 'paid',
          settlement_amount: 49.99,
          usd_total: 49.99,
          currency: 'usd',
          user: { id: 'user_xyz', email: 'buyer@example.com', username: 'buyer' },
          metadata: { t1o1_smart_link_id: smartLinkId },
        },
      };
      const mapped = mapWebhookPayload('whop', payload);
      assert.ok(mapped, 'should map payment.succeeded');
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 49.99);
      assert.equal(mapped.currency, 'USD');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    // membership.activated: treated as purchase (someone joins a product)
    it('membership.activated: treated as purchase', () => {
      const payload = {
        type: 'membership.activated',
        data: {
          id: 'mem_001',
          status: 'active',
          user: { email: 'member@example.com' },
          metadata: { t1o1_smart_link_id: smartLinkId },
        },
      };
      const mapped = mapWebhookPayload('whop', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'member@example.com');
    });

    // refund.created: negates revenue (Payment carries refunded_amount)
    it('refund.created: eventType=refund, revenue negated', () => {
      const payload = {
        type: 'refund.created',
        data: {
          id: 'pay_001',
          status: 'refunded',
          refunded_amount: 49.99,
          user: { email: 'buyer@example.com' },
          metadata: { t1o1_smart_link_id: smartLinkId },
        },
      };
      const mapped = mapWebhookPayload('whop', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'refund');
      assert.equal(mapped.revenueUsd, -49.99);
    });

    // dispute.created: also a refund event
    it('dispute.created: eventType=refund', () => {
      const payload = {
        type: 'dispute.created',
        data: {
          id: 'pay_002',
          settlement_amount: 49.99,
          user: { email: 'buyer@example.com' },
          metadata: { t1o1_smart_link_id: smartLinkId },
        },
      };
      const mapped = mapWebhookPayload('whop', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'refund');
    });

    // membership.deactivated: lifecycle churn — must NOT be attributed as a purchase
    it('membership.deactivated: skipped (not a purchase)', () => {
      const payload = {
        type: 'membership.deactivated',
        data: {
          id: 'mem_001',
          status: 'expired',
          user: { email: 'member@example.com' },
          metadata: { t1o1_smart_link_id: smartLinkId },
        },
      };
      const mapped = mapWebhookPayload('whop', payload);
      assert.equal(mapped, null, 'membership.deactivated must not create a conversion');
    });

    // entry.created: waitlist signup — form_submit, no revenue
    it('entry.created: eventType=form_submit', () => {
      const payload = {
        type: 'entry.created',
        data: {
          id: 'entry_001',
          user: { email: 'waitlist@example.com' },
          metadata: { t1o1_smart_link_id: smartLinkId },
        },
      };
      const mapped = mapWebhookPayload('whop', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'waitlist@example.com');
    });
  });

  /**
   * Close CRM — envelope { event: { object_type, action, data } }.
   * Source: developer.close.com (Webhooks, Event Log, Opportunities).
   * KEY FACTS: opportunity value is in CENTS (÷100); a sale is data.status_type
   * === 'won'; email lives on data.contacts[].emails[].email; custom fields are
   * keyed data["custom.cf_..."].
   */
  describe('Close CRM (event wrapper)', () => {
    it('won opportunity: value cents→USD, status_type=won, email from contacts[]', () => {
      const payload = {
        event: {
          id: 'ev_1',
          action: 'updated',
          object_type: 'opportunity',
          lead_id: 'lead_1',
          changed_fields: ['status_type', 'status_label'],
          data: {
            id: 'oppo_1',
            status_type: 'won',
            status_label: 'Won',
            value: 100000, // cents → $1,000
            value_formatted: '$1,000',
            value_currency: 'USD',
            contacts: [{ emails: [{ type: 'office', email: 'buyer@example.com' }] }],
            'custom.cf_smartlink': smartLinkId,
          },
        },
      };
      const mapped = mapWebhookPayload('close', payload);
      assert.ok(mapped, 'should map a won Close opportunity');
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.revenueUsd, 1000);
      assert.equal(mapped.email, 'buyer@example.com');
    });

    it('open opportunity (status_type=active) is NOT a sale → skipped', () => {
      const payload = {
        event: {
          action: 'updated', object_type: 'opportunity',
          data: { id: 'oppo_2', status_type: 'active', value: 50000, contacts: [{ emails: [{ email: 'lead@example.com' }] }] },
        },
      };
      const mapped = mapWebhookPayload('close', payload);
      assert.equal(mapped, null, 'open opportunities must not be attributed as purchases');
    });

    it('lead.created → form_submit', () => {
      const payload = {
        event: {
          action: 'created', object_type: 'lead',
          data: { id: 'lead_9', contacts: [{ emails: [{ email: 'newlead@example.com' }] }] },
        },
      };
      const mapped = mapWebhookPayload('close', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'newlead@example.com');
    });
  });

  /**
   * GoHighLevel — flat envelope, top-level `type`.
   * Source: marketplace.gohighlevel.com/docs/webhook/*.
   * KEY FACTS: amounts are DOLLARS (decimal), not cents. OrderStatusUpdate email
   * at contactSnapshot.email; OpportunityStatusUpdate uses monetaryValue and is
   * gated on status==='won'; ContactCreate customFields[] = [{id,value}].
   */
  describe('GoHighLevel (flat envelope)', () => {
    it('OrderStatusUpdate: amount dollars, email from contactSnapshot, t1o1 in source.meta', () => {
      const payload = {
        type: 'OrderStatusUpdate',
        locationId: 'loc_1',
        status: 'completed',
        amount: 150.1,
        currency: 'USD',
        amountSummary: { subtotal: 138, tax: 12.1 },
        contactSnapshot: { email: 'buyer@example.com' },
        source: { meta: { t1o1_smart_link_id: smartLinkId } },
      };
      const mapped = mapWebhookPayload('gohighlevel', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.revenueUsd, 150.1);
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('OpportunityStatusUpdate won: monetaryValue dollars', () => {
      const payload = {
        type: 'OpportunityStatusUpdate',
        locationId: 'loc_1',
        status: 'won',
        monetaryValue: 40,
        contactId: 'c_1',
        customFields: [{ id: 't1o1_smart_link_id', value: smartLinkId }],
      };
      const mapped = mapWebhookPayload('gohighlevel', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.revenueUsd, 40);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('OpportunityStatusUpdate open (status=open) is NOT a sale → skipped', () => {
      const payload = {
        type: 'OpportunityStatusUpdate', locationId: 'loc_1', status: 'open',
        monetaryValue: 40, customFields: [{ id: 't1o1_smart_link_id', value: smartLinkId }],
      };
      const mapped = mapWebhookPayload('gohighlevel', payload);
      assert.equal(mapped, null, 'open opportunities must not be attributed');
    });

    it('ContactCreate: flat email, customFields[] attribution → form_submit', () => {
      const payload = {
        type: 'ContactCreate',
        locationId: 'loc_1',
        email: 'lead@example.com',
        source: 'xyz form',
        customFields: [{ id: 't1o1_smart_link_id', value: smartLinkId }],
      };
      const mapped = mapWebhookPayload('gohighlevel', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'lead@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('Workflow webhook: email + phone only maps to call_booked', () => {
      const mapped = mapWebhookPayload('gohighlevel', {
        email: 'lead@example.com',
        phone: '+1 (555) 123-4567',
        event: 'AppointmentCreate',
      });
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'call_booked');
      assert.equal(mapped.email, 'lead@example.com');
      assert.equal(mapped.phone, '+15551234567');
      assert.equal(mapped.smartLinkId, undefined);
    });
  });

  /**
   * ClickFunnels 2.0 — envelope { event_type, data }.
   * Source: developers.myclickfunnels.com.
   * KEY FACTS: total_amount is a DECIMAL STRING in dollars ("396.00"), not cents;
   * email at data.contact.email_address; attribution via
   * data.contact.custom_attributes (string map) or data.visits.*.utm_*.
   */
  describe('ClickFunnels 2.0 (event_type + data)', () => {
    it('order.completed: total_amount decimal string, email, custom_attributes', () => {
      const payload = {
        event_id: 'evt_1',
        event_type: 'order.completed',
        data: {
          id: 'order_1',
          total_amount: '396.00',
          tax_amount: '0.00',
          currency: 'USD',
          billing_status: 'paid',
          contact: {
            email_address: 'buyer@example.com',
            custom_attributes: { t1o1_smart_link_id: smartLinkId },
          },
        },
      };
      const mapped = mapWebhookPayload('clickfunnels', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.revenueUsd, 396);
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('order.completed: attribution via visits.last_visit_with_utm.utm_content', () => {
      const payload = {
        event_type: 'order.completed',
        data: {
          id: 'order_2',
          total_amount: '49.00',
          currency: 'USD',
          contact: { email_address: 'buyer2@example.com' },
          visits: { last_visit_with_utm: { utm_source: 'youtube', utm_content: smartLinkId } },
        },
      };
      const mapped = mapWebhookPayload('clickfunnels', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.revenueUsd, 49);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('form_submission.created → form_submit', () => {
      const payload = {
        event_type: 'form_submission.created',
        data: { id: 'fs_1', contact: { email_address: 'lead@example.com', custom_attributes: { t1o1_smart_link_id: smartLinkId } } },
      };
      const mapped = mapWebhookPayload('clickfunnels', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'lead@example.com');
    });
  });

  /**
   * Salesforce — Change Data Capture (CDC) JSON shape (middleware-delivered).
   * Source: developer.salesforce.com CDC docs. Outbound Messages are SOAP/XML
   * and are not handled as JSON here.
   * KEY FACTS: Amount is DOLLARS (decimal), not cents; won via IsWon/StageName;
   * record fields are flat under payload; custom fields use __c suffix.
   */
  describe('Salesforce CDC OpportunityChangeEvent', () => {
    it('Closed Won: Amount dollars, IsWon true, T1o1__c custom field', () => {
      const payload = {
        payload: {
          ChangeEventHeader: { entityName: 'Opportunity', changeType: 'UPDATE', recordIds: ['006xx'] },
          Amount: 25000.0,
          StageName: 'Closed Won',
          IsWon: true,
          T1o1_Smart_Link_Id__c: smartLinkId,
          Email__c: 'buyer@example.com',
        },
      };
      const mapped = mapWebhookPayload('salesforce', payload);
      assert.ok(mapped, 'should map a Closed Won opportunity');
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.revenueUsd, 25000);
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('open stage (IsWon false) is NOT a sale → skipped', () => {
      const payload = {
        payload: {
          ChangeEventHeader: { entityName: 'Opportunity', changeType: 'UPDATE' },
          Amount: 25000.0,
          StageName: 'Negotiation',
          IsWon: false,
          T1o1_Smart_Link_Id__c: smartLinkId,
          Email__c: 'buyer@example.com',
        },
      };
      const mapped = mapWebhookPayload('salesforce', payload);
      assert.equal(mapped, null, 'non-won opportunities must not be attributed');
    });
  });

  /**
   * Kit (ConvertKit) — purchase webhook is FLAT (not wrapped); subscriber events
   * wrap as { subscriber: {...} }. Source: developers.kit.com.
   * KEY FACTS: total/subtotal are DECIMAL dollars (NOT cents); email at top-level
   * email_address (purchase) or subscriber.email_address; custom fields live at
   * subscriber.fields.* (subscriber events only); webhooks are UNSIGNED.
   */
  describe('Kit (ConvertKit)', () => {
    it('purchase.purchase_create: flat email_address + total dollars', () => {
      const payload = {
        id: 8,
        transaction_id: '123-abcd',
        status: 'paid',
        email_address: 'buyer@example.com',
        currency: 'USD',
        transaction_time: '2024-06-01T11:28:04Z',
        subtotal: 78.66,
        tax: 2.0,
        total: 81.53,
        products: [{ unit_price: 39.33, quantity: 2, sku: 'sku-1', name: 'Course' }],
      };
      const mapped = mapWebhookPayload('kit', payload);
      assert.ok(mapped, 'should map a Kit purchase');
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 81.53); // dollars, NOT /100
    });

    it('subscriber.form_subscribe: wrapped subscriber, fields.t1o1_smart_link_id → form_submit', () => {
      const payload = {
        subscriber: {
          id: 1,
          email_address: 'lead@example.com',
          state: 'active',
          fields: { t1o1_smart_link_id: smartLinkId },
        },
      };
      const mapped = mapWebhookPayload('kit', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'lead@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });
  });

  /**
   * Teachable — envelope { type, object }. Source: docs.teachable.com.
   * KEY FACTS: email at object.user.email; Sale/Transaction → purchase,
   * Enrollment.created → form_submit (free/manual enrollments aren't revenue);
   * net_charge_usd/final_price are decimal dollars; webhooks are UNSIGNED;
   * no documented metadata passthrough → attribute by email correlation.
   */
  describe('Teachable', () => {
    it('Transaction.created: object.user.email + net_charge_usd dollars → purchase', () => {
      const payload = {
        type: 'Transaction.created',
        id: 123,
        object: {
          id: 'txn_1',
          final_price: 199.0,
          net_charge_usd: 199.0,
          currency: 'USD',
          user: { email: 'buyer@example.com', name: 'Buyer' },
        },
      };
      const mapped = mapWebhookPayload('teachable', payload);
      assert.ok(mapped, 'should map a Teachable transaction');
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 199);
    });

    it('Enrollment.created (no amount): form_submit, not booked as revenue', () => {
      const payload = {
        type: 'Enrollment.created',
        object: {
          id: 'enr_1',
          percent_complete: 0,
          user: { email: 'student@example.com' },
        },
      };
      const mapped = mapWebhookPayload('teachable', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'student@example.com');
    });

    it('Sale.created: object.user.email + top-level amount maps to purchase', () => {
      const mapped = mapWebhookPayload('teachable', {
        type: 'Sale.created',
        amount: 100,
        object: {
          id: 'sale_1',
          user: { email: 'buyer@example.com' },
        },
      });
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.revenueUsd, 100);
      assert.equal(mapped.smartLinkId, undefined);
    });
  });

  /**
   * HubSpot — JSON array of SINGLE-property events. Source: developers.hubspot.com.
   * KEY FACTS: each event carries one propertyName/propertyValue; events sharing
   * an objectId must be merged so a deal's amount + t1o1_smart_link_id (separate
   * events) attribute together; amount is a string in DOLLARS (NOT cents).
   */
  describe('HubSpot (array, one-property-per-event, merged by objectId)', () => {
    it('merges deal.propertyChange events: amount + t1o1 for same objectId', () => {
      const payload = [
        {
          objectId: 9001, subscriptionType: 'deal.propertyChange',
          propertyName: 'amount', propertyValue: '1500.00',
          eventId: 1, portalId: 33, occurredAt: 1462216307945,
        },
        {
          objectId: 9001, subscriptionType: 'deal.propertyChange',
          propertyName: 't1o1_smart_link_id', propertyValue: smartLinkId,
          eventId: 2, portalId: 33, occurredAt: 1462216307946,
        },
      ];
      const mapped = mapWebhookPayload('hubspot', payload);
      assert.ok(mapped, 'should merge HubSpot deal property events');
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.revenueUsd, 1500); // dollars, NOT cents
      assert.equal(mapped.smartLinkId, smartLinkId);
    });

    it('contact.propertyChange email event → form_submit', () => {
      const payload = [
        {
          objectId: 555, subscriptionType: 'contact.propertyChange',
          propertyName: 'email', propertyValue: 'lead@example.com',
          eventId: 3, portalId: 33,
          // attribution custom property arrives as its own event for the same contact
        },
        {
          objectId: 555, subscriptionType: 'contact.propertyChange',
          propertyName: 't1o1_smart_link_id', propertyValue: smartLinkId,
          eventId: 4, portalId: 33,
        },
      ];
      const mapped = mapWebhookPayload('hubspot', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'lead@example.com');
      assert.equal(mapped.smartLinkId, smartLinkId);
    });
  });

  /**
   * ActiveCampaign — form-encoded payload (bracket keys expand to nested objects).
   * Source: developers.activecampaign.com/page/webhooks.
   * KEY FACTS: deal[value] is in CENTS (45600 = $456.00); deal[contact_email] ties
   * the deal to a contact; deal_add/deal_update gated on deal[status]==1 (won);
   * webhooks are UNSIGNED (no HMAC). Custom contact fields arrive at
   * contact[fields][NUMERIC_ID] — keyed by the field's numeric ID, NOT its name,
   * so a t1o1_smart_link_id can't be resolved by name from AC; attribution is by
   * buyer email correlation instead.
   */
  describe('ActiveCampaign (form-encoded, expanded)', () => {
    it('deal_add won: deal.value cents→USD, contact_email, status=1', () => {
      // After webhook-body expansion of deal[value]=45600 etc.
      const payload = {
        type: 'deal_add',
        date_time: '2024-06-01T12:00:00-05:00',
        deal: {
          id: '7',
          title: 'Coaching',
          value: '45600', // cents → $456.00
          currency: 'usd',
          status: '1', // won
          contact_email: 'buyer@example.com',
          contactid: '42',
        },
      };
      const mapped = mapWebhookPayload('activecampaign', payload);
      assert.ok(mapped, 'should map a won ActiveCampaign deal');
      assert.equal(mapped.eventType, 'purchase');
      assert.equal(mapped.revenueUsd, 456);
      assert.equal(mapped.email, 'buyer@example.com');
      assert.equal(mapped.currency, 'USD');
    });

    it('deal_add open (status=0) is NOT a sale → skipped', () => {
      const payload = {
        type: 'deal_add',
        deal: { id: '8', value: '45600', status: '0', contact_email: 'lead@example.com' },
      };
      const mapped = mapWebhookPayload('activecampaign', payload);
      assert.equal(mapped, null, 'open deals must not be attributed as purchases');
    });

    it('subscribe: contact[email] → form_submit', () => {
      const payload = {
        type: 'subscribe',
        contact: { id: '42', email: 'newlead@example.com', first_name: 'New' },
      };
      const mapped = mapWebhookPayload('activecampaign', payload);
      assert.ok(mapped);
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'newlead@example.com');
    });
  });
});
