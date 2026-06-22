/**
 * Rich demo seed — populates the overview dashboard with realistic data so you
 * can see how it looks "full". Writes through the REAL pipeline (Postgres
 * conversions/touches + ClickHouse click/page_view events), not hardcoded UI
 * values, so every widget (KPIs, sales chart, campaign chart, funnel, traffic
 * sources, and the geo globe) is driven by actual queries.
 *
 *   npm run seed:demo            (from apps/backend)
 *
 * Idempotent: it clears prior journeys/conversions/visitors for the demo
 * workspace before regenerating. ClickHouse is optional — if it's not running
 * the Postgres data still powers most of the dashboard and the seed continues.
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { prisma } from 'track1on1-db';
import { insertEvents } from 'track1on1-clickhouse';
import type { ClickHouseAnalyticsEvent } from 'track1on1-types';

// Which workspace to fill. Pass DEMO_WORKSPACE_SLUG=... (the slug shown in the
// dashboard's workspace switcher) or the first CLI arg; defaults to 'acme'.
const WORKSPACE_SLUG = process.env.DEMO_WORKSPACE_SLUG ?? process.argv[2] ?? 'acme';
const DAYS = Number(process.env.DEMO_DAYS ?? 365); // full year → 12 months of campaign bars

// Country mix for the globe (ISO-2 → relative weight).
const COUNTRY_WEIGHTS: Array<[string, number]> = [
  ['US', 34], ['IN', 12], ['GB', 9], ['CA', 7], ['AU', 5], ['DE', 5],
  ['BR', 4], ['FR', 3], ['NL', 3], ['SG', 2], ['AE', 2], ['ZA', 2],
  ['JP', 2], ['MX', 2], ['ES', 2], ['IT', 2], ['SE', 1], ['NG', 1],
  ['ID', 1], ['PH', 1],
];

const DEMO_VIDEOS = [
  { externalId: 'VSoyTVWfAsw', title: 'How To Price To Make The Most Money', channelTitle: 'Alex Hormozi', durationSec: 706, thumbnailUrl: 'https://i.ytimg.com/vi/VSoyTVWfAsw/hqdefault.jpg' },
  { externalId: '4hjiRmgmHiU', title: '7 Strategies To Make Your First $100,000 as a BEGINNER', channelTitle: 'Y Combinator', durationSec: 1066, thumbnailUrl: 'https://i.ytimg.com/vi/4hjiRmgmHiU/hqdefault.jpg' },
  { externalId: 'FTCzCcP-W5M', title: 'Starting a Consulting Business? Focus on these 3 Things', channelTitle: 'Consulting Business School', durationSec: 801, thumbnailUrl: 'https://i.ytimg.com/vi/FTCzCcP-W5M/hqdefault.jpg' },
  { externalId: 'dExUbZQ9b1k', title: 'The Content System That Prints Clients', channelTitle: 'Track 1ON1', durationSec: 540, thumbnailUrl: 'https://i.ytimg.com/vi/dExUbZQ9b1k/hqdefault.jpg' },
];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function weightedCountry(): string {
  const total = COUNTRY_WEIGHTS.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [code, w] of COUNTRY_WEIGHTS) {
    r -= w;
    if (r <= 0) return code;
  }
  return 'US';
}

/** Growth + weekly-seasonality multiplier for day `i` (0 = oldest). */
function dayWeight(i: number, date: Date): number {
  const growth = 0.55 + (i / DAYS) * 0.9; // ramps up over time
  const dow = date.getDay();
  const weekend = dow === 0 || dow === 6 ? 1.25 : 1;
  const noise = 0.8 + Math.random() * 0.5;
  return growth * weekend * noise;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function chunkedCreateMany(model: any, rows: unknown[], size = 2000) {
  for (let i = 0; i < rows.length; i += size) {
    await model.createMany({ data: rows.slice(i, i + size) });
  }
}

/* ----------------------- Buyer-detection comment seed ---------------------- */

const FIRST = ['Daniel', 'Maya', 'Liam', 'Sofia', 'Noah', 'Ava', 'Ethan', 'Isla', 'Lucas', 'Mia', 'Kofi', 'Amara', 'Diego', 'Chloe', 'Omar', 'Priya', 'Marcus', 'Lena', 'Tariq', 'Nina', 'Jamal', 'Elena', 'Ravi', 'Zoe', 'Hugo'];
const LAST = ['Kwame', 'Chen', 'Okafor', 'Garcia', 'Smith', 'Patel', 'Nguyen', 'Rossi', 'Khan', 'Silva', 'Mensah', 'Kim', 'Lopez', 'Ahmed', 'Dubois', 'Cohen', 'Mbeki', 'Ivanov', 'Reyes', 'Haddad'];

type CommentKind = 'buyer' | 'high' | 'question' | 'objection' | 'praise' | 'neutral' | 'spam';

const KIND_DEFS: Record<CommentKind, {
  weight: number;
  classification: string;
  intent: string;
  sentiment: string;
  score: [number, number];
  prob: number;
  keywords: string[];
  reasoning: string[];
  texts: string[];
}> = {
  buyer: {
    weight: 7, classification: 'buyer_intent', intent: 'wants_to_buy', sentiment: 'positive', score: [82, 98], prob: 0.88,
    keywords: ['price question', 'urgency signal', 'existing revenue', 'qualified audience'],
    reasoning: ['Explicit purchase intent', 'Asked about availability and price'],
    texts: [
      "Bro this is insane, I've been looking for exactly this. How much is your program? Is there still spots available? I have a 50k channel and already making some sales but nothing consistent like this",
      'Okay I\'m sold — where do I sign up? Ready to start today.',
      'Take my money 😭 how do I join? Need this for my agency now.',
    ],
  },
  high: {
    weight: 10, classification: 'high_intent', intent: 'asking_price', sentiment: 'positive', score: [66, 88], prob: 0.7,
    keywords: ['pricing', 'booking', 'link ask'],
    reasoning: ['Pricing inquiry', 'Requested a booking link'],
    texts: [
      "What's the pricing on this? Do you have a link to book a call?",
      'Is there a way to work with you 1:1? What does it cost?',
      'Do you offer this as a done-for-you service? How do I get details?',
    ],
  },
  question: {
    weight: 18, classification: 'warm_lead', intent: 'looking_for_alternative', sentiment: 'neutral', score: [44, 70], prob: 0.45,
    keywords: ['comparison', 'feature ask', 'beginner'],
    reasoning: ['Evaluating options', 'Asked a clarifying question'],
    texts: [
      'How does this compare to other programs? Is there a free version?',
      "Does this work if I'm just starting out with no audience?",
      'Curious how long until you usually see results with this?',
    ],
  },
  objection: {
    weight: 8, classification: 'negative', intent: 'complaint', sentiment: 'negative', score: [8, 28], prob: 0.08,
    keywords: ['price objection', 'skepticism'],
    reasoning: ['Expressed doubt', 'Raised a price objection'],
    texts: [
      "Seems overpriced tbh, tried something like this and it didn't work.",
      'Everyone says this but nobody shows real proof.',
      'Feels like hype, not sure it works for everyone.',
    ],
  },
  praise: {
    weight: 24, classification: 'warm_lead', intent: 'general_discussion', sentiment: 'positive', score: [34, 60], prob: 0.35,
    keywords: ['positive sentiment', 'engaged'],
    reasoning: ['Positive engagement', 'Praised the content'],
    texts: [
      'This was super helpful, thank you for sharing 🙏',
      "Best video on this topic I've seen — subscribed!",
      'Love the breakdown, exactly what I needed to hear.',
    ],
  },
  neutral: {
    weight: 26, classification: 'neutral', intent: 'general_discussion', sentiment: 'neutral', score: [12, 35], prob: 0.15,
    keywords: ['general'],
    reasoning: ['General comment'],
    texts: ['Great video, learned a lot.', 'Interesting perspective.', 'Thanks for the content.'],
  },
  spam: {
    weight: 7, classification: 'neutral', intent: 'spam', sentiment: 'neutral', score: [1, 10], prob: 0.02,
    keywords: ['spam'],
    reasoning: ['Promotional / spam'],
    texts: ['Check out my channel for free money!!! 🔥🔥', 'DM me to make $5000/day, click the link', 'First!! follow me back'],
  },
};

const KIND_BAG: CommentKind[] = (Object.keys(KIND_DEFS) as CommentKind[]).flatMap((k) =>
  Array<CommentKind>(KIND_DEFS[k].weight).fill(k),
);

const randInt = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const OUTREACH_BAG = ['new', 'new', 'new', 'new', 'reviewed', 'reviewed', 'contacted', 'qualified', 'won', 'lost'];

async function main() {
  console.log('Seeding rich demo data into workspace…');

  const workspace =
    (await prisma.workspace.findUnique({ where: { slug: WORKSPACE_SLUG } })) ??
    (await prisma.workspace.create({ data: { slug: WORKSPACE_SLUG, name: 'Track 1on1 Workspace' } }));

  // Content (videos) — reuse existing, else create the demo set.
  let content = await prisma.content.findMany({ where: { workspaceId: workspace.id } });
  if (content.length === 0) {
    for (const v of DEMO_VIDEOS) {
      await prisma.content.create({
        data: {
          workspaceId: workspace.id,
          platform: 'YOUTUBE',
          externalId: v.externalId,
          title: v.title,
          description: 'Demo content',
          url: `https://youtube.com/watch?v=${v.externalId}`,
          thumbnailUrl: v.thumbnailUrl,
          durationSec: v.durationSec,
          channelTitle: v.channelTitle,
          viewCount: BigInt(Math.floor(20000 + Math.random() * 200000)),
          publishedAt: new Date(Date.now() - 200 * 86400000),
        },
      });
    }
    content = await prisma.content.findMany({ where: { workspaceId: workspace.id } });
  }

  // One smart link per content (find-or-create).
  const smartLinks: { id: string; contentId: string | null }[] = [];
  for (const c of content) {
    const existing = await prisma.smartLink.findFirst({ where: { workspaceId: workspace.id, contentId: c.id } });
    if (existing) {
      smartLinks.push({ id: existing.id, contentId: existing.contentId });
    } else {
      const sl = await prisma.smartLink.create({
        data: {
          workspaceId: workspace.id,
          contentId: c.id,
          slug: `demo-${c.externalId}-${randomUUID().slice(0, 6)}`,
          destination: 'https://track1on1.com/offer',
        },
      });
      smartLinks.push({ id: sl.id, contentId: sl.contentId });
    }
  }

  // Wipe prior generated journey/conversion data for a clean re-run.
  await prisma.conversionTouch.deleteMany({ where: { conversion: { journey: { visitor: { workspaceId: workspace.id } } } } });
  await prisma.conversion.deleteMany({ where: { journey: { visitor: { workspaceId: workspace.id } } } });
  await prisma.journey.deleteMany({ where: { visitor: { workspaceId: workspace.id } } });
  await prisma.customer.deleteMany({ where: { workspaceId: workspace.id } });
  await prisma.visitor.deleteMany({ where: { workspaceId: workspace.id } });

  const visitors: unknown[] = [];
  const journeys: unknown[] = [];
  const conversions: unknown[] = [];
  const touches: unknown[] = [];
  const events: ClickHouseAnalyticsEvent[] = [];

  const today = new Date();
  today.setHours(12, 0, 0, 0);

  let totalRevenue = 0;
  let totalConversions = 0;

  for (let i = 0; i < DAYS; i++) {
    const date = new Date(today.getTime() - (DAYS - 1 - i) * 86400000);
    const w = dayWeight(i, date);

    const purchases = Math.round(4 * w);
    const bookings = Math.round(9 * w);
    const forms = Math.round(16 * w);
    const clicks = Math.round(140 * w);

    // ---- Postgres conversions (purchase / call_booked / form_submit) ----
    const makeConversion = (eventType: string, revenue: number | null) => {
      const visitorId = randomUUID();
      const journeyId = randomUUID();
      const conversionId = randomUUID();
      const occurredAt = new Date(date.getTime() + Math.random() * 86400000 - 43200000);
      visitors.push({ id: visitorId, workspaceId: workspace.id });
      journeys.push({ id: journeyId, visitorId });
      conversions.push({ id: conversionId, journeyId, eventType, revenueUsd: revenue, occurredAt, sourceProvider: eventType === 'purchase' ? pick(['stripe', 'kajabi']) : 'calendly' });
      const c = pick(content);
      touches.push({ id: randomUUID(), conversionId, contentId: c.id, platform: 'YOUTUBE', touchedAt: occurredAt, touchSequence: 1 });
      totalConversions++;
    };

    for (let p = 0; p < purchases; p++) {
      const rev = Math.round((60 + Math.random() * 720) * 100) / 100;
      totalRevenue += rev;
      makeConversion('purchase', rev);
    }
    for (let b = 0; b < bookings; b++) makeConversion('call_booked', null);
    for (let f = 0; f < forms; f++) makeConversion('form_submit', null);

    // ---- ClickHouse click + page_view events (drive funnel top + globe) ----
    for (let k = 0; k < clicks; k++) {
      const sl = pick(smartLinks);
      const occurred = new Date(date.getTime() + Math.random() * 86400000 - 43200000);
      const isClick = Math.random() < 0.7;
      events.push({
        event_id: randomUUID(),
        workspace_id: workspace.id,
        visitor_id: randomUUID(),
        session_id: randomUUID(),
        journey_id: randomUUID(),
        content_id: sl.contentId ?? undefined,
        smart_link_id: isClick ? sl.id : undefined,
        event_type: isClick ? 'click' : 'page_view',
        platform: 'youtube',
        country: weightedCountry(),
        occurred_at: occurred.toISOString(),
      });
    }
  }

  console.log(`Generated ${conversions.length} conversions, ${events.length} CH events. Writing…`);

  await chunkedCreateMany(prisma.visitor, visitors);
  await chunkedCreateMany(prisma.journey, journeys);
  await chunkedCreateMany(prisma.conversion, conversions);
  await chunkedCreateMany(prisma.conversionTouch, touches);

  try {
    for (let i = 0; i < events.length; i += 5000) {
      await insertEvents(events.slice(i, i + 5000));
    }
    console.log(`Inserted ${events.length} ClickHouse events.`);
  } catch (err) {
    console.warn('ClickHouse insert skipped (is it running?):', (err as Error).message);
    console.warn('Postgres data still powers KPIs / sales / campaign / traffic sources.');
  }

  // ---- Buyer-detection: analyzed YouTube comments + per-author lead profiles ----
  const bd = await seedBuyerDetection(workspace.id, content);

  console.log('Demo seed complete.');
  console.log(`Workspace: ${workspace.slug} (${workspace.id})`);
  console.log(`~$${Math.round(totalRevenue).toLocaleString()} revenue across ${DAYS} days, ${totalConversions} conversions.`);
  console.log(`${bd.comments} analyzed comments across ${bd.profiles} commenter profiles (Comment Pipeline + Leads).`);
}

/**
 * Generate analyzed YouTube comments + BuyerDetectionAnalysis + per-author
 * BuyerDetectionProfile so the Comment Pipeline and Leads pages populate from
 * the real tables (same path the live analyzer writes to).
 */
async function seedBuyerDetection(
  workspaceId: string,
  content: Array<{ id: string }>,
): Promise<{ comments: number; profiles: number }> {
  if (content.length === 0) return { comments: 0, profiles: 0 };

  // Clean prior buyer-detection data for this workspace (respect FK order).
  await prisma.leadActivity.deleteMany({ where: { profile: { workspaceId } } });
  await prisma.leadVerification.deleteMany({ where: { profile: { workspaceId } } });
  await prisma.leadListMember.deleteMany({ where: { profile: { workspaceId } } });
  await prisma.buyerDetectionAnalysis.deleteMany({ where: { workspaceId } });
  await prisma.youTubeComment.deleteMany({ where: { workspaceId } });
  await prisma.buyerDetectionProfile.deleteMany({ where: { workspaceId } });

  const AUTHORS = 130;
  const now = Date.now();
  const comments: Record<string, unknown>[] = [];
  const analyses: Record<string, unknown>[] = [];
  const profiles: Record<string, unknown>[] = [];

  for (let a = 0; a < AUTHORS; a++) {
    const channelId = `UCdemo${a.toString(36)}${randomUUID().slice(0, 4)}`;
    const name = `${FIRST[a % FIRST.length]} ${LAST[(a * 7) % LAST.length]}`;
    const avatar = `https://i.pravatar.cc/96?u=${channelId}`;
    const n = randInt(1, 4);

    const authorComments: Array<{ kind: CommentKind; score: number; cls: string; intent: string; kws: string[]; reasoning: string[]; at: Date }> = [];

    for (let c = 0; c < n; c++) {
      const kind = KIND_BAG[Math.floor(Math.random() * KIND_BAG.length)];
      const def = KIND_DEFS[kind];
      const score = randInt(def.score[0], def.score[1]);
      const at = new Date(now - randInt(0, 30) * 86400000 - randInt(0, 86400000));
      const text = def.texts[Math.floor(Math.random() * def.texts.length)];
      const commentId = randomUUID();
      const ytId = `yt_${channelId}_${c}`;
      const textHash = `h_${a}_${c}`;
      const likeCount = randInt(0, 120);
      const contentId = content[Math.floor(Math.random() * content.length)].id;

      comments.push({
        id: commentId,
        workspaceId,
        contentId,
        youtubeCommentId: ytId,
        authorChannelId: channelId,
        authorDisplayName: name,
        authorProfileImageUrl: avatar,
        textOriginal: text,
        likeCount,
        publishedAt: at,
        analysisStatus: 'analyzed',
        analysisTextHash: textHash,
      });
      analyses.push({
        id: randomUUID(),
        workspaceId,
        commentId,
        classification: def.classification,
        intent: def.intent,
        buyerProbability: def.prob,
        leadScore: score,
        confidence: 0.6 + Math.random() * 0.35,
        sentiment: def.sentiment,
        urgency: kind === 'buyer' ? randInt(3, 5) : randInt(0, 3),
        commercialInterest: kind === 'buyer' || kind === 'high' ? randInt(3, 5) : randInt(0, 3),
        likelihood: Math.round(score / 10),
        keywords: def.keywords,
        reasoning: def.reasoning,
        modelName: 'demo-seed',
        textHash,
      });
      authorComments.push({ kind, score, cls: def.classification, intent: def.intent, kws: def.keywords, reasoning: def.reasoning, at });
    }

    // aggregate into a profile (best comment drives classification/score)
    const best = authorComments.reduce((m, x) => (x.score > m.score ? x : m), authorComments[0]);
    const latest = authorComments.reduce((m, x) => (x.at > m.at ? x : m), authorComments[0]);
    const composite = Math.min(100, best.score + (authorComments.length - 1) * 4);
    const verified = Math.random() < 0.05;
    profiles.push({
      id: randomUUID(),
      workspaceId,
      authorChannelId: channelId,
      authorDisplayName: name,
      authorProfileImageUrl: avatar,
      totalComments: authorComments.length,
      analyzedComments: authorComments.length,
      buyerIntentComments: authorComments.filter((x) => x.cls === 'buyer_intent').length,
      highIntentComments: authorComments.filter((x) => x.cls === 'high_intent').length,
      warmLeadComments: authorComments.filter((x) => x.cls === 'warm_lead').length,
      negativeComments: authorComments.filter((x) => x.cls === 'negative').length,
      bestClassification: best.cls,
      bestIntent: best.intent,
      buyerProbability: KIND_DEFS[best.kind].prob,
      leadScore: best.score,
      compositeScore: composite,
      confidence: 0.7,
      latestCommentAt: latest.at,
      lastAnalyzedAt: latest.at,
      topKeywords: Array.from(new Set(authorComments.flatMap((x) => x.kws))).slice(0, 4),
      latestReasoning: best.reasoning,
      isVerifiedCustomer: verified,
      verificationSource: verified ? 'stripe' : null,
      outreachStatus: OUTREACH_BAG[Math.floor(Math.random() * OUTREACH_BAG.length)],
    });
  }

  await chunkedCreateMany(prisma.youTubeComment, comments);
  await chunkedCreateMany(prisma.buyerDetectionAnalysis, analyses);
  await chunkedCreateMany(prisma.buyerDetectionProfile, profiles);
  return { comments: comments.length, profiles: profiles.length };
}

main()
  .catch((e) => { console.error('Demo seed failed:', e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
