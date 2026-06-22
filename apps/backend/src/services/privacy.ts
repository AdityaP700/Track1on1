import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import crypto from 'crypto';
import { prisma } from 'track1on1-db';
import { clickhouse } from 'track1on1-clickhouse';
import config from '../config.js';

/**
 * Privacy & compliance helpers, per the Track1on1 Developer Privacy &
 * Compliance Guide. Centralizes the "should we track this request?" decision
 * (Do Not Track / Global Privacy Control / opt-out suppression), bot filtering,
 * email hashing for ad platforms, and the data-subject access/erasure flows.
 *
 * All operations are workspace-scoped for multi-tenant isolation.
 */

/* ------------------------------ Email hashing ----------------------------- */

/**
 * Normalize then SHA-256 hash an email. Ad platforms (Meta CAPI, Google
 * Enhanced Conversions) require lowercased, trimmed, hex-encoded SHA-256.
 * Never send raw emails to third parties — hash first.
 */
export function hashEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/* ------------------------------ Bot filtering ----------------------------- */

const BOT_UA_PATTERN =
  /(bot|crawl|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|headlesschrome|phantomjs|puppeteer|playwright|curl\/|wget\/|python-requests|go-http-client|axios\/|node-fetch|libwww|httpclient|semrush|ahrefs|mj12bot|dotbot|petalbot|gptbot|ccbot|claudebot|google-read-aloud|lighthouse|pingdom|uptimerobot)/i;

/**
 * Heuristic bot/automation detection from the User-Agent. Conservative on
 * purpose: a missing UA is treated as a bot (real browsers always send one),
 * but we never block on this — callers use it to drop events, not requests.
 */
export function isBotUserAgent(userAgent: string | undefined | null): boolean {
  if (!userAgent || userAgent.trim().length < 3) return true;
  return BOT_UA_PATTERN.test(userAgent);
}

/* --------------------------- DNT / GPC signals ---------------------------- */

/**
 * Read Do Not Track + Global Privacy Control from request headers.
 * - GPC: `Sec-GPC: 1` (California / CCPA legal signal)
 * - DNT: `DNT: 1` header, also reflected client-side via navigator.doNotTrack
 */
export function readPrivacySignals(c: Context): { dnt: boolean; gpc: boolean } {
  const dntHeader = c.req.header('dnt');
  const gpcHeader = c.req.header('sec-gpc');
  return {
    dnt: dntHeader === '1',
    gpc: gpcHeader === '1' || gpcHeader === 'true',
  };
}

/* ------------------------------- EU consent ------------------------------- */

// EU/EEA + UK ISO-3166 alpha-2 codes. Consent is required before any cookie is
// set for visitors in these regions (GDPR / UK GDPR / ePrivacy).
const EU_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU',
  'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES',
  'SE', 'IS', 'LI', 'NO', 'GB',
]);

export function isEuCountry(country: string | null | undefined): boolean {
  return Boolean(country && EU_COUNTRIES.has(country.toUpperCase()));
}

/* ------------------------------- Opt-out list ----------------------------- */

/**
 * True if the given visitor id or email has an active opt-out for the
 * workspace. Checks raw email and its SHA-256 hash so an opt-out recorded by
 * either form suppresses tracking.
 */
export async function isOptedOut(
  workspaceId: string,
  subject: { visitorId?: string | null; email?: string | null },
): Promise<boolean> {
  const ors: Array<{ subjectType: string; subjectValue: string }> = [];
  if (subject.visitorId) {
    ors.push({ subjectType: 'visitor', subjectValue: subject.visitorId });
  }
  if (subject.email) {
    const normalized = normalizeEmail(subject.email);
    ors.push({ subjectType: 'email', subjectValue: normalized });
    ors.push({ subjectType: 'email_hash', subjectValue: hashEmail(normalized) });
  }
  if (ors.length === 0) return false;

  const hit = await prisma.privacyOptOut.findFirst({
    where: { workspaceId, OR: ors },
    select: { id: true },
  });
  return Boolean(hit);
}

