import type { Context, Next } from 'hono';
import crypto from 'crypto';
import { verifyToken } from '@clerk/backend';
import { prisma } from 'track1on1-db';
import config from './config.js';
import { redis } from './redis.js';

// Context variables set by the auth/logging middleware, typed for c.get/c.set.
declare module 'hono' {
  interface ContextVariableMap {
    requestId: string;
    clerkUserId: string;
    memberRole: 'OWNER' | 'ADMIN' | 'MEMBER';
  }
}

/**
 * Production-hardening middleware: structured request logging, a Redis-backed
 * rate limiter (with in-memory fallback), and an optional API-key auth guard
 * for workspace routes. Everything degrades gracefully so local development
 * keeps working with zero extra configuration.
 */

/* ------------------------------ Request logging --------------------------- */

export async function structuredLogger(c: Context, next: Next) {
  const start = Date.now();
  const requestId = crypto.randomUUID();
  c.set('requestId', requestId);
  c.header('X-Request-Id', requestId);

  await next();

  const durationMs = Date.now() - start;
  const line = {
    level: c.res.status >= 500 ? 'error' : c.res.status >= 400 ? 'warn' : 'info',
    requestId,
    method: c.req.method,
    path: new URL(c.req.url).pathname,
    status: c.res.status,
    durationMs,
    at: new Date().toISOString(),
  };
  console.log(JSON.stringify(line));
}

/* -------------------------------- Rate limiting ---------------------------- */

const memoryBuckets = new Map<string, { count: number; resetAt: number }>();

function memoryRateLimit(key: string, windowMs: number, max: number) {
  const now = Date.now();
  const bucket = memoryBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    const resetAt = now + windowMs;
    memoryBuckets.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: max - 1, resetAt };
  }
  bucket.count += 1;
  return {
    allowed: bucket.count <= max,
    remaining: Math.max(0, max - bucket.count),
    resetAt: bucket.resetAt,
  };
}

async function redisRateLimit(key: string, windowMs: number, max: number) {
  const redisKey = `ratelimit:${key}`;
  const count = await redis.incr(redisKey);
  if (count === 1) {
    await redis.pExpire(redisKey, windowMs);
  }
  const ttl = await redis.pTTL(redisKey);
  const resetAt = Date.now() + (ttl > 0 ? ttl : windowMs);
  return { allowed: count <= max, remaining: Math.max(0, max - count), resetAt };
}

export function rateLimiter() {
  const windowMs = config.RATE_LIMIT_WINDOW_MS;
  const max = config.RATE_LIMIT_MAX;

  return async (c: Context, next: Next) => {
    if (!config.RATE_LIMIT_ENABLED) {
      return next();
    }

    // High-throughput redirect path should not be throttled per-click here.
    const path = new URL(c.req.url).pathname;
    if (path.startsWith('/l/') || path === '/health') {
      return next();
    }

    const ip =
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      c.req.header('x-real-ip') ||
      'local';
    const isWebhook = path.startsWith('/webhooks/');
    const bucket = isWebhook
      ? 'webhooks'
      : path.startsWith('/api')
        ? 'api'
        : 'other';
    const key = `${ip}:${bucket}`;

    const currentWindowMs = isWebhook ? config.RATE_LIMIT_WEBHOOKS_WINDOW_MS : windowMs;
    const currentMax = isWebhook ? config.RATE_LIMIT_WEBHOOKS_MAX : max;

    const limit = async (bucketKey: string, windowMsArg: number, maxArg: number) => {
      try {
        return redis.isOpen
          ? await redisRateLimit(bucketKey, windowMsArg, maxArg)
          : memoryRateLimit(bucketKey, windowMsArg, maxArg);
      } catch {
        return memoryRateLimit(bucketKey, windowMsArg, maxArg);
      }
    };

    const result = await limit(key, currentWindowMs, currentMax);

    c.header('X-RateLimit-Limit', String(currentMax));
    c.header('X-RateLimit-Remaining', String(result.remaining));
    c.header('X-RateLimit-Reset', String(Math.ceil(result.resetAt / 1000)));

    if (!result.allowed) {
      c.header('Retry-After', String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))));
      return c.json({ error: 'Rate limit exceeded', retryAfterMs: result.resetAt - Date.now() }, 429);
    }

    // Per-workspace ceiling on the unauthenticated webhook write path. Applies to
    // workspace-addressed routes (/webhooks/:workspaceId/:provider and
    // /webhooks/:workspaceId/verification/...), NOT the shared stripe/connect or
    // :platform/comment endpoints. Defends one tenant from being flooded across IPs.
    const wsMax = config.RATE_LIMIT_WEBHOOKS_WORKSPACE_MAX;
    if (isWebhook && wsMax > 0) {
      const segs = path.split('/').filter(Boolean); // ['webhooks', seg1, seg2, ...]
      const seg1 = segs[1];
      const seg2 = segs[2];
      const workspaceScoped = !!seg1 && seg2 !== 'comment' && seg2 !== 'connect';
      if (workspaceScoped) {
        const wsResult = await limit(`ws:${seg1}:webhooks`, config.RATE_LIMIT_WEBHOOKS_WINDOW_MS, wsMax);
        if (!wsResult.allowed) {
          c.header('Retry-After', String(Math.max(1, Math.ceil((wsResult.resetAt - Date.now()) / 1000))));
          return c.json({ error: 'Workspace webhook rate limit exceeded', retryAfterMs: wsResult.resetAt - Date.now() }, 429);
        }
      }
    }

    return next();
  };
}

