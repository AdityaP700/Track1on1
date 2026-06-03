import { PrismaClient } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding Track 1ON1 database with sample data...');

  // 1. Create Workspace
  const workspace = await prisma.workspace.upsert({
    where: { slug: 'acme' },
    update: {},
    create: {
      name: 'Acme Creator Inc.',
      slug: 'acme',
    },
  });

  console.log(`✓ Workspace created: ${workspace.name}`);

  // 2. Create Content Sources
  const ytSource = await prisma.contentSource.upsert({
    where: {
      workspaceId_platform_platformId: {
        workspaceId: workspace.id,
        platform: 'YOUTUBE',
        platformId: 'UCacme123',
      },
    },
    update: {},
    create: {
      workspaceId: workspace.id,
      platform: 'YOUTUBE',
      platformId: 'UCacme123',
      displayName: 'Acme YouTube Channel',
    },
  });

  const igSource = await prisma.contentSource.create({
    data: {
      workspaceId: workspace.id,
      platform: 'INSTAGRAM',
      platformId: 'acmecreator',
      displayName: 'Acme Creator Instagram',
    },
  });

  const redditSource = await prisma.contentSource.create({
    data: {
      workspaceId: workspace.id,
      platform: 'REDDIT',
      platformId: 'acme_creator',
      displayName: 'Acme Reddit Account',
    },
  });

  console.log(`✓ Content sources created (YouTube, Instagram, Reddit)`);

  // 3. Create Content Items
  const video1 = await prisma.content.create({
    data: {
      workspaceId: workspace.id,
      platform: 'YOUTUBE',
      externalId: 'vid_101',
      title: 'How I Built My Agency to $50k/mo',
      url: 'https://youtube.com/watch?v=vid_101',
      publishedAt: new Date('2026-05-01T12:00:00Z'),
    },
  });

  const video2 = await prisma.content.create({
    data: {
      workspaceId: workspace.id,
      platform: 'YOUTUBE',
      externalId: 'vid_102',
      title: '10 Automations That Save 20 Hours',
      url: 'https://youtube.com/watch?v=vid_102',
      publishedAt: new Date('2026-05-08T12:00:00Z'),
    },
  });

  const igPost = await prisma.content.create({
    data: {
      workspaceId: workspace.id,
      platform: 'INSTAGRAM',
      externalId: 'post_202',
      title: 'Workflow automation setup',
      url: 'https://instagram.com/acmecreator/p/post_202',
      publishedAt: new Date('2026-05-03T12:00:00Z'),
    },
  });

  console.log(`✓ Content items created (2 videos, 1 Instagram post)`);

  // 4. Create SmartLinks
  const smartLink1 = await prisma.smartLink.create({
    data: {
      workspaceId: workspace.id,
      contentId: video1.id,
      slug: 'l/acme/agency-guide',
      destination: 'https://acme.com/guide-pdf',
    },
  });

  const smartLink2 = await prisma.smartLink.create({
    data: {
      workspaceId: workspace.id,
      contentId: video2.id,
      slug: 'l/acme/automations',
      destination: 'https://acme.com/automation-course',
    },
  });

  const smartLink3 = await prisma.smartLink.create({
    data: {
      workspaceId: workspace.id,
      contentId: igPost.id,
      slug: 'l/acme/workflow-checklist',
      destination: 'https://acme.com/workflow-checklist',
    },
  });

  console.log(`✓ SmartLinks deployed (3 links created)`);

  // 5. Create DM Campaigns
  const dmCampaign1 = await prisma.dMCampaign.create({
    data: {
      workspaceId: workspace.id,
      platform: 'INSTAGRAM',
      name: 'Insta Reels Checklist',
      isActive: true,
      keywords: {
        create: [
          {
            keyword: 'guide',
            replyMessage: 'Hey! Here is the workflow checklist guide you requested.',
            linkAttached: smartLink1.id,
          },
          {
            keyword: 'scale',
            replyMessage: 'Ready to scale? Check out our scaling checklist.',
            linkAttached: smartLink3.id,
          },
        ],
      },
    },
  });

  const dmCampaign2 = await prisma.dMCampaign.create({
    data: {
      workspaceId: workspace.id,
      platform: 'TWITTER',
      name: 'Twitter Giveaway Training',
      isActive: true,
      keywords: {
        create: [
          {
            keyword: 'training',
            replyMessage: 'Thanks for entering! Here is the training guide.',
            linkAttached: smartLink1.id,
          },
        ],
      },
    },
  });

  console.log(`✓ DM Campaigns created (Instagram + Twitter)`);

  // 6. Create Visitors with Identity Stitching
  const visitor1 = await prisma.visitor.create({
    data: {
      workspaceId: workspace.id,
      identityNodes: {
        create: [
          { type: 'COOKIE', value: 'cookie_alex_123' },
          { type: 'EMAIL', value: 'alex.rivera@gmail.com' },
          { type: 'STRIPE_CUST_ID', value: 'cust_alex_001' },
        ],
      },
    },
  });

  const visitor2 = await prisma.visitor.create({
    data: {
      workspaceId: workspace.id,
      identityNodes: {
        create: [
          { type: 'COOKIE', value: 'cookie_sarah_456' },
          { type: 'EMAIL', value: 'sarah@nocodeflow.co' },
          { type: 'X_USERNAME', value: 'sarah_nocodeflow' },
        ],
      },
    },
  });

  const visitor3 = await prisma.visitor.create({
    data: {
      workspaceId: workspace.id,
      identityNodes: {
        create: [
          { type: 'COOKIE', value: 'cookie_marcus_789' },
          { type: 'EMAIL', value: 'marcus@millerdigital.com' },
          { type: 'STRIPE_CUST_ID', value: 'cust_marcus_002' },
        ],
      },
    },
  });

  console.log(`✓ Visitors created with identity stitching (3 resolved customers)`);

  // 7. Create Journeys & Conversions
  const journey1 = await prisma.journey.create({
    data: {
      visitorId: visitor1.id,
      conversions: {
        create: [
          {
            eventType: 'purchase',
            revenueUsd: new Decimal('2500.00'),
            currency: 'USD',
          },
        ],
      },
    },
  });

  const journey2 = await prisma.journey.create({
    data: {
      visitorId: visitor2.id,
      conversions: {
        create: [
          {
            eventType: 'purchase',
            revenueUsd: new Decimal('1200.00'),
            currency: 'USD',
          },
        ],
      },
    },
  });

  const journey3 = await prisma.journey.create({
    data: {
      visitorId: visitor3.id,
      conversions: {
        create: [
          {
            eventType: 'purchase',
            revenueUsd: new Decimal('4900.00'),
            currency: 'USD',
          },
        ],
      },
    },
  });

  console.log(`✓ Journeys & Conversions created (3 customer journeys with revenue)`);

  // 8. Create Customers
  const customer1 = await prisma.customer.create({
    data: {
      workspaceId: workspace.id,
      visitorId: visitor1.id,
      email: 'alex.rivera@gmail.com',
      name: 'Alex Rivera',
      ltvUsd: new Decimal('2500.00'),
    },
  });

  const customer2 = await prisma.customer.create({
    data: {
      workspaceId: workspace.id,
      visitorId: visitor2.id,
      email: 'sarah@nocodeflow.co',
      name: 'Sarah Chen',
      ltvUsd: new Decimal('1200.00'),
    },
  });

  const customer3 = await prisma.customer.create({
    data: {
      workspaceId: workspace.id,
      visitorId: visitor3.id,
      email: 'marcus@millerdigital.com',
      name: 'Marcus Miller',
      ltvUsd: new Decimal('4900.00'),
    },
  });

  console.log(`✓ Customers created (3 customer profiles with LTV)`);

  // 9. Create Content Attribution Records
  await prisma.contentAttribution.create({
    data: {
      contentId: video1.id,
      attributionRunId: 'run_001',
      modelType: 'FIRST_TOUCH',
      revenueUsd: new Decimal('9300.00'),
    },
  });

  await prisma.contentAttribution.create({
    data: {
      contentId: video2.id,
      attributionRunId: 'run_001',
      modelType: 'FIRST_TOUCH',
      revenueUsd: new Decimal('4100.00'),
    },
  });

  await prisma.contentAttribution.create({
    data: {
      contentId: igPost.id,
      attributionRunId: 'run_001',
      modelType: 'FIRST_TOUCH',
      revenueUsd: new Decimal('14200.00'),
    },
  });

  console.log(`✓ Content Attribution records created (multiple attribution models)`);

  console.log('\n✅ Database seeding complete!');
  console.log(`\nWorkspace: ${workspace.slug} (${workspace.id})`);
  console.log(`Visitors: 3 (with identity stitching)`);
  console.log(`Journeys: 3 (with conversions)`);
  console.log(`Customers: 3 (with LTV scoring)`);
  console.log(`Content: 3 items (YouTube + Instagram)`);
  console.log(`SmartLinks: 3 deployed`);
  console.log(`DM Campaigns: 2 active`);
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
