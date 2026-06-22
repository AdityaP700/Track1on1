import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeCompositeLeadScore } from '../services/lead-scoring.js';

describe('computeCompositeLeadScore', () => {
  const base = {
    bestLeadScore: 50,
    bestClassification: 'high_intent' as const,
    totalComments: 1,
    buyerIntentComments: 0,
    highIntentComments: 1,
    warmLeadComments: 0,
    negativeComments: 0,
    uniqueVideos: 1,
    latestCommentAt: null,
    isVerifiedCustomer: false,
    now: new Date('2026-06-04T00:00:00Z'),
  };

  it('anchors on the best comment score', () => {
    const result = computeCompositeLeadScore(base);
    // 50 * 0.6 = 30 base
    assert.ok(result.factors.intentBase === 30);
    assert.ok(result.compositeScore >= 30);
  });

  it('rewards repeat engagement', () => {
    const single = computeCompositeLeadScore({ ...base, totalComments: 1 });
    const repeat = computeCompositeLeadScore({ ...base, totalComments: 5 });
    assert.ok(repeat.compositeScore > single.compositeScore);
    assert.ok(repeat.factors.repeatEngagement > 0);
  });

  it('rewards recent activity', () => {
    const recent = computeCompositeLeadScore({ ...base, latestCommentAt: new Date('2026-06-03T00:00:00Z') });
    const stale = computeCompositeLeadScore({ ...base, latestCommentAt: new Date('2025-01-01T00:00:00Z') });
    assert.ok(recent.compositeScore > stale.compositeScore);
  });

  it('rewards cross-video activity', () => {
    const single = computeCompositeLeadScore({ ...base, uniqueVideos: 1 });
    const cross = computeCompositeLeadScore({ ...base, uniqueVideos: 3 });
    assert.ok(cross.compositeScore > single.compositeScore);
  });

  it('boosts verified customers strongly', () => {
    const unverified = computeCompositeLeadScore({ ...base, isVerifiedCustomer: false });
    const verified = computeCompositeLeadScore({ ...base, isVerifiedCustomer: true });
    assert.ok(verified.compositeScore >= unverified.compositeScore + 20);
    assert.ok(verified.reasons.some((r) => r.includes('verified')));
  });

  it('penalizes negative comments', () => {
    const clean = computeCompositeLeadScore({ ...base, negativeComments: 0 });
    const negative = computeCompositeLeadScore({ ...base, negativeComments: 2 });
    assert.ok(negative.compositeScore < clean.compositeScore);
  });

  it('always returns a clamped 0-100 integer', () => {
    const maxed = computeCompositeLeadScore({
      ...base,
      bestLeadScore: 100,
      totalComments: 50,
      buyerIntentComments: 10,
      highIntentComments: 10,
      uniqueVideos: 20,
      latestCommentAt: new Date('2026-06-04T00:00:00Z'),
      isVerifiedCustomer: true,
    });
    assert.ok(Number.isInteger(maxed.compositeScore));
    assert.ok(maxed.compositeScore >= 0 && maxed.compositeScore <= 100);
  });

  it('rewards verified revenue tiers', () => {
    const noRevenue = computeCompositeLeadScore({ ...base, isVerifiedCustomer: true, verifiedRevenueUsd: 0 });
    const highRevenue = computeCompositeLeadScore({ ...base, isVerifiedCustomer: true, verifiedRevenueUsd: 2000 });
    assert.ok(highRevenue.compositeScore > noRevenue.compositeScore);
    assert.ok(highRevenue.factors.revenue > 0);
  });

  it('does not credit revenue for unverified leads', () => {
    const result = computeCompositeLeadScore({ ...base, isVerifiedCustomer: false, verifiedRevenueUsd: 5000 });
    assert.equal(result.factors.revenue, 0);
  });

  it('penalizes refunded customers', () => {
    const customer = computeCompositeLeadScore({ ...base, isVerifiedCustomer: true, verificationStatus: 'customer', verifiedRevenueUsd: 200 });
    const refunded = computeCompositeLeadScore({ ...base, isVerifiedCustomer: true, verificationStatus: 'refunded', verifiedRevenueUsd: 200 });
    assert.ok(refunded.compositeScore < customer.compositeScore);
    assert.ok(refunded.reasons.some((r) => r.includes('refunded')));
  });
});
