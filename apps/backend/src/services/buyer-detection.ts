import crypto from 'crypto';
import { prisma } from 'track1on1-db';
import {
  BuyerDetectionAnalysisResult,
  BuyerDetectionClassification,
  BuyerDetectionIntent,
  BuyerDetectionSentiment,
} from 'track1on1-types';
import config from '../config.js';
import { computeCompositeLeadScore } from './lead-scoring.js';

const RULES_MODEL_NAME = 'buyer-detection-rules-v3';

const classificationRank: Record<BuyerDetectionClassification, number> = {
  negative: 0,
  neutral: 1,
  warm_lead: 2,
  high_intent: 3,
  buyer_intent: 4,
};

const buyerIntentPatterns = [
  /\b(i|we)\s+(just\s+|already\s+|recently\s+)?(bought|purchased|paid\s+for|ordered|enrolled\s+in|joined|signed\s+up\s+for)\b/i,
  /\b(just\s+)?(bought|purchased|ordered|enrolled|joined|signed\s+up)\s+(today|yesterday|last\s+\w+)\b/i,
  /\b(payment|deposit)\s+(sent|done|complete|completed|made)\b/i,
  /\bi'?m\s+in\b/i,
  /\balready\s+(bought|purchased|joined|enrolled|signed\s+up|paid)\b/i,
  /\b(just\s+)?(got|received)\s+mine\b/i,
  /\bmine\s+(arrived|came|got delivered|was delivered)\b/i,
];

