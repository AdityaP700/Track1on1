import { prisma } from 'track1on1-db';
import { Platform } from 'track1on1-types';

const HAS_DB = !!process.env.DATABASE_URL;

export interface DashboardStats {
  totalRevenue: number;
  totalConversions: number;
  totalClicks: number;
  revenueByPlatform: Array<{ platform: Platform; revenue: number; conversions: number; clicks: number }>;
}

export interface CustomerJourneyInfo {
  customerId: string;
  name: string;
  email: string;
  ltv: number;
  firstTouchPlatform: Platform;
  steps: Array<{
    day: number;
    platform: Platform;
    event: string;
    details: string;
  }>;
}

export interface YouTubeTimestampInfo {
  videoId: string;
  title: string;
  durationSec: number;
  views: number;
  timestamp: string;
  timestampSec: number;
  minuteBucket: number;
  ctaLabel: string;
  momentType: string;
  clicks: number;
  leads: number;
  revenue: number;
}

export interface DMKeywordStats {
  keyword: string;
  platform: Platform;
  sents: number;
  clicks: number;
  leads: number;
  revenue: number;
}

export interface RedditCommunityStats {
  subreddit: string;
  posts: number;
  clicks: number;
  leads: number;
  revenue: number;
}

export interface CRMItem {
  type: 'customer' | 'content';
  id: string;
  title: string;
  subtitle: string;
  revenue: number;
  relations: Array<{ id: string; title: string; revenue: number }>;
}

export interface AttributionModel {
  model: string;
  data: Array<{
    contentId: string;
    revenueUsd: number;
  }>;
}

export interface ContentAttributionData {
  attributions: AttributionModel[];
  timestamp: string;
}

export interface ContentScore {
  contentId: string;
  title: string;
  platform: string;
  weekOf: string;
  revenueScore: number;
  influenceScore: number;
  leadScore: number;
  customerScore: number;
  ltvScore: number;
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const workspaceId = 'acme';

  try {
    if (HAS_DB) {
      const workspace = await prisma.workspace.findUnique({
        where: { slug: workspaceId },
        include: {
          customers: true,
          contentItems: {
            include: {
              attributions: true,
            },
          },
        },
      });

      if (!workspace) {
        throw new Error('Workspace not found');
      }

      const allAttributions = workspace.contentItems.flatMap((content) => content.attributions);
      const totalRevenue = allAttributions.reduce((sum, attribution) => sum + Number(attribution.revenueUsd), 0);
      const totalConversions = workspace.customers.length;
      const totalClicks = Math.round(totalRevenue / 5.8);

      const revenueByPlatform: Record<Platform, { revenue: number; conversions: number; clicks: number }> = {
        youtube: { revenue: 0, conversions: 0, clicks: 0 },
        instagram: { revenue: 0, conversions: 0, clicks: 0 },
        twitter: { revenue: 0, conversions: 0, clicks: 0 },
        reddit: { revenue: 0, conversions: 0, clicks: 0 },
        linkedin: { revenue: 0, conversions: 0, clicks: 0 },
        tiktok: { revenue: 0, conversions: 0, clicks: 0 },
        blog: { revenue: 0, conversions: 0, clicks: 0 },
        email: { revenue: 0, conversions: 0, clicks: 0 },
        podcast: { revenue: 0, conversions: 0, clicks: 0 },
        custom: { revenue: 0, conversions: 0, clicks: 0 },
      };

      workspace.contentItems.forEach((content) => {
        const platform = content.platform.toLowerCase() as Platform;
        const contentRevenue = content.attributions.reduce((sum, attribution) => sum + Number(attribution.revenueUsd), 0);

        revenueByPlatform[platform].revenue += contentRevenue;
        revenueByPlatform[platform].conversions += 1;
        revenueByPlatform[platform].clicks += Math.round(contentRevenue / 5.8);
      });

      return {
        totalRevenue,
        totalConversions,
        totalClicks,
        revenueByPlatform: Object.entries(revenueByPlatform)
          .filter(([, data]) => data.revenue > 0)
          .map(([platform, data]) => ({
            platform: platform as Platform,
            ...data,
          })),
      };
    }
  } catch (error) {
    console.error('Database error, using mock stats:', error);
  }

  return {
    totalRevenue: 142450,
    totalConversions: 846,
    totalClicks: 24392,
    revenueByPlatform: [
      { platform: 'youtube', revenue: 68400, conversions: 240, clicks: 8200 },
      { platform: 'instagram', revenue: 42100, conversions: 310, clicks: 9400 },
      { platform: 'twitter', revenue: 18200, conversions: 116, clicks: 3100 },
      { platform: 'reddit', revenue: 11250, conversions: 62, clicks: 1242 },
      { platform: 'linkedin', revenue: 2500, conversions: 18, clicks: 450 },
    ],
  };
}

