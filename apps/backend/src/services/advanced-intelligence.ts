import { prisma } from 'track1on1-db';

type Classification = 'buyer_intent' | 'high_intent' | 'warm_lead' | 'neutral' | 'negative';

interface VideoMetric {
  contentId: string;
  videoId: string;
  title: string;
  platform: string;
  channelTitle: string | null;
  topic: string;
  format: string;
  views: number;
  commentsReported: number;
  syncedComments: number;
  opportunities: number;
  buyerIntent: number;
  highIntent: number;
  warmLeads: number;
  negative: number;
  revenue: number;
  revenuePerThousandViews: number;
  opportunitiesPerThousandViews: number;
  buyerIntentPerThousandViews: number;
  commentToOpportunityRate: number;
  latestActivityAt: Date | null;
  publishedAt: Date;
}

interface TopicMetric {
  topic: string;
  volume: number;
  previousVolume: number;
  acceleration: number;
  opportunityValue: number;
  revenueInfluence: number;
  examples: string[];
  category: 'pain_point' | 'objection' | 'feature_request' | 'buyer_question' | 'commercial_discussion' | 'topic';
}

interface ClusterMetric {
  id: string;
  label: string;
  size: number;
  growthRate: number;
  opportunityValue: number;
  revenueInfluence: number;
  sampleComments: Array<{
    id: string;
    authorDisplayName: string;
    text: string;
    publishedAt: string;
    videoTitle: string;
  }>;
}

const stopWords = new Set([
  'about',
  'after',
  'again',
  'also',
  'because',
  'before',
  'being',
  'could',
  'every',
  'from',
  'have',
  'just',
  'like',
  'more',
  'need',
  'only',
  'really',
  'should',
  'some',
  'that',
  'their',
  'there',
  'this',
  'video',
  'what',
  'when',
  'where',
  'which',
  'with',
  'would',
  'your',
]);