const highIntentPatterns = [
  /\bwhere\s+can\s+i\s+(buy|purchase|join|sign\s+up|enroll)\b/i,
  /\bwhere\s+(can|do)\s+(we|you|i)\s+(order|get|buy)\b/i,
  /\bhow\s+(can|do)\s+i\s+(order|get|buy|purchase|join|sign\s+up|enroll)\b/i,
  /\b(can|could)\s+i\s+(buy|purchase|order|join|sign\s+up|enroll)\b/i,
  /\b(can|could)\s+i\s+(book|schedule)\s+(a\s+)?(call|consultation|demo)\b/i,
  /\b(do you have|send|share|drop|can i get)\s+(the\s+)?(link|checkout|payment|signup)\b/i,
  /\b(is there|do you have)\s+(a\s+)?(trial|demo|payment plan)\b/i,
  /\bhow much\s+(does|do|is|are|for|to|would|will)\b/i,
  /\b(what'?s|what is)\s+(the\s+)?(price|cost)\b/i,
  /\b(price|cost)\s*\?\s*$/i,
  /\bpricing\s+(info|details|page|link|plans?)\b/i,
  /\b(do you have|is there)\s+(pricing|a price|any pricing|a payment plan)\b/i,
  /\b(cost|price)\s+(of|for)\s+(your|the)\s+(course|program|service|community|product|tool|software|template|cohort|membership)\b/i,
];

const warmLeadPatterns = [
  /\b(interested|looks useful|this is useful|tell me more|explain more|more details)\b/i,
  /\bhow\s+(does|do)\s+(it|this|that)\s+work\b/i,
  /\bcan you explain\b/i,
  /\bneed\s+(this|help|something like this)\b/i,
  /\bthis\s+(could|would)\s+help\b/i,
];

const negativePatterns = [
  /\b(refund|cancel|cancellation|scam|waste|terrible|bad experience|not worth|disappointed)\b/i,
  /\bdoesn'?t\s+work\b/i,
  /\bnever\s+(buying|again)\b/i,
  /\bcomplaint|charged me|overcharged\b/i,
];

const alternativePatterns = [
  /\b(any|is there|do you know|recommend)\s+(other|cheaper|better|alternative)\s+(option|tool|course|product|service|platform|software|solution|program)s?\b/i,
  /\b(cheaper|better)\s+alternative\b/i,
  /\b(compare|versus|vs\.?)\s+(this|your|the)\s+(tool|course|program|service|product|platform)\b/i,
  /\blooking\s+for\s+(an\s+)?alternative\b/i,
];

const spamPatterns = [
  /\b(check\s+out\s+my|visit\s+my|subscribe\s+to\s+my|dm\s+me|whatsapp|telegram)\b/i,
  /\b(make\s+\$?\d+|earn\s+\$?\d+|crypto|forex|investment)\b/i,
  /(https?:\/\/|www\.)/i,
];

const keywordPatterns: Array<[string, RegExp]> = [
  ['pricing', /\b(price|pricing|cost|how much|payment plan)\b/i],
  ['purchase', /\b(buy|purchase|checkout|paid|payment|ordered)\b/i],
  ['ownership', /\b(bought|purchased|got mine|delivered|received mine|ordered|paid)\b/i],
  ['alternative', /\b(alternative|competitor|instead of|similar to|compare|versus|vs\.?)\b/i],
  ['link', /\b(link|url|checkout|signup)\b/i],
  ['booking', /\b(book|schedule|call|consultation|demo)\b/i],
  ['course', /\b(course|program|training|cohort|enroll|enrolled)\b/i],
  ['community', /\b(community|membership|join|joined)\b/i],
  ['service', /\b(service|agency|done for you|consulting|consultant)\b/i],
  ['trial', /\b(trial|demo|free trial)\b/i],
  ['refund', /\b(refund|cancel|cancellation|complaint)\b/i],
];

function normalizeText(text: string) {
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function hashCommentText(text: string) {
  return crypto.createHash('sha256').update(normalizeText(text)).digest('hex');
}

function matchesAny(text: string, patterns: RegExp[]) {
  return patterns.some((pattern) => pattern.test(text));
}

function getKeywords(text: string) {
  return keywordPatterns
    .filter(([, pattern]) => pattern.test(text))
    .map(([keyword]) => keyword);
}

function clampScore(score: number) {
  return Math.max(0, Math.min(100, Math.round(score)));
}

function isClassification(value: unknown): value is BuyerDetectionClassification {
  return ['buyer_intent', 'high_intent', 'warm_lead', 'neutral', 'negative'].includes(String(value));
}

function isSentiment(value: unknown): value is BuyerDetectionSentiment {
  return ['positive', 'neutral', 'negative'].includes(String(value));
}

function isIntent(value: unknown): value is BuyerDetectionIntent {
  return [
    'purchased',
    'wants_to_buy',
    'asking_price',
    'looking_for_alternative',
    'complaint',
    'general_discussion',
    'spam',
  ].includes(String(value));
}

function normalizeAnalysisResult(value: unknown): BuyerDetectionAnalysisResult | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const data = value as Record<string, unknown>;
  if (!isClassification(data.classification)) {
    return null;
  }

  return {
    classification: data.classification,
    intent: isIntent(data.intent) ? data.intent : inferIntentFromClassification(data.classification, toStringArray(data.keywords)),
    leadScore: clampScore(Number(data.leadScore ?? 0)),
    confidence: Math.max(0, Math.min(1, Number(data.confidence ?? 0))),
    buyerProbability: Math.max(0, Math.min(1, Number(data.buyerProbability ?? data.buyer_probability ?? 0))),
    keywords: toStringArray(data.keywords).slice(0, 12),
    reasoning: toStringArray(data.reasoning).slice(0, 6),
    sentiment: isSentiment(data.sentiment) ? data.sentiment : 'neutral',
    urgency: clampScore(Number(data.urgency ?? 0)),
    commercialInterest: clampScore(Number(data.commercialInterest ?? 0)),
    likelihood: clampScore(Number(data.likelihood ?? 0)),
  };
}

function extractResponseText(response: any): string | null {
  if (typeof response.output_text === 'string') {
    return response.output_text;
  }

  for (const item of response.output ?? []) {
    for (const content of item.content ?? []) {
      if (typeof content.text === 'string') {
        return content.text;
      }
    }
  }

  return null;
}

async function analyzeWithOpenAI(text: string): Promise<{
  result: BuyerDetectionAnalysisResult;
  modelName: string;
} | null> {
  if (!config.OPENAI_API_KEY) {
    return null;
  }

  const modelName = config.BUYER_DETECTION_AI_MODEL;
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: modelName,
      instructions: [
        'You classify YouTube comments for Track 1on1 Buyer Detection.',
        'Never claim a commenter is a confirmed customer unless verified external data exists.',
        'Classify only purchase intent expressed in the comment text.',
        'Do not treat educational discussion about pricing, selling, business models, competitors, or strategy as buyer intent by itself.',
        'Use buyer_intent/purchased only when the commenter says they personally bought, paid, ordered, enrolled, joined, signed up, or received the product/service.',
        'Use high_intent only when the commenter asks how to buy, book, join, sign up, get a purchase link, start a trial, or asks the price/cost of the creator/product/service.',
        'Return strict JSON only.',
      ].join(' '),
      input: [
        {
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: `Analyze this YouTube comment for purchase intent:\n\n${text}`,
            },
          ],
        },
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'buyer_detection_analysis',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            required: [
              'classification',
              'intent',
              'leadScore',
              'confidence',
              'buyerProbability',
              'keywords',
              'reasoning',
              'sentiment',
              'urgency',
              'commercialInterest',
              'likelihood',
            ],
            properties: {
              classification: {
                type: 'string',
                enum: ['buyer_intent', 'high_intent', 'warm_lead', 'neutral', 'negative'],
              },
              intent: {
                type: 'string',
                enum: ['purchased', 'wants_to_buy', 'asking_price', 'looking_for_alternative', 'complaint', 'general_discussion', 'spam'],
              },
              leadScore: { type: 'integer', minimum: 0, maximum: 100 },
              confidence: { type: 'number', minimum: 0, maximum: 1 },
              buyerProbability: { type: 'number', minimum: 0, maximum: 1 },
              keywords: { type: 'array', items: { type: 'string' } },
              reasoning: { type: 'array', items: { type: 'string' } },
              sentiment: { type: 'string', enum: ['positive', 'neutral', 'negative'] },
              urgency: { type: 'integer', minimum: 0, maximum: 100 },
              commercialInterest: { type: 'integer', minimum: 0, maximum: 100 },
              likelihood: { type: 'integer', minimum: 0, maximum: 100 },
            },
          },
        },
      },
      max_output_tokens: 500,
      // Low temperature: classification should be deterministic, not creative.
      temperature: 0,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`OpenAI Buyer Detection request failed: ${response.status} ${body}`);
  }

  const data = await response.json();
  const outputText = extractResponseText(data);
  if (!outputText) {
    return null;
  }

  const parsed = normalizeAnalysisResult(JSON.parse(outputText));
  return parsed ? { result: parsed, modelName } : null;
}

