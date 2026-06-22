/**
 * Local end-to-end webhook harness.
 *
 * Exercises the FULL ingestion path against a running server + live stack:
 *   seed workspace/content/smartlink  →  POST realistic payloads (JSON + form)
 *   →  assert HTTP success  →  assert DB persistence + attribution + revenue.
 *
 * Run:
 *   1. Start Postgres, Redis, ClickHouse (docker compose up -d) and the API:
 *        npm run dev            # in apps/backend
 *   2. In another shell:
 *        npm run test:e2e       # WEBHOOK_BASE_URL overrides http://localhost:3001
 *
 * The harness is STACK-GATED: if the server or Postgres is unreachable it prints
 * a clear notice and exits 0 (so it never false-fails in an infra-less CI).
 */
import crypto from 'crypto';
import { prisma } from 'track1on1-db';

const BASE_URL = (process.env.WEBHOOK_BASE_URL ?? 'http://localhost:3001').replace(/\/+$/, '');

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) {
    passed++;
    console.log(`  ✔ ${name}`);
  } else {
    failed++;
    console.error(`  ✖ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`);
  }
}

function skip(reason: string): never {
  console.log(`\n⚠  E2E skipped: ${reason}`);
  console.log('   Start the stack (Postgres/Redis/ClickHouse) and `npm run dev`, then re-run `npm run test:e2e`.\n');
  process.exit(0);
}

async function serverUp(): Promise<{ up: boolean; redis?: string; clickhouse?: string }> {
  try {
    const res = await fetch(`${BASE_URL}/health`, { signal: AbortSignal.timeout(3000) });
    const body = (await res.json().catch(() => ({}))) as any;
    return { up: true, redis: body?.services?.redis, clickhouse: body?.services?.clickhouse };
  } catch {
    return { up: false };
  }
}