/* ------------------------------ HTTPS enforce ----------------------------- */

/**
 * Redirects plain-HTTP requests to HTTPS when FORCE_HTTPS is enabled. Trusts
 * the `x-forwarded-proto` header set by a TLS-terminating proxy/load balancer.
 * Health checks are exempt so liveness probes over HTTP keep working. Adds
 * HSTS on secure responses. No-op in development (FORCE_HTTPS defaults false).
 */
export function httpsEnforcer() {
  return async (c: Context, next: Next) => {
    if (!config.FORCE_HTTPS) {
      return next();
    }

    const url = new URL(c.req.url);
    if (url.pathname === '/health') {
      return next();
    }

    const proto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim() || url.protocol.replace(':', '');
    if (proto !== 'https') {
      url.protocol = 'https:';
      return c.redirect(url.toString(), 301);
    }

    c.header('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    return next();
  };
}

/* ---------------------------------- Auth ----------------------------------- */
/** Extract the `:workspaceId` (id or slug) segment from an /api/workspaces path. */
function extractWorkspaceParam(path: string): string | null {
  const match = path.match(/^\/api\/workspaces\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Auth guard for workspace + maintenance routes. Supports two credentials:
 *
 *  1. **Service key** (`API_KEY` via `Authorization: Bearer` or `x-api-key`) —
 *     for server-to-server / maintenance / cron. Bypasses per-user checks.
 *  2. **Clerk session JWT** (`Authorization: Bearer <token>`) — the dashboard's
 *     logged-in user. We verify the token, resolve the Clerk user to a Member,
 *     and enforce that the `:workspaceId` in the path is a workspace that user
 *     actually belongs to. This is real per-user, per-workspace authorization —
 *     one creator can never read another workspace's data.
 *
 * `/api/maintenance/*` is service-only (no user context) and always requires the
 * API key. When neither credential type is configured the guard stays open for
 * local development; production refuses to boot in that state (see config.ts).
 */
export function workspaceAuthGuard() {
  const apiKey = config.API_KEY;
  const clerkSecret = config.CLERK_SECRET_KEY;

  return async (c: Context, next: Next) => {
    const path = new URL(c.req.url).pathname;
    const serviceOnly =
      path.startsWith('/api/maintenance') ||
      path.startsWith('/api/diagnostics') ||
      path.startsWith('/buyer-detection') ||
      path.startsWith('/intelligence');
    const guarded = path.startsWith('/api/workspaces') || serviceOnly;
    if (!guarded) {
      return next();
    }

    // Auth is gated by REQUIRE_AUTH (off in dev, forced on in production by
    // config.ts). When off, allow through for frictionless local development.
    if (!config.REQUIRE_AUTH) {
      return next();
    }

    const bearer = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
    const headerKey = c.req.header('x-api-key');

    // 1. Service key (covers maintenance + any server-to-server call).
    if (apiKey && (bearer === apiKey || headerKey === apiKey)) {
      return next();
    }

    // Maintenance routes have no user context — service key only.
    if (serviceOnly) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    // 2. Clerk user session + workspace membership.
    if (clerkSecret && bearer) {
      try {
        const claims = await verifyToken(bearer, { secretKey: clerkSecret });
        const clerkId = claims.sub;
        if (!clerkId) return c.json({ error: 'Unauthorized' }, 401);

        const workspaceParam = extractWorkspaceParam(path);
        if (!workspaceParam) return c.json({ error: 'Unauthorized' }, 401);

        const member = await prisma.member.findFirst({
          where: {
            user: { clerkId },
            workspace: { OR: [{ id: workspaceParam }, { slug: workspaceParam }] },
          },
          select: { id: true, role: true, workspaceId: true },
        });
        if (!member) {
          return c.json({ error: 'Forbidden: you are not a member of this workspace' }, 403);
        }

        c.set('clerkUserId', clerkId);
        c.set('memberRole', member.role);
        return next();
      } catch {
        return c.json({ error: 'Invalid or expired session token' }, 401);
      }
    }

    return c.json({ error: 'Unauthorized' }, 401);
  };
}
