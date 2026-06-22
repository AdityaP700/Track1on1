import { BuyerDetectionClassification } from 'track1on1-types';

/**
 * Composite lead scoring.
 *
 * The per-comment `leadScore` from Buyer Detection only reflects the single best
 * comment. A real lead is worth more when the same person engages repeatedly,
 * recently, across multiple videos, and especially when an external system has
 * verified them as a paying customer.
 *
 * This module turns aggregated profile signals into one 0-100 composite score
 * used for ranking, exports, and CRM hand-off. It is deterministic and has no
 * side effects so it is trivially testable.
 */

export interface CompositeScoreInput {
  /** Best single-comment lead score (0-100). */
  bestLeadScore: number;
  bestClassification: BuyerDetectionClassification;
  totalComments: number;
  buyerIntentComments: number;
  highIntentComments: number;
  warmLeadComments: number;
  negativeComments: number;
  /** Distinct videos this author commented on. */
  uniqueVideos: number;
  /** Most recent comment timestamp, or null. */
  latestCommentAt: Date | null;
  /** True when an external system confirmed this person as a customer. */
  isVerifiedCustomer: boolean;
  /** Verified lifetime revenue (sum of verification records), if known. */
  verifiedRevenueUsd?: number;
  /** Latest verification lifecycle status, if known. */
  verificationStatus?: 'verified' | 'customer' | 'refunded' | 'unverified' | null;
  /** Optional point in time to measure recency against (defaults to now). */
  now?: Date;
}

export interface CompositeScoreResult {
  compositeScore: number;
  factors: {
    intentBase: number;
    repeatEngagement: number;
    recency: number;
    crossVideo: number;
    commercialDepth: number;
    verification: number;
    revenue: number;
    negativePenalty: number;
  };
  reasons: string[];
}

function clamp(value: number, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function recencyWeight(latestCommentAt: Date | null, now: Date): number {
  if (!latestCommentAt) return 0;
  const ageDays = (now.getTime() - latestCommentAt.getTime()) / (1000 * 60 * 60 * 24);
  if (ageDays <= 7) return 12;
  if (ageDays <= 30) return 8;
  if (ageDays <= 90) return 4;
  if (ageDays <= 180) return 1;
  return 0;
}

/** Revenue tier bonus (0-15) so paying customers outrank free verifications. */
function revenueWeight(revenueUsd: number): number {
  if (revenueUsd <= 0) return 0;
  if (revenueUsd < 50) return 4;
  if (revenueUsd < 250) return 8;
  if (revenueUsd < 1000) return 12;
  return 15;
}

/**
 * Combine aggregated profile signals into a single 0-100 composite lead score.
 */
export function computeCompositeLeadScore(input: CompositeScoreInput): CompositeScoreResult {
  const now = input.now ?? new Date();
  const reasons: string[] = [];

  // Intent base: the single strongest comment is the anchor (60% weight).
  const intentBase = input.bestLeadScore * 0.6;

  // Repeat engagement: more comments from the same person => warmer lead.
  const repeatEngagement = Math.min(15, Math.max(0, input.totalComments - 1) * 3);
  if (repeatEngagement > 0) reasons.push(`repeat engagement (${input.totalComments} comments)`);

  // Recency: recent activity is more actionable.
  const recency = recencyWeight(input.latestCommentAt, now);
  if (recency >= 8) reasons.push('commented recently');

  // Cross-video: someone following across videos is higher quality.
  const crossVideo = Math.min(10, Math.max(0, input.uniqueVideos - 1) * 5);
  if (crossVideo > 0) reasons.push(`active on ${input.uniqueVideos} videos`);

  // Commercial depth: multiple buying/high-intent comments compound.
  const commercialDepth = Math.min(
    15,
    input.buyerIntentComments * 8 + input.highIntentComments * 4 + input.warmLeadComments * 1,
  );
  if (input.buyerIntentComments > 0) reasons.push('self-reported purchase signal');
  else if (input.highIntentComments > 0) reasons.push('repeated high-intent asks');

  // Verification overrides everything else toward the top of the range.
  const verification = input.isVerifiedCustomer ? 25 : 0;
  if (verification > 0) reasons.push('externally verified customer');

  // Verified revenue tier: paying/high-LTV customers rank highest.
  const revenue = input.isVerifiedCustomer ? revenueWeight(input.verifiedRevenueUsd ?? 0) : 0;
  if (revenue > 0) reasons.push(`verified revenue $${Math.round(input.verifiedRevenueUsd ?? 0)}`);

  // Negative comments slightly dampen the score (dissatisfaction risk).
  // A refunded customer is a strong dissatisfaction signal.
  const refundPenalty = input.verificationStatus === 'refunded' ? 25 : 0;
  if (refundPenalty > 0) reasons.push('refunded customer');
  const negativePenalty = Math.min(40, input.negativeComments * 6 + refundPenalty);
  if (input.negativeComments > 0) reasons.push(`${input.negativeComments} negative comment(s)`);

  const raw =
    intentBase +
    repeatEngagement +
    recency +
    crossVideo +
    commercialDepth +
    verification +
    revenue -
    negativePenalty;

  return {
    compositeScore: clamp(raw),
    factors: {
      intentBase: Math.round(intentBase),
      repeatEngagement,
      recency,
      crossVideo,
      commercialDepth,
      verification,
      revenue,
      negativePenalty,
    },
    reasons,
  };
}