async function dbUp(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

async function main() {
  console.log(`\n=== Webhook E2E harness → ${BASE_URL} ===`);

  const health = await serverUp();
  if (!health.up) skip(`API not reachable at ${BASE_URL}/health`);
  if (!(await dbUp())) skip('Postgres not reachable (DATABASE_URL)');
  if (health.redis !== 'ok') skip(`Redis not healthy (status: ${health.redis ?? 'unknown'}) — event ingestion needs it`);
  if (health.clickhouse !== 'ok') {
    console.log('  ℹ ClickHouse not healthy — DB persistence still verified; analytics ingestion may warn.');
  }

  // ---- Seed fixtures -----------------------------------------------------
  const tag = crypto.randomUUID().slice(0, 8);
  const slug = `e2e-${tag}`;
  const workspace = await prisma.workspace.create({ data: { slug, name: `E2E ${tag}` } });
  const content = await prisma.content.create({
    data: {
      workspaceId: workspace.id,
      platform: 'YOUTUBE',
      externalId: `e2e_vid_${tag}`,
      title: 'E2E Test Video',
      url: `https://youtube.com/watch?v=e2e_${tag}`,
      publishedAt: new Date(),
    },
  });
  const link = await prisma.smartLink.create({
    data: {
      workspaceId: workspace.id,
      contentId: content.id,
      slug: `e2e-link-${tag}`,
      destination: 'https://example.com/offer',
    },
  });
  console.log(`  seeded workspace=${slug} content=${content.id} smartLink=${link.id}`);

  try {
    // ---- Case 1: JSON payload (custom provider, no signature secret) ----
    const jsonEventId = `e2e_json_${tag}`;
    const jsonRes = await fetch(`${BASE_URL}/webhooks/${slug}/custom`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'purchase',
        id: jsonEventId,
        email: 'json-buyer@example.com',
        revenue_usd: 297,
        t1o1_smart_link_id: link.id,
      }),
    });
    const jsonBody = (await jsonRes.json().catch(() => ({}))) as any;
    check('JSON webhook returns 200', jsonRes.status === 200, { status: jsonRes.status, jsonBody });
    check('JSON webhook reports success', jsonBody.success === true, jsonBody);
    check('JSON eventType = purchase', jsonBody.eventType === 'purchase', jsonBody.eventType);
    check('JSON revenue mapped to 297', Number(jsonBody.revenueUsd) === 297, jsonBody.revenueUsd);
    check('JSON attributed to seeded smartLink', jsonBody.smartLinkId === link.id, jsonBody.smartLinkId);

    // ---- Case 2: FORM-ENCODED payload (ActiveCampaign-style brackets) ---
    const formEventId = `e2e_form_${tag}`;
    const formBody = new URLSearchParams({
      type: 'purchase',
      id: formEventId,
      'contact[email]': 'form-buyer@example.com',
      revenue_usd: '149',
      t1o1_smart_link_id: link.id,
    }).toString();
    const formRes = await fetch(`${BASE_URL}/webhooks/${slug}/custom`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });
    const formResBody = (await formRes.json().catch(() => ({}))) as any;
    check('FORM webhook returns 200 (was 400 before fix)', formRes.status === 200, { status: formRes.status, formResBody });
    check('FORM webhook reports success', formResBody.success === true, formResBody);
    check('FORM revenue mapped to 149', Number(formResBody.revenueUsd) === 149, formResBody.revenueUsd);
    check('FORM attributed to seeded smartLink', formResBody.smartLinkId === link.id, formResBody.smartLinkId);

    // ---- Case 3: invalid JSON → 400 ------------------------------------
    const badRes = await fetch(`${BASE_URL}/webhooks/${slug}/custom`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not valid json',
    });
    check('Invalid JSON body returns 400', badRes.status === 400, { status: badRes.status });

    // ---- Verify DB persistence + attribution ---------------------------
    const jsonExternalId = `${workspace.id}:custom:${jsonEventId}`;
    const formExternalId = `${workspace.id}:custom:${formEventId}`;
    const [jsonConv, formConv] = await Promise.all([
      prisma.conversion.findUnique({ where: { externalEventId: jsonExternalId }, include: { touches: true } }),
      prisma.conversion.findUnique({ where: { externalEventId: formExternalId }, include: { touches: true } }),
    ]);

    check('JSON conversion persisted', !!jsonConv, jsonExternalId);
    check('JSON conversion revenue persisted = 297', !!jsonConv && Number(jsonConv.revenueUsd) === 297, jsonConv?.revenueUsd);
    check('JSON conversion attributed to content', !!jsonConv?.touches?.some((t) => t.contentId === content.id), jsonConv?.touches);
    check('FORM conversion persisted', !!formConv, formExternalId);
    check('FORM conversion revenue persisted = 149', !!formConv && Number(formConv.revenueUsd) === 149, formConv?.revenueUsd);

    // ---- Idempotency: replay the JSON event, expect duplicate ----------
    const replay = await fetch(`${BASE_URL}/webhooks/${slug}/custom`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'purchase', id: jsonEventId, email: 'json-buyer@example.com', revenue_usd: 297, t1o1_smart_link_id: link.id }),
    });
    const replayBody = (await replay.json().catch(() => ({}))) as any;
    check('Replayed event flagged duplicate (idempotent)', replayBody.duplicate === true, replayBody);

    // ---- Replay defense for events with NO provider id (content-hash fallback) ----
    const noIdPayload = JSON.stringify({ type: 'form_submit', email: 'noid@example.com', t1o1_smart_link_id: link.id });
    const noId1 = await fetch(`${BASE_URL}/webhooks/${slug}/custom`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: noIdPayload,
    });
    const noId1Body = (await noId1.json().catch(() => ({}))) as any;
    const noId2 = await fetch(`${BASE_URL}/webhooks/${slug}/custom`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: noIdPayload,
    });
    const noId2Body = (await noId2.json().catch(() => ({}))) as any;
    check('No-event-id payload accepted first time', noId1Body.success === true && !noId1Body.duplicate, noId1Body);
    check('Identical no-id replay deduped via content hash', noId2Body.duplicate === true, noId2Body);
  } finally {
    // ---- Cleanup (cascade removes content/smartlink/journeys/conversions) ----
    await prisma.workspace.delete({ where: { id: workspace.id } }).catch((e) => console.error('cleanup failed:', e));
    console.log('  cleaned up fixtures');
  }

  console.log(`\n=== E2E result: ${passed} passed, ${failed} failed ===\n`);
  await prisma.$disconnect();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error('E2E harness crashed:', error);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