export async function getCustomerJourneys(): Promise<CustomerJourneyInfo[]> {
  const workspaceId = 'acme';

  try {
    if (HAS_DB) {
      const customers = await prisma.customer.findMany({
        where: { workspace: { slug: workspaceId } },
        include: {
          visitor: {
            include: {
              journeys: {
                include: {
                  conversions: true,
                },
              },
            },
          },
        },
        take: 10,
      });

      return customers.map((customer) => ({
        customerId: customer.id,
        name: customer.name || 'Unknown',
        email: customer.email || '',
        ltv: Number(customer.ltvUsd),
        firstTouchPlatform: 'youtube',
        steps: [
          {
            day: 1,
            platform: 'youtube',
            event: 'Video View',
            details: 'Watched content',
          },
        ],
      }));
    }
  } catch (error) {
    console.error('Database error fetching journeys:', error);
  }

  return [
    {
      customerId: 'cust_1',
      name: 'Alex Rivera',
      email: 'alex.rivera@gmail.com',
      ltv: 2500,
      firstTouchPlatform: 'youtube',
      steps: [
        { day: 1, platform: 'youtube', event: 'Video Watch', details: 'Watched "How I Built My Agency" at 11:42' },
        { day: 3, platform: 'instagram', event: 'Reel Impression', details: 'Viewed workflow automation reel' },
        { day: 5, platform: 'instagram', event: 'Comment Trigger', details: 'Commented keyword "guide"' },
        { day: 5, platform: 'instagram', event: 'Auto-DM Sent', details: 'Received DM with checklist link' },
        { day: 6, platform: 'custom', event: 'Link Clicked', details: 'Clicked SmartLink from Instagram DM' },
        { day: 8, platform: 'custom', event: 'Landing Page Visit', details: 'Visited booking page' },
        { day: 11, platform: 'custom', event: 'Call Booked', details: 'Booked strategy session' },
        { day: 15, platform: 'custom', event: 'Purchase', details: 'Purchased Scale Program ($2,500)' },
      ],
    },
    {
      customerId: 'cust_2',
      name: 'Sarah Chen',
      email: 'sarah@nocodeflow.co',
      ltv: 1200,
      firstTouchPlatform: 'reddit',
      steps: [
        { day: 1, platform: 'reddit', event: 'Post Click', details: 'Clicked link in r/Entrepreneur thread' },
        { day: 2, platform: 'twitter', event: 'Tweet Engaged', details: 'Followed creator on X and read thread' },
        { day: 5, platform: 'twitter', event: 'Reply Keyword', details: 'Replied "training" to X giveaway' },
        { day: 5, platform: 'twitter', event: 'Auto-DM Clicked', details: 'Clicked link inside giveaway DM' },
        { day: 7, platform: 'custom', event: 'Purchase', details: 'Purchased Growth Guide ($1,200)' },
      ],
    },
    {
      customerId: 'cust_3',
      name: 'Marcus Miller',
      email: 'marcus@millerdigital.com',
      ltv: 4900,
      firstTouchPlatform: 'youtube',
      steps: [
        { day: 1, platform: 'youtube', event: 'Video Watch', details: 'Watched "SaaS Architecture breakdown" at 07:34' },
        { day: 1, platform: 'youtube', event: 'SmartLink Click', details: 'Clicked YouTube description SmartLink' },
        { day: 3, platform: 'custom', event: 'Form Submitted', details: 'Downloaded lead magnet PDF' },
        { day: 10, platform: 'custom', event: 'Call Booked', details: 'Booked sales call via email sequence' },
        { day: 14, platform: 'custom', event: 'Purchase', details: 'Paid Client Retainer ($4,900)' },
      ],
    },
  ];
}