/** Record (idempotently) an opt-out for a visitor and/or email. */
export async function recordOptOut(
  workspaceId: string,
  subject: { visitorId?: string | null; email?: string | null },
  reason = 'user_request',
): Promise<{ recorded: string[] }> {
  const entries: Array<{ subjectType: string; subjectValue: string }> = [];
  if (subject.visitorId) entries.push({ subjectType: 'visitor', subjectValue: subject.visitorId });
  if (subject.email) {
    const normalized = normalizeEmail(subject.email);
    entries.push({ subjectType: 'email', subjectValue: normalized });
    entries.push({ subjectType: 'email_hash', subjectValue: hashEmail(normalized) });
  }

  const recorded: string[] = [];
  for (const entry of entries) {
    await prisma.privacyOptOut.upsert({
      where: {
        workspaceId_subjectType_subjectValue: {
          workspaceId,
          subjectType: entry.subjectType,
          subjectValue: entry.subjectValue,
        },
      },
      update: { reason },
      create: { workspaceId, reason, ...entry },
    });
    recorded.push(`${entry.subjectType}:${entry.subjectValue}`);
  }
  return { recorded };
}

/**
 * The single decision used by the Smart Link redirect and /collect endpoints:
 * may we set a tracking cookie and emit an analytics event for this request?
 *
 * Honors, in order: GPC, DNT, the workspace opt-out list, and — for visitors in
 * the EU/EEA/UK — prior cookie consent. EU visitors are NOT tracked until the
 * first-party `t1o1_consent=granted` cookie is present (set by the consent
 * banner), satisfying the "consent before any cookie" requirement. The redirect
 * itself still happens; only identification + capture are suppressed.
 */
export async function shouldTrackRequest(
  c: Context,
  workspaceId: string,
  subject: { visitorId?: string | null; email?: string | null } = {},
  options: { country?: string | null } = {},
): Promise<{ track: boolean; reason: string | null }> {
  const { dnt, gpc } = readPrivacySignals(c);
  if (gpc) return { track: false, reason: 'gpc' };
  if (dnt) return { track: false, reason: 'dnt' };

  if (await isOptedOut(workspaceId, subject)) {
    return { track: false, reason: 'opted_out' };
  }

  // EU/EEA/UK: require explicit consent before planting a cookie.
  if (config.EU_CONSENT_REQUIRED && isEuCountry(options.country)) {
    const consent = getCookie(c, 't1o1_consent');
    if (consent !== 'granted') {
      return { track: false, reason: 'consent_required' };
    }
  }

  return { track: true, reason: null };
}

/* ----------------------- DSAR verification tokens ------------------------- */

/**
 * Signed, time-limited token proving control of an email for a destructive DSAR
 * (export/delete). In production this token is delivered to the email out-of-
 * band; only the holder of the inbox can complete the request — closing the
 * "anyone who knows an email can export/delete it" hole.
 */
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24; // 24h

function signTokenPayload(payload: string): string {
  return crypto.createHmac('sha256', config.ENCRYPTION_SECRET).update(payload).digest('base64url');
}

export function createPrivacyToken(workspaceId: string, email: string, kind: 'export' | 'delete'): string {
  const exp = Date.now() + TOKEN_TTL_MS;
  const body = JSON.stringify({ w: workspaceId, e: normalizeEmail(email), k: kind, exp });
  const encoded = Buffer.from(body).toString('base64url');
  return `${encoded}.${signTokenPayload(encoded)}`;
}

export function verifyPrivacyToken(
  token: string,
): { workspaceId: string; email: string; kind: 'export' | 'delete' } | null {
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  const expected = signTokenPayload(encoded);
  // Constant-time comparison.
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const body = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      w: string; e: string; k: 'export' | 'delete'; exp: number;
    };
    if (!body.exp || body.exp < Date.now()) return null;
    return { workspaceId: body.w, email: body.e, kind: body.k };
  } catch {
    return null;
  }
}

