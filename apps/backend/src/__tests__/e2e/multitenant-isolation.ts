/**
 * Multi-tenant isolation harness.
 *
 * Exercises tenant boundaries without relying on demo data:
 *   - SmartLink redirects are scoped by workspace slug.
 *   - SmartLink analytics/conversion APIs cannot read another workspace's link.
 *   - Provider webhook event ids dedupe per workspace, not globally.
 *   - Foreign smartLink/content ids in a webhook are ignored for attribution.
 *   - Integration secrets/connections are isolated per workspace.
 *
 * Run:
 *   npx tsx src/__tests__/e2e/multitenant-isolation.ts
 */
import 'dotenv/config';
import crypto from 'crypto';
import { prisma } from 'track1on1-db';
import { encryptSecret } from '../../services/webhook-attribution.js';

process.env.TRACK1ON1_NO_SERVER = 'true';

const { app } = await import('../../index.js');

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail?: unknown) {
  if (condition) {
    passed += 1;
    console.log(`  OK ${name}`);
  } else {
    failed += 1;
    console.error(`  FAIL ${name}${detail !== undefined ? ` - ${JSON.stringify(detail)}` : ''}`);
  }
}

function skip(reason: string): never {
  console.log(`\nSKIP multi-tenant E2E: ${reason}\n`);
  process.exit(0);
}

function authHeaders(): Record<string, string> {
  return process.env.API_KEY ? { authorization: `Bearer ${process.env.API_KEY}` } : {};
}

async function request(path: string, init: RequestInit = {}) {
  return app.request(`http://tenant-test.local${path}`, init);
}

async function createTenant(tag: string, suffix: 'a' | 'b') {
  const workspace = await prisma.workspace.create({
    data: {
      slug: `mt-${tag}-${suffix}`,
      name: `MT ${tag.toUpperCase()} ${suffix.toUpperCase()}`,
    },
  });
  const content = await prisma.content.create({
    data: {
      workspaceId: workspace.id,
      platform: 'YOUTUBE',
      externalId: `video-${tag}-${suffix}`,
      title: `Tenant ${suffix.toUpperCase()} Video`,
      url: `https://youtube.com/watch?v=video-${tag}-${suffix}`,
      publishedAt: new Date(),
    },
  });
  const link = await prisma.smartLink.create({
    data: {
      workspaceId: workspace.id,
      contentId: content.id,
      slug: `mt-${tag}-${suffix}-link`,
      destination: `https://example.com/${suffix}/offer`,
    },
  });

  return { workspace, content, link };
}

