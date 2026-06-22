import { BuyerDetectionIntent } from 'track1on1-types';

export interface OpportunityMappingInput {
  intent: string | null | undefined;
  classification: string;
  keywords: string[];
}

export interface OpportunityMapping {
  type: string;
  title: string;
}

/**
 * Map a Buyer Detection analysis to a human-facing opportunity type/title.
 * Pure and side-effect free so it can be unit tested and reused.
 */
export function mapOpportunity(input: OpportunityMappingInput): OpportunityMapping {
  const { intent, classification, keywords } = input;

  if (intent === 'spam') return { type: 'spam', title: 'Spam' };
  if (intent === 'purchased') return { type: 'purchased', title: 'Self-reported purchase' };
  if (intent === 'complaint' || classification === 'negative') {
    return { type: 'negative_save', title: 'Negative comment to save' };
  }
  if (intent === 'asking_price') return { type: 'pricing_question', title: 'Pricing question' };
  if (intent === 'looking_for_alternative') {
    return { type: 'alternative_request', title: 'Alternative or comparison request' };
  }
  if (intent === 'wants_to_buy') return { type: 'purchase_link_request', title: 'Purchase link request' };
  if (classification === 'high_intent' && keywords.includes('booking')) {
    return { type: 'booking_request', title: 'Call booking request' };
  }
  if (classification === 'high_intent' && keywords.includes('community')) {
    return { type: 'join_request', title: 'Community join request' };
  }
  if (classification === 'high_intent' && keywords.includes('course')) {
    return { type: 'course_interest', title: 'Course enrollment interest' };
  }
  if (classification === 'warm_lead') return { type: 'service_inquiry', title: 'Warm lead' };

  return { type: 'service_inquiry', title: 'Service inquiry' };
}

export const OPPORTUNITY_INTENTS: BuyerDetectionIntent[] = [
  'purchased',
  'wants_to_buy',
  'asking_price',
  'looking_for_alternative',
  'complaint',
  'general_discussion',
  'spam',
];