const topicSignals: Array<[TopicMetric['category'], RegExp]> = [
  ['feature_request', /\b(feature|add|integrat|template|automation|workflow|dashboard|export|api|crm)\b/i],
  ['objection', /\b(expensive|confusing|hard|difficult|but|concern|worried|not sure|problem)\b/i],
  ['pain_point', /\b(struggling|stuck|pain|problem|issue|need help|overwhelmed|can't|cannot)\b/i],
  ['buyer_question', /\b(price|pricing|cost|buy|join|book|call|trial|link|checkout|purchase)\b/i],
  ['commercial_discussion', /\b(service|course|cohort|consulting|agency|client|lead|revenue|sales)\b/i],
];

const clusterRules: Array<{ id: string; label: string; pattern: RegExp }> = [
  { id: 'pricing_questions', label: 'Pricing Questions', pattern: /\b(price|pricing|cost|how much|payment plan)\b/i },
  { id: 'buying_intent', label: 'Buying Intent', pattern: /\b(buy|purchase|checkout|paid|payment|ordered|joined|enrolled)\b/i },
  { id: 'feature_requests', label: 'Feature Requests', pattern: /\b(feature|add|build|template|workflow|automation|integration|integrate)\b/i },
  { id: 'objections', label: 'Objections', pattern: /\b(expensive|confusing|hard|difficult|concern|worried|not sure|scam|refund)\b/i },
  { id: 'pain_points', label: 'Pain Points', pattern: /\b(struggling|stuck|pain|problem|issue|need help|overwhelmed)\b/i },
  { id: 'integrations', label: 'Integrations', pattern: /\b(zapier|stripe|hubspot|salesforce|notion|slack|mailchimp|api|crm)\b/i },
  { id: 'support_requests', label: 'Support Requests', pattern: /\b(help|support|doesn't work|broken|error|issue|bug)\b/i },
  { id: 'competitor_mentions', label: 'Competitor Mentions', pattern: /\b(vs|versus|competitor|alternative|instead of|better than)\b/i },
];

function toNumber(value: unknown) {
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number') return value;
  if (value && typeof value === 'object' && 'toString' in value) return Number(value.toString());
  return 0;
}

function round(value: number, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function ratePerThousand(value: number, views: number) {
  return views > 0 ? round((value / views) * 1000) : 0;
}

function percent(numerator: number, denominator: number) {
  return denominator > 0 ? round(numerator / denominator, 4) : 0;
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function stddev(values: number[]) {
  if (values.length < 2) return 0;
  const avg = average(values);
  return Math.sqrt(average(values.map((value) => (value - avg) ** 2)));
}

function zScore(value: number, values: number[]) {
  const deviation = stddev(values);
  if (deviation === 0) return value > average(values) ? 1 : 0;
  return (value - average(values)) / deviation;
}

function tokenize(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 3 && !stopWords.has(token));
}

function inferTopic(text: string) {
  const tokens = tokenize(text);
  return tokens[0] ?? 'general';
}

function inferFormat(title: string, description = '') {
  const text = `${title} ${description}`.toLowerCase();
  if (/\b(case study|client result|made \$|from .* to)\b/.test(text)) return 'Case Study';
  if (/\b(breakdown|teardown|analyz|explained)\b/.test(text)) return 'Breakdown';
  if (/\b(review|honest review|tested)\b/.test(text)) return 'Review';
  if (/\b(vs|versus|compare|comparison|which is better)\b/.test(text)) return 'Comparison';
  if (/\b(demo|walkthrough|product tour)\b/.test(text)) return 'Product Demo';
  if (/\b(interview|conversation|podcast|with .*)\b/.test(text)) return 'Interview';
  if (/\b(story|journey|how i|behind the scenes)\b/.test(text)) return 'Storytelling';
  if (/\b(tutorial|how to|step by step|guide)\b/.test(text)) return 'Tutorial';
  return 'Educational';
}

function getTopicCategory(text: string): TopicMetric['category'] {
  return topicSignals.find(([, pattern]) => pattern.test(text))?.[0] ?? 'topic';
}

function classificationWeight(classification: string) {
  if (classification === 'buyer_intent') return 100;
  if (classification === 'high_intent') return 75;
  if (classification === 'warm_lead') return 35;
  if (classification === 'negative') return -20;
  return 5;
}

function getPeriodStart(daysAgo: number) {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(0, 0, 0, 0);
  return date;
}

function emptyResponse(workspaceId: string) {
  return {
    workspaceId,
    summary: {
      videosAnalyzed: 0,
      totalRevenue: 0,
      totalOpportunities: 0,
      buyerIntent: 0,
      averageRevenuePerThousandViews: 0,
      averageOpportunityDensity: 0,
      channelOpportunityScore: 0,
    },
    outliers: [],
    audienceOutliers: [],
    topics: [],
    formats: [],
    revenueDensity: [],
    velocity: [],
    emergingDemand: [],
    channelScores: [],
    creators: [],
    clusters: [],
    forecasts: [],
    journeys: [],
    homepage: {
      topRevenueVideos: [],
      topOpportunityVideos: [],
      emergingTopics: [],
      valuableAudienceSegments: [],
      highQualityCreators: [],
      urgentOpportunities: [],
    },
    timestamp: new Date().toISOString(),
  };
}

export async function getAdvancedIntelligence(workspaceId: string) {
  const workspace = await prisma.workspace.findFirst({
    where: { OR: [{ id: workspaceId }, { slug: workspaceId }] },
    select: { id: true, slug: true },
  });

  if (!workspace) return null;

  const [
    contents,
    comments,
    profiles,
    conversions,
    sources,
  ] = await Promise.all([
    prisma.content.findMany({
      where: { workspaceId: workspace.id },
      include: { attributions: { where: { attributionRun: { status: 'COMPLETED' } } } },
      orderBy: { publishedAt: 'desc' },
      take: 500,
    }),
    prisma.youTubeComment.findMany({
      where: { workspaceId: workspace.id },
      include: {
        content: true,
        buyerDetectionAnalysis: true,
      },
      orderBy: { publishedAt: 'desc' },
      take: 5000,
    }),
    prisma.buyerDetectionProfile.findMany({
      where: { workspaceId: workspace.id },
      orderBy: [{ leadScore: 'desc' }, { latestCommentAt: 'desc' }],
      take: 500,
    }),
    prisma.conversion.findMany({
      where: { journey: { visitor: { workspaceId: workspace.id } } },
      include: {
        journey: { include: { visitor: { include: { identityNodes: true, customer: true } } } },
        touches: { include: { content: true, keyword: true }, orderBy: { touchSequence: 'asc' } },
      },
      orderBy: { occurredAt: 'desc' },
      take: 200,
    }),
    prisma.contentSource.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  if (contents.length === 0) return emptyResponse(workspace.id);

  const commentsByContent = new Map<string, typeof comments>();
  for (const comment of comments) {
    const group = commentsByContent.get(comment.contentId) ?? [];
    group.push(comment);
    commentsByContent.set(comment.contentId, group);
  }

  const videoMetrics: VideoMetric[] = contents.map((content) => {
    const contentComments = commentsByContent.get(content.id) ?? [];
    const analyses = contentComments.map((comment) => comment.buyerDetectionAnalysis).filter(Boolean);
    const count = (classification: Classification) =>
      analyses.filter((analysis) => analysis?.classification === classification).length;
    const buyerIntent = count('buyer_intent');
    const highIntent = count('high_intent');
    const warmLeads = count('warm_lead');
    const negative = count('negative');
    const opportunities = buyerIntent + highIntent + warmLeads;
    const revenue = content.attributions.reduce((sum, attribution) => sum + toNumber(attribution.revenueUsd), 0);
    const views = toNumber(content.viewCount);
    const topic = inferTopic(`${content.title} ${content.description ?? ''} ${contentComments.slice(0, 10).map((comment) => comment.textOriginal).join(' ')}`);
    const latestActivityAt = contentComments[0]?.publishedAt ?? content.lastSyncedAt ?? content.publishedAt;

    return {
      contentId: content.id,
      videoId: content.externalId,
      title: content.title,
      platform: content.platform.toLowerCase(),
      channelTitle: content.channelTitle,
      topic,
      format: inferFormat(content.title, content.description ?? ''),
      views,
      commentsReported: toNumber(content.commentCount),
      syncedComments: contentComments.length,
      opportunities,
      buyerIntent,
      highIntent,
      warmLeads,
      negative,
      revenue,
      revenuePerThousandViews: ratePerThousand(revenue, views),
      opportunitiesPerThousandViews: ratePerThousand(opportunities, views),
      buyerIntentPerThousandViews: ratePerThousand(buyerIntent, views),
      commentToOpportunityRate: percent(opportunities, contentComments.length || toNumber(content.commentCount)),
      latestActivityAt,
      publishedAt: content.publishedAt,
    };
  });

  const totalRevenue = videoMetrics.reduce((sum, metric) => sum + metric.revenue, 0);
  const totalOpportunities = videoMetrics.reduce((sum, metric) => sum + metric.opportunities, 0);
  const totalBuyerIntent = videoMetrics.reduce((sum, metric) => sum + metric.buyerIntent, 0);
  const revenueDensityValues = videoMetrics.map((metric) => metric.revenuePerThousandViews);
  const opportunityDensityValues = videoMetrics.map((metric) => metric.opportunitiesPerThousandViews);
  const buyerDensityValues = videoMetrics.map((metric) => metric.buyerIntentPerThousandViews);
  const revenueValues = videoMetrics.map((metric) => metric.revenue);
  const opportunityValues = videoMetrics.map((metric) => metric.opportunities);
  const commentConversionValues = videoMetrics.map((metric) => metric.commentToOpportunityRate);

  const outliers = videoMetrics
    .flatMap((metric) => {
      const scores = [
        ['Revenue attribution', metric.revenue, revenueValues],
        ['Opportunity count', metric.opportunities, opportunityValues],
        ['Buyer intent count', metric.buyerIntent, videoMetrics.map((item) => item.buyerIntent)],
        ['Revenue per 1,000 views', metric.revenuePerThousandViews, revenueDensityValues],
        ['Opportunities per 1,000 views', metric.opportunitiesPerThousandViews, opportunityDensityValues],
        ['Buyer intents per 1,000 views', metric.buyerIntentPerThousandViews, buyerDensityValues],
        ['Comment-to-opportunity conversion rate', metric.commentToOpportunityRate, commentConversionValues],
      ] as const;

      return scores
        .map(([metricName, value, values]) => {
          const score = zScore(value, values);
          return {
            id: `${metric.contentId}:${metricName}`,
            contentId: metric.contentId,
            videoId: metric.videoId,
            title: metric.title,
            metric: metricName,
            value: round(value, metricName.includes('rate') ? 4 : 2),
            baseline: round(average(values), metricName.includes('rate') ? 4 : 2),
            outlierScore: round(score),
            comparison: {
              channelAverage: round(average(values), 2),
              creatorAverage: round(average(values), 2),
              topicAverage: round(average(videoMetrics.filter((item) => item.topic === metric.topic).map((item) => item.revenuePerThousandViews)), 2),
              historicalAverage: round(average(values), 2),
            },
            severity: score >= 2 ? 'critical' : score >= 1 ? 'high' : 'watch',
            reason: `${metric.title} is ${round(score)} standard deviations above baseline for ${metricName.toLowerCase()}.`,
          };
        })
        .filter((item) => item.outlierScore >= 0.75);
    })
    .sort((a, b) => b.outlierScore - a.outlierScore)
    .slice(0, 25);

  const audienceOutliers = profiles
    .map((profile) => {
      const authoredComments = comments.filter((comment) => comment.authorChannelId === profile.authorChannelId);
      const uniqueVideos = new Set(authoredComments.map((comment) => comment.contentId)).size;
      const recentComments = authoredComments.filter((comment) => comment.publishedAt >= getPeriodStart(14)).length;
      const olderComments = authoredComments.filter((comment) => comment.publishedAt < getPeriodStart(14) && comment.publishedAt >= getPeriodStart(60)).length;
      const engagementVelocity = round(recentComments / Math.max(olderComments / 3, 1));
      const opportunityScore = Math.max(
        profile.leadScore,
        profile.buyerIntentComments * 100 + profile.highIntentComments * 70 + profile.warmLeadComments * 35 + uniqueVideos * 8,
      );

      return {
        authorChannelId: profile.authorChannelId,
        authorDisplayName: profile.authorDisplayName,
        authorProfileImageUrl: profile.authorProfileImageUrl,
        opportunityScore: Math.min(100, Math.round(opportunityScore)),
        totalComments: profile.totalComments,
        uniqueVideos,
        buyerIntentComments: profile.buyerIntentComments,
        highIntentComments: profile.highIntentComments,
        warmLeadComments: profile.warmLeadComments,
        latestCommentAt: profile.latestCommentAt?.toISOString() ?? null,
        engagementVelocity,
        tags: [
          profile.totalComments >= 3 ? 'Repeat commenter' : null,
          profile.buyerIntentComments > 0 ? 'Buyer intent' : null,
          profile.highIntentComments > 0 ? 'High intent' : null,
          uniqueVideos >= 2 ? 'Cross-video audience' : null,
          engagementVelocity > 1.5 ? 'Increasing velocity' : null,
          profile.isVerifiedCustomer ? 'Verified customer' : null,
        ].filter(Boolean),
        activityTimeline: authoredComments.slice(0, 10).map((comment) => ({
          at: comment.publishedAt.toISOString(),
          videoTitle: comment.content.title,
          text: comment.textOriginal,
          classification: comment.buyerDetectionAnalysis?.classification ?? 'neutral',
          leadScore: comment.buyerDetectionAnalysis?.leadScore ?? 0,
        })),
      };
    })
    .sort((a, b) => b.opportunityScore - a.opportunityScore)
    .slice(0, 50);

  const currentStart = getPeriodStart(14);
  const previousStart = getPeriodStart(28);
  const topicMap = new Map<string, TopicMetric>();
  for (const comment of comments) {
    const text = comment.textOriginal;
    const tokens = tokenize(text).slice(0, 5);
    for (const token of tokens) {
      const existing = topicMap.get(token) ?? {
        topic: token,
        volume: 0,
        previousVolume: 0,
        acceleration: 0,
        opportunityValue: 0,
        revenueInfluence: 0,
        examples: [],
        category: getTopicCategory(text),
      };
      if (comment.publishedAt >= currentStart) existing.volume++;
      if (comment.publishedAt >= previousStart && comment.publishedAt < currentStart) existing.previousVolume++;
      existing.opportunityValue += classificationWeight(comment.buyerDetectionAnalysis?.classification ?? 'neutral');
      existing.revenueInfluence += videoMetrics.find((metric) => metric.contentId === comment.contentId)?.revenue ?? 0;
      if (existing.examples.length < 3) existing.examples.push(text);
      topicMap.set(token, existing);
    }
  }

  const topics = Array.from(topicMap.values())
    .map((topic) => ({
      ...topic,
      acceleration: round((topic.volume + 1) / (topic.previousVolume + 1)),
      opportunityValue: Math.max(0, Math.round(topic.opportunityValue)),
      revenueInfluence: round(topic.revenueInfluence),
    }))
    .filter((topic) => topic.volume + topic.previousVolume > 0)
    .sort((a, b) => b.acceleration - a.acceleration || b.opportunityValue - a.opportunityValue)
    .slice(0, 40);

  const formatGroups = new Map<string, VideoMetric[]>();
  for (const metric of videoMetrics) {
    const group = formatGroups.get(metric.format) ?? [];
    group.push(metric);
    formatGroups.set(metric.format, group);
  }
  const formats = Array.from(formatGroups.entries())
    .map(([format, group]) => {
      const views = group.reduce((sum, metric) => sum + metric.views, 0);
      const revenue = group.reduce((sum, metric) => sum + metric.revenue, 0);
      const opportunities = group.reduce((sum, metric) => sum + metric.opportunities, 0);
      const buyerIntent = group.reduce((sum, metric) => sum + metric.buyerIntent, 0);
      const syncedComments = group.reduce((sum, metric) => sum + metric.syncedComments, 0);
      return {
        format,
        videos: group.length,
        revenue,
        opportunities,
        buyerIntent,
        commentQuality: round(opportunities / Math.max(syncedComments, 1) * 100),
        revenuePerThousandViews: ratePerThousand(revenue, views),
        opportunityDensity: ratePerThousand(opportunities, views),
      };
    })
    .sort((a, b) => b.revenuePerThousandViews - a.revenuePerThousandViews);

  const revenueDensity = videoMetrics
    .map((metric) => ({
      contentId: metric.contentId,
      videoId: metric.videoId,
      title: metric.title,
      topic: metric.topic,
      format: metric.format,
      channelTitle: metric.channelTitle,
      views: metric.views,
      comments: metric.syncedComments || metric.commentsReported,
      revenue: metric.revenue,
      opportunities: metric.opportunities,
      buyerIntent: metric.buyerIntent,
      qualifiedLeads: metric.buyerIntent + metric.highIntent,
      revenuePerThousandViews: metric.revenuePerThousandViews,
      opportunitiesPerThousandViews: metric.opportunitiesPerThousandViews,
      buyerIntentPerThousandViews: metric.buyerIntentPerThousandViews,
      qualifiedLeadsPerThousandViews: ratePerThousand(metric.buyerIntent + metric.highIntent, metric.views),
      revenuePerComment: round(metric.revenue / Math.max(metric.syncedComments || metric.commentsReported, 1)),
      revenuePerEngagement: round(metric.revenue / Math.max(metric.syncedComments + metric.opportunities, 1)),
    }))
    .sort((a, b) => b.revenuePerThousandViews - a.revenuePerThousandViews);

  const velocity = videoMetrics
    .map((metric) => {
      const recent = (commentsByContent.get(metric.contentId) ?? []).filter((comment) => comment.publishedAt >= getPeriodStart(7));
      const previous = (commentsByContent.get(metric.contentId) ?? []).filter((comment) => comment.publishedAt < getPeriodStart(7) && comment.publishedAt >= getPeriodStart(14));
      const recentOpps = recent.filter((comment) => ['buyer_intent', 'high_intent', 'warm_lead'].includes(comment.buyerDetectionAnalysis?.classification ?? '')).length;
      const previousOpps = previous.filter((comment) => ['buyer_intent', 'high_intent', 'warm_lead'].includes(comment.buyerDetectionAnalysis?.classification ?? '')).length;
      return {
        contentId: metric.contentId,
        videoId: metric.videoId,
        title: metric.title,
        dailyVelocity: round(recentOpps / 7),
        weeklyVelocity: recentOpps,
        monthlyVelocity: Math.round(metric.opportunities),
        opportunityGrowthRate: round((recentOpps + 1) / (previousOpps + 1)),
        buyerIntentGrowthRate: round((recent.filter((comment) => comment.buyerDetectionAnalysis?.classification === 'buyer_intent').length + 1) / (previous.filter((comment) => comment.buyerDetectionAnalysis?.classification === 'buyer_intent').length + 1)),
        revenueGrowthRate: metric.revenue > 0 ? 1 : 0,
        leadGrowthRate: round((recentOpps + 1) / (previousOpps + 1)),
        topicGrowthRate: round((topics.find((topic) => topic.topic === metric.topic)?.acceleration ?? 1)),
      };
    })
    .sort((a, b) => b.opportunityGrowthRate - a.opportunityGrowthRate)
    .slice(0, 25);

  const clusters: ClusterMetric[] = clusterRules
    .map((rule) => {
      const matching = comments.filter((comment) => rule.pattern.test(comment.textOriginal));
      const recent = matching.filter((comment) => comment.publishedAt >= getPeriodStart(14)).length;
      const previous = matching.filter((comment) => comment.publishedAt >= getPeriodStart(28) && comment.publishedAt < getPeriodStart(14)).length;
      return {
        id: rule.id,
        label: rule.label,
        size: matching.length,
        growthRate: round((recent + 1) / (previous + 1)),
        opportunityValue: Math.max(0, Math.round(matching.reduce((sum, comment) => sum + classificationWeight(comment.buyerDetectionAnalysis?.classification ?? 'neutral'), 0))),
        revenueInfluence: round(matching.reduce((sum, comment) => sum + (videoMetrics.find((metric) => metric.contentId === comment.contentId)?.revenue ?? 0), 0)),
        sampleComments: matching.slice(0, 8).map((comment) => ({
          id: comment.id,
          authorDisplayName: comment.authorDisplayName,
          text: comment.textOriginal,
          publishedAt: comment.publishedAt.toISOString(),
          videoTitle: comment.content.title,
        })),
      };
    })
    .filter((cluster) => cluster.size > 0)
    .sort((a, b) => b.opportunityValue - a.opportunityValue);

  const channelGroups = new Map<string, VideoMetric[]>();
  for (const metric of videoMetrics) {
    const key = metric.channelTitle ?? sources.find((source) => source.platform === 'YOUTUBE')?.displayName ?? 'Unknown Channel';
    const group = channelGroups.get(key) ?? [];
    group.push(metric);
    channelGroups.set(key, group);
  }
  const channelScores = Array.from(channelGroups.entries())
    .map(([channel, group]) => {
      const views = group.reduce((sum, metric) => sum + metric.views, 0);
      const revenue = group.reduce((sum, metric) => sum + metric.revenue, 0);
      const opportunities = group.reduce((sum, metric) => sum + metric.opportunities, 0);
      const buyerIntent = group.reduce((sum, metric) => sum + metric.buyerIntent, 0);
      const audienceQuality = average(group.map((metric) => metric.commentToOpportunityRate)) * 100;
      const score = Math.min(100, Math.round(
        ratePerThousand(revenue, views) * 0.35 +
        ratePerThousand(opportunities, views) * 8 +
        ratePerThousand(buyerIntent, views) * 12 +
        audienceQuality * 0.25 +
        Math.min(100, opportunities * 10),
      ));
      return {
        channel,
        videos: group.length,
        score,
        revenueDensity: ratePerThousand(revenue, views),
        opportunityDensity: ratePerThousand(opportunities, views),
        buyerIntentDensity: ratePerThousand(buyerIntent, views),
        audienceQuality: round(audienceQuality),
        engagementQuality: round(average(group.map((metric) => metric.commentToOpportunityRate)) * 100),
        conversionEfficiency: round(percent(opportunities, group.reduce((sum, metric) => sum + metric.syncedComments, 0)) * 100),
      };
    })
    .sort((a, b) => b.score - a.score);

  const creators = channelScores.map((channel) => ({
    creator: channel.channel,
    niche: videoMetrics.find((metric) => metric.channelTitle === channel.channel)?.topic ?? 'general',
    audienceQuality: channel.audienceQuality,
    revenueDensity: channel.revenueDensity,
    opportunityDensity: channel.opportunityDensity,
    buyerIntentDensity: channel.buyerIntentDensity,
    growthVelocity: round(average(velocity.map((item) => item.opportunityGrowthRate))),
    score: channel.score,
  }));

  const forecasts = videoMetrics
    .map((metric) => {
      const videoVelocity = velocity.find((item) => item.contentId === metric.contentId);
      const weeklyOpportunityVelocity = videoVelocity?.weeklyVelocity ?? 0;
      const baselineOpportunity = Math.max(metric.opportunities, weeklyOpportunityVelocity);
      const confidence = Math.min(0.92, 0.45 + Math.min(metric.syncedComments, 100) / 250 + (metric.revenue > 0 ? 0.15 : 0));
      return {
        contentId: metric.contentId,
        videoId: metric.videoId,
        title: metric.title,
        forecastWindowDays: 30,
        futureOpportunityVolume: Math.round(baselineOpportunity + weeklyOpportunityVelocity * 4),
        futureBuyerIntentVolume: Math.round(metric.buyerIntent + (videoVelocity?.buyerIntentGrowthRate ?? 1)),
        futureRevenueAttribution: round(metric.revenue * (1 + Math.min(videoVelocity?.opportunityGrowthRate ?? 0, 3) * 0.15)),
        futureTopicGrowth: round(topics.find((topic) => topic.topic === metric.topic)?.acceleration ?? 1),
        futureContentPerformance: Math.min(100, Math.round(metric.revenuePerThousandViews + metric.opportunitiesPerThousandViews * 10)),
        confidence: round(confidence, 2),
        range: {
          low: Math.round((baselineOpportunity + weeklyOpportunityVelocity * 4) * 0.7),
          high: Math.round((baselineOpportunity + weeklyOpportunityVelocity * 4) * 1.35 + 1),
        },
      };
    })
    .sort((a, b) => b.futureContentPerformance - a.futureContentPerformance)
    .slice(0, 25);

  const journeys = conversions.map((conversion) => {
    const touches = conversion.touches.map((touch) => ({
      type: touch.platform.toLowerCase(),
      contentId: touch.contentId,
      title: touch.content?.title ?? touch.keyword?.keyword ?? touch.platform.toLowerCase(),
      occurredAt: touch.touchedAt.toISOString(),
      sequence: touch.touchSequence,
    }));
    return {
      conversionId: conversion.id,
      customerName: conversion.journey.visitor.customer?.name ?? conversion.journey.visitor.identityNodes[0]?.value ?? 'Unknown visitor',
      revenueUsd: toNumber(conversion.revenueUsd),
      eventType: conversion.eventType,
      occurredAt: conversion.occurredAt.toISOString(),
      timeToConversionHours: conversion.touches.length
        ? round((conversion.occurredAt.getTime() - conversion.touches[0].touchedAt.getTime()) / 36e5)
        : 0,
      firstTouchAttribution: touches[0] ?? null,
      lastTouchAttribution: touches.at(-1) ?? null,
      multiTouchAttribution: touches,
      reconstructedTimeline: [
        ...touches,
        {
          type: 'conversion',
          contentId: null,
          title: conversion.eventType,
          occurredAt: conversion.occurredAt.toISOString(),
          sequence: touches.length + 1,
        },
      ],
    };
  });

  const summary = {
    videosAnalyzed: videoMetrics.length,
    totalRevenue: round(totalRevenue),
    totalOpportunities,
    buyerIntent: totalBuyerIntent,
    averageRevenuePerThousandViews: round(average(revenueDensityValues)),
    averageOpportunityDensity: round(average(opportunityDensityValues)),
    channelOpportunityScore: channelScores[0]?.score ?? 0,
  };

  return {
    workspaceId: workspace.id,
    summary,
    outliers,
    audienceOutliers,
    topics,
    formats,
    revenueDensity,
    velocity,
    emergingDemand: topics.slice(0, 20),
    channelScores,
    creators,
    clusters,
    forecasts,
    journeys,
    homepage: {
      topRevenueVideos: revenueDensity.slice().sort((a, b) => b.revenue - a.revenue).slice(0, 5),
      topOpportunityVideos: revenueDensity.slice().sort((a, b) => b.opportunities - a.opportunities).slice(0, 5),
      emergingTopics: topics.slice(0, 6),
      valuableAudienceSegments: audienceOutliers.slice(0, 6),
      highQualityCreators: creators.slice(0, 6),
      urgentOpportunities: [...outliers.slice(0, 3), ...clusters.slice(0, 3)].slice(0, 6),
    },
    timestamp: new Date().toISOString(),
  };
}
