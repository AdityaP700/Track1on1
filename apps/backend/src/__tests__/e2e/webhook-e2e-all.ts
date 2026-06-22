/**
 * FULL end-to-end harness — every platform/integration against the live stack.
 *
 * Proves, against a running server + Postgres + Redis + ClickHouse + worker:
 *   1. Every webhook provider: a CORRECTLY-SIGNED payload is accepted (200),
 *      mapped (eventType/revenue), and attributed — and a TAMPERED signature is
 *      rejected (401). Covers the exact signature scheme + headers per provider.
 *   2. The core attribution JOIN: smart-link click → ClickHouse event → a later
 *      webhook (visitor only, NO smart_link_id) attributes back to the content
 *      via the ClickHouse touch lookup.
 *   3. The 5-model attribution worker materializes ContentAttribution rows.
 *   4. Per-platform pipelines: YouTube timestamp heatmap, Reddit subreddit stats,
 *      DM keyword stats — all read back from ClickHouse.
 *
 * Run:  npm run dev (backend) + npm run worker, docker compose up -d, then:
 *       npx tsx src/__tests__/e2e/webhook-e2e-all.ts
 */
import 'dotenv/config';
import crypto from 'crypto';
import { prisma } from 'track1on1-db';
import { encryptSecret } from '../../services/webhook-attribution.js';
import {
  getLatestVisitorAttributionTouch,
  getYoutubeTimestampHeatmap,
  getRedditRevenueStats,
  getDMKeywordRevenueStats,
} from 'track1on1-clickhouse';