/**
 * Calibrate an AI analysis's confidence by cross-checking it against the
 * deterministic rules baseline. Agreement boosts confidence; disagreement
 * lowers it. This keeps the LLM from being over-confident on cases the rules
 * read very differently, without throwing the AI result away.
 */
export function calibrateConfidence(
  ai: BuyerDetectionAnalysisResult,
  rules: BuyerDetectionAnalysisResult,
): BuyerDetectionAnalysisResult {
  const sameClassification = ai.classification === rules.classification;
  const sameIntent = ai.intent === rules.intent;

  let confidence = ai.confidence;
  if (sameClassification && sameIntent) {
    confidence = Math.min(0.99, ai.confidence + 0.08);
  } else if (sameClassification) {
    confidence = Math.min(0.97, ai.confidence + 0.03);
  } else {
    // Rules and AI disagree on the headline label — damp confidence.
    confidence = Math.max(0.3, ai.confidence * 0.7);
  }

  return { ...ai, confidence: Number(confidence.toFixed(2)) };
}

/**
 * Cost-control gate. The LLM is only worth calling when the comment is
 * ambiguous or commercially interesting. Comments the rules confidently read as
 * neutral/spam with no commercial keywords skip the LLM entirely, which keeps
 * batch analysis cheap on large channels where most comments are chit-chat.
 */
export function shouldUseAI(rules: BuyerDetectionAnalysisResult): boolean {
  // Anything with commercial signal is worth a second opinion.
  if (rules.classification !== 'neutral') return true;
  if (rules.commercialInterest >= 30) return true;
  if (rules.keywords.length > 0) return true;
  // Confident, keyword-free neutral chatter: trust the rules, skip the LLM.
  if (rules.confidence >= 0.8) return false;
  return true;
}

function inferIntentFromClassification(classification: unknown, keywords: string[]): BuyerDetectionIntent {
  if (classification === 'buyer_intent') return 'purchased';
  if (classification === 'high_intent' && keywords.includes('pricing')) return 'asking_price';
  if (classification === 'high_intent') return 'wants_to_buy';
  if (classification === 'negative') return 'complaint';
  return 'general_discussion';
}

