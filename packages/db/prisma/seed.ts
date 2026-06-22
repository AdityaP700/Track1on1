import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const realYouTubeSources = [
  {
    platformId: 'UCUyDOdBWhC1MCxEjC46d-zw',
    displayName: 'Alex Hormozi',
  },
  {
    platformId: 'UCcefcZRL2oaA_uBNeo5UOWg',
    displayName: 'Y Combinator',
  },
  {
    platformId: 'UC_MvaiC2SRo1EUDVpuF62SQ',
    displayName: 'Consulting Business School',
  },
];

const realYouTubeVideos = [
  {
    externalId: 'VSoyTVWfAsw',
    title: 'How To Price To Make The Most Money',
    description: 'Real public YouTube video used for local YouTube sync testing.',
    url: 'https://youtube.com/watch?v=VSoyTVWfAsw',
    thumbnailUrl: 'https://i.ytimg.com/vi/VSoyTVWfAsw/hqdefault.jpg',
    durationSec: 58,
    viewCount: 404249,
    likeCount: 28963,
    commentCount: 178,
    channelTitle: 'Alex Hormozi',
    publishedAt: new Date('2024-09-08T01:30:14Z'),
  },
  {
    externalId: '4hjiRmgmHiU',
    title: 'How To Price For B2B | Startup School',
    description: 'Real public YouTube video used for local YouTube sync testing.',
    url: 'https://youtube.com/watch?v=4hjiRmgmHiU',
    thumbnailUrl: 'https://i.ytimg.com/vi/4hjiRmgmHiU/hqdefault.jpg',
    durationSec: 1066,
    viewCount: 143970,
    likeCount: 4371,
    commentCount: 95,
    channelTitle: 'Y Combinator',
    publishedAt: new Date('2024-07-25T17:00:04Z'),
  },
  {
    externalId: 'FTCzCcP-W5M',
    title: 'Starting a Consulting Business? Focus on these 3 Things',
    description: 'Real public YouTube video used for local YouTube sync testing.',
    url: 'https://youtube.com/watch?v=FTCzCcP-W5M',
    thumbnailUrl: 'https://i.ytimg.com/vi/FTCzCcP-W5M/hqdefault.jpg',
    durationSec: 801,
    viewCount: 180161,
    likeCount: 5533,
    commentCount: 236,
    channelTitle: 'Consulting Business School',
    publishedAt: new Date('2020-07-07T08:02:37Z'),
  },
];

async function clearWorkspaceData() {
  await prisma.leadActivity.deleteMany();
  await prisma.leadVerification.deleteMany();
  await prisma.leadListMember.deleteMany();
  await prisma.leadList.deleteMany();
  await prisma.buyerDetectionProfile.deleteMany();
  await prisma.buyerDetectionAnalysis.deleteMany();
  await prisma.buyerDetectionCache.deleteMany();
  await prisma.youTubeComment.deleteMany();
  await prisma.youTubeSyncState.deleteMany();
  await prisma.contentAttribution.deleteMany();
  await prisma.contentScore.deleteMany();
  await prisma.attributionRun.deleteMany();
  await prisma.dMKeyword.deleteMany();
  await prisma.dMCampaign.deleteMany();
  await prisma.conversionTouch.deleteMany();
  await prisma.conversion.deleteMany();
  await prisma.journey.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.identityNode.deleteMany();
  await prisma.visitor.deleteMany();
  await prisma.smartLink.deleteMany();
  await prisma.content.deleteMany();
  await prisma.contentSource.deleteMany();
  await prisma.member.deleteMany();
  await prisma.user.deleteMany();
  await prisma.workspace.deleteMany();
}

async function main() {
  console.log('Seeding Track 1on1 with real YouTube-only starter data...');
  await clearWorkspaceData();

  await prisma.plan.upsert({
    where: { key: 'starter' },
    update: {},
    create: {
      key: 'starter',
      name: 'Starter Plan',
    },
  });

  const workspace = await prisma.workspace.create({
    data: {
      name: 'Track 1on1 Workspace',
      slug: 'acme',
    },
  });

  for (const source of realYouTubeSources) {
    await prisma.contentSource.create({
      data: {
        workspaceId: workspace.id,
        platform: 'YOUTUBE',
        platformId: source.platformId,
        displayName: source.displayName,
      },
    });
  }

  for (const video of realYouTubeVideos) {
    await prisma.content.create({
      data: {
        workspaceId: workspace.id,
        platform: 'YOUTUBE',
        ...video,
      },
    });
  }

  console.log('Seed complete.');
  console.log(`Workspace: ${workspace.slug} (${workspace.id})`);
  console.log(`YouTube sources: ${realYouTubeSources.length}`);
  console.log(`Tracked videos: ${realYouTubeVideos.length}`);
  console.log('No fake customers, purchases, attribution, DM campaigns, or buyer comments were created.');
}

main()
  .catch((error) => {
    console.error('Seeding failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