const BASE_URL = (process.env.WEBHOOK_BASE_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) { passed++; console.log(`  ✔ ${name}`); }
  else { failed++; console.error(`  ✖ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
function skip(reason: string): never {
  console.log(`\n⚠  E2E skipped: ${reason}\n`);
  process.exit(0);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function poll<T>(fn: () => Promise<T>, ok: (v: T) => boolean, timeoutMs = 12000, intervalMs = 600): Promise<T> {
  const start = Date.now();
  let last = await fn();
  while (!ok(last) && Date.now() - start < timeoutMs) { await sleep(intervalMs); last = await fn(); }
  return last;
}

// ---- signing helpers (mirror webhook-signature.ts exactly) ----
const nowSec = () => Math.floor(Date.now() / 1000);
const hmacHex = (secret: string | Buffer, v: string) => crypto.createHmac('sha256', secret).update(v).digest('hex');
const hmacB64 = (secret: string | Buffer, v: string) => crypto.createHmac('sha256', secret).update(v).digest('base64');

interface ProviderSpec {
  provider: string;
  signed: boolean;
  validUnsignable?: boolean; // GHL: we can't produce a valid Ed25519 sig, only test rejection
  secret?: string;
  storeSecret?: string; // what to persist (may differ in encoding from signing input)
  sign?: (rawBody: string) => Record<string, string>;
  payload: unknown;
  expect: { eventType: string; revenueUsd?: number; smartLinkId?: string };
}

async function main() {
  console.log(`\n=== FULL platform E2E → ${BASE_URL} ===`);
  const health = await fetch(`${BASE_URL}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json()).catch(() => null) as any;
  if (!health) skip(`API not reachable at ${BASE_URL}/health`);
  try { await prisma.$queryRaw`SELECT 1`; } catch { skip('Postgres not reachable'); }
  if (health?.services?.redis !== 'ok') skip(`Redis not healthy (${health?.services?.redis})`);
  const chOk = health?.services?.clickhouse === 'ok';
  if (!chOk) console.log('  ℹ ClickHouse not healthy — provider tests run; click-join/heatmap sections will be skipped.');

  const tag = crypto.randomUUID().slice(0, 8);
  const slug = `e2eall-${tag}`;
  const workspace = await prisma.workspace.create({ data: { slug, name: `E2E-ALL ${tag}` } });
  const ytVideoId = `vid_${tag}`;
  const content = await prisma.content.create({
    data: { workspaceId: workspace.id, platform: 'YOUTUBE', externalId: ytVideoId, title: 'E2E Video', url: `https://youtube.com/watch?v=${ytVideoId}`, publishedAt: new Date() },
  });
  const link = await prisma.smartLink.create({
    data: { workspaceId: workspace.id, contentId: content.id, slug: `e2eall-link-${tag}`, destination: 'https://example.com/offer' },
  });
  const redditContent = await prisma.content.create({
    data: { workspaceId: workspace.id, platform: 'REDDIT', externalId: `post_${tag}`, title: 'E2E Reddit Post', url: 'https://reddit.com/r/test/x', publishedAt: new Date() },
  });
  const redditLink = await prisma.smartLink.create({
    data: { workspaceId: workspace.id, contentId: redditContent.id, slug: `e2eall-reddit-${tag}`, destination: 'https://example.com/offer' },
  });
  const L = link.id;
  console.log(`  seeded workspace=${slug} ytContent=${content.id} link=${L} redditLink=${redditLink.id}`);

  // Secrets (kept in-closure so the tampered case can reuse). Whop=base64 key, Close=hex key.
  const whopSecret = Buffer.from(`whop_${tag}_key`).toString('base64');
  const closeSecret = Buffer.from(`close_${tag}_key`).toString('hex');
  const hubspotUri = `${BASE_URL}/webhooks/${slug}/hubspot`;

  const specs: ProviderSpec[] = [
    {
      provider: 'stripe', signed: true, secret: 'whsec_e2e',
      sign: (b) => { const t = nowSec(); return { 'stripe-signature': `t=${t},v1=${hmacHex('whsec_e2e', `${t}.${b}`)}` }; },
      payload: { id: `evt_${tag}`, type: 'checkout.session.completed', data: { object: { amount_total: 49700, currency: 'usd', client_reference_id: L, customer_details: { email: 'stripe@e2e.com' }, payment_status: 'paid' } } },
      expect: { eventType: 'purchase', revenueUsd: 497, smartLinkId: L },
    },
    {
      provider: 'whop', signed: true, secret: whopSecret,
      sign: (b) => { const id = crypto.randomUUID(); const t = nowSec(); const sig = hmacB64(Buffer.from(whopSecret, 'base64'), `${id}.${t}.${b}`); return { 'webhook-id': id, 'webhook-timestamp': String(t), 'webhook-signature': `v1,${sig}` }; },
      payload: { type: 'payment.succeeded', data: { id: `pay_${tag}`, status: 'paid', settlement_amount: 49.99, currency: 'usd', user: { email: 'whop@e2e.com' }, metadata: { t1o1_smart_link_id: L } } },
      expect: { eventType: 'purchase', revenueUsd: 49.99, smartLinkId: L },
    },
    {
      provider: 'calendly', signed: true, secret: 'cal_signing_key',
      sign: (b) => { const t = nowSec(); return { 'calendly-webhook-signature': `t=${t},v1=${hmacHex('cal_signing_key', `${t}.${b}`)}` }; },
      payload: { event: 'invitee.created', payload: { email: 'calendly@e2e.com', name: 'Cal Buyer', tracking: { salesforce_uuid: L } } },
      expect: { eventType: 'call_booked', smartLinkId: L },
    },
    {
      provider: 'cal', signed: true, secret: 'calcom_secret',
      sign: (b) => ({ 'x-cal-signature-256': hmacHex('calcom_secret', b) }),
      payload: { triggerEvent: 'BOOKING_CREATED', payload: { attendees: [{ email: 'calcom@e2e.com', name: 'Guest' }], metadata: { t1o1_smart_link_id: L } } },
      expect: { eventType: 'call_booked', smartLinkId: L },
    },
    {
      provider: 'typeform', signed: true, secret: 'tf_secret',
      sign: (b) => ({ 'typeform-signature': `sha256=${hmacB64('tf_secret', b)}` }),
      payload: { event_type: 'form_response', form_response: { hidden: { t1o1_smart_link_id: L }, answers: [{ type: 'email', email: 'typeform@e2e.com', field: { type: 'email' } }] } },
      expect: { eventType: 'form_submit', smartLinkId: L },
    },
    {
      provider: 'tally', signed: true, secret: 'tally_secret',
      sign: (b) => ({ 'tally-signature': hmacB64('tally_secret', b) }),
      payload: { eventType: 'FORM_RESPONSE', data: { fields: [{ key: 'q2', label: 'Email', type: 'INPUT_EMAIL', value: 'tally@e2e.com' }, { key: 't1o1_smart_link_id', label: 't1o1_smart_link_id', type: 'HIDDEN_FIELDS', value: L }] } },
      expect: { eventType: 'form_submit', smartLinkId: L },
    },
    {
      provider: 'hubspot', signed: true, secret: 'hs_client_secret',
      sign: (b) => { const t = String(Date.now()); return { 'x-hubspot-signature-v3': hmacB64('hs_client_secret', `POST${hubspotUri}${b}${t}`), 'x-hubspot-request-timestamp': t }; },
      payload: [
        { subscriptionType: 'deal.propertyChange', objectId: 9001, propertyName: 'amount', propertyValue: '1500.00' },
        { subscriptionType: 'deal.propertyChange', objectId: 9001, propertyName: 'email', propertyValue: 'hubspot@e2e.com' },
        { subscriptionType: 'deal.propertyChange', objectId: 9001, propertyName: 't1o1_smart_link_id', propertyValue: L },
      ],
      expect: { eventType: 'purchase', revenueUsd: 1500, smartLinkId: L },
    },
    {
      provider: 'close', signed: true, secret: closeSecret,
      sign: (b) => { const t = String(nowSec()); return { 'close-sig-hash': hmacHex(Buffer.from(closeSecret, 'hex'), `${t}${b}`), 'close-sig-timestamp': t }; },
      payload: { event: { action: 'status_change', object_type: 'opportunity', data: { id: 'oppo_1', status_type: 'won', value: 49700, contacts: [{ emails: [{ email: 'close@e2e.com' }] }] } } },
      expect: { eventType: 'purchase', revenueUsd: 497 },
    },
    {
      provider: 'clickfunnels', signed: true, secret: 'cf_secret',
      sign: (b) => { const t = String(nowSec()); return { 'x-webhook-clickfunnels-signature': hmacHex('cf_secret', `${t}.${b}`), 'x-webhook-clickfunnels-timestamp': t }; },
      payload: { event_type: 'order.completed', data: { id: 'order_1', total_amount: '396.00', currency: 'USD', billing_status: 'paid', contact: { email_address: 'cf@e2e.com', custom_attributes: { t1o1_smart_link_id: L } } } },
      expect: { eventType: 'purchase', revenueUsd: 396, smartLinkId: L },
    },
    {
      provider: 'gohighlevel', signed: true, validUnsignable: true,
      sign: () => ({ 'x-ghl-signature': Buffer.from('bogus').toString('base64') }),
      payload: { type: 'OrderStatusUpdate', status: 'completed', amount: 150.1, currency: 'USD', contactSnapshot: { email: 'ghl@e2e.com' }, source: { meta: { t1o1_smart_link_id: L } } },
      expect: { eventType: 'purchase', revenueUsd: 150.1 },
    },
    // ---- Unsigned-by-design / dev-unsigned providers ----
    {
      provider: 'kit', signed: false,
      payload: { id: 8, transaction_id: `txn_${tag}`, status: 'paid', email_address: 'kit@e2e.com', currency: 'USD', subtotal: 78.66, total: 81.53, products: [{ name: 'Course' }] },
      expect: { eventType: 'purchase', revenueUsd: 81.53 },
    },
    {
      provider: 'teachable', signed: false,
      payload: { type: 'Transaction.created', id: 123, object: { id: 'txn_1', final_price: 199.0, net_charge_usd: 199.0, currency: 'USD', user: { email: 'teachable@e2e.com' } } },
      expect: { eventType: 'purchase', revenueUsd: 199 },
    },
    {
      provider: 'salesforce', signed: false,
      payload: { payload: { ChangeEventHeader: { entityName: 'Opportunity', changeType: 'UPDATE' }, Amount: 25000.0, StageName: 'Closed Won', IsWon: true, T1o1_Smart_Link_Id__c: L, Email__c: 'sf@e2e.com' } },
      expect: { eventType: 'purchase', revenueUsd: 25000, smartLinkId: L },
    },
    {
      provider: 'kajabi', signed: false,
      payload: { event: 'payment.succeeded', payload: { member: { email: 'kajabi@e2e.com' }, payment_transaction: { currency: 'usd', amount_paid: 29700, subtotal: 29700 }, t1o1_smart_link_id: L } },
      expect: { eventType: 'purchase', revenueUsd: 297, smartLinkId: L },
    },
  ];

  console.log(`\n--- Per-provider signed/mapped/attributed (+ tampered→401) ---`);
  for (const spec of specs) {
    if (spec.signed && spec.secret) {
      await prisma.integrationSecret.upsert({
        where: { workspaceId_provider: { workspaceId: workspace.id, provider: spec.provider } },
        update: { signingSecret: encryptSecret(spec.secret), allowUnsigned: false },
        create: { workspaceId: workspace.id, provider: spec.provider, signingSecret: encryptSecret(spec.secret), allowUnsigned: false },
      });
    }
    const body = JSON.stringify(spec.payload);
    const headers: Record<string, string> = { 'content-type': 'application/json', ...(spec.sign ? spec.sign(body) : {}) };

    // Valid case (skip for GHL which we can't sign)
    if (!spec.validUnsignable) {
      const res = await fetch(`${BASE_URL}/webhooks/${slug}/${spec.provider}`, { method: 'POST', headers, body });
      const rb = await res.json().catch(() => ({})) as any;
      check(`${spec.provider}: signed request 200`, res.status === 200, { status: res.status, rb });
      check(`${spec.provider}: eventType=${spec.expect.eventType}`, rb.eventType === spec.expect.eventType, rb.eventType);
      if (spec.expect.revenueUsd !== undefined)
        check(`${spec.provider}: revenue=${spec.expect.revenueUsd}`, Number(rb.revenueUsd) === spec.expect.revenueUsd, rb.revenueUsd);
      if (spec.expect.smartLinkId !== undefined)
        check(`${spec.provider}: attributed to smartLink`, rb.smartLinkId === spec.expect.smartLinkId, rb.smartLinkId);
    }

    // Tampered case for every signed provider (incl. GHL): must be rejected.
    if (spec.signed && spec.sign) {
      const goodHeaders = spec.sign(body);
      const tampered: Record<string, string> = {};
      for (const [k, v] of Object.entries(goodHeaders)) {
        // Corrupt the signature header value; keep timestamp/id headers intact.
        tampered[k] = /sign|sig/i.test(k) ? `${v}`.replace(/[0-9a-f]/i, (ch) => (ch === '0' ? '1' : '0')) : v;
      }
      const res2 = await fetch(`${BASE_URL}/webhooks/${slug}/${spec.provider}`, {
        method: 'POST', headers: { 'content-type': 'application/json', ...tampered }, body,
      });
      check(`${spec.provider}: tampered signature rejected (401)`, res2.status === 401, { status: res2.status });
    }
  }

  // ---- Core attribution JOIN: click → ClickHouse → webhook-by-visitor ----
  if (chOk) {
    console.log(`\n--- Attribution JOIN: smart-link click → ClickHouse → conversion ---`);
    const redir = await fetch(`${BASE_URL}/l/${slug}/${L}`, { method: 'GET', redirect: 'manual', headers: { 'user-agent': UA } });
    const loc = redir.headers.get('location') ?? '';
    const visitorId = new URL(loc, 'https://x').searchParams.get('t1o1_visitor_id') ?? '';
    check('redirect issued 3xx with t1o1_visitor_id', (redir.status === 302 || redir.status === 307) && !!visitorId, { status: redir.status, loc });

    if (visitorId) {
      const touch = await poll(
        () => getLatestVisitorAttributionTouch(workspace.id, visitorId).catch(() => null),
        (t) => !!t && !!(t as any).content_id,
        12000,
      );
      check('click event landed in ClickHouse (touch has content_id)', !!touch && (touch as any).content_id === content.id, touch);

      // Webhook carries ONLY the visitor id (no smart_link_id) → must attribute via the CH touch.
      const evId = `joinid_${tag}`;
      const res = await fetch(`${BASE_URL}/webhooks/${slug}/custom`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'purchase', id: evId, email: 'join@e2e.com', revenue_usd: 500, t1o1_visitor_id: visitorId }),
      });
      const rb = await res.json().catch(() => ({})) as any;
      // The touch-backfill writes the resolved content onto the conversion's
      // touches in the DB (the webhook RESPONSE only echoes the raw mapped
      // fields, which are intentionally null here since the payload carried no
      // smart_link_id). Assert on the persisted conversion — that's the join.
      check('visitor-only webhook accepted', rb.success === true, rb);
      const joinConv = await poll(
        () => prisma.conversion.findUnique({ where: { externalEventId: `${workspace.id}:custom:${evId}` }, include: { touches: true } }),
        (c) => !!c && c.touches.some((t) => t.contentId === content.id),
        8000, 500,
      );
      check('conversion attributed to clicked content via ClickHouse touch', !!joinConv && joinConv.touches.some((t) => t.contentId === content.id), joinConv?.touches);
    }
  }

  // ---- 5-model attribution worker → ContentAttribution rows ----
  console.log(`\n--- 5-model attribution worker materializes ContentAttribution ---`);
  await fetch(`${BASE_URL}/api/workspaces/${workspace.id}/attribution/recalculate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
  const attributions = await poll(
    () => prisma.contentAttribution.findMany({ where: { attributionRun: { workspaceId: workspace.id }, contentId: content.id } }),
    (rows) => rows.length > 0, 20000, 1000,
  );
  const models = new Set(attributions.map((a) => a.modelType));
  check('ContentAttribution rows created for content', attributions.length > 0, attributions.length);
  check('multiple attribution models present', models.size >= 3, [...models]);

  // ---- Per-platform ClickHouse pipelines ----
  if (chOk) {
    console.log(`\n--- Per-platform pipelines (YouTube timestamp / Reddit / DM keyword) ---`);
    // YouTube timestamp heatmap
    await fetch(`${BASE_URL}/l/${slug}/${L}?video_id=${ytVideoId}&timestamp_sec=42`, { redirect: 'manual', headers: { 'user-agent': UA } });
    const heat = await poll(() => getYoutubeTimestampHeatmap(workspace.id, ytVideoId).catch(() => []), (r) => Array.isArray(r) && r.length > 0, 12000);
    check('YouTube timestamp heatmap has a bucket', Array.isArray(heat) && heat.length > 0, heat);

    // Reddit subreddit stats (reddit-platform smart link)
    await fetch(`${BASE_URL}/l/${slug}/${redditLink.id}?subreddit=e2e_sub`, { redirect: 'manual', headers: { 'user-agent': UA } });
    const reddit = await poll(() => getRedditRevenueStats(workspace.id).catch(() => []), (r) => Array.isArray(r) && r.some((x: any) => x.subreddit === 'e2e_sub'), 12000);
    check('Reddit stats include the clicked subreddit', Array.isArray(reddit) && reddit.some((x: any) => x.subreddit === 'e2e_sub'), reddit);

    // DM keyword stats (keyword rides utm_term on the click)
    await fetch(`${BASE_URL}/l/${slug}/${L}?keyword=e2ekw`, { redirect: 'manual', headers: { 'user-agent': UA } });
    const dm = await poll(() => getDMKeywordRevenueStats(workspace.id).catch(() => []), (r) => Array.isArray(r) && r.some((x: any) => x.keyword === 'e2ekw'), 12000);
    check('DM keyword stats include the clicked keyword', Array.isArray(dm) && dm.some((x: any) => x.keyword === 'e2ekw'), dm);
  }

  // ---- Cleanup ----
  await prisma.workspace.delete({ where: { id: workspace.id } }).catch((e) => console.error('cleanup failed:', e));
  console.log('  cleaned up fixtures');

  console.log(`\n=== FULL E2E result: ${passed} passed, ${failed} failed ===\n`);
  await prisma.$disconnect();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (e) => { console.error('harness crashed:', e); await prisma.$disconnect().catch(() => {}); process.exit(1); });