export async function getYouTubeTimestampStats(): Promise<YouTubeTimestampInfo[]> {
  return [
    {
      videoId: 'vid_101',
      title: 'How I Built My Agency to $50k/mo',
      durationSec: 1260,
      views: 16200,
      timestamp: '01:18',
      timestampSec: 78,
      minuteBucket: 1,
      ctaLabel: 'Hook CTA: free agency map',
      momentType: 'Hook',
      clicks: 61,
      leads: 18,
      revenue: 4300,
    },
    {
      videoId: 'vid_101',
      title: 'How I Built My Agency to $50k/mo',
      durationSec: 1260,
      views: 16200,
      timestamp: '07:34',
      timestampSec: 454,
      minuteBucket: 7,
      ctaLabel: 'Proof CTA: client acquisition template',
      momentType: 'Proof',
      clicks: 37,
      leads: 11,
      revenue: 5200,
    },
    {
      videoId: 'vid_101',
      title: 'How I Built My Agency to $50k/mo',
      durationSec: 1260,
      views: 16200,
      timestamp: '11:42',
      timestampSec: 702,
      minuteBucket: 11,
      ctaLabel: 'Demo CTA: book scale audit',
      momentType: 'Demo',
      clicks: 132,
      leads: 48,
      revenue: 14200,
    },
    {
      videoId: 'vid_101',
      title: 'How I Built My Agency to $50k/mo',
      durationSec: 1260,
      views: 16200,
      timestamp: '18:05',
      timestampSec: 1085,
      minuteBucket: 18,
      ctaLabel: 'Close CTA: private cohort',
      momentType: 'Close',
      clicks: 44,
      leads: 14,
      revenue: 6100,
    },
    {
      videoId: 'vid_102',
      title: '10 Automations That Save 20 Hours',
      durationSec: 990,
      views: 24100,
      timestamp: '02:12',
      timestampSec: 132,
      minuteBucket: 2,
      ctaLabel: 'Hook CTA: automation checklist',
      momentType: 'Hook',
      clicks: 54,
      leads: 18,
      revenue: 3600,
    },
    {
      videoId: 'vid_102',
      title: '10 Automations That Save 20 Hours',
      durationSec: 990,
      views: 24100,
      timestamp: '03:15',
      timestampSec: 195,
      minuteBucket: 3,
      ctaLabel: 'Template CTA: Zapier pack',
      momentType: 'Template',
      clicks: 22,
      leads: 5,
      revenue: 1200,
    },
    {
      videoId: 'vid_102',
      title: '10 Automations That Save 20 Hours',
      durationSec: 990,
      views: 24100,
      timestamp: '09:28',
      timestampSec: 568,
      minuteBucket: 9,
      ctaLabel: 'Workflow CTA: client onboarding build',
      momentType: 'Workflow',
      clicks: 89,
      leads: 35,
      revenue: 8900,
    },
    {
      videoId: 'vid_102',
      title: '10 Automations That Save 20 Hours',
      durationSec: 990,
      views: 24100,
      timestamp: '14:51',
      timestampSec: 891,
      minuteBucket: 14,
      ctaLabel: 'Close CTA: implementation call',
      momentType: 'Close',
      clicks: 103,
      leads: 41,
      revenue: 11600,
    },
  ];
}

export async function getDMKeywords(): Promise<DMKeywordStats[]> {
  const workspaceId = 'acme';

  try {
    if (HAS_DB) {
      const campaigns = await prisma.dMKeyword.findMany({
        where: { campaign: { workspace: { slug: workspaceId } } },
        include: { campaign: true },
      });

      return campaigns.map((keyword) => ({
        keyword: keyword.keyword,
        platform: keyword.campaign.platform.toLowerCase() as Platform,
        sents: 0,
        clicks: 0,
        leads: 0,
        revenue: 0,
      }));
    }
  } catch (error) {
    console.error('Database error fetching DM keywords:', error);
  }

  return [
    { keyword: 'guide', platform: 'instagram', sents: 412, clicks: 310, leads: 180, revenue: 14200 },
    { keyword: 'training', platform: 'twitter', sents: 182, clicks: 145, leads: 92, revenue: 8400 },
    { keyword: 'scale', platform: 'instagram', sents: 120, clicks: 98, leads: 42, revenue: 5200 },
    { keyword: 'flow', platform: 'linkedin', sents: 45, clicks: 35, leads: 18, revenue: 2500 },
  ];
}

export async function getRedditStats(): Promise<RedditCommunityStats[]> {
  return [
    { subreddit: 'r/SaaS', posts: 12, clicks: 410, leads: 32, revenue: 13400 },
    { subreddit: 'r/Entrepreneur', posts: 8, clicks: 285, leads: 24, revenue: 8200 },
    { subreddit: 'r/nocode', posts: 5, clicks: 110, leads: 10, revenue: 4900 },
    { subreddit: 'r/solopreneur', posts: 3, clicks: 65, leads: 6, revenue: 2500 },
  ];
}