async function main() {
  console.log('\n=== Multi-tenant isolation E2E ===');

  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    skip('Postgres is not reachable');
  }

  if (process.env.REQUIRE_AUTH === 'true' && !process.env.API_KEY) {
    skip('REQUIRE_AUTH=true but API_KEY is not set, so API route checks cannot run');
  }

  const tag = crypto.randomUUID().slice(0, 8);
  const tenantA = await createTenant(tag, 'a');
  const tenantB = await createTenant(tag, 'b');

  try {
    console.log(`  seeded A=${tenantA.workspace.slug} B=${tenantB.workspace.slug}`);

    const noAuth = await request(`/api/workspaces/${tenantA.workspace.slug}/smart-links/${tenantA.link.id}/analytics`);
    check(
      'workspace API requires auth when REQUIRE_AUTH=true',
      process.env.REQUIRE_AUTH === 'true' ? noAuth.status === 401 : noAuth.status !== 500,
      { status: noAuth.status },
    );

    const redirectA = await request(`/l/${tenantA.workspace.slug}/${tenantA.link.id}`, {
      headers: { 'user-agent': 'Track1on1 MultiTenant E2E' },
    });
    const locationA = redirectA.headers.get('location') ?? '';
    check('tenant A smartlink redirects', redirectA.status === 302, { status: redirectA.status, locationA });
    check('tenant A redirect stamps tenant A slug', locationA.includes(`t1o1_workspace_slug=${tenantA.workspace.slug}`), locationA);

    const wrongRedirect = await request(`/l/${tenantB.workspace.slug}/${tenantA.link.id}`, {
      headers: { 'user-agent': 'Track1on1 MultiTenant E2E' },
    });
    check('tenant B cannot open tenant A smartlink', wrongRedirect.status === 404, { status: wrongRedirect.status });

    const analyticsA = await request(`/api/workspaces/${tenantA.workspace.slug}/smart-links/${tenantA.link.id}/analytics`, {
      headers: authHeaders(),
    });
    const analyticsABody = await analyticsA.json().catch(() => ({})) as any;
    check('tenant A can read its smartlink analytics', analyticsA.status === 200 && analyticsABody.smartLink?.id === tenantA.link.id, analyticsABody);

    const crossAnalytics = await request(`/api/workspaces/${tenantB.workspace.slug}/smart-links/${tenantA.link.id}/analytics`, {
      headers: authHeaders(),
    });
    check('tenant B cannot read tenant A smartlink analytics', crossAnalytics.status === 404, { status: crossAnalytics.status });

    const crossConversionApi = await request(`/api/workspaces/${tenantB.workspace.slug}/smart-links/${tenantA.link.id}/conversions`, {
      method: 'POST',
      headers: { ...authHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify({ eventType: 'purchase', revenueUsd: 123, email: `cross-api-${tag}@example.com` }),
    });
    check('tenant B cannot post conversion to tenant A smartlink API', crossConversionApi.status === 404, { status: crossConversionApi.status });

    const sharedProviderEventId = `shared-provider-event-${tag}`;
    const webhookA = await request(`/webhooks/${tenantA.workspace.slug}/custom`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: sharedProviderEventId,
        type: 'purchase',
        email: `buyer-a-${tag}@example.com`,
        revenue_usd: 11,
        t1o1_smart_link_id: tenantA.link.id,
      }),
    });
    const webhookABody = await webhookA.json().catch(() => ({})) as any;
    check('tenant A webhook attributed to tenant A smartlink', webhookA.status === 200 && webhookABody.smartLinkId === tenantA.link.id, webhookABody);

    const webhookB = await request(`/webhooks/${tenantB.workspace.slug}/custom`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: sharedProviderEventId,
        type: 'purchase',
        email: `buyer-b-${tag}@example.com`,
        revenue_usd: 22,
        t1o1_smart_link_id: tenantB.link.id,
      }),
    });
    const webhookBBody = await webhookB.json().catch(() => ({})) as any;
    check('same provider event id is not duplicated across tenants', webhookB.status === 200 && webhookBBody.duplicate !== true, webhookBBody);
    check('tenant B webhook attributed to tenant B smartlink', webhookBBody.smartLinkId === tenantB.link.id, webhookBBody);

    const sameEventRows = await prisma.webhookEvent.findMany({
      where: { provider: 'custom', providerEventId: sharedProviderEventId },
      select: { workspaceId: true, status: true },
      orderBy: { workspaceId: 'asc' },
    });
    check(
      'provider event uniqueness is tenant-scoped in DB',
      sameEventRows.length === 2 &&
        sameEventRows.some((row) => row.workspaceId === tenantA.workspace.id) &&
        sameEventRows.some((row) => row.workspaceId === tenantB.workspace.id),
      sameEventRows,
    );

    const poison = await request(`/webhooks/${tenantB.workspace.slug}/custom`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: `foreign-link-${tag}`,
        type: 'purchase',
        email: `foreign-link-${tag}@example.com`,
        revenue_usd: 33,
        t1o1_smart_link_id: tenantA.link.id,
        t1o1_content_id: tenantA.content.id,
      }),
    });
    const poisonBody = await poison.json().catch(() => ({})) as any;
    check('foreign tenant smartlink id is ignored in webhook response', poison.status === 200 && poisonBody.smartLinkId === null, poisonBody);
    check('foreign tenant content id is ignored in webhook response', poisonBody.contentId === null, poisonBody);

    const poisonConversion = await prisma.conversion.findUnique({
      where: { externalEventId: `${tenantB.workspace.id}:custom:foreign-link-${tag}` },
      include: { touches: true },
    });
    check('foreign tenant webhook creates no cross-tenant touch', !!poisonConversion && poisonConversion.touches.length === 0, poisonConversion?.touches);

    await request(`/api/workspaces/${tenantA.workspace.slug}/integrations/secrets`, {
      method: 'POST',
      headers: { ...authHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'typeform', signingSecret: `secret-a-${tag}`, allowUnsigned: false }),
    });
    await request(`/api/workspaces/${tenantB.workspace.slug}/integrations/secrets`, {
      method: 'POST',
      headers: { ...authHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'typeform', signingSecret: `secret-b-${tag}`, allowUnsigned: true }),
    });

    const [secretA, secretB] = await Promise.all([
      prisma.integrationSecret.findUnique({
        where: { workspaceId_provider: { workspaceId: tenantA.workspace.id, provider: 'typeform' } },
      }),
      prisma.integrationSecret.findUnique({
        where: { workspaceId_provider: { workspaceId: tenantB.workspace.id, provider: 'typeform' } },
      }),
    ]);
    check('integration secrets are stored per workspace', !!secretA && !!secretB && secretA.id !== secretB.id, {
      secretA: secretA?.workspaceId,
      secretB: secretB?.workspaceId,
    });
    check('integration secret settings do not bleed across tenants', secretA?.allowUnsigned === false && secretB?.allowUnsigned === true, {
      a: secretA?.allowUnsigned,
      b: secretB?.allowUnsigned,
    });

    await Promise.all([
      prisma.integrationConnection.create({
        data: {
          workspaceId: tenantA.workspace.id,
          provider: 'hubspot',
          providerAccountId: `acct-a-${tag}`,
          providerAccountName: 'Tenant A HubSpot',
          accessToken: encryptSecret(`access-a-${tag}`),
          status: 'connected',
          setupStatus: 'configured',
        },
      }),
      prisma.integrationConnection.create({
        data: {
          workspaceId: tenantB.workspace.id,
          provider: 'hubspot',
          providerAccountId: `acct-b-${tag}`,
          providerAccountName: 'Tenant B HubSpot',
          accessToken: encryptSecret(`access-b-${tag}`),
          status: 'connected',
          setupStatus: 'manual_required',
        },
      }),
    ]);

    const statusA = await request(`/api/workspaces/${tenantA.workspace.slug}/integrations/status`, { headers: authHeaders() });
    const statusB = await request(`/api/workspaces/${tenantB.workspace.slug}/integrations/status`, { headers: authHeaders() });
    const statusABody = await statusA.json().catch(() => ({})) as any;
    const statusBBody = await statusB.json().catch(() => ({})) as any;
    check(
      'integration status for tenant A only returns tenant A connection',
      statusABody.nativeConnections?.some((c: any) => c.providerAccountId === `acct-a-${tag}`) &&
        !statusABody.nativeConnections?.some((c: any) => c.providerAccountId === `acct-b-${tag}`),
      statusABody.nativeConnections,
    );
    check(
      'integration status for tenant B only returns tenant B connection',
      statusBBody.nativeConnections?.some((c: any) => c.providerAccountId === `acct-b-${tag}`) &&
        !statusBBody.nativeConnections?.some((c: any) => c.providerAccountId === `acct-a-${tag}`),
      statusBBody.nativeConnections,
    );
  } finally {
    await prisma.workspace.deleteMany({
      where: { id: { in: [tenantA.workspace.id, tenantB.workspace.id] } },
    }).catch((error) => console.error('cleanup failed:', error));
    console.log('  cleaned up tenant fixtures');
  }

  console.log(`\n=== Multi-tenant isolation result: ${passed} passed, ${failed} failed ===\n`);
  await prisma.$disconnect();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error('Multi-tenant isolation harness crashed:', error);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