/* ------------------------ Cookie helper (90-day) -------------------------- */

/** Standard first-party tracking-cookie options, centralized for the 90-day rule. */
export function trackingCookieOptions() {
  return {
    maxAge: 60 * 60 * 24 * Math.max(1, config.TRACKING_COOKIE_MAX_AGE_DAYS),
    path: '/',
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'Lax' as const,
    ...(config.TRACKING_COOKIE_DOMAIN ? { domain: config.TRACKING_COOKIE_DOMAIN } : {}),
  };
}

/* --------------------- Data-subject access / erasure ---------------------- */

/**
 * Resolve a subject (visitor id or email) to the canonical visitor id(s) in a
 * workspace. Email is matched through IdentityNode + Customer records.
 */
async function resolveSubjectVisitorIds(
  workspaceId: string,
  subject: { visitorId?: string | null; email?: string | null },
): Promise<string[]> {
  const ids = new Set<string>();

  if (subject.visitorId) {
    const visitor = await prisma.visitor.findFirst({
      where: { id: subject.visitorId, workspaceId },
      select: { id: true, canonicalId: true },
    });
    if (visitor) ids.add(visitor.canonicalId ?? visitor.id);
  }

  if (subject.email) {
    const normalized = normalizeEmail(subject.email);
    const nodes = await prisma.identityNode.findMany({
      where: { type: 'EMAIL', value: normalized, visitor: { workspaceId } },
      select: { visitor: { select: { id: true, canonicalId: true } } },
    });
    for (const n of nodes) ids.add(n.visitor.canonicalId ?? n.visitor.id);

    const customers = await prisma.customer.findMany({
      where: { workspaceId, email: normalized },
      select: { visitorId: true },
    });
    for (const cust of customers) ids.add(cust.visitorId);
  }

  // Expand to include any visitors merged into the canonical ids.
  if (ids.size > 0) {
    const merged = await prisma.visitor.findMany({
      where: { workspaceId, canonicalId: { in: [...ids] } },
      select: { id: true },
    });
    for (const m of merged) ids.add(m.id);
  }

  return [...ids];
}

/**
 * Right-of-access / portability: assemble everything held about an end user.
 * Returns a JSON-serializable bundle (also usable as CSV upstream).
 */
export async function exportSubjectData(
  workspaceId: string,
  subject: { visitorId?: string | null; email?: string | null },
) {
  const visitorIds = await resolveSubjectVisitorIds(workspaceId, subject);
  if (visitorIds.length === 0) {
    return { found: false, visitorIds: [], identities: [], customers: [], conversions: [], events: [] };
  }

  const [identities, customers, journeys] = await Promise.all([
    prisma.identityNode.findMany({
      where: { visitorId: { in: visitorIds } },
      select: { type: true, value: true, createdAt: true },
    }),
    prisma.customer.findMany({
      where: { workspaceId, visitorId: { in: visitorIds } },
      select: { email: true, name: true, phone: true, ltvUsd: true, firstSeenAt: true, lastSeenAt: true },
    }),
    prisma.journey.findMany({
      where: { visitorId: { in: visitorIds } },
      select: {
        id: true,
        createdAt: true,
        conversions: {
          select: { eventType: true, revenueUsd: true, currency: true, occurredAt: true, externalEventId: true },
        },
      },
    }),
  ]);

  const conversions = journeys.flatMap((j) =>
    j.conversions.map((conv) => ({
      journeyId: j.id,
      eventType: conv.eventType,
      revenueUsd: conv.revenueUsd ? Number(conv.revenueUsd) : null,
      currency: conv.currency,
      occurredAt: conv.occurredAt.toISOString(),
      externalEventId: conv.externalEventId,
    })),
  );

  // Behavioral events live in ClickHouse, keyed by visitor_id.
  let events: Array<Record<string, unknown>> = [];
  try {
    const resultSet = await clickhouse.query({
      query: `SELECT event_type, platform, occurred_at, smart_link_id, content_id, country
              FROM events
              WHERE workspace_id = {workspaceId:UUID} AND visitor_id IN {visitorIds:Array(UUID)}
              ORDER BY occurred_at DESC LIMIT 5000`,
      query_params: { workspaceId, visitorIds },
      format: 'JSONEachRow',
    });
    events = await resultSet.json();
  } catch (error) {
    console.error('Privacy export ClickHouse query failed:', error);
  }

  return {
    found: true,
    visitorIds,
    identities: identities.map((i) => ({ type: i.type, value: i.value, createdAt: i.createdAt.toISOString() })),
    customers: customers.map((cust) => ({
      email: cust.email,
      name: cust.name,
      phone: cust.phone,
      ltvUsd: Number(cust.ltvUsd),
      firstSeenAt: cust.firstSeenAt.toISOString(),
      lastSeenAt: cust.lastSeenAt.toISOString(),
    })),
    conversions,
    events,
  };
}

