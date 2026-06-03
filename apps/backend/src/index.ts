import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { prisma } from 'track1on1-db';
import { ClickHouseAnalyticsEvent, Platform } from 'track1on1-types';
import { getYoutubeTimestampHeatmap } from 'track1on1-clickhouse';
import crypto from 'crypto';

import config from './config.js';
import { connectRedis, disconnectRedis } from './redis.js';
import { eventsQueue, dmWebhookQueue, attributionQueue, scoringQueue, closeWorkers } from './queues.js';
import { resolveIdentity } from './identity.js';

const app = new Hono();

function parseTimestampSec(value: string | undefined): number | undefined {
  if (!value) return undefined;

  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;

  return parsed;
}

// Global middleware
app.use(logger());
app.use(cors());

// Health check endpoint
app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    environment: config.NODE_ENV,
  });
});

/**
 * SmartLink high-speed redirect engine.
 * Target execution time: <50ms (with async event processing)
 */
app.get('/l/:workspaceSlug/:linkId', async (c) => {
  const startTime = Date.now();
  const workspaceSlug = c.req.param('workspaceSlug');
  const linkId = c.req.param('linkId');

  try {
    // 1. Fetch redirection target and content source
    const link = await prisma.smartLink.findFirst({
      where: {
        id: linkId,
        workspace: { slug: workspaceSlug },
      },
      include: {
        content: true,
        workspace: true,
      },
    });

    if (!link) {
      return c.text('Link not found', 404);
    }

    // 2. Cookie resolution & identity resolution
    let cookieVid = getCookie(c, 't1o1_vid');
    let canonicalVid: string;

    if (cookieVid) {
      canonicalVid = await resolveIdentity(link.workspaceId, [
        { type: 'COOKIE', value: cookieVid },
      ]);
    } else {
      cookieVid = crypto.randomUUID();
      canonicalVid = await resolveIdentity(link.workspaceId, [
        { type: 'COOKIE', value: cookieVid },
      ]);
    }

    // Set persistent cookie
    setCookie(c, 't1o1_vid', cookieVid, {
      maxAge: 60 * 60 * 24 * 365,
      path: '/',
      httpOnly: true,
      secure: config.NODE_ENV === 'production',
      sameSite: 'Lax',
    });

    // 3. Extract metadata from request
    const userAgent = c.req.header('user-agent') ?? '';
    const utmSource = c.req.query('utm_source') ?? '';
    const utmMedium = c.req.query('utm_medium') ?? '';
    const utmCampaign = c.req.query('utm_campaign') ?? '';
    const utmContent = c.req.query('utm_content') ?? '';
    const keyword = c.req.query('keyword') ?? '';
    const subreddit = c.req.query('subreddit') ?? '';
    const videoId = c.req.query('video_id') ?? link.content?.externalId ?? '';
    const timestampSec = parseTimestampSec(c.req.query('timestamp_sec') ?? c.req.query('t'));

    // Determine platform
    let platform: Platform = 'custom';
    if (link.content) {
      platform = link.content.platform.toLowerCase() as Platform;
    } else if (utmSource) {
      platform = utmSource.toLowerCase() as Platform;
    }

    // 4. Build event for ClickHouse
    const clickEvent: ClickHouseAnalyticsEvent = {
      event_id: crypto.randomUUID(),
      workspace_id: link.workspaceId,
      visitor_id: canonicalVid,
      session_id: crypto.randomUUID(),
      journey_id: crypto.randomUUID(),
      content_id: link.contentId ?? undefined,
      smart_link_id: link.id,
      event_type: 'click',
      platform,
      video_id: platform === 'youtube' && videoId ? videoId : undefined,
      timestamp_sec: platform === 'youtube' ? timestampSec : undefined,
      utm_source: utmSource || undefined,
      utm_medium: utmMedium || undefined,
      utm_campaign: utmCampaign || undefined,
      utm_content: utmContent || undefined,
      keyword: keyword || undefined,
      subreddit: subreddit || undefined,
      user_agent: userAgent || undefined,
      occurred_at: new Date().toISOString(),
    };

    // 5. Queue event ingestion (non-blocking)
    await eventsQueue.add('ingest', { events: [clickEvent] }, { removeOnComplete: true });

    const duration = Date.now() - startTime;
    c.header('X-Redirect-Duration-Ms', duration.toString());

    // 6. Perform redirect
    return c.redirect(link.destination, 302);
  } catch (error) {
    console.error('SmartLink redirect error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * Dashboard API - YouTube timestamp heatmap from ClickHouse materialized view
 */
app.get('/api/workspaces/:workspaceId/youtube/timestamps', async (c) => {
  const workspaceId = c.req.param('workspaceId');
  const videoId = c.req.query('videoId');

  try {
    const rows = await getYoutubeTimestampHeatmap(workspaceId, videoId);

    return c.json({
      workspaceId,
      videoId: videoId ?? null,
      timestamps: rows.map((row) => ({
        videoId: row.video_id,
        timestampSec: row.timestamp_sec,
        minuteBucket: row.minute_bucket,
        clicks: Number(row.clicks),
        conversions: Number(row.conversions),
        revenue: Number(row.revenue),
      })),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('YouTube timestamp heatmap API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * Capture endpoint for YouTube timestamp clicks.
 * Intended for the Chrome extension, embedded player overlay, or timestamp-aware SmartLinks.
 */
app.post('/api/workspaces/:workspaceId/youtube/timestamp-click', async (c) => {
  const workspaceId = c.req.param('workspaceId');

  try {
    const body = await c.req.json() as {
      videoId?: string;
      timestampSec?: number;
      contentId?: string;
      smartLinkId?: string;
      sessionId?: string;
      visitorId?: string;
      revenueUsd?: number;
    };

    if (!body.videoId || typeof body.timestampSec !== 'number' || body.timestampSec < 0) {
      return c.json({ error: 'videoId and timestampSec are required' }, 400);
    }

    const cookieVid = getCookie(c, 't1o1_vid') ?? body.visitorId ?? crypto.randomUUID();
    const canonicalVid = await resolveIdentity(workspaceId, [
      { type: 'COOKIE', value: cookieVid },
    ]);

    setCookie(c, 't1o1_vid', cookieVid, {
      maxAge: 60 * 60 * 24 * 365,
      path: '/',
      httpOnly: true,
      secure: config.NODE_ENV === 'production',
      sameSite: 'Lax',
    });

    const timestampEvent: ClickHouseAnalyticsEvent = {
      event_id: crypto.randomUUID(),
      workspace_id: workspaceId,
      visitor_id: canonicalVid,
      session_id: body.sessionId ?? crypto.randomUUID(),
      journey_id: crypto.randomUUID(),
      content_id: body.contentId,
      smart_link_id: body.smartLinkId,
      event_type: 'video_timestamp_click',
      platform: 'youtube',
      video_id: body.videoId,
      timestamp_sec: Math.floor(body.timestampSec),
      revenue_usd: body.revenueUsd,
      user_agent: c.req.header('user-agent') ?? undefined,
      occurred_at: new Date().toISOString(),
    };

    const job = await eventsQueue.add('ingest', { events: [timestampEvent] }, { removeOnComplete: true });

    return c.json({
      success: true,
      jobId: job.id,
      eventId: timestampEvent.event_id,
    });
  } catch (error) {
    console.error('YouTube timestamp capture API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * DM Webhook Handler - Instagram/X/LinkedIn comments
 */
app.post('/webhooks/:platform/comment', async (c) => {
  const platform = c.req.param('platform') as 'instagram' | 'twitter' | 'linkedin';

  try {
    const body = await c.req.json() as any;
    const { workspaceId, commenterId, commenterUsername, commentText, postId } = body;

    if (!workspaceId || !commenterId || !commentText || !postId) {
      return c.json({ error: 'Missing required parameters' }, 400);
    }

    // Queue DM webhook processing
    const job = await dmWebhookQueue.add(
      'process',
      {
        workspaceId,
        platform,
        commenterId,
        commenterUsername,
        commentText,
        postId,
      },
      { removeOnComplete: true }
    );

    return c.json({
      status: 'queued',
      jobId: job.id,
      platform,
      keyword: commentText,
    });
  } catch (error) {
    console.error('DM webhook error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * Dashboard API - Get workspace stats
 */
app.get('/api/workspaces/:workspaceId/stats', async (c) => {
  const workspaceId = c.req.param('workspaceId');

  try {
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: {
        customers: true,
        contentItems: true,
        smartLinks: true,
      },
    });

    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    // Calculate aggregate stats from Prisma
    const totalCustomers = workspace.customers.length;
    const totalContent = workspace.contentItems.length;
    const totalLinks = workspace.smartLinks.length;

    // Calculate total LTV
    const totalLTV = workspace.customers.reduce((sum, c) => sum + Number(c.ltvUsd), 0);

    return c.json({
      workspaceId,
      name: workspace.name,
      stats: {
        totalCustomers,
        totalContent,
        totalLinks,
        totalLTV,
      },
    });
  } catch (error) {
    console.error('Stats API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * Dashboard API - Get customer journeys
 */
app.get('/api/workspaces/:workspaceId/journeys', async (c) => {
  const workspaceId = c.req.param('workspaceId');

  try {
    const journeys = await prisma.journey.findMany({
      where: {
        visitor: { workspaceId },
      },
      include: {
        visitor: {
          include: {
            customer: true,
            identityNodes: true,
          },
        },
        conversions: true,
      },
      take: 10,
    });

    return c.json({
      workspaceId,
      count: journeys.length,
      journeys: journeys.map((j) => ({
        journeyId: j.id,
        customerId: j.visitor.customer?.id,
        name: j.visitor.customer?.name,
        email: j.visitor.customer?.email,
        ltv: j.visitor.customer?.ltvUsd,
        conversionCount: j.conversions.length,
        revenue: j.conversions.reduce((sum, c) => sum + Number(c.revenueUsd ?? 0), 0),
      })),
    });
  } catch (error) {
    console.error('Journeys API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * Dashboard API - Get content attribution models
 */
app.get('/api/workspaces/:workspaceId/attribution', async (c) => {
  const workspaceId = c.req.param('workspaceId');
  const modelType = c.req.query('model'); // Optional: filter by model (FIRST_TOUCH, LAST_TOUCH, etc.)

  try {
    const attributions = await prisma.contentAttribution.findMany({
      where: {
        content: { workspaceId },
        ...(modelType && { modelType }),
        attributionRun: { status: 'COMPLETED' },
      },
      include: {
        content: true,
        attributionRun: true,
      },
      orderBy: {
        revenueUsd: 'desc',
      },
      take: 50,
    });

    // Group by model type and content
    const grouped = new Map<string, Map<string, number>>();

    for (const attr of attributions) {
      if (!grouped.has(attr.modelType)) {
        grouped.set(attr.modelType, new Map());
      }
      const revenue = grouped.get(attr.modelType)!;
      const currentAmount = revenue.get(attr.contentId) ?? 0;
      revenue.set(attr.contentId, currentAmount + Number(attr.revenueUsd));
    }

    // Format response
    const formattedData = Array.from(grouped).map(([model, contents]) => ({
      model,
      data: Array.from(contents)
        .map(([contentId, revenue]) => ({
          contentId,
          revenueUsd: parseFloat(revenue.toFixed(2)),
        }))
        .sort((a, b) => b.revenueUsd - a.revenueUsd)
        .slice(0, 10), // Top 10 per model
    }));

    return c.json({
      workspaceId,
      attributions: formattedData,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Attribution API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * Dashboard API - Get content scores
 */
app.get('/api/workspaces/:workspaceId/content-scores', async (c) => {
  const workspaceId = c.req.param('workspaceId');
  const weekOf = c.req.query('weekOf');

  try {
    let query = prisma.contentScore.findMany({
      where: {
        content: { workspaceId },
      },
      include: {
        content: true,
      },
      orderBy: {
        ltvScore: 'desc',
      },
      take: 20,
    });

    if (weekOf) {
      // Filter by specific week if provided
      const weekStart = new Date(weekOf);
      const weekEnd = new Date(weekStart.getTime() + 7 * 24 * 60 * 60 * 1000);
      query = prisma.contentScore.findMany({
        where: {
          content: { workspaceId },
          weekOf: {
            gte: weekStart,
            lt: weekEnd,
          },
        },
        include: {
          content: true,
        },
        orderBy: {
          ltvScore: 'desc',
        },
      });
    }

    const scores = await query;

    return c.json({
      workspaceId,
      scores: scores.map((s) => ({
        contentId: s.contentId,
        title: s.content.title,
        platform: s.content.platform,
        weekOf: s.weekOf.toISOString(),
        revenueScore: parseFloat(s.revenueScore.toString()),
        influenceScore: s.influenceScore,
        leadScore: s.leadScore,
        customerScore: parseFloat(s.customerScore.toString()),
        ltvScore: parseFloat(s.ltvScore.toString()),
      })),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Content scores API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * Trigger attribution recalculation
 */
app.post('/api/workspaces/:workspaceId/attribution/recalculate', async (c) => {
  const workspaceId = c.req.param('workspaceId');

  try {
    // Queue attribution job
    const job = await attributionQueue.add('calculate', { workspaceId });

    return c.json({
      success: true,
      jobId: job.id,
      message: 'Attribution recalculation queued',
    });
  } catch (error) {
    console.error('Attribution trigger error:', error);
    return c.json({ error: 'Failed to queue attribution job' }, 500);
  }
});

/**
 * Trigger content scoring
 */
app.post('/api/workspaces/:workspaceId/scoring/calculate', async (c) => {
  const workspaceId = c.req.param('workspaceId');

  try {
    const weekOf = new Date();
    weekOf.setDate(weekOf.getDate() - weekOf.getDay()); // Start of current week
    weekOf.setHours(0, 0, 0, 0);

    // Queue scoring job
    const job = await scoringQueue.add('calculate', { workspaceId, weekOf });

    return c.json({
      success: true,
      jobId: job.id,
      weekOf: weekOf.toISOString(),
      message: 'Content scoring queued',
    });
  } catch (error) {
    console.error('Scoring trigger error:', error);
    return c.json({ error: 'Failed to queue scoring job' }, 500);
  }
});

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🛑 Shutting down...');
  await disconnectRedis();
  await closeWorkers();
  await prisma.$disconnect();
  process.exit(0);
});

// Start server
const startServer = async () => {
  try {
    await connectRedis();
    console.log('✓ Connected to Redis');
    
    const port = config.PORT;
    serve(
      {
        fetch: app.fetch,
        port,
      },
      (info) => {
        console.log(`✓ Track 1ON1 Backend running on http://localhost:${port}`);
        console.log(`  Health check: http://localhost:${port}/health`);
        console.log(`  SmartLink: http://localhost:${port}/l/:workspace/:linkId`);
      }
    );
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
};

startServer();