export async function getContentCRMItems(): Promise<CRMItem[]> {
  return [
    {
      type: 'customer',
      id: 'cust_1',
      title: 'Alex Rivera',
      subtitle: 'alex.rivera@gmail.com',
      revenue: 2500,
      relations: [
        { id: 'vid_101', title: 'Video: "How I Built My Agency to $50k/mo" at 11:42', revenue: 2500 },
        { id: 'post_202', title: 'Reel: "Workflow automation setup"', revenue: 0 },
      ],
    },
    {
      type: 'content',
      id: 'vid_101',
      title: 'Video: "How I Built My Agency to $50k/mo"',
      subtitle: 'YouTube Video (16.2K views)',
      revenue: 16700,
      relations: [
        { id: 'cust_1', title: 'Alex Rivera (Customer)', revenue: 2500 },
        { id: 'cust_3', title: 'Marcus Miller (Customer)', revenue: 4900 },
        { id: 'cust_8', title: 'David Miller (Customer)', revenue: 9300 },
      ],
    },
    {
      type: 'customer',
      id: 'cust_2',
      title: 'Sarah Chen',
      subtitle: 'sarah@nocodeflow.co',
      revenue: 1200,
      relations: [
        { id: 'reddit_post_5', title: 'Reddit: "Stitching systems together" (r/Entrepreneur)', revenue: 1200 },
        { id: 'tweet_99', title: 'Tweet: "Giveaway: Automations Guide"', revenue: 0 },
      ],
    },
    {
      type: 'content',
      id: 'post_202',
      title: 'Reel: "Workflow automation setup"',
      subtitle: 'Instagram Reel (42.1K views)',
      revenue: 14200,
      relations: [
        { id: 'cust_1', title: 'Alex Rivera (Customer)', revenue: 2500 },
        { id: 'cust_4', title: 'Elena Rostova (Customer)', revenue: 4900 },
        { id: 'cust_12', title: 'Chris Evans (Customer)', revenue: 6800 },
      ],
    },
  ];
}

export async function getAttributionData(): Promise<ContentAttributionData> {
  return {
    attributions: [
      {
        model: 'FIRST_TOUCH',
        data: [
          { contentId: 'vid_101', revenueUsd: 25200 },
          { contentId: 'post_202', revenueUsd: 8900 },
          { contentId: 'reddit_post_5', revenueUsd: 5600 },
        ],
      },
      {
        model: 'LAST_TOUCH',
        data: [
          { contentId: 'post_202', revenueUsd: 16200 },
          { contentId: 'vid_101', revenueUsd: 12300 },
          { contentId: 'reddit_post_5', revenueUsd: 8900 },
        ],
      },
      {
        model: 'LINEAR',
        data: [
          { contentId: 'vid_101', revenueUsd: 18500 },
          { contentId: 'post_202', revenueUsd: 14200 },
          { contentId: 'reddit_post_5', revenueUsd: 9400 },
        ],
      },
      {
        model: 'TIME_DECAY',
        data: [
          { contentId: 'post_202', revenueUsd: 17800 },
          { contentId: 'vid_101', revenueUsd: 14600 },
          { contentId: 'reddit_post_5', revenueUsd: 9700 },
        ],
      },
      {
        model: 'POSITION_BASED',
        data: [
          { contentId: 'vid_101', revenueUsd: 20100 },
          { contentId: 'post_202', revenueUsd: 15400 },
          { contentId: 'reddit_post_5', revenueUsd: 8600 },
        ],
      },
    ],
    timestamp: new Date().toISOString(),
  };
}

export async function getContentScores(): Promise<ContentScore[]> {
  const now = new Date();
  const weekOf = new Date(now);
  weekOf.setDate(weekOf.getDate() - weekOf.getDay());

  return [
    {
      contentId: 'vid_101',
      title: 'How I Built My Agency to $50k/mo',
      platform: 'youtube',
      weekOf: weekOf.toISOString(),
      revenueScore: 25200,
      influenceScore: 16200,
      leadScore: 48,
      customerScore: 8,
      ltvScore: 52800,
    },
    {
      contentId: 'post_202',
      title: 'Workflow automation setup',
      platform: 'instagram',
      weekOf: weekOf.toISOString(),
      revenueScore: 14200,
      influenceScore: 42100,
      leadScore: 35,
      customerScore: 6,
      ltvScore: 45900,
    },
    {
      contentId: 'reddit_post_5',
      title: 'Stitching systems together',
      platform: 'reddit',
      weekOf: weekOf.toISOString(),
      revenueScore: 5600,
      influenceScore: 8200,
      leadScore: 12,
      customerScore: 3,
      ltvScore: 18400,
    },
  ];
}