/**
 * Right-to-erasure for an end user: delete the visitor graph (identities,
 * customer, journeys, conversions cascade) in Postgres and the behavioral
 * events in ClickHouse. Records an opt-out so future events for the same
 * subject are suppressed rather than silently re-created.
 */
export async function deleteSubjectData(
  workspaceId: string,
  subject: { visitorId?: string | null; email?: string | null },
) {
  const visitorIds = await resolveSubjectVisitorIds(workspaceId, subject);

  // Suppress future tracking first (so an in-flight request can't recreate rows).
  await recordOptOut(workspaceId, subject, 'user_request');

  if (visitorIds.length === 0) {
    return { deletedVisitors: 0, deletedEvents: 0 };
  }

  // Deleting Visitor cascades IdentityNode, Journey→Conversion, Customer.
  const deleted = await prisma.visitor.deleteMany({
    where: { workspaceId, id: { in: visitorIds } },
  });

  let deletedEvents = 0;
  try {
    await clickhouse.command({
      query: `ALTER TABLE events DELETE WHERE workspace_id = {workspaceId:UUID} AND visitor_id IN {visitorIds:Array(UUID)}`,
      query_params: { workspaceId, visitorIds },
    });
    deletedEvents = visitorIds.length; // mutation is async in CH; report subjects affected
  } catch (error) {
    console.error('Privacy delete ClickHouse mutation failed:', error);
  }

  return { deletedVisitors: deleted.count, deletedEvents };
}

/** Current tracking status for a subject — powers GET /api/privacy/status. */
export async function getSubjectStatus(
  workspaceId: string,
  subject: { visitorId?: string | null; email?: string | null },
) {
  const optedOut = await isOptedOut(workspaceId, subject);
  const visitorIds = await resolveSubjectVisitorIds(workspaceId, subject);
  return {
    optedOut,
    tracked: !optedOut && visitorIds.length > 0,
    knownVisitorProfiles: visitorIds.length,
  };
}

/** Persist a data-subject request for the audit/SLA trail. */
export async function logPrivacyRequest(
  workspaceId: string,
  kind: string,
  subject: { visitorId?: string | null; email?: string | null },
  result: { status: string; resultJson?: unknown; note?: string },
) {
  return prisma.privacyRequest.create({
    data: {
      workspaceId,
      kind,
      subjectType: subject.email ? 'email' : 'visitor',
      subjectValue: subject.email ? normalizeEmail(subject.email) : subject.visitorId ?? 'unknown',
      status: result.status,
      resultJson: (result.resultJson ?? null) as never,
      note: result.note ?? null,
      completedAt: result.status === 'completed' ? new Date() : null,
    },
  });
}
