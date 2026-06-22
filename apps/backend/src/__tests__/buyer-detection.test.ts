import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeBuyerIntentText,
  calibrateConfidence,
  shouldUseAI,
} from '../services/buyer-detection.js';

/**
 * The classifier was deliberately tightened so educational discussion about
 * pricing on business videos stays neutral, while direct buying questions are
 * surfaced. These examples lock that behavior in.
 */
describe('analyzeBuyerIntentText', () => {
  const neutralEducational = [
    'This is a good pricing strategy.',
    'Pricing based on value is important.',
    'Great SaaS pricing breakdown.',
  ];

  for (const text of neutralEducational) {
    it(`keeps educational pricing talk neutral: "${text}"`, () => {
      const result = analyzeBuyerIntentText(text);
      assert.equal(result.classification, 'neutral', `expected neutral for: ${text}`);
      assert.ok(result.leadScore < 50, `expected low score, got ${result.leadScore}`);
    });
  }

  const highIntent = [
    'How much does it cost?',
    'Where can I buy?',
    'Can I get the link?',
    'What is the price?',
  ];

  for (const text of highIntent) {
    it(`flags direct buying questions as high intent: "${text}"`, () => {
      const result = analyzeBuyerIntentText(text);
      assert.equal(result.classification, 'high_intent', `expected high_intent for: ${text}`);
      assert.ok(result.leadScore >= 70, `expected high score, got ${result.leadScore}`);
      assert.ok(['asking_price', 'wants_to_buy'].includes(result.intent));
    });
  }

  it('flags booking requests as high intent', () => {
    const result = analyzeBuyerIntentText('Can I book a call?');
    assert.equal(result.classification, 'high_intent');
  });

  it('detects self-reported purchase as buyer_intent', () => {
    const result = analyzeBuyerIntentText('I just bought the course today, so excited!');
    assert.equal(result.classification, 'buyer_intent');
    assert.equal(result.intent, 'purchased');
    assert.ok(result.buyerProbability > 0.8);
  });

  it('detects complaints as negative', () => {
    const result = analyzeBuyerIntentText('This was a waste of money, I want a refund.');
    assert.equal(result.classification, 'negative');
    assert.equal(result.intent, 'complaint');
  });

  it('detects spam / self-promotion', () => {
    const result = analyzeBuyerIntentText('Check out my channel and dm me to earn $5000 with crypto');
    assert.equal(result.intent, 'spam');
    assert.equal(result.leadScore, 0);
  });

  it('detects alternative/comparison requests as warm leads', () => {
    const result = analyzeBuyerIntentText('Is there a cheaper alternative tool for this?');
    assert.equal(result.classification, 'warm_lead');
    assert.equal(result.intent, 'looking_for_alternative');
  });

  it('returns a clamped 0-100 score', () => {
    const result = analyzeBuyerIntentText('How much is the price? I want to buy today, urgent!');
    assert.ok(result.leadScore >= 0 && result.leadScore <= 100);
  });
});

describe('calibrateConfidence', () => {
  it('boosts confidence when rules and AI fully agree', () => {
    const ai = analyzeBuyerIntentText('how much does it cost?');
    const rules = analyzeBuyerIntentText('how much does it cost?');
    const calibrated = calibrateConfidence({ ...ai, confidence: 0.7 }, rules);
    assert.ok(calibrated.confidence > 0.7);
  });

  it('damps confidence when classifications disagree', () => {
    const ai = { ...analyzeBuyerIntentText('how much does it cost?'), classification: 'buyer_intent' as const, confidence: 0.9 };
    const rules = analyzeBuyerIntentText('nice video, thanks'); // neutral
    const calibrated = calibrateConfidence(ai, rules);
    assert.ok(calibrated.confidence < 0.9);
  });
});

describe('shouldUseAI (cost control)', () => {
  it('skips the LLM for confident keyword-free neutral chatter', () => {
    const rules = analyzeBuyerIntentText('nice video, thanks for sharing');
    // Force the confident-neutral case.
    assert.equal(shouldUseAI({ ...rules, classification: 'neutral', keywords: [], commercialInterest: 0, confidence: 0.9 }), false);
  });

  it('uses the LLM for anything with commercial signal', () => {
    const rules = analyzeBuyerIntentText('how much does it cost?');
    assert.equal(shouldUseAI(rules), true);
  });

  it('uses the LLM for low-confidence neutral comments', () => {
    const rules = analyzeBuyerIntentText('hmm not sure about this');
    assert.equal(shouldUseAI({ ...rules, classification: 'neutral', keywords: [], commercialInterest: 0, confidence: 0.5 }), true);
  });
});
