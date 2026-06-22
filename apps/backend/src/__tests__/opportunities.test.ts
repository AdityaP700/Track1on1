import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mapOpportunity } from '../services/opportunities.js';

describe('mapOpportunity', () => {
  it('maps spam', () => {
    assert.deepEqual(mapOpportunity({ intent: 'spam', classification: 'neutral', keywords: [] }), {
      type: 'spam',
      title: 'Spam',
    });
  });

  it('maps self-reported purchase', () => {
    assert.equal(mapOpportunity({ intent: 'purchased', classification: 'buyer_intent', keywords: [] }).type, 'purchased');
  });

  it('maps pricing questions', () => {
    assert.equal(
      mapOpportunity({ intent: 'asking_price', classification: 'high_intent', keywords: ['pricing'] }).type,
      'pricing_question',
    );
  });

  it('maps purchase link requests', () => {
    assert.equal(
      mapOpportunity({ intent: 'wants_to_buy', classification: 'high_intent', keywords: ['link'] }).type,
      'purchase_link_request',
    );
  });

  it('maps complaints and negatives to negative_save', () => {
    assert.equal(mapOpportunity({ intent: 'complaint', classification: 'negative', keywords: [] }).type, 'negative_save');
    assert.equal(mapOpportunity({ intent: 'general_discussion', classification: 'negative', keywords: [] }).type, 'negative_save');
  });

  it('maps booking keyword to booking_request', () => {
    assert.equal(
      mapOpportunity({ intent: 'general_discussion', classification: 'high_intent', keywords: ['booking'] }).type,
      'booking_request',
    );
  });

  it('maps community keyword to join_request', () => {
    assert.equal(
      mapOpportunity({ intent: 'general_discussion', classification: 'high_intent', keywords: ['community'] }).type,
      'join_request',
    );
  });

  it('maps course keyword to course_interest', () => {
    assert.equal(
      mapOpportunity({ intent: 'general_discussion', classification: 'high_intent', keywords: ['course'] }).type,
      'course_interest',
    );
  });

  it('maps alternative requests', () => {
    assert.equal(
      mapOpportunity({ intent: 'looking_for_alternative', classification: 'warm_lead', keywords: [] }).type,
      'alternative_request',
    );
  });

  it('maps warm leads to service_inquiry', () => {
    assert.equal(mapOpportunity({ intent: 'general_discussion', classification: 'warm_lead', keywords: [] }).type, 'service_inquiry');
  });

  it('falls back to service inquiry', () => {
    assert.deepEqual(mapOpportunity({ intent: 'general_discussion', classification: 'neutral', keywords: [] }), {
      type: 'service_inquiry',
      title: 'Service inquiry',
    });
  });
});