function scoreIntent(intent: BuyerDetectionIntent, context: { recentComment?: boolean; repeatEngagement?: boolean }) {
  let score = 15;
  if (intent === 'purchased') score += 60;
  if (intent === 'wants_to_buy') score += 40;
  if (intent === 'asking_price') score += 30;
  if (intent === 'looking_for_alternative') score += 24;
  if (intent === 'complaint') score = 8;
  if (intent === 'spam') score = 0;
  if (context.repeatEngagement && !['complaint', 'spam'].includes(intent)) score += 10;
  if (context.recentComment && !['complaint', 'spam'].includes(intent)) score += 10;
  return clampScore(score);
}

export function analyzeBuyerIntentText(
  text: string,
  context: { previousComments?: number; repeatEngagement?: boolean } = {},
): BuyerDetectionAnalysisResult {
  const normalized = normalizeText(text);
  const keywords = getKeywords(normalized);
  const reasoning: string[] = [];
  const recentComment = true;

  let classification: BuyerDetectionClassification = 'neutral';
  let intent: BuyerDetectionIntent = 'general_discussion';
  let score = 15;
  let confidence = 0.55;
  let buyerProbability = 0.08;
  let sentiment: BuyerDetectionSentiment = 'neutral';
  let urgency = 10;
  let commercialInterest = 10;
  let likelihood = 10;

  if (matchesAny(normalized, spamPatterns)) {
    classification = 'neutral';
    intent = 'spam';
    score = 0;
    confidence = 0.88;
    buyerProbability = 0.01;
    sentiment = 'neutral';
    urgency = 0;
    commercialInterest = 0;
    likelihood = 0;
    reasoning.push('detected promotional or spam-like language');
  } else if (matchesAny(normalized, negativePatterns)) {
    classification = 'negative';
    intent = 'complaint';
    score = 5;
    confidence = 0.9;
    buyerProbability = 0.03;
    sentiment = 'negative';
    urgency = normalized.includes('refund') || normalized.includes('cancel') ? 78 : 45;
    commercialInterest = 20;
    likelihood = 5;
    reasoning.push('expressed dissatisfaction or refund/cancellation concern');
  } else if (matchesAny(normalized, buyerIntentPatterns)) {
    classification = 'buyer_intent';
    intent = 'purchased';
    score = 92;
    confidence = 0.94;
    buyerProbability = 0.96;
    sentiment = 'positive';
    urgency = 82;
    commercialInterest = 96;
    likelihood = 88;
    reasoning.push('used language consistent with self-reported purchase or signup');
  } else if (matchesAny(normalized, highIntentPatterns)) {
    classification = 'high_intent';
    intent = /\b(how much|what'?s the price|what is the price|pricing\s+(info|details|page|link|plans?)|cost\s+(of|for)|price\s*\?)/i.test(normalized)
      ? 'asking_price'
      : 'wants_to_buy';
    score = 82;
    confidence = 0.9;
    buyerProbability = intent === 'asking_price' ? 0.82 : 0.86;
    sentiment = 'positive';
    urgency = 68;
    commercialInterest = 90;
    likelihood = 76;
    reasoning.push('asked a buying, pricing, booking, or signup question');
  } else if (matchesAny(normalized, alternativePatterns)) {
    classification = 'warm_lead';
    intent = 'looking_for_alternative';
    score = 62;
    confidence = 0.82;
    buyerProbability = 0.55;
    sentiment = 'neutral';
    urgency = 38;
    commercialInterest = 68;
    likelihood = 52;
    reasoning.push('asked about alternatives or comparisons');
  } else if (matchesAny(normalized, warmLeadPatterns)) {
    classification = 'warm_lead';
    intent = 'general_discussion';
    score = 58;
    confidence = 0.78;
    buyerProbability = 0.38;
    sentiment = 'positive';
    urgency = 34;
    commercialInterest = 58;
    likelihood = 48;
    reasoning.push('showed interest but did not ask a direct buying question');
  }

  if (intent !== 'spam' && /\b(today|now|asap|urgent|right now|this week)\b/i.test(normalized)) {
    urgency = Math.max(urgency, 80);
    score += 5;
    reasoning.push('used time-sensitive language');
  }

  if (
    intent !== 'spam' &&
    matchesAny(normalized, [
      /\b(link|checkout|signup|sign up|book|schedule|call|consultation|demo)\b/i,
      /\bhow much\s+(does|do|is|are|for|to|would|will)\b/i,
      /\b(what'?s|what is)\s+(the\s+)?(price|cost)\b/i,
      /\b(price|cost)\s*\?\s*$/i,
      /\bpricing\s+(info|details|page|link|plans?)\b/i,
    ])
  ) {
    commercialInterest = Math.max(commercialInterest, 82);
    score += 6;
    reasoning.push('requested a commercial next step');
  }

  if (intent !== 'spam' && ((context.previousComments ?? 0) > 0 || context.repeatEngagement)) {
    score += Math.min(10, (context.previousComments ?? 1) * 2);
    confidence = Math.min(0.98, confidence + 0.03);
    reasoning.push('repeat engagement from the same commenter');
  }

  if (classification !== 'neutral') {
    score = Math.max(score, scoreIntent(intent, { recentComment, repeatEngagement: context.repeatEngagement }));
  }

  if (keywords.length === 0 && classification === 'neutral') {
    reasoning.push('no buyer-intent language detected');
  }

  return {
    classification,
    intent,
    leadScore: clampScore(score),
    confidence: Number(confidence.toFixed(2)),
    buyerProbability: Number(buyerProbability.toFixed(2)),
    keywords,
    reasoning: Array.from(new Set(reasoning)),
    sentiment,
    urgency: clampScore(urgency),
    commercialInterest: clampScore(commercialInterest),
    likelihood: clampScore(likelihood),
  };
}

function toStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

async function getCachedAnalysis(text: string) {
  const normalizedText = normalizeText(text);
  const textHash = hashCommentText(text);
  const cached = await prisma.buyerDetectionCache.findUnique({ where: { textHash } });

  if (!cached) {
    return null;
  }

  if (cached.modelName !== RULES_MODEL_NAME) {
    return null;
  }

  return {
    textHash,
    normalizedText,
    result: {
      classification: cached.classification as BuyerDetectionClassification,
      intent: cached.intent as BuyerDetectionIntent,
      leadScore: cached.leadScore,
      confidence: cached.confidence,
      buyerProbability: cached.buyerProbability,
      keywords: toStringArray(cached.keywords),
      reasoning: toStringArray(cached.reasoning),
      sentiment: cached.sentiment as BuyerDetectionSentiment,
      urgency: cached.urgency,
      commercialInterest: cached.commercialInterest,
      likelihood: cached.likelihood,
    } satisfies BuyerDetectionAnalysisResult,
    modelName: cached.modelName,
  };
}

async function cacheAnalysis(
  text: string,
  result: BuyerDetectionAnalysisResult,
  modelName = RULES_MODEL_NAME,
) {
  const normalizedText = normalizeText(text);
  const textHash = hashCommentText(text);

  await prisma.buyerDetectionCache.upsert({
    where: { textHash },
    update: {
      normalizedText,
      classification: result.classification,
      intent: result.intent,
      buyerProbability: result.buyerProbability,
      leadScore: result.leadScore,
      confidence: result.confidence,
      sentiment: result.sentiment,
      urgency: result.urgency,
      commercialInterest: result.commercialInterest,
      likelihood: result.likelihood,
      keywords: result.keywords,
      reasoning: result.reasoning,
      modelName,
    },
    create: {
      textHash,
      normalizedText,
      classification: result.classification,
      intent: result.intent,
      buyerProbability: result.buyerProbability,
      leadScore: result.leadScore,
      confidence: result.confidence,
      sentiment: result.sentiment,
      urgency: result.urgency,
      commercialInterest: result.commercialInterest,
      likelihood: result.likelihood,
      keywords: result.keywords,
      reasoning: result.reasoning,
      modelName,
    },
  });

  return { textHash, normalizedText, modelName };
}

export async function analyzeYouTubeComment(commentId: string) {
  const comment = await prisma.youTubeComment.findUnique({
    where: { id: commentId },
    include: { buyerDetectionAnalysis: true },
  });

  if (!comment) {
    return null;
  }

  const textHash = hashCommentText(comment.textOriginal);
  if (
    comment.buyerDetectionAnalysis?.textHash === textHash &&
    comment.buyerDetectionAnalysis.modelName === RULES_MODEL_NAME
  ) {
    return comment.buyerDetectionAnalysis;
  }

  const previousComments = await prisma.youTubeComment.count({
    where: {
      workspaceId: comment.workspaceId,
      authorChannelId: comment.authorChannelId,
      id: { not: comment.id },
    },
  });

  const cached = await getCachedAnalysis(comment.textOriginal);

  // Rules baseline is always computed: it is the fallback, the cost-control
  // gate, AND the calibration reference for the AI result's confidence.
  const rulesResult = analyzeBuyerIntentText(comment.textOriginal, {
    previousComments,
    repeatEngagement: previousComments > 0,
  });

  const aiAnalysis = cached || !shouldUseAI(rulesResult)
    ? null
    : await analyzeWithOpenAI(comment.textOriginal).catch((error) => {
        console.error('Buyer Detection AI analysis failed; using local fallback:', error);
        return null;
      });

  const calibratedAi = aiAnalysis ? calibrateConfidence(aiAnalysis.result, rulesResult) : null;
  const result = cached?.result ?? calibratedAi ?? rulesResult;
  const cachedMeta = cached ?? await cacheAnalysis(comment.textOriginal, result, aiAnalysis?.modelName);
  const modelName = cached?.modelName ?? aiAnalysis?.modelName ?? cachedMeta.modelName;

  const analysis = await prisma.buyerDetectionAnalysis.upsert({
    where: { commentId: comment.id },
    update: {
      workspaceId: comment.workspaceId,
      classification: result.classification,
      intent: result.intent,
      buyerProbability: result.buyerProbability,
      leadScore: result.leadScore,
      confidence: result.confidence,
      sentiment: result.sentiment,
      urgency: result.urgency,
      commercialInterest: result.commercialInterest,
      likelihood: result.likelihood,
      keywords: result.keywords,
      reasoning: result.reasoning,
      modelName,
      textHash: cachedMeta.textHash,
      analyzedAt: new Date(),
    },
    create: {
      workspaceId: comment.workspaceId,
      commentId: comment.id,
      classification: result.classification,
      intent: result.intent,
      buyerProbability: result.buyerProbability,
      leadScore: result.leadScore,
      confidence: result.confidence,
      sentiment: result.sentiment,
      urgency: result.urgency,
      commercialInterest: result.commercialInterest,
      likelihood: result.likelihood,
      keywords: result.keywords,
      reasoning: result.reasoning,
      modelName,
      textHash: cachedMeta.textHash,
    },
  });

  await prisma.youTubeComment.update({
    where: { id: comment.id },
    data: {
      analysisStatus: 'analyzed',
      analysisError: null,
      analysisTextHash: cachedMeta.textHash,
    },
  });

  await updateBuyerDetectionProfile(comment.workspaceId, comment.authorChannelId);

  return analysis;
}

export async function updateBuyerDetectionProfile(workspaceId: string, authorChannelId: string) {
  const comments = await prisma.youTubeComment.findMany({
    where: { workspaceId, authorChannelId },
    include: { buyerDetectionAnalysis: true },
    orderBy: { publishedAt: 'desc' },
  });

  if (comments.length === 0) {
    return null;
  }

  const analyzed = comments.filter((comment) => comment.buyerDetectionAnalysis);
  const best = analyzed
    .map((comment) => comment.buyerDetectionAnalysis!)
    .sort((a, b) => {
      const scoreDelta = b.leadScore - a.leadScore;
      if (scoreDelta !== 0) return scoreDelta;
      return classificationRank[b.classification as BuyerDetectionClassification] -
        classificationRank[a.classification as BuyerDetectionClassification];
    })[0];

  const counts = analyzed.reduce(
    (acc, comment) => {
      const classification = comment.buyerDetectionAnalysis!.classification as BuyerDetectionClassification;
      acc[classification] = (acc[classification] ?? 0) + 1;
      return acc;
    },
    {} as Record<BuyerDetectionClassification, number>,
  );

  const keywordCounts = new Map<string, number>();
  for (const comment of analyzed) {
    for (const keyword of toStringArray(comment.buyerDetectionAnalysis?.keywords)) {
      keywordCounts.set(keyword, (keywordCounts.get(keyword) ?? 0) + 1);
    }
  }

  const topKeywords = Array.from(keywordCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([keyword]) => keyword);

  const latestComment = comments[0];

  // Existing profile may carry external verification + outreach state we must preserve.
  const existingProfile = await prisma.buyerDetectionProfile.findUnique({
    where: { workspaceId_authorChannelId: { workspaceId, authorChannelId } },
    select: { isVerifiedCustomer: true },
  });

  // Verification signals (revenue + lifecycle) feed the composite score.
  const verifications = await prisma.leadVerification.findMany({
    where: { workspaceId, authorChannelId },
    orderBy: { verifiedAt: 'desc' },
    select: { revenueUsd: true, status: true },
  });
  const verifiedRevenueUsd = verifications.reduce(
    (sum, v) => sum + (v.revenueUsd ? Number(v.revenueUsd) : 0),
    0,
  );
  const verificationStatus = (verifications[0]?.status as
    | 'verified'
    | 'customer'
    | 'refunded'
    | 'unverified'
    | undefined) ?? null;

  const uniqueVideos = new Set(comments.map((comment) => comment.contentId)).size;
  const composite = computeCompositeLeadScore({
    bestLeadScore: best?.leadScore ?? 0,
    bestClassification: (best?.classification as BuyerDetectionClassification) ?? 'neutral',
    totalComments: comments.length,
    buyerIntentComments: counts.buyer_intent ?? 0,
    highIntentComments: counts.high_intent ?? 0,
    warmLeadComments: counts.warm_lead ?? 0,
    negativeComments: counts.negative ?? 0,
    uniqueVideos,
    latestCommentAt: latestComment.publishedAt,
    isVerifiedCustomer: existingProfile?.isVerifiedCustomer ?? false,
    verifiedRevenueUsd,
    verificationStatus,
  });

  const profile = await prisma.buyerDetectionProfile.upsert({
    where: {
      workspaceId_authorChannelId: {
        workspaceId,
        authorChannelId,
      },
    },
    update: {
      authorDisplayName: latestComment.authorDisplayName,
      authorProfileImageUrl: latestComment.authorProfileImageUrl,
      totalComments: comments.length,
      analyzedComments: analyzed.length,
      buyerIntentComments: counts.buyer_intent ?? 0,
      highIntentComments: counts.high_intent ?? 0,
      warmLeadComments: counts.warm_lead ?? 0,
      negativeComments: counts.negative ?? 0,
      bestClassification: best?.classification ?? 'neutral',
      bestIntent: best?.intent ?? 'general_discussion',
      buyerProbability: best?.buyerProbability ?? 0,
      leadScore: best?.leadScore ?? 0,
      compositeScore: composite.compositeScore,
      confidence: best?.confidence ?? 0,
      latestCommentAt: latestComment.publishedAt,
      lastAnalyzedAt: best?.analyzedAt ?? null,
      topKeywords,
      latestReasoning: best ? toStringArray(best.reasoning) : [],
    },
    create: {
      workspaceId,
      authorChannelId,
      authorDisplayName: latestComment.authorDisplayName,
      authorProfileImageUrl: latestComment.authorProfileImageUrl,
      totalComments: comments.length,
      analyzedComments: analyzed.length,
      buyerIntentComments: counts.buyer_intent ?? 0,
      highIntentComments: counts.high_intent ?? 0,
      warmLeadComments: counts.warm_lead ?? 0,
      negativeComments: counts.negative ?? 0,
      bestClassification: best?.classification ?? 'neutral',
      bestIntent: best?.intent ?? 'general_discussion',
      buyerProbability: best?.buyerProbability ?? 0,
      leadScore: best?.leadScore ?? 0,
      compositeScore: composite.compositeScore,
      confidence: best?.confidence ?? 0,
      latestCommentAt: latestComment.publishedAt,
      lastAnalyzedAt: best?.analyzedAt ?? null,
      topKeywords,
      latestReasoning: best ? toStringArray(best.reasoning) : [],
    },
  });

  return profile;
}

export async function analyzeYouTubeCommentsBatch(commentIds: string[]) {
  const uniqueCommentIds = Array.from(new Set(commentIds));
  let analyzed = 0;
  let failed = 0;

  for (const commentId of uniqueCommentIds) {
    try {
      const result = await analyzeYouTubeComment(commentId);
      if (result) analyzed++;
    } catch (error) {
      failed++;
      await prisma.youTubeComment.update({
        where: { id: commentId },
        data: {
          analysisStatus: 'failed',
          analysisError: error instanceof Error ? error.message : 'Unknown analysis error',
        },
      }).catch(() => undefined);
    }
  }

  return { analyzed, failed };
}
