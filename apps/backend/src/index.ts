import 'dotenv/config';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { prisma, Prisma, type PlatformType } from 'track1on1-db';
import { ClickHouseAnalyticsEvent, Platform, YouTubeDashboardResponse, YouTubeVideoCard } from 'track1on1-types';
import { clickhouse, ensureEventsSchema, getContentFunnelEvents, getDailyClickEvents, getSmartLinkAnalytics, getVisitorVideoClicks, getWorkspaceCountryBreakdown, getYoutubeTimestampHeatmap } from 'track1on1-clickhouse';

import crypto from 'crypto';

import config from './config.js';
import { connectRedis, disconnectRedis, redis } from './redis.js';
import {
  eventsQueue,
  dmWebhookQueue,
  attributionQueue,
  scoringQueue,
  buyerDetectionQueue,
  youtubeCommentSyncQueue,
  closeWorkers,
  queueBuyerDetectionAnalysis,
  queueYouTubeCommentSync,
  scheduleYouTubeRealtimeCommentSync,
  scheduleRetentionSweep,
  queueZernioAnalyticsSync,
  scheduleZernioAnalyticsSync as scheduleQueuedZernioAnalyticsSync,
} from './queues.js';
import { normalizePhoneToE164, resolveIdentity } from './identity.js';
import { rateLimiter, structuredLogger, workspaceAuthGuard, httpsEnforcer } from './middleware.js';
import {
  verifyClerkBearer,
  upsertUser,
  createWorkspaceForUser,
  listUserWorkspaces,
  defaultWorkspaceName,
  type AuthedUser,
} from './services/auth-user.js';
import { getAdvancedIntelligence } from './services/advanced-intelligence.js';
import { getAttributionTimeseries, type AttributionMode } from './services/attribution-timeseries.js';
import { csvCell as csvCellShared } from './services/csv.js';
import { mapOpportunity } from './services/opportunities.js';
import { mapVerificationWebhook, fetchStripeCustomerRevenue } from './services/verification-connectors.js';
import { eraseAuthor, getAuditLog, purgeOldComments, recordExportAudit } from './services/governance.js';
import { getVideoPerformanceMetrics, getWorkspaceFunnelSummary, getContentPerformanceMetrics, summarizeContentFunnel, platformLabel } from './services/video-performance.js';
import {
  captureWebhookConversion,
  decryptSecret,
  encryptSecret,
  extractProviderEventId,
  isWebhookProvider,
  mapWebhookPayload,
  WebhookProvider,
} from './services/webhook-attribution.js';
import { getTrackingScriptCode } from './services/tracking-script.js';
import {
  createPrivacyToken,
  deleteSubjectData,
  exportSubjectData,
  getSubjectStatus,
  hashEmail,
  isBotUserAgent,
  logPrivacyRequest,
  recordOptOut,
  shouldTrackRequest,
  trackingCookieOptions,
  verifyPrivacyToken,
} from './services/privacy.js';
import {
  addLeadsToList,
  backfillCompositeScores,
  bulkUpdateLeads,
  createLeadList,
  deleteLeadList,
  getLeadActivity,
  getLeadComments,
  getLeadListMembers,
  isOutreachStatus,
  isVerificationSource,
  listLeadLists,
  pushLeadsToCrm,
  queryLeads,
  updateLead,
  verifyLead,
  type LeadFilter,
} from './services/lead-management.js';
import {
  fetchYouTubeChannelMetadata,
  fetchYouTubeAudienceRetention,
  fetchYouTubeChannelVideos,
  fetchYouTubeVideoMetadata,
  syncYouTubeVideoComments,
} from './services/youtube.js';
import { disconnectYouTube, deleteYouTubeData } from './services/youtube-privacy.js';
import { runRetentionSweep } from './services/retention.js';
import { sendPrivacyVerificationEmail } from './services/email.js';
import {
  createProfile as zernioCreateProfile,
  getConnectUrl as zernioGetConnectUrl,
  listAccounts as zernioListAccounts,
  toZernioPlatform,
  isZernioConfigured,
  listWebhooks as zernioListWebhooks,
  createWebhook as zernioCreateWebhook,
  getAnalytics as zernioGetAnalytics,
  getDailyMetrics as zernioGetDailyMetrics,
  getFollowerStats as zernioGetFollowerStats,
  getInstagramAccountInsights as zernioGetInstagramAccountInsights,
  getInstagramDemographics as zernioGetInstagramDemographics,
  getInstagramFollowerHistory as zernioGetInstagramFollowerHistory,
  getYouTubeChannelInsights as zernioGetYouTubeChannelInsights,
  getYouTubeDailyViews as zernioGetYouTubeDailyViews,
  getYouTubeDemographics as zernioGetYouTubeDemographics,
  updateYouTubeVideoMetadata as zernioUpdateYouTubeVideoMetadata,
  replyToComment as zernioReplyToComment,
  deleteAccount as zernioDeleteAccount,
} from './services/zernio.js';
import { verifyZernioSignature, applyZernioInboxEvent } from './services/zernio-inbox.js';
import {
  getWorkspacePlan,
  assertCanConnectAccount,
  assertCanCreateSmartLink,
  hasClickQuota,
  incrementClicks,
  ensurePlansSeeded,
  PlanLimitError,
} from './services/plans.js';
import { registerFeatureRoutes } from './routes-features.js';
import {
  verifyStripeSignature,
  verifyGenericWebhookSignature,
  verifyBase64HmacSignature,
  verifyStandardWebhooksSignature,
  verifyClickFunnelsSignature,
  verifyCloseSignature,
  verifyGoHighLevelSignature,
  verifyHubSpotV3Signature,
  timingSafeEqualString,
  isStripeTimestampFresh,
  isStandardWebhooksTimestampFresh,
  isClickFunnelsTimestampFresh,
  isCloseTimestampFresh,
  isHubSpotTimestampFresh,
} from './services/webhook-signature.js';
import { readWebhookRequest } from './services/webhook-body.js';
import {
  buildCanonicalJourneyEvent,
  parseUserAgentSummary,
  toAnalyticsPlatform,
  toUuid,
} from './services/journey-events.js';
import {
  BLOCKED_NO_VERIFIED_TRIGGER_ERROR,
  PIPEDREAM_PROVIDER_CONFIGS,
  PIPEDREAM_PROVIDER_KEYS,
  PIPEDREAM_TRIGGER_DEPLOY_MAX_ATTEMPTS,
  PIPEDREAM_TRIGGER_RETRY_BASE_MS,
  UNKNOWN_PIPEDREAM_TRIGGER_COMPONENT_ID,
  connectionMetadata,
  findMissingRequiredTriggerProps,
  getConfiguredPipedreamTriggerConfigs as resolveConfiguredPipedreamTriggerConfigs,
  integrationStateFromSetup,
  isPipedreamProvider,
  mergeConnectionMetadata,
  normalizeExternalEventId,
  pipedreamEnvironmentReadiness,
  shouldEnqueueAttributionForConversion,
  type PipedreamProviderConfig,
  type PipedreamProviderKey,
  type PipedreamTriggerConfig,
  type ProviderWebhookSetupConfig,
} from './services/integration-reliability.js';

export const app = new Hono();

const youtubeTimestampClickSchema = z.object({
  videoId: z.string().min(1).max(128),
  timestampSec: z.number().int().nonnegative().max(24 * 60 * 60),
  contentId: z.string().uuid().optional(),
  smartLinkId: z.string().uuid().optional(),
  sessionId: z.string().uuid().optional(),
  visitorId: z.string().uuid().optional(),
  revenueUsd: z.number().nonnegative().optional(),
  redirect: z.boolean().optional(),
});

const connectYouTubeChannelSchema = z.object({
  channel: z.string().trim().min(1).max(255),
  displayName: z.string().trim().min(1).max(255).optional(),
  importVideos: z.boolean().optional(),
  maxResults: z.number().int().min(1).max(50).optional(),
});

const selectYouTubeAccountSchema = z.object({
  accountId: z.string().trim().min(1).max(255),
  importVideos: z.boolean().optional(),
  maxResults: z.number().int().min(1).max(50).optional(),
});

const addYouTubeVideoSchema = z.object({
  video: z.string().trim().min(1).max(255),
});

const bulkUpdateYouTubeDescriptionsSchema = z.object({
  videoIds: z.array(z.string().trim().min(1).max(128)).min(1).max(50),
  findUrl: z.string().trim().min(1).max(2048),
  matchHostname: z.boolean().optional(),
  preserveQuery: z.boolean().optional(),
});

const socialAnalyticsSyncSchema = z.object({
  days: z.number().int().min(1).max(90).optional(),
  platform: z.string().trim().min(1).max(40).optional(),
  accountId: z.string().trim().min(1).max(128).optional(),
});

const createSmartLinkSchema = z.object({
  destination: z.string().trim().url().max(2048),
  timestampSec: z.number().int().nonnegative().max(24 * 60 * 60).optional(),
});

const createGenericSmartLinkSchema = createSmartLinkSchema.extend({
  campaign: z.string().trim().max(120).optional(),
});

const customTrackingPlatformSchema = z.enum([
  'EMAIL',
  'INSTAGRAM',
  'TWITTER',
  'TIKTOK',
  'YOUTUBE',
  'LINKEDIN',
  'FACEBOOK',
  'BLOG',
  'PODCAST',
  'CUSTOM',
]);

const createCustomTrackingContentSchema = z.object({
  platform: customTrackingPlatformSchema,
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().max(1000).optional(),
  url: z.string().trim().url().max(2048),
  externalId: z.string().trim().min(1).max(255).optional(),
  thumbnailUrl: z.string().trim().url().max(2048).optional(),
  publishedAt: z.string().datetime().optional(),
});

const emailTrackingLinksSchema = z.object({
  contentId: z.string().uuid().optional(),
  smartLinkId: z.string().uuid().optional(),
  campaign: z.string().trim().max(160).optional(),
  recipientEmail: z.string().trim().email().optional(),
  recipientEmailHash: z.string().trim().regex(/^[a-f0-9]{64}$/i).optional(),
  links: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(120),
        text: z.string().trim().max(200).optional(),
        url: z.string().trim().url().max(2048),
      }),
    )
    .max(50)
    .default([]),
});

const emailLinkInputSchema = z.object({
  id: z.string().trim().min(1).max(120),
  text: z.string().trim().max(200).optional(),
  url: z.string().trim().url().max(2048),
  smartLinkId: z.string().uuid().optional(),
});

const createEmailCampaignSchema = z.object({
  name: z.string().trim().min(1).max(180),
  description: z.string().trim().max(1000).optional(),
  expectedRecipients: z.number().int().positive().max(2_000_000).optional(),
  contentId: z.string().uuid().optional(),
  metadata: z.record(z.unknown()).optional(),
});

const updateEmailCampaignSchema = z.object({
  status: z.enum(['active', 'completed', 'archived']).optional(),
  name: z.string().trim().min(1).max(180).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  expectedRecipients: z.number().int().positive().max(2_000_000).nullable().optional(),
  metadata: z.record(z.unknown()).optional(),
});

const createEmailMessageSchema = z.object({
  campaignId: z.string().uuid().optional(),
  contentId: z.string().uuid().optional(),
  smartLinkId: z.string().uuid().optional(),
  recipientEmail: z.string().trim().email().optional(),
  recipientEmailHash: z.string().trim().regex(/^[a-f0-9]{64}$/i).optional(),
  subject: z.string().trim().min(1).max(300),
  links: z.array(emailLinkInputSchema).max(50).default([]),
  expiresInDays: z.number().int().min(1).max(365).optional(),
  metadata: z.record(z.unknown()).optional(),
});

const emailBounceSchema = z.object({
  messageId: z.string().uuid().optional(),
  token: z.string().trim().min(24).max(255).optional(),
  reason: z.string().trim().max(500).optional(),
  recipientEmail: z.string().trim().email().optional(),
  recipientEmailHash: z.string().trim().regex(/^[a-f0-9]{64}$/i).optional(),
  occurredAt: z.string().datetime().optional(),
});

const conversionCaptureSchema = z.object({
  eventType: z.enum(['purchase', 'call_booked', 'form_submit']).default('purchase'),
  revenueUsd: z.number().nonnegative().optional(),
  currency: z.string().trim().length(3).transform((value) => value.toUpperCase()).default('USD'),
  visitorId: z.string().trim().min(1).max(255).optional(),
  sessionId: z.string().uuid().optional(),
  email: z.string().trim().email().optional(),
  externalId: z.string().trim().max(255).optional(),
});

const providerWebhookPreviewSchema = z.object({
  provider: z.string().trim().min(1).max(64),
  payload: z.unknown(),
});

const integrationSecretSchema = z.object({
  provider: z.string().trim().min(1).max(64),
  signingSecret: z.string().trim().min(1).max(1024),
  allowUnsigned: z.boolean().default(false),
  enabledEvents: z.array(z.string()).default([]),
});

const NATIVE_OAUTH_PROVIDERS = ['stripe', 'hubspot', 'whop', 'teachable', 'kit', 'typeform', 'gohighlevel', 'slack', 'youtube', 'calendly', 'zoom', 'salesforce', 'pipedrive'] as const;
type NativeOAuthProvider = (typeof NATIVE_OAUTH_PROVIDERS)[number];

type NativeOAuthProviderConfig = {
  provider: NativeOAuthProvider;
  label: string;
  clientIdEnv?: keyof typeof config;
  clientSecretEnv?: keyof typeof config;
  redirectUrlEnv: keyof typeof config;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  requiredScopesParam?: 'scope' | 'required_scopes';
  tenantCredentialProvider?: 'workspace_secret';
  scopeParam?: 'scope' | 'scopes';
  scopeSeparator?: string;
  extraAuthorizeParams?: Record<string, string>;
  authStyle?: 'basic' | 'body';
  tokenContentType?: 'form' | 'json';
  pkce?: boolean;
  userInfoUrl?: string;
  accountIdKeys: string[];
  accountNameKeys?: string[];
};

type OAuthRuntimeConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  schoolId?: string;
};

const NATIVE_OAUTH_CONFIGS: Record<NativeOAuthProvider, NativeOAuthProviderConfig> = {
  stripe: {
    provider: 'stripe',
    label: 'Stripe',
    clientIdEnv: 'STRIPE_CLIENT_ID',
    clientSecretEnv: 'STRIPE_CLIENT_SECRET',
    redirectUrlEnv: 'STRIPE_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://connect.stripe.com/oauth/authorize',
    tokenUrl: 'https://connect.stripe.com/oauth/token',
    scopes: ['read_write'],
    authStyle: 'basic',
    accountIdKeys: ['stripe_user_id'],
    accountNameKeys: ['stripe_user_id'],
  },
  hubspot: {
    provider: 'hubspot',
    label: 'HubSpot',
    clientIdEnv: 'HUBSPOT_CLIENT_ID',
    clientSecretEnv: 'HUBSPOT_CLIENT_SECRET',
    redirectUrlEnv: 'HUBSPOT_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://app.hubspot.com/oauth/authorize',
    tokenUrl: 'https://api.hubapi.com/oauth/v1/token',
    scopes: ['crm.objects.contacts.read', 'crm.objects.deals.read', 'crm.schemas.contacts.read'],
    authStyle: 'body',
    accountIdKeys: ['hub_id', 'hubId'],
    accountNameKeys: ['hub_domain', 'hubDomain'],
  },
  whop: {
    provider: 'whop',
    label: 'Whop',
    clientIdEnv: 'WHOP_CLIENT_ID',
    clientSecretEnv: 'WHOP_CLIENT_SECRET',
    redirectUrlEnv: 'WHOP_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://api.whop.com/oauth/authorize',
    tokenUrl: 'https://api.whop.com/oauth/token',
    scopes: ['openid', 'profile', 'email'],
    authStyle: 'body',
    tokenContentType: 'json',
    pkce: true,
    userInfoUrl: 'https://api.whop.com/oauth/userinfo',
    accountIdKeys: ['userinfo.sub', 'sub', 'access_token'],
    accountNameKeys: ['userinfo.email', 'userinfo.preferred_username', 'userinfo.name', 'email', 'preferred_username', 'name'],
  },
  teachable: {
    provider: 'teachable',
    label: 'Teachable',
    redirectUrlEnv: 'TEACHABLE_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://sso.teachable.com/secure/{school_id}/identity/oauth_provider/authorize',
    tokenUrl: 'https://developers.teachable.com/v1/current_user/oauth2/token',
    scopes: ['name:read', 'email:read'],
    requiredScopesParam: 'required_scopes',
    tenantCredentialProvider: 'workspace_secret',
    authStyle: 'body',
    tokenContentType: 'form',
    pkce: true,
    userInfoUrl: 'https://developers.teachable.com/v1/current_user/me',
    accountIdKeys: ['userinfo.email', 'userinfo.id', 'access_token'],
    accountNameKeys: ['userinfo.email', 'userinfo.name', 'name', 'email'],
  },
  kit: {
    provider: 'kit',
    label: 'Kit',
    clientIdEnv: 'KIT_CLIENT_ID',
    clientSecretEnv: 'KIT_CLIENT_SECRET',
    redirectUrlEnv: 'KIT_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://api.kit.com/v4/oauth/authorize',
    tokenUrl: 'https://api.kit.com/v4/oauth/token',
    scopes: ['public'],
    authStyle: 'body',
    tokenContentType: 'json',
    userInfoUrl: 'https://api.kit.com/v4/account',
    accountIdKeys: ['userinfo.account.id', 'userinfo.id', 'account.id', 'id', 'access_token'],
    accountNameKeys: ['userinfo.account.name', 'userinfo.name', 'userinfo.account.email_address', 'userinfo.email_address', 'name', 'email_address'],
  },
  typeform: {
    provider: 'typeform',
    label: 'Typeform',
    clientIdEnv: 'TYPEFORM_CLIENT_ID',
    clientSecretEnv: 'TYPEFORM_CLIENT_SECRET',
    redirectUrlEnv: 'TYPEFORM_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://api.typeform.com/oauth/authorize',
    tokenUrl: 'https://api.typeform.com/oauth/token',
    scopes: ['offline', 'accounts:read', 'forms:read', 'responses:read', 'webhooks:read', 'webhooks:write'],
    authStyle: 'body',
    tokenContentType: 'form',
    userInfoUrl: 'https://api.typeform.com/me',
    accountIdKeys: ['userinfo.alias', 'userinfo.user_id', 'userinfo.email', 'alias', 'user_id', 'email', 'access_token'],
    accountNameKeys: ['userinfo.email', 'userinfo.alias', 'userinfo.name', 'email', 'alias', 'name'],
  },
  gohighlevel: {
    provider: 'gohighlevel',
    label: 'GoHighLevel',
    clientIdEnv: 'GOHIGHLEVEL_CLIENT_ID',
    clientSecretEnv: 'GOHIGHLEVEL_CLIENT_SECRET',
    redirectUrlEnv: 'GOHIGHLEVEL_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://marketplace.gohighlevel.com/oauth/chooselocation',
    tokenUrl: 'https://services.leadconnectorhq.com/oauth/token',
    scopes: ['contacts.readonly', 'opportunities.readonly', 'payments/orders.readonly'],
    authStyle: 'body',
    accountIdKeys: ['locationId', 'companyId', 'access_token'],
    accountNameKeys: ['locationName', 'companyName', 'locationId'],
  },
  slack: {
    provider: 'slack',
    label: 'Slack',
    clientIdEnv: 'SLACK_CLIENT_ID',
    clientSecretEnv: 'SLACK_CLIENT_SECRET',
    redirectUrlEnv: 'SLACK_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://slack.com/oauth/v2/authorize',
    tokenUrl: 'https://slack.com/api/oauth.v2.access',
    scopes: ['channels:read', 'users:read', 'chat:write'],
    authStyle: 'body',
    accountIdKeys: ['team.id', 'enterprise.id', 'authed_user.id'],
    accountNameKeys: ['team.name', 'enterprise.name'],
  },
  youtube: {
    provider: 'youtube',
    label: 'YouTube',
    clientIdEnv: 'GOOGLE_CLIENT_ID',
    clientSecretEnv: 'GOOGLE_CLIENT_SECRET',
    redirectUrlEnv: 'GOOGLE_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scopes: ['https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly'],
    extraAuthorizeParams: { access_type: 'offline', prompt: 'consent' },
    authStyle: 'body',
    accountIdKeys: ['id_token', 'access_token'],
  },
  calendly: {
    provider: 'calendly',
    label: 'Calendly',
    clientIdEnv: 'CALENDLY_CLIENT_ID',
    clientSecretEnv: 'CALENDLY_CLIENT_SECRET',
    redirectUrlEnv: 'CALENDLY_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://auth.calendly.com/oauth/authorize',
    tokenUrl: 'https://auth.calendly.com/oauth/token',
    scopes: ['default'],
    authStyle: 'basic',
    accountIdKeys: ['owner', 'organization', 'access_token'],
  },
  zoom: {
    provider: 'zoom',
    label: 'Zoom',
    clientIdEnv: 'ZOOM_CLIENT_ID',
    clientSecretEnv: 'ZOOM_CLIENT_SECRET',
    redirectUrlEnv: 'ZOOM_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://zoom.us/oauth/authorize',
    tokenUrl: 'https://zoom.us/oauth/token',
    scopes: [],
    authStyle: 'basic',
    accountIdKeys: ['account_id', 'access_token'],
  },
  salesforce: {
    provider: 'salesforce',
    label: 'Salesforce',
    clientIdEnv: 'SALESFORCE_CLIENT_ID',
    clientSecretEnv: 'SALESFORCE_CLIENT_SECRET',
    redirectUrlEnv: 'SALESFORCE_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://login.salesforce.com/services/oauth2/authorize',
    tokenUrl: 'https://login.salesforce.com/services/oauth2/token',
    scopes: ['api', 'refresh_token'],
    authStyle: 'body',
    accountIdKeys: ['id', 'instance_url'],
    accountNameKeys: ['instance_url'],
  },
  pipedrive: {
    provider: 'pipedrive',
    label: 'Pipedrive',
    clientIdEnv: 'PIPEDRIVE_CLIENT_ID',
    clientSecretEnv: 'PIPEDRIVE_CLIENT_SECRET',
    redirectUrlEnv: 'PIPEDRIVE_OAUTH_REDIRECT_URL',
    authorizeUrl: 'https://oauth.pipedrive.com/oauth/authorize',
    tokenUrl: 'https://oauth.pipedrive.com/oauth/token',
    scopes: [],
    authStyle: 'basic',
    accountIdKeys: ['api_domain', 'access_token'],
    accountNameKeys: ['api_domain'],
  },
};

function isNativeOAuthProvider(provider: string): provider is NativeOAuthProvider {
  return (NATIVE_OAUTH_PROVIDERS as readonly string[]).includes(provider);
}

function pipedreamHost() {
  return config.PIPEDREAM_API_BASE_URL.replace(/\/+$/, '');
}

function isPipedreamConfigured() {
  return Boolean(
    config.PIPEDREAM_CLIENT_ID?.trim() &&
    config.PIPEDREAM_CLIENT_SECRET?.trim() &&
    config.PIPEDREAM_PROJECT_ID?.trim(),
  );
}

function pipedreamConnectReadiness() {
  const env = pipedreamEnvironmentReadiness(config.PIPEDREAM_ENVIRONMENT);
  return {
    configured: isPipedreamConfigured(),
    projectIdConfigured: Boolean(config.PIPEDREAM_PROJECT_ID?.trim()),
    clientCredentialsConfigured: Boolean(config.PIPEDREAM_CLIENT_ID?.trim() && config.PIPEDREAM_CLIENT_SECRET?.trim()),
    apiBaseUrl: pipedreamHost(),
    ...env,
  };
}

let pipedreamTokenCache: { accessToken: string; expiresAt: number } | null = null;
let pipedreamRuntimeWebhookSigningKey: string | null = null;

async function getPipedreamAccessToken() {
  if (!isPipedreamConfigured()) return null;
  if (pipedreamTokenCache && pipedreamTokenCache.expiresAt > Date.now() + 60_000) {
    return pipedreamTokenCache.accessToken;
  }

  const response = await fetch(`${pipedreamHost()}/v1/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'client_credentials',
      client_id: config.PIPEDREAM_CLIENT_ID,
      client_secret: config.PIPEDREAM_CLIENT_SECRET,
      scope: 'connect:*',
    }),
  });
  const body = await response.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error?: string };
  if (!response.ok || !body.access_token) {
    throw new Error(body.error ?? `Pipedream OAuth token request failed (${response.status})`);
  }
  const expiresInMs = Math.max(60, body.expires_in ?? 3600) * 1000;
  pipedreamTokenCache = {
    accessToken: body.access_token,
    expiresAt: Date.now() + expiresInMs,
  };
  return body.access_token;
}

async function pipedreamHeaders() {
  const token = await getPipedreamAccessToken();
  if (!token) throw new Error('Pipedream is not configured');
  return {
    Authorization: `Bearer ${token}`,
    'x-pd-environment': config.PIPEDREAM_ENVIRONMENT,
    'Content-Type': 'application/json',
  };
}

function pipedreamExternalUserId(workspaceId: string) {
  return `workspace_${workspaceId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 180);
}

function pipedreamPublicMetadata(config: PipedreamProviderConfig) {
  return {
    provider: config.provider,
    broker: 'pipedream',
    pipedreamAppSlug: config.pipedreamAppSlug,
    pipedreamAuthMode: config.authMode,
    launchNote: config.launchNote,
  };
}

function buildProviderWebhookSetup(
  c: any,
  workspaceSlug: string,
  setup?: ProviderWebhookSetupConfig,
) {
  if (!setup) return null;
  return {
    ...setup,
    endpointUrl: buildConnectedProviderWebhookUrl(c, workspaceSlug, setup.endpointProvider),
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parsePipedreamSignature(signature: string | undefined) {
  if (!signature) return null;
  const parts = Object.fromEntries(
    signature.split(',').map((part) => {
      const [key, ...rest] = part.trim().split('=');
      return [key, rest.join('=')];
    }),
  );
  return parts.t && parts.v1 ? { timestamp: parts.t, signature: parts.v1 } : null;
}

function isPipedreamSignatureValid(rawBody: string, signature: string | undefined) {
  const keys = [
    config.PIPEDREAM_WEBHOOK_SIGNING_KEY?.trim(),
    pipedreamRuntimeWebhookSigningKey?.trim(),
  ].filter((key): key is string => Boolean(key));
  if (keys.length === 0) return config.NODE_ENV !== 'production';
  return keys.some((key) => isPipedreamSignatureValidWithKey(rawBody, signature, key));
}

function isPipedreamSignatureValidWithKey(rawBody: string, signature: string | undefined, signingKey: string) {
  const parsed = parsePipedreamSignature(signature);
  if (!parsed) return false;
  const timestampSec = Number.parseInt(parsed.timestamp, 10);
  if (!Number.isFinite(timestampSec)) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - timestampSec) > 300) return false;
  const expected = crypto
    .createHmac('sha256', signingKey)
    .update(`${parsed.timestamp}.${rawBody}`)
    .digest('hex');
  return timingSafeEqualString(parsed.signature, expected);
}

type PipedreamProjectWebhookResponse = {
  data?: {
    id?: string;
    url?: string;
    signing_key?: string;
    signing_key_set?: boolean;
  } | null;
  error?: string;
  message?: string;
};

function rememberPipedreamWebhookSigningKey(response: PipedreamProjectWebhookResponse) {
  const signingKey = response.data?.signing_key;
  if (typeof signingKey === 'string' && signingKey.trim()) {
    pipedreamRuntimeWebhookSigningKey = signingKey.trim();
  }
}

async function ensurePipedreamProjectWebhook(webhookUrl: string) {
  const projectId = encodeURIComponent(config.PIPEDREAM_PROJECT_ID ?? '');
  const endpoint = `${pipedreamHost()}/v1/connect/${projectId}/webhook`;
  const headers = await pipedreamHeaders();

  const currentResponse = await fetch(endpoint, { headers });
  const current = await currentResponse.json().catch(() => ({})) as PipedreamProjectWebhookResponse;
  if (!currentResponse.ok) {
    throw new Error(current.error ?? current.message ?? `Pipedream project webhook lookup failed (${currentResponse.status})`);
  }

  if (current.data?.url === webhookUrl) {
    rememberPipedreamWebhookSigningKey(current);
    return current.data;
  }

  const updateResponse = await fetch(endpoint, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ url: webhookUrl }),
  });
  const updated = await updateResponse.json().catch(() => ({})) as PipedreamProjectWebhookResponse;
  if (!updateResponse.ok || !updated.data?.url) {
    throw new Error(updated.error ?? updated.message ?? `Pipedream project webhook update failed (${updateResponse.status})`);
  }
  rememberPipedreamWebhookSigningKey(updated);
  return updated.data;
}

type PipedreamAccountSummary = {
  id?: string;
  name?: string | null;
  external_id?: string;
  healthy?: boolean;
  dead?: boolean | null;
  app?: {
    name_slug?: string;
    name?: string;
    auth_type?: string | null;
  };
  created_at?: string;
  updated_at?: string;
  authorized_scopes?: string[];
  error?: string | null;
};

type PipedreamDeployedTrigger = {
  id?: string;
  component_id?: string;
  component_key?: string | null;
  active?: boolean;
  name?: string;
  name_slug?: string;
  webhook_signing_key?: string | null;
  configured_props?: Record<string, unknown>;
  type?: string;
};

const pipedreamTriggerSetupSchema = z.object({
  triggers: z.array(z.object({
    id: z.string().trim().min(1).max(255),
    configuredProps: z.record(z.unknown()).optional(),
    version: z.string().trim().min(1).max(80).optional(),
    emitOnDeploy: z.boolean().optional(),
  })).optional(),
  triggerComponentIds: z.array(z.string().trim().min(1).max(255)).optional(),
  providerWebhook: z.object({
    clickfunnelsWorkspaceId: z.union([z.string().trim().min(1).max(120), z.number().finite()]).optional(),
  }).optional(),
}).optional();

function getPipedreamTriggersFromMetadata(metadata: unknown): Array<Record<string, unknown>> {
  const triggers = connectionMetadata(metadata).pipedreamTriggers;
  return Array.isArray(triggers) ? triggers.filter((trigger) => trigger && typeof trigger === 'object') as Array<Record<string, unknown>> : [];
}

function pipedreamTriggerMatches(trigger: Record<string, unknown>, id: string | null) {
  if (!id) return false;
  const candidates = [
    trigger.id,
    trigger.componentId,
    trigger.component_id,
    trigger.componentKey,
    trigger.component_key,
    trigger.nameSlug,
    trigger.name_slug,
  ];
  return candidates.some((candidate) => typeof candidate === 'string' && candidate === id);
}

function findPipedreamTriggerSigningKey(metadata: unknown, triggerId: string | null) {
  if (!triggerId) return null;
  const match = getPipedreamTriggersFromMetadata(metadata).find((trigger) => pipedreamTriggerMatches(trigger, triggerId));
  const signingKey = match?.webhookSigningKey;
  return typeof signingKey === 'string' && signingKey.trim() ? signingKey.trim() : null;
}

function getPipedreamTriggerSigningKeys(metadata: unknown, triggerId: string | null) {
  const keys = new Set<string>();
  const exact = findPipedreamTriggerSigningKey(metadata, triggerId);
  if (exact) keys.add(exact);
  for (const trigger of getPipedreamTriggersFromMetadata(metadata)) {
    const signingKey = trigger.webhookSigningKey;
    if (typeof signingKey === 'string' && signingKey.trim()) keys.add(signingKey.trim());
  }
  if (config.PIPEDREAM_WEBHOOK_SIGNING_KEY?.trim()) {
    keys.add(config.PIPEDREAM_WEBHOOK_SIGNING_KEY.trim());
  }
  return Array.from(keys);
}

function publicPipedreamTriggerSummary(metadata: unknown) {
  return getPipedreamTriggersFromMetadata(metadata).map((trigger) => ({
    id: typeof trigger.id === 'string' ? trigger.id : null,
    componentId: typeof trigger.componentId === 'string'
      ? trigger.componentId
      : typeof trigger.component_id === 'string'
        ? trigger.component_id
        : null,
    componentKey: typeof trigger.componentKey === 'string'
      ? trigger.componentKey
      : typeof trigger.component_key === 'string'
        ? trigger.component_key
        : null,
    name: typeof trigger.name === 'string' ? trigger.name : null,
    nameSlug: typeof trigger.nameSlug === 'string'
      ? trigger.nameSlug
      : typeof trigger.name_slug === 'string'
        ? trigger.name_slug
        : null,
    active: typeof trigger.active === 'boolean' ? trigger.active : null,
    hasSigningKey: typeof trigger.webhookSigningKey === 'string' && trigger.webhookSigningKey.trim().length > 0,
  }));
}

function firstStringValue(input: Record<string, any>, keys: string[]) {
  for (const key of keys) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

function getPipedreamEventProvider(payload: Record<string, any>): PipedreamProviderConfig | null {
  const candidates = [
    payload.provider,
    payload.app,
    payload.app_slug,
    payload.appSlug,
    payload.pipedream_app_slug,
    payload.pipedreamAppSlug,
    payload?.app?.name_slug,
    payload?.context?.app,
    payload?.context?.app_slug,
    payload?.context?.pipedream_app_slug,
    payload?.metadata?.provider,
    payload?.metadata?.app_slug,
  ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);

  for (const raw of candidates) {
    const normalized = raw.toLowerCase();
    const byProvider = isPipedreamProvider(normalized) ? PIPEDREAM_PROVIDER_CONFIGS[normalized] : null;
    if (byProvider) return byProvider;
    const bySlug = Object.values(PIPEDREAM_PROVIDER_CONFIGS).find((candidate) => candidate.pipedreamAppSlug === normalized);
    if (bySlug) return bySlug;
  }

  return null;
}

function getPipedreamEventTriggerId(payload: Record<string, any>, headers: Record<string, string | undefined> = {}) {
  return firstStringValue({ ...payload, ...headers, ...connectionMetadata(payload.context), ...connectionMetadata(payload.metadata) }, [
    'x-pd-deployed-component-id',
    'x-pd-trigger-id',
    'x-pd-component-id',
    'deployed_component_id',
    'deployedComponentId',
    'deployed_trigger_id',
    'deployedTriggerId',
    'trigger_id',
    'triggerId',
    'emitter_id',
    'emitterId',
    'id',
  ]);
}

function hasPipedreamEventEnvelope(payload: Record<string, any>) {
  return Boolean(
    payload.context ||
    payload.metadata?.pipedream ||
    payload.pipedream_app_slug ||
    payload.pipedreamAppSlug ||
    payload.deployed_component_id ||
    payload.deployedComponentId ||
    payload.deployed_trigger_id ||
    payload.deployedTriggerId ||
    payload.trigger_id ||
    payload.triggerId ||
    payload.emitter_id ||
    payload.emitterId,
  );
}

function unwrapPipedreamEventPayload(payload: unknown) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  const record = payload as Record<string, any>;
  if (!hasPipedreamEventEnvelope(record)) return record;

  const event = record.event;
  if (event && typeof event === 'object') return event;

  const data = record.data;
  if (
    data &&
    typeof data === 'object' &&
    !firstStringValue(record, ['type', 'event_type', 'eventType', 'subscriptionType'])
  ) {
    return data;
  }

  return record;
}

function calendlyInviteesUrl(eventUri: unknown) {
  if (typeof eventUri !== 'string' || !eventUri.trim()) return null;

  try {
    const url = new URL(eventUri);
    if (url.hostname !== 'api.calendly.com') return null;
    const path = url.pathname.replace(/\/+$/, '');
    if (!/^\/scheduled_events\/[^/]+$/.test(path)) return null;
    url.pathname = `${path}/invitees`;
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

function getCalendlyInviteeRecords(response: unknown) {
  if (!response || typeof response !== 'object' || Array.isArray(response)) return [];
  const record = response as Record<string, unknown>;
  const candidates = [record.collection, record.invitees, record.items, record.data];
  const list = candidates.find((candidate) => Array.isArray(candidate));
  return Array.isArray(list)
    ? list.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    : [];
}

function hasCalendlyAttributionPayload(payload: unknown) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const record = payload as Record<string, any>;
  const nested = record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
    ? record.payload as Record<string, any>
    : {};
  const tracking = nested.tracking && typeof nested.tracking === 'object' && !Array.isArray(nested.tracking)
    ? nested.tracking as Record<string, unknown>
    : {};
  return Boolean(
    firstStringValue(record, ['email', 't1o1_smart_link_id', 'smartLinkId', 'utm_content']) ||
    firstStringValue(nested, ['email', 't1o1_smart_link_id', 'smartLinkId', 'utm_content']) ||
    firstStringValue(tracking as Record<string, any>, ['t1o1_smart_link_id', 'smartLinkId', 'utm_content', 'salesforce_uuid'])
  );
}

async function enrichPipedreamProviderPayload(params: {
  workspaceId: string;
  provider: WebhookProvider;
  payload: unknown;
  providerAccountId?: string | null;
}) {
  if (params.provider !== 'calendly') return params.payload;
  if (!params.providerAccountId || hasCalendlyAttributionPayload(params.payload)) return params.payload;
  if (!params.payload || typeof params.payload !== 'object' || Array.isArray(params.payload)) return params.payload;

  const scheduledEvent = params.payload as Record<string, any>;
  const inviteesUrl = calendlyInviteesUrl(scheduledEvent.uri);
  if (!inviteesUrl) return params.payload;

  try {
    const inviteesResponse = await pipedreamProxyGet({
      workspaceId: params.workspaceId,
      accountId: params.providerAccountId,
      targetUrl: inviteesUrl,
    });
    const invitees = getCalendlyInviteeRecords(inviteesResponse);
    const invitee =
      invitees.find((item) => String(item.status ?? '').toLowerCase() !== 'canceled') ??
      invitees[0];
    if (!invitee) return params.payload;

    const tracking = invitee.tracking && typeof invitee.tracking === 'object' && !Array.isArray(invitee.tracking)
      ? invitee.tracking
      : {};

    return {
      event: 'invitee.created',
      payload: {
        event: scheduledEvent.uri,
        scheduled_event: scheduledEvent,
        invitee,
        email: typeof invitee.email === 'string' ? invitee.email : undefined,
        name: typeof invitee.name === 'string' ? invitee.name : undefined,
        tracking,
      },
    };
  } catch (error) {
    console.warn('Calendly Pipedream event enrichment failed:', error);
    return params.payload;
  }
}

function pipedreamExternalUserIdToWorkspaceId(externalUserId: string | null | undefined) {
  return externalUserId?.startsWith('workspace_') ? externalUserId.slice('workspace_'.length) : null;
}

function getPipedreamEventExternalUserId(payload: Record<string, any>) {
  return firstStringValue({
    ...payload,
    ...connectionMetadata(payload.account),
    ...connectionMetadata(payload.context),
    ...connectionMetadata(payload.metadata),
  }, ['external_user_id', 'externalUserId', 'external_id', 'externalId']);
}

function buildPipedreamEventsWebhookUrl(c: any, workspaceId?: string, provider?: PipedreamProviderKey) {
  const path = workspaceId && provider
    ? `/webhooks/pipedream/events/${encodeURIComponent(workspaceId)}/${encodeURIComponent(provider)}`
    : '/webhooks/pipedream/events';
  return new URL(path, getConfiguredTrackingOrigin(getRequestOrigin(c))).toString();
}

function getConfiguredPipedreamTriggerConfigs(providerConfig: PipedreamProviderConfig, existingMetadata?: unknown): PipedreamTriggerConfig[] {
  return resolveConfiguredPipedreamTriggerConfigs(providerConfig, existingMetadata, config.PIPEDREAM_TRIGGER_CONFIG_JSON);
}

function base64UrlEncode(input: string) {
  return Buffer.from(input, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function pipedreamProxyGet(params: {
  workspaceId: string;
  accountId: string;
  targetUrl: string;
}) {
  const projectId = encodeURIComponent(config.PIPEDREAM_PROJECT_ID ?? '');
  const proxyUrl = new URL(`${pipedreamHost()}/v1/connect/${projectId}/proxy/${base64UrlEncode(params.targetUrl)}`);
  proxyUrl.searchParams.set('external_user_id', pipedreamExternalUserId(params.workspaceId));
  proxyUrl.searchParams.set('account_id', params.accountId);
  const response = await fetch(proxyUrl, { headers: await pipedreamHeaders() });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'error' in body && typeof (body as { error?: unknown }).error === 'string'
      ? (body as { error: string }).error
      : `Pipedream proxy request failed (${response.status})`;
    throw new Error(message);
  }
  return body;
}

async function pipedreamProxyRequest(params: {
  workspaceId: string;
  accountId: string;
  targetUrl: string;
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
}) {
  const projectId = encodeURIComponent(config.PIPEDREAM_PROJECT_ID ?? '');
  const proxyUrl = new URL(`${pipedreamHost()}/v1/connect/${projectId}/proxy/${base64UrlEncode(params.targetUrl)}`);
  proxyUrl.searchParams.set('external_user_id', pipedreamExternalUserId(params.workspaceId));
  proxyUrl.searchParams.set('account_id', params.accountId);
  const response = await fetch(proxyUrl, {
    method: params.method,
    headers: await pipedreamHeaders(),
    body: params.body === undefined ? undefined : JSON.stringify(params.body),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'error' in body && typeof (body as { error?: unknown }).error === 'string'
      ? (body as { error: string }).error
      : `Pipedream proxy ${params.method} request failed (${response.status})`;
    throw new Error(message);
  }
  return body;
}

function providerAccountIdFromMetadata(existingMetadata: unknown) {
  const metadata = connectionMetadata(existingMetadata);
  return typeof metadata.pipedreamAccountId === 'string' && metadata.pipedreamAccountId.startsWith('apn_')
    ? metadata.pipedreamAccountId
    : null;
}

function withPipedreamAccountProp(
  providerConfig: PipedreamProviderConfig,
  triggerConfig: PipedreamTriggerConfig,
  existingMetadata: unknown,
) {
  const accountId = providerAccountIdFromMetadata(existingMetadata);
  if (!providerConfig.appPropName || !accountId) return triggerConfig;
  const configuredProps = {
    [providerConfig.appPropName]: { authProvisionId: accountId },
    ...(triggerConfig.configuredProps ?? {}),
  };
  return {
    ...triggerConfig,
    configuredProps,
  };
}

function compactResourceLabel(value: unknown, fallback: string) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    for (const key of ['title', 'name', 'label', 'id']) {
      if (typeof record[key] === 'string' && record[key].trim()) return record[key].trim();
    }
  }
  return fallback;
}

function getMetadataResourceIds(existingMetadata: unknown, provider: string) {
  const metadata = connectionMetadata(existingMetadata);
  const keys = [
    `${provider}ResourceIds`,
    `${provider}FormIds`,
    'pipedreamResourceIds',
    'formIds',
    'resourceIds',
  ];
  for (const key of keys) {
    const value = metadata[key];
    if (!Array.isArray(value)) continue;
    const ids = value.map((item) => String(item).trim()).filter(Boolean);
    if (ids.length > 0) return ids;
  }
  return [];
}

const CLICKFUNNELS_PROVIDER_WEBHOOK_EVENTS = [
  'contact.identified',
  'form_submission.created',
  'one-time-order.completed',
  'one-time-order.invoice.paid',
  'subscription.first_payment_received',
  'subscription.invoice.paid',
  'appointments/scheduled_event.created',
] as const;

type ProviderWebhookSetupResult = {
  status: 'configured' | 'manual_required' | 'failed';
  providerWebhookId?: string | null;
  providerWebhookSecret?: string | null;
  message?: string | null;
  metadata: Record<string, unknown>;
};

type IntegrationSetupOrchestrationResult = {
  setupStatus: 'configured' | 'manual_required' | 'failed';
  setupError?: string | null;
  integrationState: 'CONNECTED' | 'WAITING_FOR_FIRST_EVENT' | 'ERROR';
  triggerDeploymentStatus: string;
  providerWebhookId?: string | null;
  metadata: Record<string, unknown>;
};

function asRecordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
    : [];
}

function firstRecordArray(...values: unknown[]) {
  for (const value of values) {
    const records = asRecordArray(value);
    if (records.length > 0) return records;
  }
  return [];
}

function firstRecordNumber(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function firstRecordString(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

async function upsertProviderWebhookSecret(params: {
  workspaceId: string;
  provider: WebhookProvider;
  signingSecret: string | null | undefined;
  enabledEvents: readonly string[];
}) {
  const secret = params.signingSecret?.trim();
  if (!secret) return;
  await prisma.integrationSecret.upsert({
    where: {
      workspaceId_provider: {
        workspaceId: params.workspaceId,
        provider: params.provider,
      },
    },
    update: {
      signingSecret: encryptSecret(secret),
      allowUnsigned: false,
      enabledEvents: [...params.enabledEvents],
    },
    create: {
      workspaceId: params.workspaceId,
      provider: params.provider,
      signingSecret: encryptSecret(secret),
      allowUnsigned: false,
      enabledEvents: [...params.enabledEvents],
    },
  });
}

function providerWebhookTriggerStatus(providerSetup: ProviderWebhookSetupResult) {
  if (providerSetup.status === 'configured') return 'provider_webhook_configured';
  if (providerSetup.status === 'failed') return 'provider_webhook_failed';
  return 'provider_webhook';
}

function providerWebhookIntegrationState(providerSetup: ProviderWebhookSetupResult) {
  if (providerSetup.status === 'configured') return 'WAITING_FOR_FIRST_EVENT' as const;
  if (providerSetup.status === 'failed') return 'ERROR' as const;
  return 'CONNECTED' as const;
}

async function configureProviderEventDeliveryForConnection(params: {
  c: any;
  workspaceId: string;
  workspaceSlug: string;
  providerConfig: PipedreamProviderConfig;
  existingMetadata: unknown;
  baseSetup: IntegrationSetupOrchestrationResult;
  providerWebhookOptions?: {
    clickfunnelsWorkspaceId?: string | number;
  };
}): Promise<IntegrationSetupOrchestrationResult> {
  const metadataWithProviderOptions = mergeConnectionMetadata(params.baseSetup.metadata, {
    ...(params.providerWebhookOptions?.clickfunnelsWorkspaceId
      ? { clickfunnelsWorkspaceId: String(params.providerWebhookOptions.clickfunnelsWorkspaceId) }
      : {}),
  });
  const shouldConfigureProviderWebhook =
    Boolean(params.providerConfig.providerWebhookSetup || params.providerConfig.providerEventDelivery) &&
    (params.baseSetup.setupStatus !== 'configured' || params.baseSetup.triggerDeploymentStatus === 'provider_webhook');

  if (!shouldConfigureProviderWebhook) return params.baseSetup;

  const providerSetup = await configureProviderWebhookDelivery({
    c: params.c,
    workspaceId: params.workspaceId,
    workspaceSlug: params.workspaceSlug,
    providerConfig: params.providerConfig,
    existingMetadata: metadataWithProviderOptions,
  });
  const providerSetupMessage = providerSetup.message ?? params.baseSetup.setupError ?? null;
  const mergedMetadata = mergeConnectionMetadata(metadataWithProviderOptions, {
    ...providerSetup.metadata,
    providerWebhookSetupStatus: providerSetup.status,
    providerWebhookSetupMessage: providerSetupMessage,
    providerWebhookLastSetupAt: new Date().toISOString(),
    pipedreamTriggerSetupRequired: providerSetup.status !== 'configured',
  });

  if (params.providerConfig.provider === 'clickfunnels') {
    await upsertProviderWebhookSecret({
      workspaceId: params.workspaceId,
      provider: 'clickfunnels',
      signingSecret: providerSetup.providerWebhookSecret,
      enabledEvents: CLICKFUNNELS_PROVIDER_WEBHOOK_EVENTS,
    });
  }

  return {
    setupStatus: providerSetup.status,
    setupError: providerSetup.status === 'configured' ? null : providerSetupMessage,
    integrationState: providerWebhookIntegrationState(providerSetup),
    triggerDeploymentStatus: providerWebhookTriggerStatus(providerSetup),
    providerWebhookId: providerSetup.providerWebhookId ?? params.baseSetup.providerWebhookId ?? null,
    metadata: mergedMetadata,
  } satisfies IntegrationSetupOrchestrationResult;
}

async function ensureClickFunnelsProviderWebhookSetup(params: {
  c: any;
  workspaceId: string;
  workspaceSlug: string;
  existingMetadata: unknown;
}): Promise<ProviderWebhookSetupResult> {
  const accountId = providerAccountIdFromMetadata(params.existingMetadata);
  const webhookUrl = buildConnectedProviderWebhookUrl(params.c, params.workspaceSlug, 'clickfunnels');
  const metadata = connectionMetadata(params.existingMetadata);
  const configuredWorkspaceId = firstRecordString(metadata, ['clickfunnelsWorkspaceId', 'clickfunnels_workspace_id']);

  if (!accountId) {
    return {
      status: 'manual_required',
      providerWebhookId: null,
      message: 'ClickFunnels account is connected, but the Pipedream account ID is missing. Refresh the account before provider webhook setup.',
      metadata: {
        providerWebhookSetupRequired: true,
        clickfunnelsWebhookUrl: webhookUrl,
        clickfunnelsWebhookEvents: [...CLICKFUNNELS_PROVIDER_WEBHOOK_EVENTS],
      },
    } satisfies ProviderWebhookSetupResult;
  }

  const teamsBody = await pipedreamProxyRequest({
    workspaceId: params.workspaceId,
    accountId,
    targetUrl: '/teams',
    method: 'GET',
  });
  const teams = firstRecordArray(teamsBody, (teamsBody as Record<string, unknown>).data, (teamsBody as Record<string, unknown>).items);
  const workspaceCandidates: Array<{ id: number; name: string; teamId: number | null; subdomain: string | null }> = [];

  for (const team of teams) {
    const teamId = firstRecordNumber(team, ['id']);
    if (!teamId) continue;
    const workspacesBody = await pipedreamProxyRequest({
      workspaceId: params.workspaceId,
      accountId,
      targetUrl: `/teams/${teamId}/workspaces`,
      method: 'GET',
    });
    const workspaces = firstRecordArray(workspacesBody, (workspacesBody as Record<string, unknown>).data, (workspacesBody as Record<string, unknown>).items);
    for (const workspace of workspaces) {
      const id = firstRecordNumber(workspace, ['id']);
      if (!id) continue;
      workspaceCandidates.push({
        id,
        name: firstRecordString(workspace, ['name', 'public_id']) ?? `Workspace ${id}`,
        teamId,
        subdomain: firstRecordString(workspace, ['subdomain']),
      });
    }
  }

  const selectedWorkspace = configuredWorkspaceId
    ? workspaceCandidates.find((workspace) => String(workspace.id) === configuredWorkspaceId || workspace.subdomain === configuredWorkspaceId)
    : workspaceCandidates.length === 1
      ? workspaceCandidates[0]
      : null;

  if (!selectedWorkspace) {
    return {
      status: 'manual_required',
      providerWebhookId: null,
      message: workspaceCandidates.length > 1
        ? 'Select the ClickFunnels workspace to finish provider webhook setup.'
        : 'No ClickFunnels workspace was returned for the connected account.',
      metadata: {
        providerWebhookSetupRequired: true,
        clickfunnelsWebhookUrl: webhookUrl,
        clickfunnelsWebhookEvents: [...CLICKFUNNELS_PROVIDER_WEBHOOK_EVENTS],
        clickfunnelsWorkspaceOptions: workspaceCandidates,
      },
    } satisfies ProviderWebhookSetupResult;
  }

  const endpointBody = await pipedreamProxyRequest({
    workspaceId: params.workspaceId,
    accountId,
    targetUrl: `/workspaces/${selectedWorkspace.id}/webhooks/outgoing/endpoints`,
    method: 'GET',
  });
  const endpoints = firstRecordArray(endpointBody, (endpointBody as Record<string, unknown>).data, (endpointBody as Record<string, unknown>).items);
  const existingEndpoint = endpoints.find((endpoint) => firstRecordString(endpoint, ['url']) === webhookUrl);

  if (existingEndpoint) {
    return {
      status: 'configured',
      providerWebhookId: firstRecordString(existingEndpoint, ['public_id', 'id']),
      providerWebhookSecret: null,
      message: 'ClickFunnels provider webhook endpoint already exists.',
      metadata: {
        providerWebhookSetupRequired: false,
        clickfunnelsWebhookUrl: webhookUrl,
        clickfunnelsWebhookEvents: [...CLICKFUNNELS_PROVIDER_WEBHOOK_EVENTS],
        clickfunnelsWorkspace: selectedWorkspace,
        clickfunnelsWebhookEndpoint: existingEndpoint,
        clickfunnelsWebhookSecretCaptured: false,
      },
    } satisfies ProviderWebhookSetupResult;
  }

  const created = await pipedreamProxyRequest({
    workspaceId: params.workspaceId,
    accountId,
    targetUrl: `/workspaces/${selectedWorkspace.id}/webhooks/outgoing/endpoints`,
    method: 'POST',
    body: {
      webhooks_outgoing_endpoint: {
        url: webhookUrl,
        name: 'Track1on1 attribution',
        event_type_ids: [...CLICKFUNNELS_PROVIDER_WEBHOOK_EVENTS],
        page_ids: [],
        funnel_ids: [],
      },
    },
  });
  const secret = firstRecordString(created as Record<string, unknown>, ['webhook_secret']);

  return {
    status: 'configured',
    providerWebhookId: firstRecordString(created as Record<string, unknown>, ['public_id', 'id']),
    providerWebhookSecret: secret,
    message: secret
      ? 'ClickFunnels provider webhook endpoint was created and the signing secret was captured.'
      : 'ClickFunnels provider webhook endpoint was created, but ClickFunnels did not return the one-time signing secret.',
    metadata: {
      providerWebhookSetupRequired: false,
      clickfunnelsWebhookUrl: webhookUrl,
      clickfunnelsWebhookEvents: [...CLICKFUNNELS_PROVIDER_WEBHOOK_EVENTS],
      clickfunnelsWorkspace: selectedWorkspace,
      clickfunnelsWebhookEndpoint: created,
      clickfunnelsWebhookSecretCaptured: Boolean(secret),
    },
  } satisfies ProviderWebhookSetupResult;
}

async function configureProviderWebhookDelivery(params: {
  c: any;
  workspaceId: string;
  workspaceSlug: string;
  providerConfig: PipedreamProviderConfig;
  existingMetadata: unknown;
}): Promise<ProviderWebhookSetupResult> {
  if (params.providerConfig.provider === 'clickfunnels') {
    try {
      return await ensureClickFunnelsProviderWebhookSetup(params);
    } catch (error) {
      return {
        status: 'failed',
        providerWebhookId: null,
        message: error instanceof Error ? error.message : 'ClickFunnels provider webhook setup failed',
        metadata: {
          providerWebhookSetupRequired: true,
          clickfunnelsWebhookUrl: buildConnectedProviderWebhookUrl(params.c, params.workspaceSlug, 'clickfunnels'),
          clickfunnelsWebhookEvents: [...CLICKFUNNELS_PROVIDER_WEBHOOK_EVENTS],
        },
      } satisfies ProviderWebhookSetupResult;
    }
  }

  const setup = params.providerConfig.providerWebhookSetup;
  return {
    status: setup ? 'manual_required' : 'configured',
    providerWebhookId: null,
    message: params.providerConfig.providerEventDelivery?.reason ?? null,
    metadata: {
      providerWebhookSetupRequired: Boolean(setup),
      providerWebhookUrl: setup
        ? buildConnectedProviderWebhookUrl(params.c, params.workspaceSlug, setup.endpointProvider)
        : null,
      providerWebhookEvents: setup?.supportedEvents ?? [],
    },
  } satisfies ProviderWebhookSetupResult;
}

async function discoverPipedreamTriggerResources(params: {
  workspaceId: string;
  accountId: string;
  triggerConfig: PipedreamTriggerConfig;
}) {
  if (!params.triggerConfig.resource) return [];

  if (params.triggerConfig.resource.provider === 'typeform') {
    const body = await pipedreamProxyGet({
      workspaceId: params.workspaceId,
      accountId: params.accountId,
      targetUrl: 'https://api.typeform.com/forms?page_size=200',
    });
    const items = Array.isArray((body as { items?: unknown }).items) ? (body as { items: unknown[] }).items : [];
    return items
      .map((item) => {
        const record = item && typeof item === 'object' && !Array.isArray(item) ? item as Record<string, unknown> : null;
        const id = typeof record?.id === 'string' ? record.id.trim() : '';
        if (!id) return null;
        return { id, label: compactResourceLabel(record, id) };
      })
      .filter((item): item is { id: string; label: string } => Boolean(item));
  }

  if (params.triggerConfig.resource.provider === 'tally') {
    const body = await pipedreamProxyGet({
      workspaceId: params.workspaceId,
      accountId: params.accountId,
      targetUrl: 'https://api.tally.so/forms',
    });
    const candidates = [
      Array.isArray((body as { items?: unknown }).items) ? (body as { items: unknown[] }).items : null,
      Array.isArray((body as { forms?: unknown }).forms) ? (body as { forms: unknown[] }).forms : null,
      Array.isArray((body as { data?: unknown }).data) ? (body as { data: unknown[] }).data : null,
    ].find(Boolean) ?? [];
    return candidates
      .map((item) => {
        const record = item && typeof item === 'object' && !Array.isArray(item) ? item as Record<string, unknown> : null;
        const id = typeof record?.id === 'string' ? record.id.trim() : typeof record?.formId === 'string' ? record.formId.trim() : '';
        if (!id) return null;
        return { id, label: compactResourceLabel(record, id) };
      })
      .filter((item): item is { id: string; label: string } => Boolean(item));
  }

  return [];
}

async function expandPipedreamTriggerConfigs(params: {
  workspaceId: string;
  providerConfig: PipedreamProviderConfig;
  existingMetadata: unknown;
  triggerConfigs: PipedreamTriggerConfig[];
}) {
  const expanded: PipedreamTriggerConfig[] = [];
  const resources: Array<{ triggerId: string; propName: string; id: string; label: string }> = [];
  const missing: Array<{ triggerId: string; propName: string; label: string; reason: string }> = [];
  const accountId = providerAccountIdFromMetadata(params.existingMetadata);

  for (const triggerConfig of params.triggerConfigs) {
    if (!triggerConfig.resource) {
      expanded.push(withPipedreamAccountProp(params.providerConfig, triggerConfig, params.existingMetadata));
      continue;
    }

    const existingConfigured = triggerConfig.configuredProps?.[triggerConfig.resource.propName];
    if (typeof existingConfigured === 'string' && existingConfigured.trim()) {
      expanded.push(withPipedreamAccountProp(params.providerConfig, triggerConfig, params.existingMetadata));
      continue;
    }

    const metadataResourceIds = getMetadataResourceIds(params.existingMetadata, triggerConfig.resource.provider);
    if (metadataResourceIds.length > 0) {
      for (const resourceId of metadataResourceIds) {
        const triggerWithAccount = withPipedreamAccountProp(params.providerConfig, triggerConfig, params.existingMetadata);
        expanded.push({
          ...triggerWithAccount,
          configuredProps: {
            ...(triggerWithAccount.configuredProps ?? {}),
            [triggerConfig.resource.propName]: resourceId,
          },
        });
        resources.push({ triggerId: triggerConfig.id, propName: triggerConfig.resource.propName, id: resourceId, label: resourceId });
      }
      continue;
    }

    if (!accountId) {
      missing.push({
        triggerId: triggerConfig.id,
        propName: triggerConfig.resource.propName,
        label: triggerConfig.resource.label,
        reason: 'Connected account id is unavailable.',
      });
      continue;
    }

    try {
      const discovered = await discoverPipedreamTriggerResources({
        workspaceId: params.workspaceId,
        accountId,
        triggerConfig,
      });
      if (discovered.length === 0) {
        missing.push({
          triggerId: triggerConfig.id,
          propName: triggerConfig.resource.propName,
          label: triggerConfig.resource.label,
          reason: `No ${triggerConfig.resource.label.toLowerCase()} was found in the connected account.`,
        });
        continue;
      }
      for (const resource of discovered) {
        const triggerWithAccount = withPipedreamAccountProp(params.providerConfig, triggerConfig, params.existingMetadata);
        expanded.push({
          ...triggerWithAccount,
          configuredProps: {
            ...(triggerWithAccount.configuredProps ?? {}),
            [triggerConfig.resource.propName]: resource.id,
          },
        });
        resources.push({ triggerId: triggerConfig.id, propName: triggerConfig.resource.propName, id: resource.id, label: resource.label });
      }
    } catch (error) {
      missing.push({
        triggerId: triggerConfig.id,
        propName: triggerConfig.resource.propName,
        label: triggerConfig.resource.label,
        reason: error instanceof Error ? error.message : 'Could not discover resources through the connected account.',
      });
    }
  }

  return { expanded, resources, missing };
}

type TriggerPreflightOutcome =
  | { ok: true }
  | { ok: false; blocked: boolean; reason: string };

// Fetch a trigger component's static prop schema so we can validate required
// props BEFORE attempting a deploy. Returns the configurable_props array, or
// `notFound` when Pipedream reports the component does not exist (404), or
// `undetermined` when the lookup itself failed (network/5xx) — in the latter
// case the caller proceeds to deploy rather than false-blocking a real trigger.
async function fetchPipedreamTriggerConfigurableProps(componentId: string): Promise<
  | { status: 'ok'; props: unknown[] }
  | { status: 'notFound' }
  | { status: 'undetermined'; reason: string }
> {
  try {
    const response = await fetch(
      `${pipedreamHost()}/v1/connect/${encodeURIComponent(config.PIPEDREAM_PROJECT_ID ?? '')}/triggers/${encodeURIComponent(componentId)}`,
      { headers: await pipedreamHeaders() },
    );
    if (response.status === 404) return { status: 'notFound' };
    const body = await response.json().catch(() => ({})) as {
      data?: { configurable_props?: unknown };
      configurable_props?: unknown;
      error?: string;
      message?: string;
    };
    if (!response.ok) {
      return { status: 'undetermined', reason: body.error ?? body.message ?? `lookup failed (${response.status})` };
    }
    const props = Array.isArray(body.data?.configurable_props)
      ? body.data!.configurable_props as unknown[]
      : Array.isArray(body.configurable_props)
        ? body.configurable_props as unknown[]
        : null;
    if (!props) return { status: 'undetermined', reason: 'trigger details did not include configurable_props' };
    return { status: 'ok', props };
  } catch (error) {
    return { status: 'undetermined', reason: error instanceof Error ? error.message : 'trigger details lookup failed' };
  }
}

// Preflight a single (already account/resource-expanded) trigger config: confirm
// the component exists and that every required, non-auto-provided prop is
// supplied. A blocked outcome means do NOT deploy (manual_required); an
// undetermined lookup is treated as ok so a transient Pipedream issue can't
// silently disable a verified integration.
async function preflightPipedreamTrigger(
  providerConfig: PipedreamProviderConfig,
  trigger: PipedreamTriggerConfig,
): Promise<TriggerPreflightOutcome> {
  if (trigger.id === UNKNOWN_PIPEDREAM_TRIGGER_COMPONENT_ID) {
    return { ok: false, blocked: true, reason: BLOCKED_NO_VERIFIED_TRIGGER_ERROR };
  }
  const details = await fetchPipedreamTriggerConfigurableProps(trigger.id);
  if (details.status === 'notFound') {
    return {
      ok: false,
      blocked: true,
      reason: `Trigger component "${trigger.id}" was not found in this project, so events cannot be received automatically yet.`,
    };
  }
  if (details.status === 'undetermined') {
    console.warn(`Pipedream trigger preflight skipped for ${trigger.id}: ${details.reason}`);
    return { ok: true };
  }
  const missing = findMissingRequiredTriggerProps(details.props, trigger.configuredProps ?? {}, {
    appPropName: providerConfig.appPropName,
  });
  if (missing.length > 0) {
    return {
      ok: false,
      blocked: true,
      reason: `Missing required configuration for "${trigger.id}": ${missing.join(', ')}.`,
    };
  }
  return { ok: true };
}

function extractPipedreamDeployErrorMessage(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const trimmed = value.trim();

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      const directMessage = typeof record.message === 'string' && record.message.trim()
        ? record.message.trim()
        : typeof record.error === 'string' && record.error.trim()
          ? record.error.trim()
          : null;
      if (directMessage) {
        const nested = extractPipedreamDeployErrorMessage(directMessage);
        return nested ?? directMessage;
      }
    }
  } catch {
    // Not JSON; continue with regex extraction below.
  }

  const providerMessages = [
    /Please upgrade your Calendly account to Standard/i,
    /Permission Denied/i,
    /The access token is invalid/i,
  ];
  for (const pattern of providerMessages) {
    const match = trimmed.match(pattern);
    if (match?.[0]) return match[0];
  }

  const escapedMessageMatch = trimmed.match(/\\"message\\"\s*:\s*\\"([^"]+)\\"/);
  if (escapedMessageMatch?.[1]) return escapedMessageMatch[1].replace(/\\"/g, '"');
  const messageMatch = trimmed.match(/"message"\s*:\s*"([^"]+)"/);
  if (messageMatch?.[1]) return messageMatch[1];

  return null;
}

function getPipedreamDeployErrorMessage(
  body: { error?: unknown; message?: unknown; err?: unknown },
  status: number,
) {
  const candidates = [
    extractPipedreamDeployErrorMessage(body.err),
    extractPipedreamDeployErrorMessage(body.message),
    extractPipedreamDeployErrorMessage(body.error),
  ].filter((message): message is string => Boolean(message));
  if (candidates.length > 0) {
    const providerMessage = candidates.find((message) => !/^hook error$/i.test(message));
    return providerMessage ?? candidates[0];
  }
  if (typeof body.error === 'string' && body.error.trim()) return body.error.trim();
  if (typeof body.message === 'string' && body.message.trim()) return body.message.trim();
  return `Pipedream trigger deploy failed (${status})`;
}

async function deployPipedreamTrigger(params: {
  workspaceId: string;
  trigger: PipedreamTriggerConfig;
  webhookUrl: string;
}) {
  const response = await fetch(`${pipedreamHost()}/v1/connect/${encodeURIComponent(config.PIPEDREAM_PROJECT_ID ?? '')}/triggers/deploy`, {
    method: 'POST',
    headers: await pipedreamHeaders(),
    body: JSON.stringify({
      id: params.trigger.id,
      ...(params.trigger.version ? { version: params.trigger.version } : {}),
      external_user_id: pipedreamExternalUserId(params.workspaceId),
      configured_props: params.trigger.configuredProps ?? {},
      webhook_url: params.webhookUrl,
      emit_on_deploy: params.trigger.emitOnDeploy ?? false,
    }),
  });
  const body = await response.json().catch(() => ({})) as { data?: PipedreamDeployedTrigger; error?: string; message?: string; err?: string };
  if (!response.ok || !body.data?.id) {
    throw new Error(getPipedreamDeployErrorMessage(body, response.status));
  }
  return body.data;
}

async function deployPipedreamTriggerWithRetry(params: {
  workspaceId: string;
  trigger: PipedreamTriggerConfig;
  webhookUrl: string;
}) {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= PIPEDREAM_TRIGGER_DEPLOY_MAX_ATTEMPTS; attempt += 1) {
    try {
      return await deployPipedreamTrigger(params);
    } catch (error) {
      lastError = error;
      if (attempt < PIPEDREAM_TRIGGER_DEPLOY_MAX_ATTEMPTS) {
        await sleep(PIPEDREAM_TRIGGER_RETRY_BASE_MS * Math.pow(2, attempt - 1));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Trigger deploy failed');
}

async function configurePipedreamTriggersForConnection(
  c: any,
  workspaceId: string,
  providerConfig: PipedreamProviderConfig,
  existingMetadata: unknown,
): Promise<IntegrationSetupOrchestrationResult> {
  const triggerConfigs = getConfiguredPipedreamTriggerConfigs(providerConfig, existingMetadata);
  return configurePipedreamTriggers(c, workspaceId, providerConfig, existingMetadata, triggerConfigs);
}

async function configurePipedreamTriggers(
  c: any,
  workspaceId: string,
  providerConfig: PipedreamProviderConfig,
  existingMetadata: unknown,
  triggerConfigs: PipedreamTriggerConfig[],
): Promise<IntegrationSetupOrchestrationResult> {
  const webhookUrl = buildPipedreamEventsWebhookUrl(c, workspaceId, providerConfig.provider);

  // Provider has no verified deployable trigger in this project (and no override
  // supplied configs): report blocked instead of pretending to deploy.
  if (providerConfig.blocked && triggerConfigs.length === 0) {
    const now = new Date().toISOString();
    return {
      setupStatus: 'manual_required',
      setupError: providerConfig.blocked.reason,
      integrationState: 'CONNECTED' as const,
      triggerDeploymentStatus: 'blocked',
      providerWebhookId: null,
      metadata: mergeConnectionMetadata(existingMetadata, {
        pipedreamEventWebhookUrl: webhookUrl,
        pipedreamTriggers: [],
        pipedreamTriggerSetupRequired: true,
        pipedreamProviderBlocked: true,
        pipedreamLastTriggerSetupAt: now,
        pipedreamTriggerSetupMessage: `No verified Pipedream trigger component is available for ${providerConfig.provider} in this project.`,
      }),
    };
  }

  if (triggerConfigs.length === 0) {
    const now = new Date().toISOString();
    const setupReason = providerConfig.providerEventDelivery?.reason
      ?? `Provider event delivery is not configured for ${providerConfig.label} yet. Configure the provider webhook endpoint before testing conversions.`;
    return {
      setupStatus: 'manual_required',
      setupError: setupReason,
      integrationState: 'CONNECTED' as const,
      triggerDeploymentStatus: 'provider_webhook',
      metadata: mergeConnectionMetadata(existingMetadata, {
        pipedreamEventWebhookUrl: webhookUrl,
        pipedreamTriggers: [],
        pipedreamTriggerSetupRequired: true,
        providerWebhookSetupRequired: Boolean(providerConfig.providerWebhookSetup),
        pipedreamLastTriggerSetupAt: now,
        pipedreamTriggerSetupMessage: setupReason,
      }),
    };
  }

  const expanded = await expandPipedreamTriggerConfigs({
    workspaceId,
    providerConfig,
    existingMetadata,
    triggerConfigs,
  });
  const triggerConfigsToDeploy = expanded.expanded;

  if (triggerConfigsToDeploy.length === 0 && expanded.missing.length > 0) {
    const now = new Date().toISOString();
    const message = expanded.missing
      .map((item) => `${item.triggerId}: ${item.reason}`)
      .join('; ');
    const hasProviderWebhookSetup = Boolean(providerConfig.providerWebhookSetup || providerConfig.providerEventDelivery);
    return {
      setupStatus: 'manual_required',
      setupError: message,
      integrationState: hasProviderWebhookSetup ? 'CONNECTED' as const : 'ERROR' as const,
      triggerDeploymentStatus: hasProviderWebhookSetup ? 'provider_webhook' : 'blocked',
      providerWebhookId: null,
      metadata: mergeConnectionMetadata(existingMetadata, {
        pipedreamEventWebhookUrl: webhookUrl,
        pipedreamTriggers: [],
        pipedreamTriggerResources: expanded.resources,
        pipedreamTriggerSetupRequired: true,
        providerWebhookSetupRequired: hasProviderWebhookSetup,
        pipedreamLastTriggerSetupAt: now,
        pipedreamTriggerSetupMessage: message,
        pipedreamRequiredResources: expanded.missing,
      }),
    };
  }

  const deployed = [];
  // Discovery/preflight misses are "needs setup" conditions (manual_required);
  // deploy-time errors are hard failures (failed). Tracking them separately lets
  // the final state distinguish a blocked setup from a broken one.
  const blockedFailures: Array<{ id: string; error: string }> = expanded.missing.map((item) => ({
    id: item.triggerId,
    error: item.reason,
  }));
  const deployFailures: Array<{ id: string; error: string }> = [];

  for (const triggerConfig of triggerConfigsToDeploy) {
    // Preflight: confirm the component exists and every required prop is supplied
    // before attempting a deploy. A blocked trigger is never deployed.
    const preflight = await preflightPipedreamTrigger(providerConfig, triggerConfig);
    if (!preflight.ok) {
      (preflight.blocked ? blockedFailures : deployFailures).push({
        id: triggerConfig.id,
        error: preflight.reason,
      });
      continue;
    }
    try {
      const trigger = await deployPipedreamTriggerWithRetry({
        workspaceId,
        trigger: triggerConfig,
        webhookUrl,
      });
      deployed.push({
        id: trigger.id,
        componentId: trigger.component_id ?? triggerConfig.id,
        componentKey: trigger.component_key ?? null,
        active: trigger.active ?? null,
        name: trigger.name ?? null,
        nameSlug: trigger.name_slug ?? null,
        webhookSigningKey: trigger.webhook_signing_key ?? null,
      });
    } catch (error) {
      deployFailures.push({
        id: triggerConfig.id,
        error: error instanceof Error ? error.message : 'Trigger deploy failed',
      });
    }
  }

  const failed = [...blockedFailures, ...deployFailures];
  if (failed.length > 0) {
    const noDeployed = deployed.length === 0;
    // Nothing deployed AND no hard deploy errors => purely a setup gap.
    const manualOnly = noDeployed && deployFailures.length === 0;
    return {
      setupStatus: deployed.length > 0 ? 'configured' : manualOnly ? 'manual_required' : 'failed',
      setupError: failed.map((item) => `${item.id}: ${item.error}`).join('; '),
      integrationState: noDeployed ? 'ERROR' as const : 'WAITING_FOR_FIRST_EVENT' as const,
      triggerDeploymentStatus: noDeployed ? (manualOnly ? 'blocked' : 'failed') : 'partial',
      providerWebhookId: deployed.map((trigger) => trigger.id).filter(Boolean).join(',') || null,
      metadata: mergeConnectionMetadata(existingMetadata, {
        pipedreamEventWebhookUrl: webhookUrl,
        pipedreamTriggers: deployed,
        pipedreamTriggerResources: expanded.resources,
        pipedreamTriggerSetupRequired: deployed.length === 0,
        pipedreamLastTriggerSetupAt: new Date().toISOString(),
        pipedreamTriggerSetupFailures: failed,
      }),
    };
  }

  return {
    setupStatus: 'configured',
    setupError: null,
    integrationState: 'WAITING_FOR_FIRST_EVENT' as const,
    triggerDeploymentStatus: 'deployed',
    providerWebhookId: deployed.map((trigger) => trigger.id).filter(Boolean).join(',') || null,
    metadata: mergeConnectionMetadata(existingMetadata, {
      pipedreamEventWebhookUrl: webhookUrl,
      pipedreamTriggers: deployed,
      pipedreamTriggerResources: expanded.resources,
      pipedreamTriggerSetupRequired: false,
      pipedreamLastTriggerSetupAt: new Date().toISOString(),
    }),
  };
}

async function fetchPipedreamAccountsForWorkspace(workspaceId: string, providerConfig?: PipedreamProviderConfig) {
  const params = new URLSearchParams();
  if (providerConfig?.pipedreamAppSlug) params.set('app', providerConfig.pipedreamAppSlug);

  const url = `${pipedreamHost()}/v1/connect/${encodeURIComponent(config.PIPEDREAM_PROJECT_ID ?? '')}/users/${encodeURIComponent(pipedreamExternalUserId(workspaceId))}/accounts${params.size ? `?${params.toString()}` : ''}`;
  const response = await fetch(url, { headers: await pipedreamHeaders() });
  const body = await response.json().catch(() => ({})) as PipedreamAccountSummary[] | { data?: PipedreamAccountSummary[]; error?: string };
  if (response.status === 404) {
    return [];
  }
  if (!response.ok) {
    throw new Error(!Array.isArray(body) && body.error ? body.error : `Pipedream account lookup failed (${response.status})`);
  }

  if (Array.isArray(body)) return body;
  return Array.isArray(body.data) ? body.data : [];
}

async function upsertPipedreamConnection(c: any, workspaceId: string, workspaceSlug: string, providerConfig: PipedreamProviderConfig, account: PipedreamAccountSummary) {
  const accountId = account.id ?? `${pipedreamExternalUserId(workspaceId)}_${providerConfig.pipedreamAppSlug}`;
  const connectedAt = account.created_at;
  const isError = account.healthy === false || account.dead === true;
  const webhookEndpointUrl = buildConnectedProviderWebhookUrl(c, workspaceSlug, providerConfig.provider as WebhookProvider);
  const baseMetadata = {
    ...pipedreamPublicMetadata(providerConfig),
    pipedreamAccountId: accountId,
    pipedreamExternalUserId: account.external_id ?? pipedreamExternalUserId(workspaceId),
    pipedreamAppName: account.app?.name ?? null,
    pipedreamAppSlug: account.app?.name_slug ?? providerConfig.pipedreamAppSlug,
    pipedreamAuthorizedScopes: account.authorized_scopes ?? [],
    pipedreamHealthy: account.healthy ?? null,
    pipedreamDead: account.dead ?? null,
    pipedreamError: account.error ?? null,
  };

  if (!isError) {
    await prisma.integrationConnection.upsert({
      where: { workspaceId_provider: { workspaceId, provider: providerConfig.provider } },
      update: {
        providerAccountId: accountId,
        providerAccountName: account.name ?? account.app?.name ?? providerConfig.label,
        accessToken: null,
        refreshToken: null,
        tokenType: providerConfig.authMode,
        status: 'connected',
        setupStatus: 'pending',
        setupError: null,
        integrationState: 'TRIGGERS_DEPLOYING',
        triggerDeploymentAt: new Date(),
        triggerDeploymentStatus: 'deploying',
        lastErrorAt: null,
        lastErrorMessage: null,
        webhookEndpointUrl,
        metadata: toPrismaJson(mergeConnectionMetadata(baseMetadata, {
          pipedreamEventWebhookUrl: buildPipedreamEventsWebhookUrl(c, workspaceId, providerConfig.provider),
          pipedreamTriggers: [],
        })),
        connectedAt: connectedAt ? new Date(connectedAt) : new Date(),
        disconnectedAt: null,
      },
      create: {
        workspaceId,
        provider: providerConfig.provider,
        providerAccountId: accountId,
        providerAccountName: account.name ?? account.app?.name ?? providerConfig.label,
        tokenType: providerConfig.authMode,
        status: 'connected',
        setupStatus: 'pending',
        setupError: null,
        integrationState: 'TRIGGERS_DEPLOYING',
        triggerDeploymentAt: new Date(),
        triggerDeploymentStatus: 'deploying',
        webhookEndpointUrl,
        metadata: toPrismaJson(mergeConnectionMetadata(baseMetadata, {
          pipedreamEventWebhookUrl: buildPipedreamEventsWebhookUrl(c, workspaceId, providerConfig.provider),
          pipedreamTriggers: [],
        })),
        connectedAt: connectedAt ? new Date(connectedAt) : new Date(),
      },
    });
  }

  const baseSetup = isError
    ? {
        setupStatus: 'failed' as const,
        setupError: account.error ?? providerConfig.launchNote,
        integrationState: 'ERROR' as const,
        triggerDeploymentStatus: 'failed',
        providerWebhookId: null,
        metadata: mergeConnectionMetadata(baseMetadata, {
          pipedreamEventWebhookUrl: buildPipedreamEventsWebhookUrl(c, workspaceId, providerConfig.provider),
          pipedreamTriggerSetupRequired: true,
        }),
      }
    : await configurePipedreamTriggersForConnection(c, workspaceId, providerConfig, baseMetadata);
  const setup = isError
    ? baseSetup
    : await configureProviderEventDeliveryForConnection({
        c,
        workspaceId,
        workspaceSlug,
        providerConfig,
        existingMetadata: baseMetadata,
        baseSetup,
      });

  return prisma.integrationConnection.upsert({
    where: { workspaceId_provider: { workspaceId, provider: providerConfig.provider } },
    update: {
      providerAccountId: accountId,
      providerAccountName: account.name ?? account.app?.name ?? providerConfig.label,
      accessToken: null,
      refreshToken: null,
      tokenType: providerConfig.authMode,
      status: isError ? 'error' : 'connected',
      setupStatus: isError ? 'failed' : setup.setupStatus,
      setupError: isError ? account.error ?? providerConfig.launchNote : setup.setupError,
      integrationState: setup.integrationState,
      triggerDeploymentAt: new Date(),
      triggerDeploymentStatus: setup.triggerDeploymentStatus,
      lastErrorAt: setup.integrationState === 'ERROR' ? new Date() : null,
      lastErrorMessage: setup.integrationState === 'ERROR' ? setup.setupError ?? null : null,
      webhookEndpointUrl,
      providerWebhookId: setup.providerWebhookId ?? null,
      lastSetupAt: new Date(),
      metadata: toPrismaJson(setup.metadata),
      connectedAt: connectedAt ? new Date(connectedAt) : new Date(),
      disconnectedAt: null,
    },
    create: {
      workspaceId,
      provider: providerConfig.provider,
      providerAccountId: accountId,
      providerAccountName: account.name ?? account.app?.name ?? providerConfig.label,
      tokenType: providerConfig.authMode,
      status: isError ? 'error' : 'connected',
      setupStatus: isError ? 'failed' : setup.setupStatus,
      setupError: isError ? account.error ?? providerConfig.launchNote : setup.setupError,
      integrationState: setup.integrationState,
      triggerDeploymentAt: new Date(),
      triggerDeploymentStatus: setup.triggerDeploymentStatus,
      lastErrorAt: setup.integrationState === 'ERROR' ? new Date() : null,
      lastErrorMessage: setup.integrationState === 'ERROR' ? setup.setupError ?? null : null,
      webhookEndpointUrl,
      providerWebhookId: setup.providerWebhookId ?? null,
      lastSetupAt: new Date(),
      metadata: toPrismaJson(setup.metadata),
      connectedAt: connectedAt ? new Date(connectedAt) : new Date(),
    },
  });
}

async function findPipedreamEventConnection(params: {
  workspaceId?: string | null;
  provider?: PipedreamProviderKey | null;
  triggerId?: string | null;
  externalUserId?: string | null;
}) {
  const candidates = await prisma.integrationConnection.findMany({
    where: {
      ...(params.workspaceId ? { workspaceId: params.workspaceId } : {}),
      ...(params.provider ? { provider: params.provider } : { provider: { in: PIPEDREAM_PROVIDER_KEYS } }),
    },
    include: {
      workspace: { select: { id: true, slug: true } },
    },
  });

  return candidates.find((connection) => {
    const metadata = connectionMetadata(connection.metadata);
    if (metadata.broker !== 'pipedream') return false;
    if (params.triggerId && getPipedreamTriggersFromMetadata(metadata).some((trigger) => pipedreamTriggerMatches(trigger, params.triggerId ?? null))) {
      return true;
    }
    if (params.externalUserId && metadata.pipedreamExternalUserId === params.externalUserId) {
      return true;
    }
    return Boolean(params.workspaceId && params.provider);
  }) ?? null;
}

async function handlePipedreamConnectWebhook(c: any) {
  const originalJson = c.json.bind(c);
  c.json = (data: any, status?: any, headers?: any) => {
    const statusCode = status || 200;
    console.log(`[DIAGNOSTIC - CONNECT WEBHOOK] Final response status code: ${statusCode}`);
    return originalJson(data, status, headers);
  };

  const read = await readWebhookRequest(c.req);
  console.log(`[DIAGNOSTIC - CONNECT WEBHOOK] Incoming URL: ${c.req.url}`);
  console.log(`[DIAGNOSTIC - CONNECT WEBHOOK] Request Headers: ${JSON.stringify(c.req.header(), null, 2)}`);
  console.log(`[DIAGNOSTIC - CONNECT WEBHOOK] Raw Request Body: ${read.rawBody ?? '<empty>'}`);
  console.log(`[DIAGNOSTIC - CONNECT WEBHOOK] Signature validation result: N/A (Connect webhook does not verify signatures)`);

  if (!read.ok || !read.rawBody) {
    const status = read.status === 411 || read.status === 413 ? read.status : 400;
    return c.json({ error: read.error ?? 'Invalid Pipedream webhook' }, status);
  }

  const payload = read.payload && typeof read.payload === 'object' && !Array.isArray(read.payload)
    ? read.payload as Record<string, any>
    : {};
  const eventName = typeof payload.event === 'string' ? payload.event : '';
  if (eventName !== 'CONNECTION_SUCCESS' && eventName !== 'CONNECTION_ERROR') {
    return c.json({ ignored: true, event: eventName || null, endpoint: 'connect' });
  }

  const account = payload.account && typeof payload.account === 'object' ? payload.account as PipedreamAccountSummary : null;
  const connectToken = typeof payload.connect_token === 'string' ? payload.connect_token : null;
  const appSlug = typeof account?.app?.name_slug === 'string' ? account.app.name_slug : '';
  const pendingConnection = connectToken
    ? await prisma.integrationConnection.findFirst({
        where: {
          provider: { in: PIPEDREAM_PROVIDER_KEYS },
          metadata: {
            path: ['pipedreamConnectToken'],
            equals: connectToken,
          },
        },
        include: { workspace: { select: { id: true, slug: true } } },
      })
    : null;
  const fallbackProvider = pendingConnection && isPipedreamProvider(pendingConnection.provider)
    ? PIPEDREAM_PROVIDER_CONFIGS[pendingConnection.provider]
    : null;
  const providerConfig = Object.values(PIPEDREAM_PROVIDER_CONFIGS).find((candidate) => candidate.pipedreamAppSlug === appSlug) ?? fallbackProvider;
  if (!providerConfig) {
    return c.json({ ignored: true, reason: 'Unmapped Pipedream app', appSlug, event: eventName });
  }

  const externalId = typeof account?.external_id === 'string' ? account.external_id : '';
  const workspaceId = pipedreamExternalUserIdToWorkspaceId(externalId) ?? pendingConnection?.workspaceId ?? null;
  if (!workspaceId) {
    return c.json({ error: 'Pipedream webhook missing workspace external_id' }, 400);
  }

  const workspace = pendingConnection?.workspaceId === workspaceId && pendingConnection.workspace
    ? pendingConnection.workspace
    : await prisma.workspace.findUnique({
        where: { id: workspaceId },
        select: { id: true, slug: true },
      });
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const accountId = account?.id ?? `${pipedreamExternalUserId(workspace.id)}_${providerConfig.pipedreamAppSlug}`;
  const success = eventName === 'CONNECTION_SUCCESS';
  const errorText = typeof payload.error === 'string' ? payload.error : null;
  const baseMetadata = {
    ...pipedreamPublicMetadata(providerConfig),
    pipedreamAccountId: accountId,
    pipedreamExternalUserId: externalId || pipedreamExternalUserId(workspace.id),
    pipedreamConnectSessionId: payload.connect_session_id ?? null,
    pipedreamEnvironment: payload.environment ?? null,
    pipedreamHealthy: account?.healthy ?? null,
    pipedreamDead: account?.dead ?? null,
    pipedreamError: payload.error ?? null,
  };

  if (success) {
    await prisma.integrationConnection.upsert({
      where: { workspaceId_provider: { workspaceId: workspace.id, provider: providerConfig.provider } },
      update: {
        providerAccountId: accountId,
        providerAccountName: account?.name ?? account?.app?.name ?? providerConfig.label,
        accessToken: null,
        refreshToken: null,
        tokenType: providerConfig.authMode,
        status: 'connected',
        setupStatus: 'pending',
        setupError: null,
        integrationState: 'TRIGGERS_DEPLOYING',
        triggerDeploymentAt: new Date(),
        triggerDeploymentStatus: 'deploying',
        lastErrorAt: null,
        lastErrorMessage: null,
        webhookEndpointUrl: buildConnectedProviderWebhookUrl(c, workspace.slug, providerConfig.provider as WebhookProvider),
        metadata: toPrismaJson(mergeConnectionMetadata(baseMetadata, {
          pipedreamEventWebhookUrl: buildPipedreamEventsWebhookUrl(c, workspace.id, providerConfig.provider),
          pipedreamTriggers: [],
        })),
        connectedAt: new Date(),
        disconnectedAt: null,
      },
      create: {
        workspaceId: workspace.id,
        provider: providerConfig.provider,
        providerAccountId: accountId,
        providerAccountName: account?.name ?? account?.app?.name ?? providerConfig.label,
        tokenType: providerConfig.authMode,
        status: 'connected',
        setupStatus: 'pending',
        setupError: null,
        integrationState: 'TRIGGERS_DEPLOYING',
        triggerDeploymentAt: new Date(),
        triggerDeploymentStatus: 'deploying',
        webhookEndpointUrl: buildConnectedProviderWebhookUrl(c, workspace.slug, providerConfig.provider as WebhookProvider),
        metadata: toPrismaJson(mergeConnectionMetadata(baseMetadata, {
          pipedreamEventWebhookUrl: buildPipedreamEventsWebhookUrl(c, workspace.id, providerConfig.provider),
          pipedreamTriggers: [],
        })),
      },
    });
  }

  const baseSetup = success
    ? await configurePipedreamTriggersForConnection(c, workspace.id, providerConfig, baseMetadata)
    : {
        setupStatus: 'failed' as const,
        setupError: errorText ?? 'Connection failed',
        integrationState: 'ERROR' as const,
        triggerDeploymentStatus: 'failed',
        providerWebhookId: null,
        metadata: mergeConnectionMetadata(baseMetadata, {
          pipedreamEventWebhookUrl: buildPipedreamEventsWebhookUrl(c, workspace.id, providerConfig.provider),
          pipedreamTriggerSetupRequired: true,
        }),
      };
  const setup = success
    ? await configureProviderEventDeliveryForConnection({
        c,
        workspaceId: workspace.id,
        workspaceSlug: workspace.slug,
        providerConfig,
        existingMetadata: baseMetadata,
        baseSetup,
      })
    : baseSetup;

  await prisma.integrationConnection.upsert({
    where: { workspaceId_provider: { workspaceId: workspace.id, provider: providerConfig.provider } },
    update: {
      providerAccountId: accountId,
      providerAccountName: account?.name ?? account?.app?.name ?? providerConfig.label,
      accessToken: null,
      refreshToken: null,
      tokenType: providerConfig.authMode,
      status: success ? 'connected' : 'error',
      setupStatus: setup.setupStatus,
      setupError: setup.setupError ?? null,
      integrationState: setup.integrationState,
      triggerDeploymentAt: new Date(),
      triggerDeploymentStatus: setup.triggerDeploymentStatus,
      lastErrorAt: setup.integrationState === 'ERROR' ? new Date() : null,
      lastErrorMessage: setup.integrationState === 'ERROR' ? setup.setupError ?? null : null,
      webhookEndpointUrl: buildConnectedProviderWebhookUrl(c, workspace.slug, providerConfig.provider as WebhookProvider),
      providerWebhookId: setup.providerWebhookId ?? null,
      lastSetupAt: new Date(),
      metadata: toPrismaJson(setup.metadata),
      connectedAt: new Date(),
      disconnectedAt: null,
    },
    create: {
      workspaceId: workspace.id,
      provider: providerConfig.provider,
      providerAccountId: accountId,
      providerAccountName: account?.name ?? account?.app?.name ?? providerConfig.label,
      tokenType: providerConfig.authMode,
      status: success ? 'connected' : 'error',
      setupStatus: setup.setupStatus,
      setupError: setup.setupError ?? null,
      integrationState: setup.integrationState,
      triggerDeploymentAt: new Date(),
      triggerDeploymentStatus: setup.triggerDeploymentStatus,
      lastErrorAt: setup.integrationState === 'ERROR' ? new Date() : null,
      lastErrorMessage: setup.integrationState === 'ERROR' ? setup.setupError ?? null : null,
      webhookEndpointUrl: buildConnectedProviderWebhookUrl(c, workspace.slug, providerConfig.provider as WebhookProvider),
      providerWebhookId: setup.providerWebhookId ?? null,
      lastSetupAt: new Date(),
      metadata: toPrismaJson(setup.metadata),
    },
  });

  return c.json({
    success: true,
    provider: providerConfig.provider,
    workspaceId: workspace.id,
    setupStatus: setup.setupStatus,
    activated: false,
  });
}

async function handlePipedreamEventsWebhook(c: any) {
  const originalJson = c.json.bind(c);
  c.json = (data: any, status?: any, headers?: any) => {
    const statusCode = status || 200;
    console.log(`[DIAGNOSTIC - EVENTS WEBHOOK] Final response status code: ${statusCode}`);
    return originalJson(data, status, headers);
  };

  const read = await readWebhookRequest(c.req);
  console.log(`[DIAGNOSTIC - EVENTS WEBHOOK] Incoming URL: ${c.req.url}`);
  console.log(`[DIAGNOSTIC - EVENTS WEBHOOK] Request Headers: ${JSON.stringify(c.req.header(), null, 2)}`);
  console.log(`[DIAGNOSTIC - EVENTS WEBHOOK] Raw Request Body: ${read.rawBody ?? '<empty>'}`);

  if (!read.ok || !read.rawBody) {
    const status = read.status === 411 || read.status === 413 ? read.status : 400;
    return c.json({ error: read.error ?? 'Invalid Pipedream event webhook' }, status);
  }

  const payload = read.payload && typeof read.payload === 'object' && !Array.isArray(read.payload)
    ? read.payload as Record<string, any>
    : {};
  const pathWorkspace = c.req.param('workspaceId') as string | undefined;
  const pathProvider = (c.req.param('provider') as string | undefined)?.toLowerCase();

  const workspaceFromPath = pathWorkspace ? await resolveWorkspaceId(pathWorkspace) : null;
  if (pathWorkspace && !workspaceFromPath) {
    return c.json({ error: 'Workspace not found' }, 404);
  }
  if (pathProvider && !isPipedreamProvider(pathProvider)) {
    return c.json({ error: `Unsupported Pipedream event provider: ${pathProvider}` }, 400);
  }

  const inferredProvider = getPipedreamEventProvider(payload);
  const providerConfig = pathProvider && isPipedreamProvider(pathProvider)
    ? PIPEDREAM_PROVIDER_CONFIGS[pathProvider]
    : inferredProvider;
  const externalUserId = getPipedreamEventExternalUserId(payload);
  const workspaceIdFromExternalUser = pipedreamExternalUserIdToWorkspaceId(externalUserId);
  const triggerId = getPipedreamEventTriggerId(payload, {
    'x-pd-deployed-component-id': c.req.header('x-pd-deployed-component-id') ?? undefined,
    'x-pd-trigger-id': c.req.header('x-pd-trigger-id') ?? undefined,
    'x-pd-component-id': c.req.header('x-pd-component-id') ?? undefined,
  });

  const connection = await findPipedreamEventConnection({
    workspaceId: workspaceFromPath?.id ?? workspaceIdFromExternalUser,
    provider: providerConfig?.provider ?? null,
    triggerId,
    externalUserId,
  });
  if (!connection) {
    return c.json({
      error: 'No matching Pipedream connection found for this event',
      triggerId,
      provider: providerConfig?.provider ?? null,
    }, 404);
  }

  const signingKeys = getPipedreamTriggerSigningKeys(connection.metadata, triggerId);
  const signature = c.req.header('x-pd-signature');
  const signatureValid = signingKeys.length > 0
    ? signingKeys.some((key) => isPipedreamSignatureValidWithKey(read.rawBody ?? '', signature, key))
    : config.NODE_ENV !== 'production';

  console.log(`[DIAGNOSTIC - EVENTS WEBHOOK] Signature validation result: ${signatureValid}`);
  console.log(`[DIAGNOSTIC - EVENTS WEBHOOK] Deployed trigger keys (length ${signingKeys.length}): ${JSON.stringify(signingKeys)}`);
  console.log(`[DIAGNOSTIC - EVENTS WEBHOOK] Received signature header (x-pd-signature): ${signature}`);

  if (!signatureValid) {
    return c.json({ error: 'Invalid Pipedream event webhook signature' }, 401);
  }

  const provider = providerConfig?.provider ?? connection.provider;
  if (!isWebhookProvider(provider)) {
    return c.json({ error: `Unsupported provider for attribution: ${provider}` }, 400);
  }

  const providerPayload = await enrichPipedreamProviderPayload({
    workspaceId: connection.workspaceId,
    provider,
    payload: unwrapPipedreamEventPayload(payload),
    providerAccountId: connection.providerAccountId,
  });
  const fallbackEventId = `pipedream:${triggerId ?? 'event'}:${crypto.createHash('sha256').update(read.rawBody).digest('hex')}`;
  const result = await processProviderWebhook({
    workspaceId: connection.workspaceId,
    provider,
    payload: providerPayload,
    userAgent: c.req.header('user-agent') ?? undefined,
    country: extractRequestCountry(c),
    fallbackEventId,
    providerAccountId: connection.providerAccountId,
  });

  const now = new Date();
  const metadataPatch: Record<string, unknown> = {
    pipedreamLastEventAt: now.toISOString(),
    pipedreamLastEventTriggerId: triggerId,
    pipedreamLastEventProvider: provider,
    pipedreamTriggerSetupRequired: false,
  };

  if ('duplicate' in result) {
    metadataPatch.pipedreamLastEventStatus = 'duplicate';
    metadataPatch.pipedreamLastEventProviderEventId = result.providerEventId ?? null;
    await prisma.integrationConnection.update({
      where: { id: connection.id },
      data: {
        lastEventAt: now,
        lastWebhookProviderEventId: result.providerEventId ?? null,
        metadata: toPrismaJson(mergeConnectionMetadata(connection.metadata, metadataPatch)),
      },
    });
    return c.json({
      success: true,
      duplicate: true,
      webhookEventId: result.webhookEvent.id,
      provider,
      providerEventId: result.providerEventId,
      timestamp: new Date().toISOString(),
    });
  }

  if ('failed' in result) {
    metadataPatch.pipedreamLastEventStatus = 'failed';
    metadataPatch.pipedreamLastEventProviderEventId = result.providerEventId ?? null;
    metadataPatch.pipedreamLastEventError = 'Could not resolve Track1on1 attribution fields from webhook payload';
    const hasSuccessfulEvent = Boolean(connection.firstEventAt || connection.lastSuccessfulEventAt);
    await prisma.integrationConnection.update({
      where: { id: connection.id },
      data: {
        integrationState: hasSuccessfulEvent ? 'ACTIVE' : 'ERROR',
        lastEventAt: now,
        lastErrorAt: now,
        lastErrorMessage: metadataPatch.pipedreamLastEventError as string,
        lastWebhookProviderEventId: result.providerEventId ?? null,
        metadata: toPrismaJson(mergeConnectionMetadata(connection.metadata, metadataPatch)),
      },
    });
    return c.json({
      received: true,
      attributed: false,
      error: 'Could not resolve Track1on1 attribution fields from webhook payload',
      hint: 'Include t1o1_smart_link_id, t1o1_content_id, t1o1_visitor_id, or buyer email in provider metadata/custom fields.',
      webhookEventId: result.webhookEvent.id,
    }, 202);
  }

  const { captured } = result;
  metadataPatch.pipedreamLastEventStatus = 'processed';
  metadataPatch.pipedreamLastEventProviderEventId = result.providerEventId ?? null;
  metadataPatch.pipedreamLastAttributedEventAt = now.toISOString();
  metadataPatch.pipedreamLastEventError = null;
  await prisma.integrationConnection.update({
    where: { id: connection.id },
    data: {
      setupStatus: 'configured',
      setupError: null,
      integrationState: 'ACTIVE',
      firstEventAt: connection.firstEventAt ?? now,
      lastEventAt: now,
      lastSuccessfulEventAt: now,
      lastErrorAt: null,
      lastErrorMessage: null,
      lastWebhookProviderEventId: result.providerEventId ?? null,
      metadata: toPrismaJson(mergeConnectionMetadata(connection.metadata, metadataPatch)),
    },
  });

  return c.json({
    success: true,
    webhookEventId: result.webhookEvent.id,
    providerEventId: result.providerEventId ?? null,
    provider: captured.mapped.provider,
    providerEventType: captured.mapped.providerEventType,
    eventType: captured.mapped.eventType,
    conversionId: captured.conversion.id,
    visitorId: captured.visitorId,
    journeyId: captured.journeyId,
    smartLinkId: captured.mapped.smartLinkId ?? null,
    contentId: captured.mapped.contentId ?? null,
    revenueUsd: captured.mapped.revenueUsd ?? null,
    jobId: captured.jobId,
    timestamp: new Date().toISOString(),
  });
}

const collectPayloadSchema = z.object({
  workspaceSlug: z.string().trim().min(1).max(255),
  visitorId: z.string().trim().min(1).max(255),
  sessionId: z.string().trim().min(1).max(255),
  smartLinkId: z.string().trim().uuid().nullable().optional(),
  contentId: z.string().trim().uuid().nullable().optional(),
  eventType: z.enum([
    'page_view',
    'click',
    'scroll',
    'video_play',
    'video_pause',
    'video_timestamp_click',
    'watch_time',
    'hover',
    'exit_intent',
    'exit_popup_shown',
    'exit_popup_dismissed',
    'exit_popup_clicked',
    'form_submit',
    'dm_sent',
    'dm_opened',
    'dm_clicked',
    'call_booked',
    'purchase',
    'refund',
  ]),
  referrer: z.string().trim().max(2048).nullable().optional(),
  url: z.string().trim().url().max(2048),
  title: z.string().trim().max(1024).nullable().optional(),
  metadata: z.record(z.unknown()).optional(),
});

// Email-capture (Piece 2): links an email typed on the sales page to a visitor id.
const identifyPayloadSchema = z.object({
  workspaceSlug: z.string().trim().min(1).max(255),
  visitorId: z.string().trim().min(1).max(255).optional(),
  email: z.string().trim().email().max(320).optional(),
  phone: z.string().trim().min(7).max(32).optional(),
}).refine((value) => Boolean(value.email || value.phone), {
  message: 'email or phone is required',
});

// Lightweight page-view ping used by the on-site script / bio links.
const pageviewPayloadSchema = z.object({
  workspaceSlug: z.string().trim().min(1).max(255),
  visitorId: z.string().trim().min(1).max(255).optional(),
  sessionId: z.string().trim().min(1).max(255).optional(),
  smartLinkId: z.string().trim().uuid().nullable().optional(),
  contentId: z.string().trim().uuid().nullable().optional(),
  url: z.string().trim().url().max(2048),
  referrer: z.string().trim().max(2048).nullable().optional(),
  title: z.string().trim().max(1024).nullable().optional(),
});

// Data-subject request payload (delete / export / optout / status).
const privacySubjectSchema = z.object({
  workspaceSlug: z.string().trim().min(1).max(255).optional(),
  visitorId: z.string().trim().min(1).max(255).optional(),
  email: z.string().trim().email().max(320).optional(),
});

type BuyerDetectionRoute =
  | 'overview'
  | 'leaderboard'
  | 'opportunities'
  | 'trends'
  | 'reanalyze';

type IntelligenceRoute =
  | 'overview'
  | 'outliers'
  | 'audience'
  | 'topics'
  | 'formats'
  | 'revenue-density'
  | 'velocity'
  | 'journeys'
  | 'emerging-demand'
  | 'channel-score'
  | 'creator-discovery'
  | 'clusters'
  | 'forecasting'
  | 'homepage';

async function resolveWorkspaceId(workspaceIdOrSlug: string) {
  const workspace = await prisma.workspace.findFirst({
    where: {
      OR: [
        { id: workspaceIdOrSlug },
        { slug: workspaceIdOrSlug },
      ],
    },
    select: { id: true, slug: true },
  });

  return workspace ?? null;
}

function parseLimit(value: string | undefined, fallback = 50, max = 500) {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, 1), max);
}

type ExactTimestampRow = {
  timestamp_sec: number;
  clicks: number;
  conversions: number;
  revenue: number;
};

type RetentionPoint = {
  elapsedVideoTimeRatio: number;
  audienceWatchRatio: number;
  relativeRetentionPerformance: number | null;
  startedWatching: number;
  stoppedWatching: number;
  totalSegmentImpressions: number;
};

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function normalizeEstimateConfidence(value: number) {
  return Math.max(0.05, Math.min(0.95, round1(value) / 100));
}

function buildEstimatedYouTubeClickHeatmap(input: {
  durationSec: number;
  bucketSec: number;
  totalClicks: number;
  retention: RetentionPoint[];
}) {
  const { durationSec, bucketSec, totalClicks, retention } = input;
  const barCount = Math.max(1, Math.ceil(Math.max(durationSec, 1) / Math.max(bucketSec, 1)));
  const empty = Array.from({ length: barCount }, (_, i) => ({
    t: i * bucketSec,
    estimatedClicks: 0,
    estimatedVisitors: 0,
    confidence: 0,
    retention: null as number | null,
    dropOff: 0,
    reason: 'No retention sample',
  }));

  if (durationSec <= 0 || totalClicks <= 0 || retention.length === 0) {
    return {
      bars: empty,
      status: retention.length === 0 ? 'retention_unavailable' : 'no_clicks',
      confidence: 0,
      source: 'unavailable',
      biggestMoment: null as null | { t: number; estimatedClicks: number; confidence: number; reason: string },
    };
  }

  const sorted = [...retention].sort((a, b) => a.elapsedVideoTimeRatio - b.elapsedVideoTimeRatio);
  const globalWatch = sorted.reduce((sum, p) => sum + Math.max(0, p.audienceWatchRatio), 0) / Math.max(sorted.length, 1);
  const globalStops = sorted.reduce((sum, p) => sum + Math.max(0, p.stoppedWatching), 0) / Math.max(sorted.length, 1);
  const maxImpressions = Math.max(...sorted.map((p) => Math.max(0, p.totalSegmentImpressions)), 1);

  const weights = empty.map((bar, idx) => {
    const startRatio = bar.t / durationSec;
    const endRatio = Math.min(1, (bar.t + bucketSec) / durationSec);
    const points = sorted.filter((p) => p.elapsedVideoTimeRatio >= startRatio && p.elapsedVideoTimeRatio < endRatio);
    const sample = points.length > 0
      ? points
      : [sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(((idx + 0.5) / barCount) * (sorted.length - 1))))]];

    const watch = sample.reduce((sum, p) => sum + Math.max(0, p.audienceWatchRatio), 0) / sample.length;
    const stops = sample.reduce((sum, p) => sum + Math.max(0, p.stoppedWatching), 0) / sample.length;
    const impressions = sample.reduce((sum, p) => sum + Math.max(0, p.totalSegmentImpressions), 0) / sample.length;
    const relative = sample
      .map((p) => p.relativeRetentionPerformance)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const relativeAvg = relative.length ? relative.reduce((sum, value) => sum + value, 0) / relative.length : 1;

    const watchLift = globalWatch > 0 ? watch / globalWatch : 1;
    const stopLift = globalStops > 0 ? stops / globalStops : 0;
    const impressionConfidence = impressions / maxImpressions;
    const lateVideoIntent = 0.75 + Math.min(0.35, startRatio * 0.35);
    const weight =
      Math.max(0.05, watchLift) *
      Math.max(0.5, Math.min(1.8, relativeAvg || 1)) *
      (1 + Math.min(1.75, stopLift) * 0.4) *
      lateVideoIntent;

    const reason = stopLift > 1.25
      ? 'retention drop after likely CTA'
      : watchLift > 1.1
        ? 'above-average attention'
        : relativeAvg > 1.05
          ? 'strong relative retention'
          : 'retention-weighted estimate';

    return {
      weight,
      watch,
      stops,
      confidence: normalizeEstimateConfidence((0.45 + Math.min(0.45, impressionConfidence * 0.45) + Math.min(0.1, watchLift * 0.05)) * 100),
      reason,
    };
  });

  const totalWeight = weights.reduce((sum, row) => sum + row.weight, 0) || 1;
  let allocated = 0;
  const bars = empty.map((bar, idx) => {
    const estimatedClicks = idx === empty.length - 1
      ? Math.max(0, totalClicks - allocated)
      : Math.round((weights[idx].weight / totalWeight) * totalClicks);
    allocated += estimatedClicks;
    return {
      ...bar,
      estimatedClicks,
      estimatedVisitors: estimatedClicks,
      confidence: weights[idx].confidence,
      retention: round1(weights[idx].watch * 100),
      dropOff: Math.round(weights[idx].stops),
      reason: weights[idx].reason,
    };
  });

  const biggest = bars.reduce((best, row) => (!best || row.estimatedClicks > best.estimatedClicks ? row : best), null as null | typeof bars[number]);
  const avgConfidence = bars.reduce((sum, row) => sum + row.confidence, 0) / bars.length;

  return {
    bars,
    status: 'estimated',
    source: 'youtube_analytics_retention',
    confidence: normalizeEstimateConfidence(avgConfidence * 100),
    biggestMoment: biggest && biggest.estimatedClicks > 0
      ? { t: biggest.t, estimatedClicks: biggest.estimatedClicks, confidence: biggest.confidence, reason: biggest.reason }
      : null,
  };
}

async function buildYoutubeTimeline(input: {
  workspaceId: string;
  videoId: string;
  durationSec: number;
  totalContentClicks: number;
}) {
  const { workspaceId, videoId, durationSec, totalContentClicks } = input;
  const targetBars = 18;
  const bucketSec = Math.max(10, Math.round(Math.max(durationSec, 1) / targetBars));
  const barCount = Math.max(1, Math.ceil(Math.max(durationSec, 1) / bucketSec));
  const bars = Array.from({ length: barCount }, (_, i) => ({
    t: i * bucketSec,
    clicks: 0,
    estimatedClicks: 0,
    sales: 0,
    conversions: 0,
    spike: false,
    confidence: 0,
    retention: null as number | null,
    dropOff: 0,
    reason: '',
  }));

  let exactRows: ExactTimestampRow[] = [];
  try {
    exactRows = (await getYoutubeTimestampHeatmap(workspaceId, videoId)) as never;
  } catch {
    exactRows = [];
  }

  for (const r of exactRows) {
    const ts = Number(r.timestamp_sec);
    const idx = Math.min(barCount - 1, Math.max(0, Math.floor(ts / bucketSec)));
    bars[idx].clicks += Number(r.clicks) || 0;
    bars[idx].sales += Number(r.revenue) || 0;
    bars[idx].conversions += Number(r.conversions) || 0;
  }

  const exactClicks = bars.reduce((sum, bar) => sum + bar.clicks, 0);
  let estimateStatus: 'exact' | 'estimated' | 'mixed' | 'retention_unavailable' | 'no_clicks' = exactClicks > 0 ? 'exact' : 'no_clicks';
  let estimateSource = exactClicks > 0 ? 'tracked_timestamp_clicks' : 'unavailable';
  let estimateConfidence = exactClicks > 0 ? 1 : 0;
  let biggestEstimatedMoment: { t: number; estimatedClicks: number; confidence: number; reason: string } | null = null;
  let retentionPoints = 0;
  let retentionError: string | null = null;

  const missingClicks = Math.max(0, totalContentClicks - exactClicks);
  if (missingClicks > 0) {
    try {
      const retention = await fetchYouTubeAudienceRetention(workspaceId, videoId);
      retentionPoints = retention.length;
      const estimate = buildEstimatedYouTubeClickHeatmap({
        durationSec,
        bucketSec,
        totalClicks: missingClicks,
        retention,
      });
      estimateStatus = exactClicks > 0 && estimate.status === 'estimated' ? 'mixed' : estimate.status as typeof estimateStatus;
      estimateSource = estimate.source;
      estimateConfidence = estimate.confidence;
      biggestEstimatedMoment = estimate.biggestMoment;

      estimate.bars.forEach((estimateBar, idx) => {
        bars[idx].estimatedClicks = estimateBar.estimatedClicks;
        bars[idx].confidence = estimateBar.confidence;
        bars[idx].retention = estimateBar.retention;
        bars[idx].dropOff = estimateBar.dropOff;
        bars[idx].reason = estimateBar.reason;
      });
    } catch (error) {
      estimateStatus = exactClicks > 0 ? 'exact' : 'retention_unavailable';
      estimateSource = exactClicks > 0 ? 'tracked_timestamp_clicks' : 'unavailable';
      estimateConfidence = exactClicks > 0 ? 1 : 0;
      retentionError = error instanceof Error ? error.message : 'Retention data unavailable';
    }
  }

  const maxObservedClicks = bars.reduce((m, b) => Math.max(m, b.clicks), 0);
  const maxIntentClicks = bars.reduce((m, b) => Math.max(m, b.clicks + b.estimatedClicks), 0);
  let spike: { t: number; clicks: number; estimatedClicks: number; confidence: number } | null = null;
  for (const b of bars) {
    const intentClicks = b.clicks + b.estimatedClicks;
    if (maxIntentClicks > 0 && intentClicks >= 0.55 * maxIntentClicks) b.spike = true;
    if (!spike || intentClicks > spike.clicks + spike.estimatedClicks) {
      spike = { t: b.t, clicks: b.clicks, estimatedClicks: b.estimatedClicks, confidence: b.confidence };
    }
  }

  return {
    durationSec,
    bucketSec,
    bars,
    spike: spike && spike.clicks + spike.estimatedClicks > 0 ? spike : null,
    totalClicks: exactClicks,
    totalEstimatedClicks: bars.reduce((sum, b) => sum + b.estimatedClicks, 0),
    totalIntentClicks: bars.reduce((sum, b) => sum + b.clicks + b.estimatedClicks, 0),
    observedTimestampClicks: exactClicks,
    unestimatedContentClicks: Math.max(0, missingClicks - bars.reduce((sum, b) => sum + b.estimatedClicks, 0)),
    estimateStatus,
    estimateSource,
    estimateConfidence,
    retentionPoints,
    retentionError,
    biggestEstimatedMoment,
    hasExactTimestamps: maxObservedClicks > 0,
  };
}

function parseBoolean(value: string | undefined, fallback = false) {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function signOAuthState(payload: string) {
  return crypto.createHmac('sha256', config.ENCRYPTION_SECRET).update(payload).digest('hex');
}

function base64url(input: Buffer) {
  return input.toString('base64url');
}

function createPkceVerifier() {
  return base64url(crypto.randomBytes(32));
}

function pkceChallenge(verifier: string) {
  return base64url(crypto.createHash('sha256').update(verifier).digest());
}

function createOAuthState(workspaceId: string, provider: NativeOAuthProvider, extra: Record<string, string> = {}) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const issuedAt = Date.now();
  const payload = Buffer.from(JSON.stringify({ workspaceId, provider, nonce, issuedAt, ...extra }), 'utf8').toString('base64url');
  return `${payload}.${signOAuthState(payload)}`;
}

function parseOAuthState(state: string | null, provider: NativeOAuthProvider) {
  if (!state) return null;
  const [payload, signature] = state.split('.');
  if (!payload || !signature || !timingSafeEqualString(signature, signOAuthState(payload))) return null;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      workspaceId?: string;
      provider?: string;
      issuedAt?: number;
      codeVerifier?: string;
    };
    const maxAgeMs = 15 * 60 * 1000;
    if (decoded.provider !== provider || !decoded.workspaceId || !decoded.issuedAt) return null;
    if (Date.now() - decoded.issuedAt > maxAgeMs) return null;
    return { workspaceId: decoded.workspaceId, codeVerifier: decoded.codeVerifier };
  } catch {
    return null;
  }
}

function getOAuthConfigValue(key: keyof typeof config) {
  const value = config[key];
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function getOAuthRedirectUrl(c: any, providerConfig: NativeOAuthProviderConfig) {
  return getOAuthConfigValue(providerConfig.redirectUrlEnv)
    ?? `${getRequestOrigin(c)}/api/integrations/${providerConfig.provider}/callback`;
}

async function getWorkspaceOAuthCredentials(workspaceId: string, provider: NativeOAuthProvider) {
  const connection = await prisma.integrationConnection.findUnique({
    where: { workspaceId_provider: { workspaceId, provider } },
    select: { metadata: true, accessToken: true, status: true },
  });
  if (!connection) return null;
  const metadata = connection.metadata as Record<string, unknown> | null;
  const oauthSetup = metadata?.oauthSetup && typeof metadata.oauthSetup === 'object' ? metadata.oauthSetup as Record<string, unknown> : null;
  const schoolId = typeof oauthSetup?.schoolId === 'string' ? oauthSetup.schoolId : typeof metadata?.schoolId === 'string' ? metadata.schoolId : null;
  const clientId = typeof oauthSetup?.clientId === 'string' ? oauthSetup.clientId : typeof metadata?.clientId === 'string' ? metadata.clientId : null;
  const clientSecret = typeof oauthSetup?.clientSecret === 'string'
    ? oauthSetup.clientSecret
    : connection.status === 'pending' && connection.accessToken
      ? decryptSecret(connection.accessToken)
      : null;
  if (!clientId || !schoolId || !clientSecret) return null;
  return {
    schoolId,
    clientId,
    clientSecret,
  };
}

async function requireOAuthRuntimeConfig(c: any, providerConfig: NativeOAuthProviderConfig, workspaceId?: string): Promise<OAuthRuntimeConfig | null> {
  if (providerConfig.tenantCredentialProvider === 'workspace_secret') {
    if (!workspaceId) return null;
    const workspaceCredentials = await getWorkspaceOAuthCredentials(workspaceId, providerConfig.provider);
    if (!workspaceCredentials) return null;
    return {
      ...workspaceCredentials,
      redirectUri: getOAuthRedirectUrl(c, providerConfig),
    };
  }

  const clientId = providerConfig.clientIdEnv ? getOAuthConfigValue(providerConfig.clientIdEnv) : undefined;
  const clientSecret = providerConfig.clientSecretEnv ? getOAuthConfigValue(providerConfig.clientSecretEnv) : undefined;
  if (!clientId || !clientSecret) {
    return null;
  }
  return {
    clientId,
    clientSecret,
    redirectUri: getOAuthRedirectUrl(c, providerConfig),
  };
}

function getNestedValue(input: Record<string, unknown>, path: string) {
  return path.split('.').reduce<unknown>((value, key) => {
    if (value && typeof value === 'object' && key in value) {
      return (value as Record<string, unknown>)[key];
    }
    return undefined;
  }, input);
}

function firstStringByPath(input: Record<string, unknown>, paths: string[]) {
  for (const path of paths) {
    const value = getNestedValue(input, path);
    if (typeof value === 'string' && value.trim()) return value;
    if (typeof value === 'number') return String(value);
  }
  return null;
}

function toPrismaJson(input: unknown) {
  return JSON.parse(JSON.stringify(input)) as any;
}

type SyncedSocialAccount = {
  platform: string;
  accountId: string;
  username: string | null;
  displayName: string | null;
  channelId: string | null;
  handle: string | null;
  metadata: Record<string, unknown>;
};

type SocialConnectionMetadata = {
  profileId?: string;
  accounts?: SyncedSocialAccount[];
  availableAccounts?: SyncedSocialAccount[];
  selectedAccountIds?: Record<string, string[]>;
};

const SOCIAL_PLATFORM_TO_CONTENT_PLATFORM: Record<string, PlatformType> = {
  youtube: 'YOUTUBE',
  instagram: 'INSTAGRAM',
  twitter: 'TWITTER',
  linkedin: 'LINKEDIN',
  reddit: 'REDDIT',
  tiktok: 'TIKTOK',
  facebook: 'FACEBOOK',
};

function zernioAccountContentPlatform(account: SyncedSocialAccount): PlatformType | null {
  return SOCIAL_PLATFORM_TO_CONTENT_PLATFORM[account.platform.toLowerCase()] ?? null;
}

function zernioAccountPlatformId(account: SyncedSocialAccount) {
  return (
    account.channelId ||
    firstStringByPath(account.metadata, [
      'channelId',
      'platformId',
      'externalId',
      'youtubeChannelId',
      'instagramUserId',
      'igUserId',
      'pageId',
      'profileId',
    ]) ||
    account.handle?.replace(/^@/, '') ||
    account.username ||
    account.accountId
  );
}

async function upsertContentSourceFromZernioAccount(
  workspaceId: string,
  profileId: string | null,
  account: SyncedSocialAccount,
  override?: { platformId?: string; displayName?: string },
) {
  const platform = zernioAccountContentPlatform(account);
  const platformId = override?.platformId || zernioAccountPlatformId(account);
  if (!platform || !platformId) return null;

  const displayName =
    override?.displayName ||
    account.displayName ||
    account.username ||
    account.handle ||
    platformId;

  return prisma.contentSource.upsert({
    where: {
      workspaceId_platform_platformId: {
        workspaceId,
        platform,
        platformId,
      },
    },
    update: {
      displayName,
      provider: 'zernio',
      providerAccountId: account.accountId,
      providerProfileId: profileId,
      providerUsername: account.username ?? account.handle,
      metadata: toPrismaJson({
        ...account.metadata,
        accountId: account.accountId,
        channelId: account.channelId,
        handle: account.handle,
        displayName: account.displayName,
      }),
      credentialsJson: account.accountId,
      disconnectedAt: null,
    },
    create: {
      workspaceId,
      platform,
      platformId,
      displayName,
      provider: 'zernio',
      providerAccountId: account.accountId,
      providerProfileId: profileId,
      providerUsername: account.username ?? account.handle,
      metadata: toPrismaJson({
        ...account.metadata,
        accountId: account.accountId,
        channelId: account.channelId,
        handle: account.handle,
        displayName: account.displayName,
      }),
      credentialsJson: account.accountId,
    },
  });
}

async function resolveYouTubeAccountChannel(account: SyncedSocialAccount) {
  const channelInput =
    account.channelId && /^UC[A-Za-z0-9_-]{20,}$/.test(account.channelId)
      ? { channelId: account.channelId }
      : account.handle
        ? { handle: account.handle.replace(/^@/, '') }
        : null;
  const channel = channelInput ? await fetchYouTubeChannelMetadata(channelInput) : null;
  return {
    channel,
    platformId: channel?.channelId ?? zernioAccountPlatformId(account),
    displayName: channel?.title || account.displayName || account.username || account.handle || account.accountId,
  };
}

async function activateYouTubeAccountForWorkspace(
  workspaceId: string,
  profileId: string | null,
  account: SyncedSocialAccount,
  options: { importVideos?: boolean; maxResults?: number } = {},
) {
  const resolved = await resolveYouTubeAccountChannel(account);
  if (!resolved.platformId) throw new Error('Could not resolve the selected YouTube channel.');

  await prisma.contentSource.updateMany({
    where: {
      workspaceId,
      platform: 'YOUTUBE',
      disconnectedAt: null,
      NOT: { platformId: resolved.platformId },
    },
    data: { disconnectedAt: new Date() },
  });

  const source = await upsertContentSourceFromZernioAccount(
    workspaceId,
    profileId,
    account,
    { platformId: resolved.platformId, displayName: resolved.displayName },
  );
  if (!source) throw new Error('Could not create the selected YouTube channel source.');

  const importVideos = options.importVideos ?? true;
  const videos = importVideos
    ? await fetchYouTubeChannelVideos(source.platformId, options.maxResults ?? 25)
    : [];

  for (const video of videos) {
    await upsertYouTubeVideo(workspaceId, video, { upsertSource: false });
  }

  return { source, videos };
}

async function getZernioAccountsForWorkspace(workspaceId: string, platform?: string) {
  const connection = await prisma.integrationConnection.findUnique({
    where: { workspaceId_provider: { workspaceId, provider: 'zernio' } },
    select: { metadata: true, providerAccountId: true },
  });
  const metadata = connection?.metadata as SocialConnectionMetadata | null;
  const accounts = Array.isArray(metadata?.accounts) ? metadata.accounts : [];
  const filtered = platform
    ? accounts.filter((account) => account.platform.toLowerCase() === platform.toLowerCase())
    : accounts;
  return {
    profileId: metadata?.profileId ?? connection?.providerAccountId ?? null,
    accounts: filtered,
  };
}

async function findYouTubeContentSourceForVideo(workspaceId: string, video: { channelId?: string; videoId?: string }) {
  if (video.channelId) {
    const byChannel = await prisma.contentSource.findUnique({
      where: {
        workspaceId_platform_platformId: {
          workspaceId,
          platform: 'YOUTUBE',
          platformId: video.channelId,
        },
      },
      select: { id: true, providerAccountId: true, credentialsJson: true },
    });
    if (byChannel) return byChannel;
  }

  if (video.videoId) {
    const content = await prisma.content.findFirst({
      where: { workspaceId, platform: 'YOUTUBE', externalId: video.videoId },
      select: {
        contentSource: {
          select: { id: true, providerAccountId: true, credentialsJson: true },
        },
      },
    });
    if (content?.contentSource) return content.contentSource;
  }

  return null;
}

function asFiniteNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function firstNumberByPath(input: Record<string, unknown>, paths: string[]) {
  for (const path of paths) {
    const value = getNestedValue(input, path);
    const number = asFiniteNumber(value);
    if (number !== 0) return number;
  }
  return 0;
}

function firstDateByPath(input: Record<string, unknown>, paths: string[]) {
  for (const path of paths) {
    const value = getNestedValue(input, path);
    if (typeof value === 'string' || typeof value === 'number' || value instanceof Date) {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) return date;
    }
  }
  return null;
}

function dayBounds(date: Date) {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}

function dateOnly(date: Date) {
  return date.toISOString().slice(0, 10);
}

function zernioPostRows(response: Record<string, unknown>) {
  const candidates = [response.posts, response.data, response.items, response.results];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
    }
  }
  return [];
}

async function findContentByExternalCandidate(workspaceId: string, platform: PlatformType, row: Record<string, unknown>) {
  const externalId = firstStringByPath(row, [
    'externalId',
    'externalPostId',
    'platformPostId',
    'postId',
    'videoId',
    'id',
  ]);
  if (!externalId) return { externalId: null, contentId: null };

  const content = await prisma.content.findFirst({
    where: { workspaceId, platform, externalId },
    select: { id: true },
  });

  return { externalId, contentId: content?.id ?? null };
}

async function upsertAnalyticsSnapshot(input: {
  workspaceId: string;
  contentId?: string | null;
  contentSourceId?: string | null;
  providerAccountId?: string | null;
  platform: PlatformType;
  externalContentId?: string | null;
  periodStart: Date;
  periodEnd: Date;
  raw: Record<string, unknown>;
}) {
  const raw = input.raw;
  const metric = (paths: string[], multiplier = 1) => BigInt(Math.trunc(firstNumberByPath(raw, paths) * multiplier));
  const data = {
    contentId: input.contentId ?? undefined,
    contentSourceId: input.contentSourceId ?? undefined,
    views: metric(['views', 'viewCount', 'metrics.views', 'analytics.views', 'videoViews']),
    impressions: metric(['impressions', 'metrics.impressions', 'analytics.impressions']),
    reach: metric(['reach', 'metrics.reach', 'analytics.reach']),
    watchTimeSeconds: metric(
      ['watchTimeSeconds', 'watchTime', 'metrics.watchTimeSeconds'],
    ) || metric(['estimatedMinutesWatched'], 60),
    likes: metric(['likes', 'likeCount', 'metrics.likes', 'analytics.likes']),
    comments: metric(['comments', 'commentCount', 'metrics.comments', 'analytics.comments']),
    shares: metric(['shares', 'shareCount', 'metrics.shares', 'analytics.shares']),
    followers: metric(['followers', 'followerCount', 'subscriberCount', 'metrics.followers']),
    profileLinkTaps: metric(['profileLinkTaps', 'profile_links_taps', 'websiteClicks', 'metrics.profileLinkTaps']),
    raw: toPrismaJson(raw),
    syncedAt: new Date(),
  };

  return prisma.contentAnalyticsSnapshot.upsert({
    where: {
      workspaceId_provider_providerAccountId_externalContentId_periodStart_periodEnd: {
        workspaceId: input.workspaceId,
        provider: 'zernio',
        providerAccountId: input.providerAccountId ?? '',
        externalContentId: input.externalContentId ?? '',
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
      },
    },
    update: data,
    create: {
      workspaceId: input.workspaceId,
      provider: 'zernio',
      providerAccountId: input.providerAccountId ?? '',
      platform: input.platform,
      externalContentId: input.externalContentId ?? '',
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      ...data,
    },
  });
}

async function upsertAccountAnalyticsSnapshot(input: {
  workspaceId: string;
  contentSourceId?: string | null;
  providerAccountId?: string | null;
  platform: PlatformType;
  externalContentId: string;
  periodStart: Date;
  periodEnd: Date;
  raw: Record<string, unknown>;
}) {
  return upsertAnalyticsSnapshot({
    workspaceId: input.workspaceId,
    contentSourceId: input.contentSourceId ?? null,
    providerAccountId: input.providerAccountId ?? null,
    platform: input.platform,
    externalContentId: input.externalContentId,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    raw: {
      ...input.raw,
      snapshotKind: input.externalContentId.replace(/^__|__$/g, ''),
      dataStatus: Object.keys(input.raw).length > 0 ? 'available' : 'unavailable',
    },
  });
}

async function syncZernioAnalyticsForWorkspace(workspaceId: string, params: { days?: number; platform?: string; accountId?: string } = {}) {
  if (!isZernioConfigured()) {
    throw new Error('Social analytics is not configured.');
  }

  const days = params.days ?? 30;
  const toDate = new Date();
  const fromDate = new Date(toDate);
  fromDate.setUTCDate(fromDate.getUTCDate() - days);

  const { profileId, accounts } = await getZernioAccountsForWorkspace(workspaceId, params.platform);
  const selected = accounts.filter((account) => !params.accountId || account.accountId === params.accountId);
  let snapshots = 0;
  const errors: Array<{ accountId: string; platform: string; message: string }> = [];

  for (const account of selected) {
    const platform = zernioAccountContentPlatform(account);
    if (!platform) continue;

    let source = await prisma.contentSource.findFirst({
      where: { workspaceId, provider: 'zernio', providerAccountId: account.accountId, platform },
      select: { id: true },
    });
    if (!source) {
      const created = await upsertContentSourceFromZernioAccount(workspaceId, profileId, account);
      source = created ? { id: created.id } : null;
    }

    try {
      const analytics = await zernioGetAnalytics({
        platform: account.platform as any,
        accountId: account.accountId,
        fromDate: dateOnly(fromDate),
        toDate: dateOnly(toDate),
        limit: 100,
      });
      for (const row of zernioPostRows(analytics as Record<string, unknown>)) {
        const { externalId, contentId } = await findContentByExternalCandidate(workspaceId, platform, row);
        const rowDate =
          firstDateByPath(row, ['date', 'day', 'publishedAt', 'createdAt', 'timestamp']) ??
          toDate;
        const period = dayBounds(rowDate);
        await upsertAnalyticsSnapshot({
          workspaceId,
          contentId,
          contentSourceId: source?.id ?? null,
          providerAccountId: account.accountId,
          platform,
          externalContentId: externalId,
          periodStart: period.start,
          periodEnd: period.end,
          raw: row,
        });
        snapshots += 1;
      }

      const daily = await zernioGetDailyMetrics({ accountId: account.accountId, days });
      for (const row of daily.dailyData) {
        const rowDate = firstDateByPath(row, ['date', 'day', 'timestamp']) ?? toDate;
        const period = dayBounds(rowDate);
        await upsertAnalyticsSnapshot({
          workspaceId,
          contentSourceId: source?.id ?? null,
          providerAccountId: account.accountId,
          platform,
          externalContentId: '__account_daily__',
          periodStart: period.start,
          periodEnd: period.end,
          raw: row,
        });
        snapshots += 1;
      }

      const followerStats = await zernioGetFollowerStats(account.accountId);
      if (Object.keys(followerStats).length > 0) {
        const period = dayBounds(toDate);
        await upsertAccountAnalyticsSnapshot({
          workspaceId,
          contentSourceId: source?.id ?? null,
          providerAccountId: account.accountId,
          platform,
          externalContentId: '__followers__',
          periodStart: period.start,
          periodEnd: period.end,
          raw: followerStats,
        });
        snapshots += 1;
      }

      if (account.platform === 'instagram') {
        const instagramInsights = await zernioGetInstagramAccountInsights({
          accountId: account.accountId,
          fromDate: dateOnly(fromDate),
          toDate: dateOnly(toDate),
        });
        if (Object.keys(instagramInsights).length > 0) {
          await upsertAccountAnalyticsSnapshot({
            workspaceId,
            contentSourceId: source?.id ?? null,
            providerAccountId: account.accountId,
            platform,
            externalContentId: '__instagram_account_insights__',
            periodStart: dayBounds(fromDate).start,
            periodEnd: dayBounds(toDate).end,
            raw: instagramInsights,
          });
          snapshots += 1;
        }

        const instagramDemographics = await zernioGetInstagramDemographics({
          accountId: account.accountId,
          breakdowns: ['age', 'city', 'country', 'gender'],
        });
        if (Object.keys(instagramDemographics).length > 0) {
          await upsertAccountAnalyticsSnapshot({
            workspaceId,
            contentSourceId: source?.id ?? null,
            providerAccountId: account.accountId,
            platform,
            externalContentId: '__instagram_demographics__',
            periodStart: dayBounds(toDate).start,
            periodEnd: dayBounds(toDate).end,
            raw: instagramDemographics,
          });
          snapshots += 1;
        }

        const instagramFollowerHistory = await zernioGetInstagramFollowerHistory({
          accountId: account.accountId,
          fromDate: dateOnly(fromDate),
          toDate: dateOnly(toDate),
        });
        const followerRows = zernioPostRows(instagramFollowerHistory);
        const dailyRows = followerRows.length
          ? followerRows
          : (Array.isArray(instagramFollowerHistory.dailyData)
            ? instagramFollowerHistory.dailyData as Array<Record<string, unknown>>
            : []);
        for (const row of dailyRows) {
          const rowDate = firstDateByPath(row, ['date', 'day', 'timestamp']) ?? toDate;
          const period = dayBounds(rowDate);
          await upsertAccountAnalyticsSnapshot({
            workspaceId,
            contentSourceId: source?.id ?? null,
            providerAccountId: account.accountId,
            platform,
            externalContentId: '__instagram_follower_history__',
            periodStart: period.start,
            periodEnd: period.end,
            raw: row,
          });
          snapshots += 1;
        }
      }

      if (account.platform === 'youtube') {
        const channelInsights = await zernioGetYouTubeChannelInsights({
          accountId: account.accountId,
          fromDate: dateOnly(fromDate),
          toDate: dateOnly(toDate),
        });
        if (Object.keys(channelInsights).length > 0) {
          await upsertAccountAnalyticsSnapshot({
            workspaceId,
            contentSourceId: source?.id ?? null,
            providerAccountId: account.accountId,
            platform,
            externalContentId: '__youtube_channel__',
            periodStart: dayBounds(fromDate).start,
            periodEnd: dayBounds(toDate).end,
            raw: channelInsights,
          });
          snapshots += 1;
        }

        const youtubeDemographics = await zernioGetYouTubeDemographics({
          accountId: account.accountId,
          fromDate: dateOnly(fromDate),
          toDate: dateOnly(toDate),
          breakdowns: ['age', 'country', 'gender'],
        });
        if (Object.keys(youtubeDemographics).length > 0) {
          await upsertAccountAnalyticsSnapshot({
            workspaceId,
            contentSourceId: source?.id ?? null,
            providerAccountId: account.accountId,
            platform,
            externalContentId: '__youtube_demographics__',
            periodStart: dayBounds(fromDate).start,
            periodEnd: dayBounds(toDate).end,
            raw: youtubeDemographics,
          });
          snapshots += 1;
        }

        const videos = await prisma.content.findMany({
          where: { workspaceId, platform: 'YOUTUBE', contentSourceId: source?.id },
          select: { id: true, externalId: true },
          orderBy: { publishedAt: 'desc' },
          take: 50,
        });
        for (const video of videos) {
          const dailyViews = await zernioGetYouTubeDailyViews({
            accountId: account.accountId,
            videoId: video.externalId,
            fromDate: dateOnly(fromDate),
            toDate: dateOnly(toDate),
          });
          const rows = zernioPostRows(dailyViews);
          const dailyRows = rows.length ? rows : (Array.isArray(dailyViews.dailyData) ? dailyViews.dailyData as Array<Record<string, unknown>> : []);
          for (const row of dailyRows) {
            const rowDate = firstDateByPath(row, ['date', 'day', 'timestamp']) ?? toDate;
            const period = dayBounds(rowDate);
            await upsertAnalyticsSnapshot({
              workspaceId,
              contentId: video.id,
              contentSourceId: source?.id ?? null,
              providerAccountId: account.accountId,
              platform,
              externalContentId: video.externalId,
              periodStart: period.start,
              periodEnd: period.end,
              raw: row,
            });
            snapshots += 1;
          }
        }
      }
    } catch (error) {
      errors.push({
        accountId: account.accountId,
        platform: account.platform,
        message: error instanceof Error ? error.message : 'analytics_sync_failed',
      });
    }
  }

  return {
    profileId,
    accounts: selected.length,
    snapshots,
    errors,
  };
}

type IntegrationSetupResult = {
  setupStatus: 'configured' | 'manual_required' | 'unsupported' | 'failed';
  setupError?: string | null;
  providerWebhookId?: string | null;
};

const AUTO_SETUP_PROVIDERS = new Set<NativeOAuthProvider>(['stripe', 'calendly']);

async function configureConnectedIntegration(params: {
  workspaceId: string;
  workspaceSlug: string;
  provider: NativeOAuthProvider;
  accessToken: string;
  webhookUrl: string;
}) : Promise<IntegrationSetupResult> {
  if (params.provider === 'stripe') {
    return {
      setupStatus: 'manual_required',
      setupError: 'Stripe OAuth is connected. Create a webhook endpoint in Stripe, or enable platform-level Connect webhooks in the Stripe dashboard.',
    };
  }

  if (params.provider === 'calendly') {
    try {
      const userRes = await fetch('https://api.calendly.com/users/me', {
        headers: { Authorization: `Bearer ${params.accessToken}` },
      });
      const userBody = await userRes.json().catch(() => ({})) as Record<string, any>;
      if (!userRes.ok) {
        return { setupStatus: 'failed', setupError: `Calendly user lookup failed (${userRes.status})` };
      }

      const organization = userBody.resource?.current_organization;
      const user = userBody.resource?.uri;
      if (!organization || !user) {
        return { setupStatus: 'failed', setupError: 'Calendly did not return organization/user scope for webhook setup.' };
      }

      const hookRes = await fetch('https://api.calendly.com/webhook_subscriptions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          url: params.webhookUrl,
          events: ['invitee.created', 'invitee.canceled'],
          organization,
          user,
          scope: 'user',
        }),
      });
      const hookBody = await hookRes.json().catch(() => ({})) as Record<string, any>;
      if (!hookRes.ok) {
        const message = hookBody.message ?? hookBody.title ?? JSON.stringify(hookBody);
        return { setupStatus: 'failed', setupError: `Calendly webhook setup failed (${hookRes.status}): ${message}` };
      }

      // Persist the signing key Calendly returns so inbound webhooks can be
      // signature-verified. Without this, Calendly events would fail the
      // signature check (or require allowUnsigned). The key lives on the
      // subscription resource at `resource.signing_key`.
      const signingKey = firstStringByPath(hookBody, ['resource.signing_key', 'signing_key']);
      if (signingKey) {
        await prisma.integrationSecret.upsert({
          where: { workspaceId_provider: { workspaceId: params.workspaceId, provider: 'calendly' } },
          update: { signingSecret: encryptSecret(signingKey), allowUnsigned: false },
          create: {
            workspaceId: params.workspaceId,
            provider: 'calendly',
            signingSecret: encryptSecret(signingKey),
            allowUnsigned: false,
          },
        });
      }

      return {
        setupStatus: 'configured',
        setupError: null,
        providerWebhookId: firstStringByPath(hookBody, ['resource.uri', 'resource.callback_url', 'uri']),
      };
    } catch (error) {
      return {
        setupStatus: 'failed',
        setupError: error instanceof Error ? error.message : 'Calendly webhook setup failed',
      };
    }
  }

  return {
    setupStatus: 'unsupported',
    setupError: 'Automatic webhook setup is not implemented for this provider yet. Use the webhook URL/manual setup steps.',
  };
}

function toJsonNumber(value: number | bigint | null | undefined) {
  if (typeof value === 'bigint') {
    return Number(value);
  }

  return value ?? 0;
}

function extractYouTubeVideoId(input: string) {
  const value = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(value)) {
    return value;
  }

  try {
    const url = new URL(value);
    const hostname = url.hostname.replace(/^www\./, '').toLowerCase();
    if (hostname === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }

    if (hostname.endsWith('youtube.com')) {
      const watchId = url.searchParams.get('v');
      if (watchId && /^[A-Za-z0-9_-]{11}$/.test(watchId)) {
        return watchId;
      }

      const parts = url.pathname.split('/').filter(Boolean);
      const shortId = ['shorts', 'embed', 'live'].includes(parts[0]) ? parts[1] : null;
      return shortId && /^[A-Za-z0-9_-]{11}$/.test(shortId) ? shortId : null;
    }
  } catch {
    return null;
  }

  return null;
}

function extractYouTubeChannelInput(input: string): { channelId?: string; handle?: string } | null {
  const value = input.trim();
  if (/^UC[A-Za-z0-9_-]{20,}$/.test(value)) {
    return { channelId: value };
  }

  if (/^@[A-Za-z0-9._-]+$/.test(value)) {
    return { handle: value.slice(1) };
  }

  try {
    const url = new URL(value);
    const hostname = url.hostname.replace(/^www\./, '').toLowerCase();
    if (!hostname.endsWith('youtube.com')) {
      return null;
    }

    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] === 'channel' && parts[1]) {
      return { channelId: parts[1] };
    }

    if (parts[0]?.startsWith('@')) {
      return { handle: parts[0].slice(1) };
    }
  } catch {
    return null;
  }

  return null;
}

async function upsertYouTubeVideo(workspaceId: string, video: {
  videoId: string;
  title: string;
  description: string;
  durationSec: number;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  publishedAt: string;
  thumbnailUrl: string;
  channelId?: string;
  channelTitle: string;
}, options: { upsertSource?: boolean } = {}) {
  let contentSourceId: string | undefined;
  if (video.channelId && options.upsertSource !== false) {
    const source = await prisma.contentSource.upsert({
      where: {
        workspaceId_platform_platformId: {
          workspaceId,
          platform: 'YOUTUBE',
          platformId: video.channelId,
        },
      },
      update: {
        displayName: video.channelTitle || video.channelId,
        disconnectedAt: null,
      },
      create: {
        workspaceId,
        platform: 'YOUTUBE',
        platformId: video.channelId,
        displayName: video.channelTitle || video.channelId,
      },
    });
    contentSourceId = source.id;
  } else {
    const source = await findYouTubeContentSourceForVideo(workspaceId, { channelId: video.channelId, videoId: video.videoId });
    contentSourceId = source?.id;
  }

  return prisma.content.upsert({
    where: {
      workspaceId_platform_externalId: {
        workspaceId,
        platform: 'YOUTUBE',
        externalId: video.videoId,
      },
    },
    update: {
      title: video.title,
      description: video.description,
      url: `https://youtube.com/watch?v=${video.videoId}`,
      thumbnailUrl: video.thumbnailUrl,
      durationSec: video.durationSec,
      viewCount: video.viewCount,
      likeCount: video.likeCount,
      commentCount: video.commentCount,
      channelTitle: video.channelTitle,
      ...(contentSourceId ? { contentSourceId } : {}),
      publishedAt: new Date(video.publishedAt),
      lastSyncedAt: new Date(),
    },
    create: {
      workspaceId,
      ...(contentSourceId ? { contentSourceId } : {}),
      platform: 'YOUTUBE',
      externalId: video.videoId,
      title: video.title,
      description: video.description,
      url: `https://youtube.com/watch?v=${video.videoId}`,
      thumbnailUrl: video.thumbnailUrl,
      durationSec: video.durationSec,
      viewCount: video.viewCount,
      likeCount: video.likeCount,
      commentCount: video.commentCount,
      channelTitle: video.channelTitle,
      publishedAt: new Date(video.publishedAt),
      lastSyncedAt: new Date(),
    },
  });
}

async function assertCanAttachYouTubeChannelSource(workspaceId: string, channelId: string) {
  const existing = await prisma.contentSource.findUnique({
    where: {
      workspaceId_platform_platformId: {
        workspaceId,
        platform: 'YOUTUBE',
        platformId: channelId,
      },
    },
    select: { id: true, disconnectedAt: true },
  });
  if (existing?.disconnectedAt === null) return;

  const currentRealChannels = await prisma.contentSource.count({
    where: {
      workspaceId,
      platform: 'YOUTUBE',
      disconnectedAt: null,
      NOT: [
        { platformId: { startsWith: 'UCacme' } },
        { platformId: { contains: 'demo' } },
      ],
    },
  });

  await assertCanConnectAccount(workspaceId, 'YOUTUBE', currentRealChannels);
}

async function importYouTubeChannelVideos(workspaceId: string, maxResults: number) {
  const sources = await prisma.contentSource.findMany({
    where: {
      workspaceId,
      platform: 'YOUTUBE',
      disconnectedAt: null,
      NOT: [
        { platformId: { startsWith: 'UCacme' } },
        { platformId: { contains: 'demo' } },
      ],
    },
    orderBy: { createdAt: 'asc' },
  });

  let imported = 0;
  const errors: Array<{ sourceId: string; platformId: string; message: string }> = [];
  const videoIds = new Set<string>();

  for (const source of sources) {
    try {
      const videos = await fetchYouTubeChannelVideos(source.platformId, maxResults);
      for (const video of videos) {
        await upsertYouTubeVideo(workspaceId, video, { upsertSource: false });
        videoIds.add(video.videoId);
      }
      imported += videos.length;
    } catch (error) {
      errors.push({
        sourceId: source.id,
        platformId: source.platformId,
        message: error instanceof Error ? error.message : 'Unknown YouTube channel import error',
      });
    }
  }

  const autoDeployed = await autoDeploySmartLinksForVideos(workspaceId, Array.from(videoIds));

  return {
    sources: sources.length,
    imported,
    videoIds: Array.from(videoIds),
    autoDeployed,
    errors,
  };
}

/**
 * "Auto-deployed Smart Links — no setup needed": when a workspace has a default
 * destination configured, every imported video gets a tracking link to it
 * automatically (skipping videos that already have one). Respects the plan's
 * Smart Link cap and stops cleanly when it's reached.
 */
async function autoDeploySmartLinksForVideos(
  workspaceId: string,
  videoIds: string[],
): Promise<{ created: number; skipped: string }> {
  if (videoIds.length === 0) return { created: 0, skipped: 'no_videos' };
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { slug: true, defaultDestinationUrl: true },
  });
  const destination = workspace?.defaultDestinationUrl;
  if (!workspace || !destination) return { created: 0, skipped: 'no_default_destination' };

  let created = 0;
  for (const videoId of videoIds) {
    const content = await prisma.content.findFirst({
      where: { workspaceId, platform: 'YOUTUBE', externalId: videoId },
      select: { id: true },
    });
    if (!content) continue;

    const existing = await prisma.smartLink.findFirst({
      where: { workspaceId, contentId: content.id, destination },
      select: { id: true },
    });
    if (existing) continue;

    try {
      await assertCanCreateSmartLink(workspaceId);
    } catch {
      return { created, skipped: 'smart_link_limit_reached' };
    }

    await prisma.smartLink.create({
      data: {
        workspaceId,
        contentId: content.id,
        slug: await createUniqueSmartLinkSlug(workspace.slug, videoId),
        destination,
      },
    });
    created += 1;
  }
  return { created, skipped: created > 0 ? 'none' : 'all_existing' };
}

async function refreshTrackedYouTubeMetadata(workspaceId: string, limit: number) {
  const youtubeContent = await prisma.content.findMany({
    where: { workspaceId, platform: 'YOUTUBE' },
    select: { externalId: true },
    orderBy: { publishedAt: 'desc' },
    take: limit,
  });

  const videoIds = youtubeContent.map((content) => content.externalId).filter(Boolean);
  const metadata = await fetchYouTubeVideoMetadata(videoIds);

  for (const video of metadata) {
    await upsertYouTubeVideo(workspaceId, video, { upsertSource: false });
  }

  return {
    requested: videoIds.length,
    synced: metadata.length,
    videos: metadata,
  };
}

async function removePlaceholderYouTubeSources(workspaceId: string) {
  const result = await prisma.contentSource.deleteMany({
    where: {
      workspaceId,
      platform: 'YOUTUBE',
      OR: [
        { platformId: { startsWith: 'UCacme' } },
        { platformId: { contains: 'demo' } },
      ],
    },
  });

  return result.count;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function toBuyerDetectionClassification(value: string) {
  if (['buyer_intent', 'high_intent', 'warm_lead', 'negative'].includes(value)) {
    return value;
  }

  return 'neutral';
}

function toBuyerDetectionIntent(value: string | null | undefined) {
  if ([
    'purchased',
    'wants_to_buy',
    'asking_price',
    'looking_for_alternative',
    'complaint',
    'general_discussion',
    'spam',
  ].includes(String(value))) {
    return value;
  }

  return 'general_discussion';
}

function csvCell(value: unknown) {
  return csvCellShared(value);
}

type DataStatus = 'real' | 'estimated' | 'unavailable';

function mergeDataStatus(values: DataStatus[]): DataStatus {
  if (values.length === 0 || values.every((value) => value === 'unavailable')) return 'unavailable';
  if (values.every((value) => value === 'real')) return 'real';
  return 'estimated';
}

function contentPerformanceDataStatus(items: Array<{ dataStatus?: Record<string, DataStatus> }>) {
  return {
    views: mergeDataStatus(items.map((item) => item.dataStatus?.views ?? 'unavailable')),
    clicks: mergeDataStatus(items.map((item) => item.dataStatus?.clicks ?? 'unavailable')),
    conversions: mergeDataStatus(items.map((item) => item.dataStatus?.conversions ?? 'unavailable')),
    revenue: mergeDataStatus(items.map((item) => item.dataStatus?.revenue ?? 'unavailable')),
    ctr: mergeDataStatus(items.map((item) => item.dataStatus?.ctr ?? 'unavailable')),
  };
}

function mapBuyerComment(comment: any) {
  const analysis = comment.buyerDetectionAnalysis;

  return {
    id: comment.id,
    youtubeCommentId: comment.youtubeCommentId,
    videoId: comment.content.externalId,
    videoTitle: comment.content.title,
    authorChannelId: comment.authorChannelId,
    authorDisplayName: comment.authorDisplayName,
    authorProfileImageUrl: comment.authorProfileImageUrl,
    text: comment.textOriginal,
    likeCount: comment.likeCount,
    publishedAt: comment.publishedAt.toISOString(),
    classification: toBuyerDetectionClassification(analysis?.classification ?? 'neutral'),
    intent: toBuyerDetectionIntent(analysis?.intent),
    leadScore: analysis?.leadScore ?? 0,
    confidence: analysis?.confidence ?? 0,
    buyerProbability: analysis?.buyerProbability ?? 0,
    sentiment: analysis?.sentiment ?? 'neutral',
    keywords: asStringArray(analysis?.keywords),
    reasoning: asStringArray(analysis?.reasoning),
    isVerifiedCustomer: analysis?.isVerifiedCustomer ?? false,
    verificationSource: analysis?.verificationSource ?? null,
  };
}

function mapBuyerProfile(profile: any) {
  return {
    authorChannelId: profile.authorChannelId,
    authorDisplayName: profile.authorDisplayName,
    authorProfileImageUrl: profile.authorProfileImageUrl,
    bestClassification: toBuyerDetectionClassification(profile.bestClassification),
    bestIntent: toBuyerDetectionIntent(profile.bestIntent),
    leadScore: profile.leadScore,
    compositeScore: profile.compositeScore ?? profile.leadScore,
    confidence: profile.confidence,
    buyerProbability: profile.buyerProbability ?? 0,
    totalComments: profile.totalComments,
    buyerIntentComments: profile.buyerIntentComments,
    highIntentComments: profile.highIntentComments,
    warmLeadComments: profile.warmLeadComments,
    negativeComments: profile.negativeComments,
    latestCommentAt: profile.latestCommentAt?.toISOString() ?? null,
    topKeywords: asStringArray(profile.topKeywords),
    latestReasoning: asStringArray(profile.latestReasoning),
    isVerifiedCustomer: profile.isVerifiedCustomer,
    verificationSource: profile.verificationSource ?? null,
    outreachStatus: profile.outreachStatus ?? 'new',
    ownerName: profile.ownerName ?? null,
    notes: profile.notes ?? null,
    reviewedAt: profile.reviewedAt?.toISOString() ?? null,
  };
}

function leadScoreFromJourney(input: {
  clicks: number;
  pageViews: number;
  forms: number;
  bookings: number;
  purchases: number;
  revenue: number;
  lastTouchAt: string | null;
  commentScore?: number;
}) {
  const recencyDays = input.lastTouchAt
    ? Math.max(0, Math.floor((Date.now() - new Date(input.lastTouchAt).getTime()) / 86400000))
    : 365;
  const recencyScore = recencyDays <= 1 ? 18 : recencyDays <= 7 ? 12 : recencyDays <= 30 ? 6 : 0;
  const behavior =
    Math.min(18, input.clicks * 3 + input.pageViews) +
    input.forms * 18 +
    input.bookings * 26 +
    input.purchases * 35 +
    Math.min(15, Math.floor(Math.max(0, input.revenue) / 100));
  return Math.max(input.commentScore ?? 0, Math.min(100, Math.round(behavior + recencyScore)));
}

function classificationFromUnifiedScore(score: number, input: { purchases: number; bookings: number; forms: number }) {
  if (input.purchases > 0 || score >= 80) return 'buyer_intent';
  if (input.bookings > 0 || input.forms > 0 || score >= 60) return 'high_intent';
  if (score >= 35) return 'warm_lead';
  return 'neutral';
}

function intentFromUnifiedJourney(input: { purchases: number; bookings: number; forms: number; clicks: number }) {
  if (input.purchases > 0) return 'purchased';
  if (input.bookings > 0) return 'wants_to_buy';
  if (input.forms > 0) return 'asking_price';
  if (input.clicks > 0) return 'general_discussion';
  return 'general_discussion';
}

async function getUnifiedLeadRows(workspaceId: string, limit = 500) {
  const eventSet = await clickhouse.query({
    query: `
      SELECT
        toString(visitor_id) as visitor_id,
        min(formatDateTime(occurred_at, '%Y-%m-%dT%H:%i:%SZ', 'UTC')) as first_touch_at,
        max(formatDateTime(occurred_at, '%Y-%m-%dT%H:%i:%SZ', 'UTC')) as last_touch_at,
        argMin(platform, occurred_at) as first_platform,
        argMax(platform, occurred_at) as last_platform,
        argMin(ifNull(nullIf(utm_campaign, ''), ifNull(nullIf(utm_content, ''), ifNull(toString(smart_link_id), 'Tracked touch'))), occurred_at) as first_touch_label,
        argMax(ifNull(nullIf(utm_campaign, ''), ifNull(nullIf(utm_content, ''), ifNull(toString(smart_link_id), 'Tracked touch'))), occurred_at) as last_touch_label,
        anyLast(ifNull(nullIf(country, ''), 'Unknown')) as country,
        countIf(event_type = 'click') as clicks,
        countIf(event_type = 'page_view') as page_views,
        countIf(event_type = 'form_submit') as forms,
        countIf(event_type = 'call_booked') as bookings,
        countIf(event_type = 'purchase') as purchases,
        sumIf(ifNull(revenue_usd, 0), event_type IN ('purchase', 'refund')) as revenue,
        count() as total_events
      FROM events
      WHERE workspace_id = {workspaceId:UUID}
      GROUP BY visitor_id
      HAVING total_events > 0
      ORDER BY last_touch_at DESC
      LIMIT {limit:UInt32}
    `,
    query_params: { workspaceId, limit: Math.min(Math.max(limit, 1), 2000) },
    format: 'JSONEachRow',
  });

  const eventRows = await eventSet.json<{
    visitor_id: string;
    first_touch_at: string | null;
    last_touch_at: string | null;
    first_platform: string;
    last_platform: string;
    first_touch_label: string;
    last_touch_label: string;
    country: string;
    clicks: number;
    page_views: number;
    forms: number;
    bookings: number;
    purchases: number;
    revenue: number;
    total_events: number;
  }>();

  const visitors = eventRows.length
    ? await prisma.visitor.findMany({
        where: { workspaceId, id: { in: eventRows.map((row) => row.visitor_id) } },
        include: {
          identityNodes: true,
          customer: true,
          journeys: {
            include: {
              conversions: true,
            },
          },
        },
      })
    : [];
  const visitorById = new Map(visitors.map((visitor) => [visitor.id, visitor]));

  const commentProfiles = await prisma.buyerDetectionProfile.findMany({
    where: { workspaceId },
    orderBy: [{ compositeScore: 'desc' }, { latestCommentAt: 'desc' }],
    take: limit,
  });
  const profileByFingerprint = new Map(commentProfiles.map((profile) => [`yt:${profile.authorChannelId}`, profile]));

  const rows = eventRows.map((row) => {
    const visitor = visitorById.get(row.visitor_id);
    const identities = visitor?.identityNodes ?? [];
    const email = visitor?.customer?.email ?? identities.find((identity) => identity.type === 'EMAIL')?.value ?? null;
    const phone = identities.find((identity) => identity.type === 'PHONE')?.value ?? null;
    const stripeId = identities.find((identity) => identity.type === 'STRIPE_CUST_ID')?.value ?? null;
    const profile = identities
      .map((identity) => identity.value)
      .map((value) => profileByFingerprint.get(value))
      .find(Boolean);
    const revenue = Number(row.revenue ?? 0);
    const score = leadScoreFromJourney({
      clicks: Number(row.clicks ?? 0),
      pageViews: Number(row.page_views ?? 0),
      forms: Number(row.forms ?? 0),
      bookings: Number(row.bookings ?? 0),
      purchases: Number(row.purchases ?? 0),
      revenue,
      lastTouchAt: row.last_touch_at,
      commentScore: profile?.compositeScore ?? profile?.leadScore,
    });
    const classification = classificationFromUnifiedScore(score, {
      purchases: Number(row.purchases ?? 0),
      bookings: Number(row.bookings ?? 0),
      forms: Number(row.forms ?? 0),
    });
    const intent = intentFromUnifiedJourney({
      purchases: Number(row.purchases ?? 0),
      bookings: Number(row.bookings ?? 0),
      forms: Number(row.forms ?? 0),
      clicks: Number(row.clicks ?? 0),
    });
    const displayName = profile?.authorDisplayName ?? visitor?.customer?.name ?? email ?? `Visitor ${row.visitor_id.slice(0, 8)}`;

    return {
      authorChannelId: row.visitor_id,
      authorDisplayName: displayName,
      authorProfileImageUrl: profile?.authorProfileImageUrl ?? null,
      bestClassification: classification,
      bestIntent: intent,
      leadScore: score,
      compositeScore: score,
      confidence: profile?.confidence ?? 0.75,
      buyerProbability: Math.min(0.99, score / 100),
      totalComments: profile?.totalComments ?? Number(row.total_events ?? 0),
      buyerIntentComments: profile?.buyerIntentComments ?? Number(row.purchases ?? 0),
      highIntentComments: profile?.highIntentComments ?? Number(row.bookings ?? 0) + Number(row.forms ?? 0),
      warmLeadComments: profile?.warmLeadComments ?? Number(row.clicks ?? 0),
      negativeComments: profile?.negativeComments ?? 0,
      latestCommentAt: row.last_touch_at,
      topKeywords: [
        row.first_touch_label || row.first_platform,
        row.last_touch_label || row.last_platform,
        email ? 'email captured' : '',
        stripeId ? 'stripe identity' : '',
      ].filter(Boolean),
      latestReasoning: [
        `First touch: ${row.first_platform} - ${row.first_touch_label}`,
        `Last touch: ${row.last_platform} - ${row.last_touch_label}`,
        `${row.clicks} clicks, ${row.forms} forms, ${row.bookings} bookings, ${row.purchases} purchases`,
      ],
      isVerifiedCustomer: Number(row.purchases ?? 0) > 0 || Boolean(profile?.isVerifiedCustomer),
      verificationSource: Number(row.purchases ?? 0) > 0 ? 'conversion' : profile?.verificationSource ?? null,
      outreachStatus: profile?.outreachStatus ?? 'new',
      ownerName: profile?.ownerName ?? null,
      notes: [
        `lead_kind=visitor`,
        `visitor_id=${row.visitor_id}`,
        `country=${row.country || 'Unknown'}`,
        `first_touch=${row.first_touch_at ?? ''}`,
        `last_touch=${row.last_touch_at ?? ''}`,
        `first_platform=${row.first_platform}`,
        `last_platform=${row.last_platform}`,
        email ? `email=${email}` : '',
        phone ? `phone=${phone}` : '',
      ].filter(Boolean).join('\n'),
      reviewedAt: profile?.reviewedAt?.toISOString() ?? null,
      unified: {
        visitorId: row.visitor_id,
        email,
        phone,
        country: row.country || 'Unknown',
        firstTouchAt: row.first_touch_at,
        lastTouchAt: row.last_touch_at,
        firstTouch: { platform: row.first_platform, label: row.first_touch_label },
        lastTouch: { platform: row.last_platform, label: row.last_touch_label },
        clicks: Number(row.clicks ?? 0),
        pageViews: Number(row.page_views ?? 0),
        forms: Number(row.forms ?? 0),
        bookings: Number(row.bookings ?? 0),
        purchases: Number(row.purchases ?? 0),
        revenue,
      },
    };
  });

  const visitorFingerprints = new Set(
    visitors.flatMap((visitor) => visitor.identityNodes.map((identity) => identity.value)),
  );
  for (const profile of commentProfiles) {
    if (visitorFingerprints.has(`yt:${profile.authorChannelId}`)) continue;
    rows.push(mapBuyerProfile(profile) as any);
  }

  rows.sort((a: any, b: any) =>
    (b.compositeScore ?? b.leadScore ?? 0) - (a.compositeScore ?? a.leadScore ?? 0) ||
    new Date(b.latestCommentAt ?? 0).getTime() - new Date(a.latestCommentAt ?? 0).getTime(),
  );

  return rows.slice(0, limit);
}

function parseTimestampSec(value: string | undefined): number | undefined {
  if (!value) return undefined;

  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;

  return parsed;
}

function normalizeCountryCode(value: string | undefined) {
  const country = value?.split(',')[0]?.trim().toUpperCase();
  if (!country || country === 'XX' || country === 'ZZ') return undefined;
  return /^[A-Z]{2}$/.test(country) ? country : undefined;
}

function extractRequestCountry(c: any) {
  return (
    normalizeCountryCode(c.req.header('cf-ipcountry')) ??
    normalizeCountryCode(c.req.header('x-vercel-ip-country')) ??
    normalizeCountryCode(c.req.header('cloudfront-viewer-country')) ??
    normalizeCountryCode(c.req.header('x-country-code')) ??
    normalizeCountryCode(c.req.header('x-appengine-country'))
  );
}

function getRequestOrigin(c: any) {
  const requestUrl = new URL(c.req.url);
  const forwardedProto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim();
  const forwardedHost = c.req.header('x-forwarded-host')?.split(',')[0]?.trim();
  const proto = forwardedProto || requestUrl.protocol.replace(':', '');
  const host = forwardedHost || c.req.header('host') || requestUrl.host;

  return `${proto}://${host}`;
}

function trimTrailingSlashes(value: string) {
  return value.replace(/\/+$/, '');
}

function getPublicTrackingOrigin(c: any) {
  return config.PUBLIC_TRACKING_BASE_URL
    ? trimTrailingSlashes(config.PUBLIC_TRACKING_BASE_URL)
    : getRequestOrigin(c);
}

function getConfiguredTrackingOrigin(fallbackOrigin: string) {
  return config.PUBLIC_TRACKING_BASE_URL
    ? trimTrailingSlashes(config.PUBLIC_TRACKING_BASE_URL)
    : fallbackOrigin;
}

function buildSmartLinkUrl(c: any, workspaceSlug: string, linkId: string, videoId?: string, timestampSec?: number) {
  const url = new URL(
    `/l/${encodeURIComponent(workspaceSlug)}/${encodeURIComponent(linkId)}`,
    getPublicTrackingOrigin(c),
  );
  url.searchParams.set('utm_source', 'youtube');
  url.searchParams.set('utm_medium', 'video_description');
  if (videoId) {
    url.searchParams.set('utm_campaign', videoId);
    url.searchParams.set('video_id', videoId);
  }
  if (timestampSec !== undefined) {
    url.searchParams.set('t', String(timestampSec));
  }

  return url.toString();
}

function buildConversionUrl(c: any, workspaceIdOrSlug: string, linkId: string) {
  return new URL(
    `/api/workspaces/${encodeURIComponent(workspaceIdOrSlug)}/smart-links/${encodeURIComponent(linkId)}/conversions`,
    getRequestOrigin(c),
  ).toString();
}

function buildEmailTrackingUrl(
  c: any,
  kind: 'open' | 'click',
  workspaceSlug: string,
  params: Record<string, string | undefined>,
) {
  const url = new URL(`/e/${kind}/${encodeURIComponent(workspaceSlug)}`, getPublicTrackingOrigin(c));
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
  }
  return url.toString();
}

function createEmailMessageToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function hashEmailMessageToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function buildEmailMessageTrackingUrl(
  c: any,
  kind: 'open' | 'click',
  token: string,
  params: Record<string, string | undefined> = {},
) {
  const url = new URL(`/e/${kind}/m/${encodeURIComponent(token)}`, getPublicTrackingOrigin(c));
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
  }
  return url.toString();
}

function publicEmailMessage(message: any, token?: string, c?: any) {
  const trackingPixelUrl = token && c ? buildEmailMessageTrackingUrl(c, 'open', token) : undefined;
  return {
    id: message.id,
    campaignId: message.campaignId,
    contentId: message.contentId,
    smartLinkId: message.smartLinkId,
    recipientEmail: message.recipientEmail,
    recipientEmailHash: message.recipientEmailHash,
    subject: message.subject,
    status: message.status,
    firstOpenedAt: message.firstOpenedAt?.toISOString?.() ?? message.firstOpenedAt ?? null,
    lastOpenedAt: message.lastOpenedAt?.toISOString?.() ?? message.lastOpenedAt ?? null,
    openCount: message.openCount,
    firstClickedAt: message.firstClickedAt?.toISOString?.() ?? message.firstClickedAt ?? null,
    lastClickedAt: message.lastClickedAt?.toISOString?.() ?? message.lastClickedAt ?? null,
    clickCount: message.clickCount,
    bouncedAt: message.bouncedAt?.toISOString?.() ?? message.bouncedAt ?? null,
    bounceReason: message.bounceReason,
    expiresAt: message.expiresAt?.toISOString?.() ?? message.expiresAt ?? null,
    createdAt: message.createdAt?.toISOString?.() ?? message.createdAt,
    updatedAt: message.updatedAt?.toISOString?.() ?? message.updatedAt,
    ...(trackingPixelUrl
      ? {
          token,
          trackingPixelUrl,
          trackingPixelHtml: `<img src="${trackingPixelUrl}" width="1" height="1" alt="" style="width:1px;height:1px;border:0;outline:none;text-decoration:none" />`,
        }
      : {}),
    links: (message.links ?? []).map((link: any) => ({
      id: link.id,
      linkKey: link.linkKey,
      text: link.linkText,
      destination: link.destinationUrl,
      smartLinkId: link.smartLinkId,
      position: link.position,
      clickCount: link.clickCount,
      uniqueClicks: link.uniqueClicks,
      trackingUrl: token && c
        ? buildEmailMessageTrackingUrl(c, 'click', token, { lid: link.linkKey })
        : undefined,
    })),
  };
}

function buildProviderWebhookUrl(c: any, workspaceSlug: string, provider: WebhookProvider = 'stripe') {
  return new URL(
    `/webhooks/${encodeURIComponent(workspaceSlug)}/${provider}`,
    getRequestOrigin(c),
  ).toString();
}

function buildStripeConnectWebhookUrl(c: any) {
  return new URL('/webhooks/stripe/connect', getRequestOrigin(c)).toString();
}

function buildConnectedProviderWebhookUrl(c: any, workspaceSlug: string, provider: WebhookProvider) {
  return provider === 'stripe'
    ? buildStripeConnectWebhookUrl(c)
    : buildProviderWebhookUrl(c, workspaceSlug, provider);
}

function getServiceAuthError(c: any) {
  if (!config.REQUIRE_AUTH) return null;
  if (!config.API_KEY) return c.json({ error: 'Service API key is not configured' }, 503);

  const bearer = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
  const headerKey = c.req.header('x-api-key');
  return bearer === config.API_KEY || headerKey === config.API_KEY
    ? null
    : c.json({ error: 'Unauthorized' }, 401);
}

function getWebhookBearerToken(c: any) {
  const authHeader = c.req.header('authorization') ?? '';
  const bearer = authHeader.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  return (
    bearer ||
    (c.req.header('x-t1o1-webhook-token') ??
    c.req.header('x-webhook-token') ??
    c.req.query('t1o1_token') ??
    c.req.query('token') ??
    undefined)
  );
}

function verifyWebhookBearerToken(secret: string, token: string | undefined) {
  return Boolean(token && timingSafeEqualString(token, secret));
}

async function verifyWebhookSignature(params: {
  workspaceId: string;
  provider: WebhookProvider;
  rawBody: string;
  bearerToken?: string;
  stripeSignature?: string;
  genericSignature?: string;
  signable?: boolean; // false for multipart (no canonical raw bytes to HMAC)
  // Standard Webhooks (Whop): three separate headers
  standardWebhooksId?: string;
  standardWebhooksTimestamp?: string;
  standardWebhooksSignature?: string;
  // ClickFunnels: X-Webhook-ClickFunnels-Signature/-Timestamp
  clickfunnelsSignature?: string;
  clickfunnelsTimestamp?: string;
  // Close CRM: close-sig-hash / close-sig-timestamp
  closeSignature?: string;
  closeTimestamp?: string;
  // GoHighLevel: X-GHL-Signature (Ed25519, no per-tenant secret)
  ghlSignature?: string;
  // HubSpot v3: X-HubSpot-Signature-v3 / X-HubSpot-Request-Timestamp (+ method/uri)
  hubspotSignature?: string;
  hubspotTimestamp?: string;
  requestMethod?: string;
  requestUri?: string;
  // Calendly: Calendly-Webhook-Signature (Stripe-style t=,v1=<hex> over `${ts}.${body}`)
  calendlySignature?: string;
  // Cal.com: X-Cal-Signature-256 (hex HMAC-SHA256 of raw body)
  calSignature?: string;
  // Typeform: Typeform-Signature = `sha256=<base64>` ; Tally: Tally-Signature = `<base64>`
  typeformSignature?: string;
  tallySignature?: string;
}) {
  // GoHighLevel verifies against HighLevel's PUBLIC key — there is no per-tenant
  // shared secret to look up. Handle it before the secret lookup. Still respect a
  // configured allowUnsigned override (checked after, via the secret row) is moot
  // here since no secret is needed; fail closed on a bad/missing signature.
  if (params.provider === 'gohighlevel') {
    if (params.signable === false) {
      return { ok: false, configured: true, reason: 'unsignable_body' as const };
    }
    if (params.ghlSignature) {
      return { ok: verifyGoHighLevelSignature(params.rawBody, params.ghlSignature), configured: true };
    }

    // HighLevel Workflow Custom Webhook actions do not use the signed
    // marketplace/API webhook path. For that flow, require the workspace's
    // shared Track1on1 webhook token when signatures are required.
    const secret = await prisma.integrationSecret.findUnique({
      where: {
        workspaceId_provider: {
          workspaceId: params.workspaceId,
          provider: params.provider,
        },
      },
    });
    if (secret) {
      const decryptedSecret = decryptSecret(secret.signingSecret);
      const ok = verifyWebhookBearerToken(decryptedSecret, params.bearerToken);
      return {
        ok,
        configured: true,
        reason: ok ? undefined : 'missing_or_invalid_token' as const,
      };
    }
    if (config.WEBHOOK_REQUIRE_SIGNATURE) {
      return { ok: false, configured: false, reason: 'no_secret_configured' as const };
    }
    return { ok: true, configured: false };
  }

  // Providers that, per their official docs, do NOT cryptographically sign
  // webhooks (no HMAC, no signature header). Security is URL-secrecy: the
  // unguessable per-workspace path + optional ?token=. We can't verify a
  // signature that doesn't exist, so accept the body (the workspace path already
  // scoped it). Documented absence — see webhook-attribution notes.
  //   • activecampaign — confirmed unsigned
  //   • kit / convertkit — no signing documented
  //   • teachable — no signing documented
  const UNSIGNED_BY_DESIGN = new Set(['activecampaign', 'kit', 'convertkit', 'teachable']);

  const secret = await prisma.integrationSecret.findUnique({
    where: {
      workspaceId_provider: {
        workspaceId: params.workspaceId,
        provider: params.provider,
      },
    },
  });

  if (!secret) {
    // No signing secret configured. Fail closed when signatures are required
    // (production default); allow in dev so local testing stays frictionless.
    if (config.WEBHOOK_REQUIRE_SIGNATURE) {
      return { ok: false, configured: false, reason: 'no_secret_configured' as const };
    }
    return { ok: true, configured: false };
  }

  const decryptedSecret = decryptSecret(secret.signingSecret);

  if (UNSIGNED_BY_DESIGN.has(params.provider)) {
    const ok = verifyWebhookBearerToken(decryptedSecret, params.bearerToken);
    return {
      ok,
      configured: true,
      reason: ok ? undefined : 'missing_or_invalid_token' as const,
      unsignedByDesign: true,
    };
  }

  if (secret.allowUnsigned) {
    if (!config.WEBHOOK_REQUIRE_SIGNATURE) return { ok: true, configured: true };
    const ok = verifyWebhookBearerToken(decryptedSecret, params.bearerToken);
    return {
      ok,
      configured: true,
      reason: ok ? undefined : 'missing_or_invalid_token' as const,
    };
  }

  // A signing secret is configured but the body can't be canonically signed
  // (multipart). Fail closed rather than accept an unverifiable body.
  if (params.signable === false) {
    return { ok: false, configured: true, reason: 'unsignable_body' as const };
  }

  if (params.provider === 'stripe') {
    // Replay protection: reject signatures whose embedded timestamp is stale.
    if (!isStripeTimestampFresh(params.stripeSignature)) {
      return { ok: false, configured: true, reason: 'stale_timestamp' as const };
    }
    return { ok: verifyStripeSignature(params.rawBody, params.stripeSignature, decryptedSecret), configured: true };
  }

  // Whop uses the Standard Webhooks spec: three separate headers, HMAC key is base64-decoded.
  if (params.provider === 'whop') {
    if (!isStandardWebhooksTimestampFresh(params.standardWebhooksTimestamp)) {
      return { ok: false, configured: true, reason: 'stale_timestamp' as const };
    }
    return {
      ok: verifyStandardWebhooksSignature(
        params.rawBody,
        params.standardWebhooksId,
        params.standardWebhooksTimestamp,
        params.standardWebhooksSignature,
        decryptedSecret,
      ),
      configured: true,
    };
  }

  // ClickFunnels 2.0: HMAC-SHA256 hex over "{timestamp}.{body}", 600s tolerance.
  if (params.provider === 'clickfunnels') {
    if (!isClickFunnelsTimestampFresh(params.clickfunnelsTimestamp)) {
      return { ok: false, configured: true, reason: 'stale_timestamp' as const };
    }
    return {
      ok: verifyClickFunnelsSignature(params.rawBody, params.clickfunnelsTimestamp, params.clickfunnelsSignature, decryptedSecret),
      configured: true,
    };
  }

  // Close CRM: HMAC-SHA256 hex over "{timestamp}{body}", key is hex-decoded.
  if (params.provider === 'close') {
    if (!isCloseTimestampFresh(params.closeTimestamp)) {
      return { ok: false, configured: true, reason: 'stale_timestamp' as const };
    }
    return {
      ok: verifyCloseSignature(params.rawBody, params.closeTimestamp, params.closeSignature, decryptedSecret),
      configured: true,
    };
  }

  // HubSpot v3: HMAC-SHA256 base64 over "{METHOD}{fullUri}{body}{timestamp(ms)}".
  if (params.provider === 'hubspot') {
    if (!isHubSpotTimestampFresh(params.hubspotTimestamp)) {
      return { ok: false, configured: true, reason: 'stale_timestamp' as const };
    }
    return {
      ok: verifyHubSpotV3Signature(
        params.requestMethod ?? 'POST',
        params.requestUri ?? '',
        params.rawBody,
        params.hubspotTimestamp,
        params.hubspotSignature,
        decryptedSecret,
      ),
      configured: true,
    };
  }

  // Calendly: Calendly-Webhook-Signature is Stripe-style (`t=<ts>,v1=<hex>` over
  // "{ts}.{body}"), only the header name differs — reuse the Stripe verifier.
  if (params.provider === 'calendly') {
    if (!isStripeTimestampFresh(params.calendlySignature)) {
      return { ok: false, configured: true, reason: 'stale_timestamp' as const };
    }
    return { ok: verifyStripeSignature(params.rawBody, params.calendlySignature, decryptedSecret), configured: true };
  }

  // Cal.com: X-Cal-Signature-256 = hex HMAC-SHA256 of the raw body (no timestamp).
  if (params.provider === 'cal') {
    return { ok: verifyGenericWebhookSignature(params.rawBody, params.calSignature, decryptedSecret), configured: true };
  }

  // Typeform / Tally: base64 HMAC-SHA256 of the raw body (NOT hex).
  if (params.provider === 'typeform') {
    return { ok: verifyBase64HmacSignature(params.rawBody, params.typeformSignature, decryptedSecret), configured: true };
  }
  if (params.provider === 'tally') {
    return { ok: verifyBase64HmacSignature(params.rawBody, params.tallySignature, decryptedSecret), configured: true };
  }

  return { ok: verifyGenericWebhookSignature(params.rawBody, params.genericSignature, decryptedSecret), configured: true };
}

async function captureAndQueueProviderWebhook(params: {
  workspaceId: string;
  provider: WebhookProvider;
  payload: unknown;
  externalEventId?: string;
  userAgent?: string;
  country?: string;
}) {
  if (params.externalEventId) {
    const existingConversion = await prisma.conversion.findUnique({
      where: { externalEventId: params.externalEventId },
      select: { id: true },
    });
    if (existingConversion) {
      return null;
    }
  }

  const captured = await captureWebhookConversion(params);
  if (!captured) return null;

  const job = await eventsQueue.add('ingest', { events: [captured.analyticsEvent] }, { removeOnComplete: true });

  // Auto-recalculate attribution after every conversion-bearing webhook. Revenue
  // events update ContentAttribution dollars; booking/form events still need the
  // touch rows and dashboard conversion counts to move without a manual recalc.
  // A short delay + a per-workspace jobId coalesces a burst of webhooks (e.g. a
  // launch) into a single recalc instead of one run per conversion. BullMQ dedups
  // on jobId while a job with that id is still waiting, so rapid hits collapse.
  if (shouldEnqueueAttributionForConversion(captured.mapped.eventType)) {
    try {
      await attributionQueue.add(
        'calculate',
        { workspaceId: params.workspaceId },
        {
          jobId: `auto-attr-${params.workspaceId}`,
          delay: 15_000,
          removeOnComplete: true,
          removeOnFail: true,
        },
      );
    } catch (error) {
      // Never let an attribution-enqueue failure fail the webhook itself; the
      // conversion is already persisted and the manual recalc remains available.
      console.warn('Auto-attribution enqueue failed (conversion still captured):', error);
    }
  }

  return { ...captured, jobId: job.id };
}

async function processProviderWebhook(params: {
  workspaceId: string;
  provider: WebhookProvider;
  payload: unknown;
  userAgent?: string;
  country?: string;
  fallbackEventId?: string;
  providerAccountId?: string | null;
}) {
  // Idempotency / replay defense: prefer the provider's own event id; when the
  // provider doesn't supply one, fall back to a hash of the raw body so an exact
  // replay still dedupes against the unique (workspace, provider, eventId) key.
  const providerEventId = extractProviderEventId(params.provider, params.payload) ?? params.fallbackEventId;
  const externalEventId = normalizeExternalEventId(params.workspaceId, params.provider, providerEventId, params.providerAccountId);
  // Cross-route dedupe: the SAME provider event can arrive via a direct provider
  // webhook (workspace-scoped, no account id) AND via Pipedream (account-scoped,
  // apn_… id). Match on provider + event id within the same workspace OR the same
  // connected account so either route collapses onto one canonical row.
  const dedupeWhere = providerEventId
    ? {
        provider: params.provider,
        providerEventId,
        OR: [
          { workspaceId: params.workspaceId },
          ...(params.providerAccountId ? [{ providerAccountId: params.providerAccountId }] : []),
        ],
      }
    : null;
  let webhookEvent = dedupeWhere
    ? await prisma.webhookEvent.findFirst({ where: dedupeWhere, orderBy: { receivedAt: 'asc' } })
    : null;

  if (webhookEvent?.status === 'processed') {
    return {
      duplicate: true as const,
      webhookEvent,
      providerEventId,
    };
  }

  if (!webhookEvent) {
    try {
      webhookEvent = await prisma.webhookEvent.create({
        data: {
          workspaceId: params.workspaceId,
          provider: params.provider,
          providerAccountId: params.providerAccountId ?? null,
          providerEventId,
          payload: toPrismaJson(params.payload),
          status: 'received',
        },
      });
    } catch (error) {
      // Concurrent deliveries of the same event race here; the unique
      // (workspace, provider, eventId) constraint rejects the loser. Re-read the
      // winning row and treat it as canonical instead of erroring.
      if (
        dedupeWhere &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        webhookEvent = await prisma.webhookEvent.findFirst({ where: dedupeWhere, orderBy: { receivedAt: 'asc' } });
      }
      if (!webhookEvent) throw error;
      if (webhookEvent.status === 'processed') {
        return { duplicate: true as const, webhookEvent, providerEventId };
      }
    }
  }

  const captured = await captureAndQueueProviderWebhook({
    workspaceId: params.workspaceId,
    provider: params.provider,
    payload: params.payload,
    externalEventId,
    userAgent: params.userAgent,
    country: params.country,
  });

  if (!captured) {
    await prisma.webhookEvent.update({
      where: { id: webhookEvent.id },
      data: {
        status: 'failed',
        error: 'Could not resolve Track1on1 attribution fields from webhook payload',
        processedAt: new Date(),
      },
    });
    return {
      failed: true as const,
      webhookEvent,
      providerEventId,
    };
  }

  await prisma.webhookEvent.update({
    where: { id: webhookEvent.id },
    data: { status: 'processed', error: null, processedAt: new Date() },
  });

  return {
    captured,
    webhookEvent,
    providerEventId,
  };
}

function getStripeConnectAccountId(payload: unknown) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const account = (payload as Record<string, unknown>).account;
  return typeof account === 'string' && account.trim() ? account.trim() : null;
}

async function handleStripeConnectWebhook(c: any) {
  try {
    // Size-guarded, content-type-aware read (Stripe Connect is always JSON).
    const read = await readWebhookRequest(c.req as any);
    if (!read.ok) {
      return c.json({ error: read.error ?? 'Invalid webhook body' }, (read.status ?? 400) as any);
    }
    const rawBody = read.rawBody ?? '';
    const payload = read.payload;
    if (!payload || typeof payload !== 'object') return c.json({ error: 'Invalid JSON payload' }, 400);

    const stripeAccountId = getStripeConnectAccountId(payload);
    if (!stripeAccountId) {
      return c.json({
        error: 'Stripe Connect account not found on event',
        hint: 'Use a Connect webhook endpoint so Stripe includes event.account = acct_...',
      }, 422);
    }

    const connection = await prisma.integrationConnection.findFirst({
      where: {
        provider: 'stripe',
        providerAccountId: stripeAccountId,
        status: 'connected',
      },
      select: {
        id: true,
        workspaceId: true,
        providerAccountId: true,
        setupStatus: true,
        firstEventAt: true,
      },
    });
    if (!connection) {
      return c.json({
        error: 'No Track1on1 workspace is connected to this Stripe account',
        stripeAccountId,
      }, 404);
    }

    const signature = await verifyWebhookSignature({
      workspaceId: connection.workspaceId,
      provider: 'stripe',
      rawBody,
      bearerToken: getWebhookBearerToken(c),
      signable: read.signable,
      stripeSignature: c.req.header('stripe-signature') ?? undefined,
    });
    if (!signature.ok) {
      const reason = 'reason' in signature ? signature.reason : undefined;
      const msg =
        reason === 'no_secret_configured'
          ? 'No Stripe signing secret configured for this workspace.'
          : 'Invalid webhook signature';
      return c.json({ error: msg, code: reason ?? 'invalid_signature' }, 401);
    }

    const result = await processProviderWebhook({
      workspaceId: connection.workspaceId,
      provider: 'stripe',
      payload,
      userAgent: c.req.header('user-agent') ?? undefined,
      country: extractRequestCountry(c),
      fallbackEventId: rawBody ? `body:${crypto.createHash('sha256').update(rawBody).digest('hex')}` : undefined,
      providerAccountId: connection.providerAccountId,
    });
    const now = new Date();

    if ('duplicate' in result) {
      await prisma.integrationConnection.update({
        where: { id: connection.id },
        data: {
          lastEventAt: now,
          lastWebhookProviderEventId: result.providerEventId ?? null,
        },
      });
      return c.json({
        success: true,
        duplicate: true,
        webhookEventId: result.webhookEvent.id,
        provider: 'stripe',
        providerEventId: result.providerEventId,
        stripeAccountId,
        timestamp: new Date().toISOString(),
      });
    }

    if ('failed' in result) {
      await prisma.integrationConnection.update({
        where: { id: connection.id },
        data: {
          integrationState: 'ERROR',
          lastEventAt: now,
          lastErrorAt: now,
          lastErrorMessage: 'Could not resolve Track1on1 attribution fields from webhook payload',
          lastWebhookProviderEventId: result.providerEventId ?? null,
        },
      });
      return c.json({
        error: 'Could not resolve Track1on1 attribution fields from webhook payload',
        hint: 'Include t1o1_visitor_id, t1o1_smart_link_id, t1o1_content_id, or buyer email in Stripe metadata/customer fields.',
        webhookEventId: result.webhookEvent.id,
        stripeAccountId,
      }, 422);
    }

    const { captured } = result;
    await prisma.integrationConnection.update({
      where: { id: connection.id },
      data: {
        setupStatus: 'configured',
        setupError: null,
        integrationState: 'ACTIVE',
        firstEventAt: connection.firstEventAt ?? now,
        lastEventAt: now,
        lastSuccessfulEventAt: now,
        lastErrorAt: null,
        lastErrorMessage: null,
        lastWebhookProviderEventId: result.providerEventId ?? null,
      },
    });
    return c.json({
      success: true,
      webhookEventId: result.webhookEvent.id,
      providerEventId: result.providerEventId ?? null,
      provider: captured.mapped.provider,
      providerEventType: captured.mapped.providerEventType,
      eventType: captured.mapped.eventType,
      conversionId: captured.conversion.id,
      visitorId: captured.visitorId,
      journeyId: captured.journeyId,
      smartLinkId: captured.mapped.smartLinkId ?? null,
      contentId: captured.mapped.contentId ?? null,
      revenueUsd: captured.mapped.revenueUsd ?? null,
      stripeAccountId,
      workspaceId: connection.workspaceId,
      jobId: captured.jobId,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Stripe Connect webhook attribution error:', error);
    return c.json({ error: 'Failed to capture Stripe Connect webhook' }, 500);
  }
}

function appendAttributionParams(destination: string, params: Record<string, string | undefined>) {
  try {
    const url = new URL(destination);
    for (const [key, value] of Object.entries(params)) {
      if (value && !url.searchParams.has(key)) {
        url.searchParams.set(key, value);
      }
    }
    return url.toString();
  } catch {
    return destination;
  }
}

function appendSmartLinkDestinationParams(
  destination: string,
  params: Record<string, string | undefined>,
  requestUtm: Record<string, string | undefined> = {},
) {
  return appendAttributionParams(destination, {
    ...requestUtm,
    ...params,
    utm_source: requestUtm.utm_source ?? params.t1o1_source ?? 'track1on1',
    utm_medium: requestUtm.utm_medium ?? params.t1o1_medium ?? 'smartlink',
    utm_campaign: requestUtm.utm_campaign ?? params.t1o1_campaign,
    utm_content: requestUtm.utm_content ?? params.t1o1_smart_link_id,
    utm_term: requestUtm.utm_term ?? params.t1o1_timestamp_sec,
  });
}

function escapeHtml(value: string | null | undefined) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeComparableUrl(value: string | null | undefined) {
  if (!value) return '';
  try {
    const url = new URL(value);
    url.hash = '';
    return url.toString().replace(/\/+$/, '');
  } catch {
    return value.trim().replace(/\/+$/, '');
  }
}

function isSelfReferentialYouTubeDestination(destination: string, contentUrl: string | null | undefined, videoId: string) {
  if (normalizeComparableUrl(destination) === normalizeComparableUrl(contentUrl)) {
    return true;
  }

  return extractYouTubeVideoId(destination) === videoId;
}

function normalizeUrlForTextMatch(value: string) {
  const trimmed = value.trim();
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    url.hash = '';
    return url.toString().replace(/\/+$/, '');
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

function hostForMatch(value: string) {
  try {
    return new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

function replaceDescriptionUrl(
  description: string,
  findUrl: string,
  replacementUrl: string,
  options: { matchHostname?: boolean; preserveQuery?: boolean },
) {
  const normalizedFind = normalizeUrlForTextMatch(findUrl);
  const urlPattern = /https?:\/\/[^\s<>"')]+|(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s<>"')]+)?/gi;
  let replaced = description.replace(urlPattern, (candidate) => {
    return normalizeUrlForTextMatch(candidate) === normalizedFind ? replacementUrl : candidate;
  });

  if (replaced !== description || !options.matchHostname) {
    return { description: replaced, changed: replaced !== description };
  }

  const hostname = hostForMatch(findUrl);
  if (!hostname) return { description, changed: false };

  replaced = description.replace(urlPattern, (candidate) => {
    const candidateHost = hostForMatch(candidate);
    if (candidateHost !== hostname) return candidate;
    if (!options.preserveQuery) return replacementUrl;
    try {
      const original = new URL(/^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`);
      const next = new URL(replacementUrl);
      next.search = original.search;
      next.hash = original.hash;
      return next.toString();
    } catch {
      return replacementUrl;
    }
  });
  return { description: replaced, changed: replaced !== description };
}

function slugPart(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'link';
}

async function createUniqueSmartLinkSlug(workspaceSlug: string, videoId: string) {
  const base = `${slugPart(workspaceSlug)}-yt-${slugPart(videoId)}`;
  let slug = base;

  for (let attempt = 0; attempt < 6; attempt++) {
    const existing = await prisma.smartLink.findUnique({ where: { slug }, select: { id: true } });
    if (!existing) return slug;
    slug = `${base}-${crypto.randomBytes(3).toString('hex')}`;
  }

  return `${base}-${crypto.randomUUID()}`;
}

function emptySmartLinkAnalytics() {
  return {
    summary: {
      clicks: 0,
      uniqueVisitors: 0,
      conversions: 0,
      revenue: 0,
      lastEventAt: null as string | null,
    },
    countries: [] as Array<{ country: string; clicks: number; uniqueVisitors: number; revenue: number }>,
    recentEvents: [] as Array<{
      occurredAt: string;
      visitorId: string;
      eventType: string;
      country: string;
      userAgent: string | null;
      utmSource: string | null;
      utmMedium: string | null;
      utmCampaign: string | null;
      utmContent: string | null;
      revenueUsd: number | null;
    }>,
  };
}

function firstMetadataString(metadata: Record<string, unknown> | undefined, keys: string[]) {
  if (!metadata) return undefined;
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

function parseStoredMetadata(value: string | null | undefined) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

async function readActivityTimeline(params: {
  workspaceId: string;
  visitorId?: string;
  contentId?: string;
  smartLinkId?: string;
  platform?: string;
  limit?: number;
}) {
  await ensureEventsSchema();
  const filters = [
    'workspace_id = {workspaceId:UUID}',
    params.visitorId ? 'toString(visitor_id) = {visitorId:String}' : '',
    params.contentId ? 'toString(content_id) = {contentId:String}' : '',
    params.smartLinkId ? 'toString(smart_link_id) = {smartLinkId:String}' : '',
    params.platform ? 'platform = {platform:String}' : '',
  ].filter(Boolean).join('\n      AND ');
  const resultSet = await clickhouse.query({
    query: `
      SELECT
        formatDateTime(occurred_at, '%Y-%m-%dT%H:%i:%SZ', 'UTC') as occurred_at,
        toString(visitor_id) as visitor_id,
        event_type,
        platform,
        ifNull(toString(content_id), '') as content_id,
        ifNull(toString(smart_link_id), '') as smart_link_id,
        ifNull(video_id, '') as video_id,
        timestamp_sec,
        ifNull(utm_source, '') as utm_source,
        ifNull(utm_medium, '') as utm_medium,
        ifNull(utm_campaign, '') as utm_campaign,
        ifNull(utm_content, '') as utm_content,
        ifNull(keyword, '') as keyword,
        ifNull(country, 'Unknown') as country,
        user_agent,
        ifNull(url, '') as url,
        ifNull(referrer, '') as referrer,
        ifNull(page_title, '') as page_title,
        ifNull(device_type, '') as device_type,
        ifNull(browser, '') as browser,
        ifNull(os, '') as os,
        ifNull(screen, '') as screen,
        ifNull(element_label, '') as element_label,
        ifNull(element_href, '') as element_href,
        scroll_depth,
        watch_seconds,
        hover_ms,
        ifNull(provider, '') as provider,
        ifNull(provider_event_id, '') as provider_event_id,
        ifNull(metadata_json, '') as metadata_json,
        revenue_usd
      FROM events
      WHERE ${filters}
      ORDER BY occurred_at ASC
      LIMIT {limit:UInt32}
    `,
    query_params: {
      workspaceId: params.workspaceId,
      visitorId: params.visitorId ?? '',
      contentId: params.contentId ?? '',
      smartLinkId: params.smartLinkId ?? '',
      platform: params.platform ?? '',
      limit: Math.min(Math.max(params.limit ?? 100, 1), 500),
    },
    format: 'JSONEachRow',
  });
  return resultSet.json<{
    occurred_at: string;
    visitor_id: string;
    event_type: string;
    platform: string;
    content_id: string;
    smart_link_id: string;
    video_id: string;
    timestamp_sec: number | null;
    utm_source: string;
    utm_medium: string;
    utm_campaign: string;
    utm_content: string;
    keyword: string;
    country: string;
    user_agent: string | null;
    url: string;
    referrer: string;
    page_title: string;
    device_type: string;
    browser: string;
    os: string;
    screen: string;
    element_label: string;
    element_href: string;
    scroll_depth: number | null;
    watch_seconds: number | null;
    hover_ms: number | null;
    provider: string;
    provider_event_id: string;
    metadata_json: string;
    revenue_usd: number | null;
  }>();
}

async function readLinkPerformance(params: {
  workspaceId: string;
  contentId?: string;
  smartLinkId?: string;
  platform?: string;
  limit?: number;
}) {
  const filters = [
    'workspace_id = {workspaceId:UUID}',
    "event_type = 'click'",
    params.contentId ? 'toString(content_id) = {contentId:String}' : '',
    params.smartLinkId ? 'toString(smart_link_id) = {smartLinkId:String}' : '',
    params.platform ? 'platform = {platform:String}' : '',
  ].filter(Boolean).join('\n      AND ');
  const resultSet = await clickhouse.query({
    query: `
      SELECT
        ifNull(nullIf(utm_medium, ''), ifNull(nullIf(utm_content, ''), ifNull(toString(smart_link_id), 'unknown'))) as link_id,
        anyIf(utm_content, utm_content != '') as link_text,
        anyIf(utm_medium, utm_medium != '') as destination_url,
        anyIf(toString(smart_link_id), smart_link_id IS NOT NULL) as smart_link_id,
        count() as total_clicks,
        uniq(visitor_id) as unique_clicks,
        round(total_clicks / greatest(sum(total_clicks) OVER (), 1), 4) as click_share
      FROM events
      WHERE ${filters}
      GROUP BY link_id
      ORDER BY total_clicks DESC, unique_clicks DESC
      LIMIT {limit:UInt32}
    `,
    query_params: {
      workspaceId: params.workspaceId,
      contentId: params.contentId ?? '',
      smartLinkId: params.smartLinkId ?? '',
      platform: params.platform ?? '',
      limit: Math.min(Math.max(params.limit ?? 50, 1), 200),
    },
    format: 'JSONEachRow',
  });
  return resultSet.json<{
    link_id: string;
    link_text: string | null;
    destination_url: string | null;
    smart_link_id: string | null;
    total_clicks: number;
    unique_clicks: number;
    click_share: number;
  }>();
}

// Global middleware
app.use(structuredLogger);
app.use(httpsEnforcer());

// CORS. Two policies:
//  1. Public tracking endpoints run on arbitrary customer domains, so they must
//     reflect the caller's Origin and allow credentials (the on-site script
//     posts with `credentials: 'include'` to stitch the t1o1_vid cookie). A
//     wildcard origin is illegal with credentials, so we echo the request origin.
//  2. Everything else (the authenticated dashboard API) is restricted to the
//     configured allowlist; empty allowlist falls back to reflecting origin for
//     local development.
const PUBLIC_TRACKING_PATHS = ['/collect', '/api/identify', '/api/track/pageview', '/api/track/exit-popups/', '/t.js', '/api/js/', '/l/', '/e/'];
const reflectOriginCors = cors({
  origin: (origin) => origin || '*',
  credentials: true,
  allowMethods: ['GET', 'POST', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
});
const dashboardCors = cors({
  origin: (origin) => {
    const allow = config.CORS_ALLOWED_ORIGINS;
    if (allow.length === 0) return origin || '*'; // dev: reflect
    return origin && allow.includes(origin) ? origin : allow[0];
  },
  credentials: true,
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
});
app.use('*', async (c, next) => {
  const path = new URL(c.req.url).pathname;
  const isPublic = PUBLIC_TRACKING_PATHS.some((p) => (p.endsWith('/') ? path.startsWith(p) : path === p));
  return isPublic ? reflectOriginCors(c, next) : dashboardCors(c, next);
});

app.use(rateLimiter());
app.use(workspaceAuthGuard());

/* ------------------------------- /api/me/* -------------------------------- */
/**
 * User + workspace provisioning. These routes are NOT under `/api/workspaces`, so
 * `workspaceAuthGuard` lets them pass — they verify the Clerk bearer themselves.
 * They are how the dashboard discovers (and on first sign-in, creates) the
 * workspace it then scopes every other call to.
 */

// Verify the Clerk token and upsert the User, or null when unauthenticated.
async function requireUser(c: Context): Promise<AuthedUser | null> {
  const bearer = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
  const clerkId = await verifyClerkBearer(bearer);
  if (!clerkId) return null;
  return upsertUser(clerkId);
}

// List the current user + the workspaces they belong to.
app.get('/api/me/workspaces', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const workspaces = await listUserWorkspaces(user.id);
  return c.json({
    user: { id: user.id, email: user.email, name: user.name },
    workspaces,
  });
});

// Create a new workspace owned by the current user.
app.post('/api/me/workspaces', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const body = await c.req.json().catch(() => ({} as { name?: unknown }));
  const requestedName = typeof body.name === 'string' ? body.name.trim() : '';
  const name = requestedName || defaultWorkspaceName(user);
  const slugSeed = requestedName || user.email.split('@')[0];
  const workspace = await createWorkspaceForUser(user.id, name, slugSeed);
  return c.json({ workspace }, 201);
});

// List the user's workspaces, auto-provisioning one if they have none. Collapses
// the first-run list-then-create round trip (and its race window) into one call.
app.post('/api/me/bootstrap', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  let workspaces = await listUserWorkspaces(user.id);
  let created = false;
  if (workspaces.length === 0) {
    await createWorkspaceForUser(user.id, defaultWorkspaceName(user), user.email.split('@')[0]);
    workspaces = await listUserWorkspaces(user.id);
    created = true;
  }
  return c.json({
    user: { id: user.id, email: user.email, name: user.name },
    workspaces,
    created,
  });
});

// Health check endpoint
app.get('/health', async (c) => {
  let redisStatus: 'ok' | 'error' = 'error';
  let clickhouseStatus: 'ok' | 'error' = 'error';

  try {
    if (!redis.isOpen) {
      await connectRedis();
    }
    const pong = await redis.ping();
    redisStatus = pong === 'PONG' ? 'ok' : 'error';
  } catch (error) {
    console.error('Redis health check failed:', error);
  }

  try {
    const ping = await clickhouse.ping();
    clickhouseStatus = ping.success ? 'ok' : 'error';
  } catch (error) {
    console.error('ClickHouse health check failed:', error);
  }

  return c.json({
    status: redisStatus === 'ok' && clickhouseStatus === 'ok' ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    environment: config.NODE_ENV,
    services: {
      redis: redisStatus,
      clickhouse: clickhouseStatus,
    },
  });
});

/**
 * WatchLink page for true YouTube timestamp heatmaps.
 *
 * A normal YouTube description click cannot expose the viewer's current
 * playback time. This hosted page embeds the same YouTube video, reads the
 * IFrame Player API currentTime at CTA click, logs video_timestamp_click, then
 * redirects through the SmartLink with timestamp_sec attached.
 */
app.get('/w/:workspaceSlug/:linkId', async (c) => {
  const workspaceSlug = c.req.param('workspaceSlug');
  const linkId = c.req.param('linkId');

  try {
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
      return c.text('WatchLink not found', 404);
    }

    const videoId = c.req.query('video_id') ?? link.content?.externalId;
    if (!videoId || link.content?.platform !== 'YOUTUBE') {
      return c.text('WatchLink requires a tracked YouTube video smartlink', 400);
    }

    const startSec = parseTimestampSec(c.req.query('start') ?? c.req.query('t')) ?? 0;
    const title = link.content?.title ?? 'Watch video';
    const ctaLabel = c.req.query('cta')?.trim().slice(0, 80) || 'Open link';
    const baseOrigin = getConfiguredTrackingOrigin(getRequestOrigin(c));
    const smartLinkUrl = new URL(`/l/${encodeURIComponent(workspaceSlug)}/${encodeURIComponent(linkId)}`, baseOrigin);
    smartLinkUrl.searchParams.set('utm_source', c.req.query('utm_source') ?? 'youtube');
    smartLinkUrl.searchParams.set('utm_medium', c.req.query('utm_medium') ?? 'watchlink');
    smartLinkUrl.searchParams.set('utm_campaign', c.req.query('utm_campaign') ?? videoId);
    smartLinkUrl.searchParams.set('utm_content', c.req.query('utm_content') ?? `watchlink-${videoId}`);
    smartLinkUrl.searchParams.set('video_id', videoId);

    const pageUrl = new URL(c.req.url);
    const workspaceId = link.workspaceId;
    const contentId = link.contentId ?? '';

    return c.html(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} - Track1on1</title>
  <style>
    :root { color-scheme: dark; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #0b0d12; color: #f7f8fb; }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; background: #0b0d12; }
    main { min-height: 100vh; display: grid; grid-template-rows: 1fr auto; }
    .stage { display: grid; place-items: center; padding: 24px; }
    .inner { width: min(1120px, 100%); }
    .player { width: 100%; aspect-ratio: 16 / 9; background: #05060a; border: 1px solid rgba(255,255,255,.12); }
    #player { width: 100%; height: 100%; }
    .bar { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px 24px; border-top: 1px solid rgba(255,255,255,.12); background: rgba(10,12,18,.94); }
    .title { min-width: 0; }
    h1 { margin: 0; font-size: clamp(18px, 2vw, 24px); line-height: 1.2; font-weight: 700; letter-spacing: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .meta { margin-top: 5px; color: #a9b0bd; font-size: 13px; }
    button { flex: 0 0 auto; border: 0; border-radius: 8px; padding: 12px 18px; font-size: 15px; font-weight: 700; color: #07110d; background: #71f2a6; cursor: pointer; }
    button:disabled { cursor: wait; opacity: .72; }
    @media (max-width: 720px) {
      main { grid-template-rows: auto 1fr; }
      .stage { padding: 0; align-items: start; }
      .player { border-left: 0; border-right: 0; }
      .bar { align-items: stretch; flex-direction: column; padding: 14px; }
      h1 { white-space: normal; font-size: 18px; }
      button { width: 100%; }
    }
  </style>
</head>
<body>
  <main>
    <section class="stage">
      <div class="inner">
        <div class="player"><div id="player"></div></div>
      </div>
    </section>
    <footer class="bar">
      <div class="title">
        <h1>${escapeHtml(title)}</h1>
        <div class="meta">Timestamp is captured from the current playback second when the CTA is clicked.</div>
      </div>
      <button id="cta" type="button">${escapeHtml(ctaLabel)}</button>
    </footer>
  </main>
  <script>
    var BASE = ${JSON.stringify(baseOrigin)};
    var WORKSPACE_SLUG = ${JSON.stringify(workspaceSlug)};
    var WORKSPACE_ID = ${JSON.stringify(workspaceId)};
    var SMART_LINK_ID = ${JSON.stringify(link.id)};
    var CONTENT_ID = ${JSON.stringify(contentId)};
    var VIDEO_ID = ${JSON.stringify(videoId)};
    var START_SEC = ${JSON.stringify(startSec)};
    var PAGE_URL = ${JSON.stringify(pageUrl.toString())};
    var SMART_LINK_URL = ${JSON.stringify(smartLinkUrl.toString())};
    var player = null;
    var sessionId = (crypto && crypto.randomUUID) ? crypto.randomUUID() : '00000000-0000-4000-8000-' + Math.random().toString(16).slice(2, 14).padEnd(12, '0');
    function readCookie(name) {
      var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
      return m ? decodeURIComponent(m[1]) : null;
    }
    function currentSecond() {
      try {
        if (player && typeof player.getCurrentTime === 'function') {
          return Math.max(0, Math.floor(player.getCurrentTime() || 0));
        }
      } catch (e) {}
      return START_SEC || 0;
    }
    function smartLinkWithTimestamp(sec) {
      var url = new URL(SMART_LINK_URL);
      url.searchParams.set('timestamp_sec', String(sec));
      url.searchParams.set('t', String(sec));
      return url.toString();
    }
    async function captureAndGo() {
      var button = document.getElementById('cta');
      var sec = currentSecond();
      button.disabled = true;
      button.textContent = 'Opening...';
      try {
        await fetch(BASE + '/api/workspaces/' + encodeURIComponent(WORKSPACE_SLUG) + '/youtube/timestamp-click', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          keepalive: true,
          body: JSON.stringify({
            videoId: VIDEO_ID,
            timestampSec: sec,
            contentId: CONTENT_ID || undefined,
            smartLinkId: SMART_LINK_ID,
            visitorId: readCookie('t1o1_vid') || undefined,
            sessionId: sessionId
          })
        });
      } catch (e) {}
      window.location.href = smartLinkWithTimestamp(sec);
    }
    document.getElementById('cta').addEventListener('click', captureAndGo);
    window.onYouTubeIframeAPIReady = function() {
      player = new YT.Player('player', {
        videoId: VIDEO_ID,
        playerVars: { start: START_SEC, rel: 0, modestbranding: 1, playsinline: 1 },
        events: {
          onReady: function(event) {
            if (START_SEC > 0) event.target.seekTo(START_SEC, true);
          }
        }
      });
    };
    var tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  </script>
</body>
</html>`);
  } catch (error) {
    console.error('WatchLink render error:', error);
    return c.json({ error: 'Failed to render WatchLink' }, 500);
  }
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

    // 2. Privacy gate — honor DNT / GPC / opt-out / EU-consent and skip bots.
    //    The redirect always happens; only identification + capture are gated.
    const userAgent = c.req.header('user-agent') ?? '';
    const requestCountry = extractRequestCountry(c);
    let cookieVid = getCookie(c, 't1o1_vid');
    const privacy = await shouldTrackRequest(c, link.workspaceId, { visitorId: cookieVid }, { country: requestCountry });
    const isBot = isBotUserAgent(userAgent);
    let captureAllowed = privacy.track && !isBot;
    let captureSkipReason = privacy.reason ?? (isBot ? 'bot' : 'skipped');

    // Plan enforcement: once the monthly click quota is spent, stop capturing
    // (the redirect itself always succeeds — never break a creator's link).
    if (captureAllowed && !(await hasClickQuota(link.workspaceId))) {
      captureAllowed = false;
      captureSkipReason = 'click_quota_exceeded';
    }

    if (!captureAllowed) {
      // No cookie, no event — just forward to the destination.
      const passthrough = appendSmartLinkDestinationParams(link.destination, {
        t1o1_workspace_id: link.workspaceId,
        t1o1_workspace_slug: link.workspace.slug,
        t1o1_smart_link_id: link.id,
        t1o1_content_id: link.contentId ?? undefined,
        t1o1_source: c.req.query('utm_source') ?? (link.content ? String(link.content.platform).toLowerCase() : undefined),
        t1o1_medium: c.req.query('utm_medium') ?? 'smartlink',
        t1o1_campaign: c.req.query('utm_campaign') ?? link.content?.externalId ?? undefined,
      }, {
        utm_source: c.req.query('utm_source') ?? undefined,
        utm_medium: c.req.query('utm_medium') ?? undefined,
        utm_campaign: c.req.query('utm_campaign') ?? undefined,
        utm_content: c.req.query('utm_content') ?? undefined,
        utm_term: c.req.query('utm_term') ?? c.req.query('keyword') ?? undefined,
      });
      c.header('X-Track1on1-Tracking', captureSkipReason);
      return c.redirect(passthrough, 302);
    }

    // 3. Cookie resolution & identity resolution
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

    // Set persistent first-party cookie (90-day expiry per compliance guide)
    setCookie(c, 't1o1_vid', cookieVid, trackingCookieOptions());

    // 4. Extract metadata from request
    const utmSource = c.req.query('utm_source') ?? '';
    const utmMedium = c.req.query('utm_medium') ?? '';
    const utmCampaign = c.req.query('utm_campaign') ?? '';
    const utmContent = c.req.query('utm_content') ?? '';
    const keyword = c.req.query('keyword') ?? '';
    const subreddit = c.req.query('subreddit') ?? '';
    const videoId = c.req.query('video_id') ?? link.content?.externalId ?? '';
    const timestampSec = parseTimestampSec(c.req.query('timestamp_sec') ?? c.req.query('t'));
    const country = requestCountry;

    // Determine platform
    const platform: Platform = link.content ? toAnalyticsPlatform(link.content.platform) : toAnalyticsPlatform(utmSource);

    const clickEvent = buildCanonicalJourneyEvent({
      workspaceId: link.workspaceId,
      visitorId: canonicalVid,
      sessionId: crypto.randomUUID(),
      contentId: link.contentId ?? undefined,
      smartLinkId: link.id,
      eventType: 'click',
      platform,
      videoId: platform === 'youtube' && videoId ? videoId : undefined,
      timestampSec: platform === 'youtube' ? timestampSec : undefined,
      utmSource: utmSource || undefined,
      utmMedium: utmMedium || undefined,
      utmCampaign: utmCampaign || undefined,
      utmContent: utmContent || undefined,
      keyword: keyword || undefined,
      subreddit: subreddit || undefined,
      userAgent: userAgent || undefined,
      country,
      url: c.req.url,
      referrer: c.req.header('referer') ?? undefined,
      metadata: {
        destination: link.destination,
        source: 'smart_link_redirect',
        workspaceSlug,
        linkSlug: link.slug,
      },
    });

    const timestampEvent: ClickHouseAnalyticsEvent | null =
      platform === 'youtube' && videoId && timestampSec !== undefined
        ? {
            ...clickEvent,
            event_id: crypto.randomUUID(),
            event_type: 'video_timestamp_click',
            video_id: videoId,
            timestamp_sec: timestampSec,
          }
        : null;

    // 5. Queue event ingestion (non-blocking)
    await eventsQueue.add(
      'ingest',
      { events: timestampEvent ? [clickEvent, timestampEvent] : [clickEvent] },
      { removeOnComplete: true },
    );

    // Meter the click against the monthly quota. Fire-and-forget so the
    // redirect stays fast; a dropped increment is acceptable.
    void incrementClicks(link.workspaceId).catch((err) =>
      console.error('click metering failed:', err),
    );

    const duration = Date.now() - startTime;
    c.header('X-Redirect-Duration-Ms', duration.toString());

    const redirectDestination = appendSmartLinkDestinationParams(link.destination, {
      t1o1_workspace_id: link.workspaceId,
      t1o1_workspace_slug: link.workspace.slug,
      t1o1_smart_link_id: link.id,
      t1o1_content_id: link.contentId ?? undefined,
      t1o1_visitor_id: canonicalVid,
      t1o1_video_id: platform === 'youtube' && videoId ? videoId : undefined,
      t1o1_timestamp_sec: timestampSec !== undefined ? String(timestampSec) : undefined,
      t1o1_source: utmSource || platform,
      t1o1_medium: utmMedium || 'smartlink',
      t1o1_campaign: utmCampaign || videoId || link.content?.externalId || undefined,
    }, {
      utm_source: utmSource || undefined,
      utm_medium: utmMedium || undefined,
      utm_campaign: utmCampaign || undefined,
      utm_content: utmContent || undefined,
      utm_term: keyword || undefined,
    });

    // 6. Perform redirect
    return c.redirect(redirectDestination, 302);
  } catch (error) {
    console.error('SmartLink redirect error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

function transparentPixel() {
  return Buffer.from(
    'R0lGODlhAQABAPAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==',
    'base64',
  );
}

function emailHash(email: string) {
  return crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

function firstQuery(c: Context, keys: string[]) {
  for (const key of keys) {
    const value = c.req.query(key);
    if (value && value.trim()) return value.trim();
  }
  return undefined;
}

async function resolveEmailTrackingContext(c: Context) {
  const workspaceParam = c.req.param('workspaceSlug') || firstQuery(c, ['workspace', 'workspaceSlug', 'ws']);
  if (!workspaceParam) return { error: 'workspace_required' as const };
  const workspace = await resolveWorkspaceId(workspaceParam);
  if (!workspace) return { error: 'workspace_not_found' as const };

  const smartLinkId = firstQuery(c, ['sid', 'smartLinkId', 'smart_link_id']);
  const contentId = firstQuery(c, ['cid', 'contentId', 'content_id']);
  const email = firstQuery(c, ['email', 'e']);
  const emailSha = firstQuery(c, ['email_hash', 'eh']);
  const campaign = firstQuery(c, ['campaign', 'utm_campaign']);
  const linkId = firstQuery(c, ['link_id', 'lid']);
  const url = firstQuery(c, ['url', 'u']);
  const title = firstQuery(c, ['text', 'title']);

  let link: { id: string; contentId: string | null; destination: string; workspaceId: string } | null = null;
  if (smartLinkId) {
    link = await prisma.smartLink.findFirst({
      where: { id: smartLinkId, workspaceId: workspace.id },
      select: { id: true, contentId: true, destination: true, workspaceId: true },
    });
  }

  return {
    workspace,
    smartLinkId: link?.id ?? smartLinkId,
    contentId: link?.contentId ?? contentId,
    destination: url ?? link?.destination,
    email,
    emailSha,
    campaign,
    linkId,
    title,
  };
}

async function captureEmailEvent(c: Context, params: {
  eventType: 'page_view' | 'click' | 'email_open' | 'email_click' | 'email_bounce';
  workspace: { id: string; slug: string };
  smartLinkId?: string;
  contentId?: string | null;
  email?: string;
  emailSha?: string;
  campaign?: string;
  linkId?: string;
  title?: string;
  destinationUrl?: string;
  messageId?: string;
  campaignId?: string | null;
  bounceReason?: string | null;
  occurredAt?: Date | string;
}) {
  const userAgent = c.req.header('user-agent') ?? '';
  const country = extractRequestCountry(c);
  const privacy = await shouldTrackRequest(
    c,
    params.workspace.id,
    {
      email: params.email,
    },
    { country },
  );
  if (!privacy.track || isBotUserAgent(userAgent)) {
    return { tracked: false, reason: privacy.reason ?? 'bot' };
  }

  const identities: Array<{ type: 'EMAIL' | 'FINGERPRINT' | 'COOKIE'; value: string }> = [];
  if (params.email) identities.push({ type: 'EMAIL', value: params.email.trim().toLowerCase() });
  if (params.emailSha) identities.push({ type: 'FINGERPRINT', value: `email_sha256:${params.emailSha.trim().toLowerCase()}` });
  if (params.email && !params.emailSha) identities.push({ type: 'FINGERPRINT', value: `email_sha256:${emailHash(params.email)}` });
  if (identities.length === 0) {
    identities.push({ type: 'COOKIE', value: getCookie(c, 't1o1_vid') ?? crypto.randomUUID() });
  }

  const visitorId = await resolveIdentity(params.workspace.id, identities);
  const event = buildCanonicalJourneyEvent({
    workspaceId: params.workspace.id,
    visitorId,
    sessionId: crypto.randomUUID(),
    contentId: params.contentId ?? undefined,
    smartLinkId: params.smartLinkId,
    eventType: params.eventType,
    platform: 'email',
    utmSource: 'email',
    utmMedium: params.eventType === 'email_click' || params.eventType === 'click' ? 'email_click' : params.eventType === 'email_bounce' ? 'email_bounce' : 'email_open',
    utmCampaign: params.campaign,
    utmContent: params.linkId ?? params.title,
    userAgent: userAgent || undefined,
    country,
    url: params.destinationUrl ?? c.req.url,
    referrer: c.req.header('referer') ?? undefined,
    metadata: {
      source: 'email_tracking',
      email: params.email,
      emailHash: params.emailSha,
      campaign: params.campaign,
      emailCampaignId: params.campaignId,
      emailMessageId: params.messageId,
      linkId: params.linkId,
      title: params.title,
      bounceReason: params.bounceReason,
    },
    occurredAt: params.occurredAt,
  });
  await eventsQueue.add('ingest', { events: [event] }, { removeOnComplete: true });
  if (params.eventType === 'click' || params.eventType === 'email_click') {
    void incrementClicks(params.workspace.id).catch((err) => console.error('email click metering failed:', err));
  }
  return { tracked: true, eventId: event.event_id, visitorId };
}

async function resolveEmailMessageByToken(token: string) {
  return prisma.emailMessage.findUnique({
    where: { tokenHash: hashEmailMessageToken(token) },
    include: {
      workspace: { select: { id: true, slug: true } },
      campaign: { select: { id: true, name: true, status: true } },
      links: true,
    },
  });
}

async function validateEmailCampaign(workspaceId: string, campaignId?: string) {
  if (!campaignId) return null;
  return prisma.emailCampaign.findFirst({
    where: { id: campaignId, workspaceId },
    select: { id: true, name: true, status: true, contentId: true },
  });
}

async function captureRegisteredEmailOpen(c: Context, token: string) {
  const message = await resolveEmailMessageByToken(token);
  if (!message) return { error: 'message_not_found' as const };
  if (message.expiresAt && message.expiresAt.getTime() < Date.now()) return { error: 'message_expired' as const, message };

  const now = new Date();
  const result = await captureEmailEvent(c, {
    eventType: 'email_open',
    workspace: message.workspace,
    smartLinkId: message.smartLinkId ?? undefined,
    contentId: message.contentId,
    email: message.recipientEmail ?? undefined,
    emailSha: message.recipientEmailHash ?? undefined,
    campaign: message.campaign?.name ?? undefined,
    campaignId: message.campaignId,
    messageId: message.id,
    title: message.subject,
  });

  if (result.tracked) {
    await prisma.emailMessage.update({
      where: { id: message.id },
      data: {
        status: message.status === 'bounced' ? 'bounced' : message.status === 'clicked' ? 'clicked' : 'opened',
        firstOpenedAt: message.firstOpenedAt ?? now,
        lastOpenedAt: now,
        openCount: { increment: 1 },
      },
    });
  }
  return { ...result, message };
}

async function captureRegisteredEmailClick(c: Context, token: string, linkKey?: string) {
  const message = await resolveEmailMessageByToken(token);
  if (!message) return { error: 'message_not_found' as const };
  if (message.expiresAt && message.expiresAt.getTime() < Date.now()) return { error: 'message_expired' as const, message };

  const link = linkKey
    ? message.links.find((item) => item.linkKey === linkKey)
    : message.links[0];
  if (!link) return { error: 'link_not_found' as const, message };

  let destinationUrl = link.destinationUrl;
  if (link.smartLinkId || message.smartLinkId) {
    const smartLink = await prisma.smartLink.findFirst({
      where: { id: link.smartLinkId ?? message.smartLinkId ?? undefined, workspaceId: message.workspaceId },
      select: { id: true, destination: true },
    });
    if (smartLink) destinationUrl = smartLink.destination;
  }

  const now = new Date();
  const result = await captureEmailEvent(c, {
    eventType: 'email_click',
    workspace: message.workspace,
    smartLinkId: link.smartLinkId ?? message.smartLinkId ?? undefined,
    contentId: message.contentId,
    email: message.recipientEmail ?? undefined,
    emailSha: message.recipientEmailHash ?? undefined,
    campaign: message.campaign?.name ?? undefined,
    campaignId: message.campaignId,
    messageId: message.id,
    linkId: link.linkKey,
    title: link.linkText ?? message.subject,
    destinationUrl,
  });

  if (result.tracked) {
    await prisma.$transaction([
      prisma.emailMessage.update({
        where: { id: message.id },
        data: {
          status: message.status === 'bounced' ? 'bounced' : 'clicked',
          firstClickedAt: message.firstClickedAt ?? now,
          lastClickedAt: now,
          clickCount: { increment: 1 },
          firstOpenedAt: message.firstOpenedAt ?? now,
          lastOpenedAt: message.lastOpenedAt ?? now,
          openCount: message.openCount === 0 ? { increment: 1 } : undefined,
        },
      }),
      prisma.emailTrackedLink.update({
        where: { id: link.id },
        data: {
          firstClickedAt: link.firstClickedAt ?? now,
          lastClickedAt: now,
          clickCount: { increment: 1 },
          uniqueClicks: link.clickCount === 0 ? { increment: 1 } : undefined,
        },
      }),
    ]);
  }

  return { ...result, message, link, destinationUrl };
}

app.post('/api/workspaces/:workspaceId/email/campaigns', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const parsed = createEmailCampaignSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Invalid email campaign payload', issues: parsed.error.flatten() }, 400);

  const body = parsed.data;
  if (body.contentId) {
    const content = await prisma.content.findFirst({ where: { id: body.contentId, workspaceId: workspace.id }, select: { id: true } });
    if (!content) return c.json({ error: 'Content not found' }, 404);
  }

  const campaign = await prisma.emailCampaign.create({
    data: {
      workspaceId: workspace.id,
      contentId: body.contentId,
      name: body.name,
      description: body.description,
      expectedRecipients: body.expectedRecipients,
      metadata: toPrismaJson(body.metadata ?? {}),
    },
  });

  return c.json({ campaign: { ...campaign, createdAt: campaign.createdAt.toISOString(), updatedAt: campaign.updatedAt.toISOString() } }, 201);
});

app.get('/api/workspaces/:workspaceId/email/campaigns', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const campaigns = await prisma.emailCampaign.findMany({
    where: { workspaceId: workspace.id, ...(c.req.query('status') ? { status: c.req.query('status') } : {}) },
    orderBy: { createdAt: 'desc' },
    take: parseLimit(c.req.query('limit'), 100, 500),
    include: { _count: { select: { messages: true } } },
  });

  return c.json({
    campaigns: campaigns.map((campaign) => ({
      id: campaign.id,
      contentId: campaign.contentId,
      name: campaign.name,
      description: campaign.description,
      expectedRecipients: campaign.expectedRecipients,
      status: campaign.status,
      messages: campaign._count.messages,
      completedAt: campaign.completedAt?.toISOString() ?? null,
      archivedAt: campaign.archivedAt?.toISOString() ?? null,
      createdAt: campaign.createdAt.toISOString(),
      updatedAt: campaign.updatedAt.toISOString(),
    })),
  });
});

app.patch('/api/workspaces/:workspaceId/email/campaigns/:campaignId', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const campaign = await prisma.emailCampaign.findFirst({ where: { id: c.req.param('campaignId'), workspaceId: workspace.id } });
  if (!campaign) return c.json({ error: 'Email campaign not found' }, 404);

  const parsed = updateEmailCampaignSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Invalid email campaign update', issues: parsed.error.flatten() }, 400);

  const body = parsed.data;
  const now = new Date();
  const updated = await prisma.emailCampaign.update({
    where: { id: campaign.id },
    data: {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.expectedRecipients !== undefined ? { expectedRecipients: body.expectedRecipients } : {}),
      ...(body.metadata !== undefined ? { metadata: toPrismaJson(body.metadata) } : {}),
      ...(body.status ? {
        status: body.status,
        completedAt: body.status === 'completed' ? (campaign.completedAt ?? now) : campaign.completedAt,
        archivedAt: body.status === 'archived' ? (campaign.archivedAt ?? now) : campaign.archivedAt,
      } : {}),
    },
  });

  return c.json({ campaign: { ...updated, createdAt: updated.createdAt.toISOString(), updatedAt: updated.updatedAt.toISOString() } });
});

app.post('/api/workspaces/:workspaceId/email/messages', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const parsed = createEmailMessageSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Invalid email message payload', issues: parsed.error.flatten() }, 400);

  const body = parsed.data;
  const campaign = await validateEmailCampaign(workspace.id, body.campaignId);
  if (body.campaignId && !campaign) return c.json({ error: 'Email campaign not found' }, 404);
  if (campaign?.status && campaign.status !== 'active') return c.json({ error: 'Campaign is not active' }, 409);

  const contentId = body.contentId ?? campaign?.contentId ?? undefined;
  if (contentId) {
    const content = await prisma.content.findFirst({ where: { id: contentId, workspaceId: workspace.id }, select: { id: true } });
    if (!content) return c.json({ error: 'Content not found' }, 404);
  }
  if (body.smartLinkId) {
    const smartLink = await prisma.smartLink.findFirst({ where: { id: body.smartLinkId, workspaceId: workspace.id }, select: { id: true } });
    if (!smartLink) return c.json({ error: 'SmartLink not found' }, 404);
  }

  const token = createEmailMessageToken();
  const recipientEmail = body.recipientEmail?.trim().toLowerCase();
  const recipientEmailHash = body.recipientEmailHash?.trim().toLowerCase() ?? (recipientEmail ? emailHash(recipientEmail) : undefined);
  const expiresAt = new Date(Date.now() + (body.expiresInDays ?? 180) * 24 * 60 * 60 * 1000);

  const message = await prisma.emailMessage.create({
    data: {
      workspaceId: workspace.id,
      campaignId: body.campaignId,
      contentId,
      smartLinkId: body.smartLinkId,
      tokenHash: hashEmailMessageToken(token),
      recipientEmail,
      recipientEmailHash,
      subject: body.subject,
      expiresAt,
      metadata: toPrismaJson(body.metadata ?? {}),
      links: {
        create: body.links.map((link, index) => ({
          workspaceId: workspace.id,
          smartLinkId: link.smartLinkId ?? body.smartLinkId,
          linkKey: link.id,
          linkText: link.text,
          destinationUrl: link.url,
          position: index,
        })),
      },
    },
    include: { links: true },
  });

  return c.json({ message: publicEmailMessage(message, token, c), timestamp: new Date().toISOString() }, 201);
});

app.get('/api/workspaces/:workspaceId/email/campaigns/:campaignId/stats', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const campaign = await prisma.emailCampaign.findFirst({
    where: { id: c.req.param('campaignId'), workspaceId: workspace.id },
    include: { messages: { include: { links: true } } },
  });
  if (!campaign) return c.json({ error: 'Email campaign not found' }, 404);

  const messages = campaign.messages;
  const sent = messages.length;
  const uniqueOpens = messages.filter((message) => message.openCount > 0).length;
  const totalOpens = messages.reduce((sum, message) => sum + message.openCount, 0);
  const uniqueClickers = messages.filter((message) => message.clickCount > 0).length;
  const totalClicks = messages.reduce((sum, message) => sum + message.clickCount, 0);
  const bounces = messages.filter((message) => message.status === 'bounced' || message.bouncedAt).length;
  const links = new Map<string, { linkId: string; linkText: string | null; destination: string; totalClicks: number; uniqueClicks: number }>();
  for (const message of messages) {
    for (const link of message.links) {
      const row = links.get(link.linkKey) ?? { linkId: link.linkKey, linkText: link.linkText, destination: link.destinationUrl, totalClicks: 0, uniqueClicks: 0 };
      row.totalClicks += link.clickCount;
      row.uniqueClicks += link.uniqueClicks;
      links.set(link.linkKey, row);
    }
  }

  return c.json({
    campaign: {
      id: campaign.id,
      name: campaign.name,
      status: campaign.status,
      expectedRecipients: campaign.expectedRecipients,
      createdAt: campaign.createdAt.toISOString(),
      completedAt: campaign.completedAt?.toISOString() ?? null,
    },
    stats: {
      registered: sent,
      sent,
      bounces,
      delivered: Math.max(0, sent - bounces),
      uniqueOpens,
      totalOpens,
      uniqueClickers,
      totalClicks,
      openRate: sent ? uniqueOpens / sent : 0,
      clickRate: sent ? uniqueClickers / sent : 0,
      clickToOpenRate: uniqueOpens ? uniqueClickers / uniqueOpens : 0,
      bounceRate: sent ? bounces / sent : 0,
      links: Array.from(links.values()).sort((a, b) => b.totalClicks - a.totalClicks),
    },
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/workspaces/:workspaceId/email/bounces', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const parsed = emailBounceSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Invalid email bounce payload', issues: parsed.error.flatten() }, 400);

  const body = parsed.data;
  const tokenHash = body.token ? hashEmailMessageToken(body.token) : undefined;
  const message = await prisma.emailMessage.findFirst({
    where: {
      workspaceId: workspace.id,
      OR: [
        ...(body.messageId ? [{ id: body.messageId }] : []),
        ...(tokenHash ? [{ tokenHash }] : []),
        ...(body.recipientEmail ? [{ recipientEmail: body.recipientEmail.trim().toLowerCase() }] : []),
        ...(body.recipientEmailHash ? [{ recipientEmailHash: body.recipientEmailHash.trim().toLowerCase() }] : []),
      ],
    },
    include: { campaign: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'desc' },
  });
  if (!message) return c.json({ error: 'Email message not found' }, 404);

  const occurredAt = body.occurredAt ? new Date(body.occurredAt) : new Date();
  const updated = await prisma.emailMessage.update({
    where: { id: message.id },
    data: { status: 'bounced', bouncedAt: occurredAt, bounceReason: body.reason },
  });
  await captureEmailEvent(c, {
    eventType: 'email_bounce',
    workspace,
    smartLinkId: message.smartLinkId ?? undefined,
    contentId: message.contentId,
    email: message.recipientEmail ?? undefined,
    emailSha: message.recipientEmailHash ?? undefined,
    campaign: message.campaign?.name ?? undefined,
    campaignId: message.campaignId,
    messageId: message.id,
    title: message.subject,
    bounceReason: body.reason ?? null,
    occurredAt,
  });

  return c.json({ success: true, message: publicEmailMessage({ ...updated, links: [] }), timestamp: new Date().toISOString() });
});

app.get('/e/open/m/:token', async (c) => {
  const result = await captureRegisteredEmailOpen(c, c.req.param('token'));
  c.header('X-Track1on1-Tracking', 'error' in result ? result.error : result.tracked ? 'tracked' : result.reason ?? 'skipped');
  c.header('Content-Type', 'image/gif');
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  c.header('Pragma', 'no-cache');
  return c.body(transparentPixel());
});

app.get('/e/click/m/:token', async (c) => {
  const result = await captureRegisteredEmailClick(c, c.req.param('token'), firstQuery(c, ['lid', 'link_id']));
  if ('error' in result) {
    const message = result.error ?? 'email_tracking_error';
    return c.text(message, message === 'message_not_found' || message === 'link_not_found' ? 404 : 410);
  }

  let finalDestination = result.destinationUrl;
  if (result.tracked) {
    finalDestination = appendAttributionParams(result.destinationUrl, {
      t1o1_workspace_id: result.message.workspaceId,
      t1o1_workspace_slug: result.message.workspace.slug,
      t1o1_smart_link_id: result.link.smartLinkId ?? result.message.smartLinkId ?? undefined,
      t1o1_content_id: result.message.contentId ?? undefined,
      t1o1_visitor_id: result.visitorId,
      t1o1_email_message_id: result.message.id,
      t1o1_email_campaign_id: result.message.campaignId ?? undefined,
      utm_source: 'email',
      utm_medium: 'email_click',
      utm_campaign: result.message.campaign?.name ?? undefined,
      utm_content: result.link.linkKey,
    });
  }
  c.header('X-Track1on1-Tracking', result.tracked ? 'tracked' : result.reason ?? 'skipped');
  return c.redirect(finalDestination, 302);
});

app.get('/e/open/:workspaceSlug', async (c) => {
  const ctx = await resolveEmailTrackingContext(c);
  if ('error' in ctx) {
    c.header('X-Track1on1-Tracking', ctx.error);
  } else {
    const result = await captureEmailEvent(c, {
      eventType: 'page_view',
      workspace: ctx.workspace,
      smartLinkId: ctx.smartLinkId,
      contentId: ctx.contentId,
      email: ctx.email,
      emailSha: ctx.emailSha,
      campaign: ctx.campaign,
      linkId: ctx.linkId,
      title: ctx.title,
    });
    c.header('X-Track1on1-Tracking', result.tracked ? 'tracked' : result.reason ?? 'skipped');
  }
  c.header('Content-Type', 'image/gif');
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  c.header('Pragma', 'no-cache');
  return c.body(transparentPixel());
});

app.get('/e/click/:workspaceSlug', async (c) => {
  const ctx = await resolveEmailTrackingContext(c);
  if ('error' in ctx) return c.text('Tracking link not found', 404);
  const destination = ctx.destination;
  if (!destination) return c.text('Destination required', 400);

  let finalDestination = destination;
  const result = await captureEmailEvent(c, {
    eventType: 'click',
    workspace: ctx.workspace,
    smartLinkId: ctx.smartLinkId,
    contentId: ctx.contentId,
    email: ctx.email,
    emailSha: ctx.emailSha,
    campaign: ctx.campaign,
    linkId: ctx.linkId,
    title: ctx.title,
  });
  if (result.tracked) {
    finalDestination = appendAttributionParams(destination, {
      t1o1_workspace_id: ctx.workspace.id,
      t1o1_workspace_slug: ctx.workspace.slug,
      t1o1_smart_link_id: ctx.smartLinkId,
      t1o1_content_id: ctx.contentId ?? undefined,
      t1o1_visitor_id: result.visitorId,
      utm_source: 'email',
      utm_medium: 'email_click',
      utm_campaign: ctx.campaign,
      utm_content: ctx.linkId ?? ctx.title,
    });
  }
  c.header('X-Track1on1-Tracking', result.tracked ? 'tracked' : result.reason ?? 'skipped');
  return c.redirect(finalDestination, 302);
});

app.post('/api/workspaces/:workspaceId/email/tracking-links', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const parsed = emailTrackingLinksSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: 'Invalid email tracking payload', issues: parsed.error.flatten() }, 400);
  }

  const body = parsed.data;
  if (body.smartLinkId) {
    const link = await prisma.smartLink.findFirst({
      where: { id: body.smartLinkId, workspaceId: workspace.id },
      select: { id: true },
    });
    if (!link) return c.json({ error: 'SmartLink not found' }, 404);
  }
  if (body.contentId) {
    const content = await prisma.content.findFirst({
      where: { id: body.contentId, workspaceId: workspace.id },
      select: { id: true },
    });
    if (!content) return c.json({ error: 'Content not found' }, 404);
  }

  const recipientParams = {
    email: body.recipientEmail,
    email_hash: body.recipientEmailHash,
  };
  const commonParams = {
    sid: body.smartLinkId,
    cid: body.contentId,
    campaign: body.campaign,
    ...recipientParams,
  };

  const openPixelUrl = buildEmailTrackingUrl(c, 'open', workspace.slug, commonParams);
  const trackedLinks = body.links.map((link) => ({
    id: link.id,
    text: link.text ?? null,
    destination: link.url,
    trackingUrl: buildEmailTrackingUrl(c, 'click', workspace.slug, {
      ...commonParams,
      link_id: link.id,
      text: link.text,
      url: link.url,
    }),
  }));

  return c.json({
    workspaceId: workspace.id,
    workspaceSlug: workspace.slug,
    openPixelUrl,
    openPixelHtml: `<img src="${openPixelUrl}" width="1" height="1" alt="" style="display:none" />`,
    links: trackedLinks,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/workspaces/:workspaceId/activity-timeline', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const limit = parseLimit(c.req.query('limit'), 100, 500);
  const smartLinkId = c.req.query('smartLinkId') ?? undefined;
  const contentId = c.req.query('contentId') ?? undefined;
  const visitorId = c.req.query('visitorId') ?? undefined;
  const platform = c.req.query('platform') ?? undefined;

  try {
    const rows = await readActivityTimeline({
      workspaceId: workspace.id,
      smartLinkId,
      contentId,
      visitorId,
      platform,
      limit,
    });
    return c.json({
      workspaceId: workspace.id,
      total: rows.length,
      interactions: rows.map((row) => {
        const ua = parseUserAgentSummary(row.user_agent);
        return {
          occurredAt: row.occurred_at,
          visitorId: row.visitor_id,
          eventType: row.event_type,
          platform: row.platform,
          contentId: row.content_id || null,
          smartLinkId: row.smart_link_id || null,
          linkId: row.utm_content || null,
          campaign: row.utm_campaign || null,
          source: row.utm_source || null,
          medium: row.utm_medium || null,
          keyword: row.keyword || null,
          country: row.country || 'Unknown',
          browser: row.browser || ua.browser,
          device: row.device_type || ua.device,
          os: row.os || null,
          userAgent: row.user_agent,
          url: row.url || null,
          referrer: row.referrer || null,
          pageTitle: row.page_title || null,
          elementLabel: row.element_label || null,
          elementHref: row.element_href || null,
          scrollDepth: row.scroll_depth == null ? null : Number(row.scroll_depth),
          watchSeconds: row.watch_seconds == null ? null : Number(row.watch_seconds),
          hoverMs: row.hover_ms == null ? null : Number(row.hover_ms),
          provider: row.provider || null,
          providerEventId: row.provider_event_id || null,
          metadata: parseStoredMetadata(row.metadata_json),
          revenueUsd: row.revenue_usd == null ? null : Number(row.revenue_usd),
        };
      }),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Activity timeline read failed:', error);
    return c.json({ error: 'Failed to read activity timeline' }, 500);
  }
});

app.get('/api/workspaces/:workspaceId/link-performance', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const limit = parseLimit(c.req.query('limit'), 50, 200);
  const smartLinkId = c.req.query('smartLinkId') ?? undefined;
  const contentId = c.req.query('contentId') ?? undefined;
  const platform = c.req.query('platform') ?? undefined;

  try {
    const rows = await readLinkPerformance({
      workspaceId: workspace.id,
      smartLinkId,
      contentId,
      platform,
      limit,
    });
    return c.json({
      workspaceId: workspace.id,
      links: rows.map((row) => ({
        linkId: row.link_id,
        linkText: row.link_text || row.link_id,
        destinationUrl: row.destination_url || null,
        smartLinkId: row.smart_link_id || null,
        totalClicks: Number(row.total_clicks),
        uniqueClicks: Number(row.unique_clicks),
        clickShare: Number(row.click_share),
      })),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Link performance read failed:', error);
    return c.json({ error: 'Failed to read link performance' }, 500);
  }
});

app.get('/api/workspaces/:workspaceId/custom-tracking/content', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const platform = c.req.query('platform')?.toUpperCase();
  const parsedPlatform = platform ? customTrackingPlatformSchema.safeParse(platform) : null;
  if (platform && !parsedPlatform?.success) {
    return c.json({ error: 'Unsupported platform' }, 400);
  }

  const limit = parseLimit(c.req.query('limit'), 100, 250);

  try {
    const contents = await prisma.content.findMany({
      where: {
        workspaceId: workspace.id,
        ...(parsedPlatform?.success ? { platform: parsedPlatform.data } : {}),
      },
      include: {
        smartLinks: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return c.json({
      workspaceId: workspace.id,
      workspaceSlug: workspace.slug,
      contents: contents.map((content) => ({
        id: content.id,
        platform: content.platform,
        externalId: content.externalId,
        title: content.title,
        description: content.description,
        url: content.url,
        thumbnailUrl: content.thumbnailUrl,
        viewCount: Number(content.viewCount),
        likeCount: Number(content.likeCount),
        commentCount: Number(content.commentCount),
        channelTitle: content.channelTitle,
        publishedAt: content.publishedAt.toISOString(),
        createdAt: content.createdAt.toISOString(),
        updatedAt: content.updatedAt.toISOString(),
        smartLinks: content.smartLinks.map((link) => ({
          id: link.id,
          slug: link.slug,
          destination: link.destination,
          trackingUrl: buildSmartLinkUrl(
            c,
            workspace.slug,
            link.id,
            content.platform === 'YOUTUBE' ? content.externalId : undefined,
          ),
          conversionEndpoint: buildConversionUrl(c, workspace.id, link.id),
          createdAt: link.createdAt.toISOString(),
          updatedAt: link.updatedAt.toISOString(),
        })),
      })),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Custom tracking content read error:', error);
    return c.json({ error: 'Failed to read custom tracking content' }, 500);
  }
});

app.post('/api/workspaces/:workspaceId/custom-tracking/content', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const parsedBody = createCustomTrackingContentSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsedBody.success) {
    return c.json({ error: 'Invalid content payload', issues: parsedBody.error.flatten() }, 400);
  }

  const body = parsedBody.data;
  const externalId = body.externalId ?? `${body.platform.toLowerCase()}:${crypto.createHash('sha256').update(`${workspace.id}:${body.url}`).digest('hex').slice(0, 24)}`;

  try {
    const content = await prisma.content.upsert({
      where: {
        workspaceId_platform_externalId: {
          workspaceId: workspace.id,
          platform: body.platform,
          externalId,
        },
      },
      create: {
        workspaceId: workspace.id,
        platform: body.platform,
        externalId,
        title: body.title,
        description: body.description,
        url: body.url,
        thumbnailUrl: body.thumbnailUrl,
        publishedAt: body.publishedAt ? new Date(body.publishedAt) : new Date(),
      },
      update: {
        title: body.title,
        description: body.description,
        url: body.url,
        thumbnailUrl: body.thumbnailUrl,
      },
    });

    return c.json({
      success: true,
      workspaceId: workspace.id,
      content: {
        id: content.id,
        platform: content.platform,
        externalId: content.externalId,
        title: content.title,
        description: content.description,
        url: content.url,
        thumbnailUrl: content.thumbnailUrl,
        publishedAt: content.publishedAt.toISOString(),
        createdAt: content.createdAt.toISOString(),
        updatedAt: content.updatedAt.toISOString(),
        smartLinks: [],
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Custom tracking content create error:', error);
    return c.json({ error: 'Failed to create custom tracking content' }, 500);
  }
});

app.post('/api/workspaces/:workspaceId/youtube/videos/:videoId/smart-link', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const videoId = c.req.param('videoId');

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const content = await prisma.content.findUnique({
      where: {
        workspaceId_platform_externalId: {
          workspaceId: workspace.id,
          platform: 'YOUTUBE',
          externalId: videoId,
        },
      },
      select: {
        id: true,
        title: true,
        url: true,
        externalId: true,
      },
    });

    if (!content) {
      return c.json({ error: 'YouTube video is not tracked in this workspace' }, 404);
    }

    const parsedBody = createSmartLinkSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsedBody.success) {
      return c.json({
        error: 'Invalid SmartLink payload',
        issues: parsedBody.error.flatten(),
      }, 400);
    }

    const destination = parsedBody.data.destination;
    if (isSelfReferentialYouTubeDestination(destination, content.url, content.externalId)) {
      return c.json({
        error: 'Destination must be an offer, checkout, booking, form, product, or community URL, not the same YouTube video.',
      }, 400);
    }

    let link = await prisma.smartLink.findFirst({
      where: {
        workspaceId: workspace.id,
        contentId: content.id,
        destination,
      },
      include: { content: true },
      orderBy: { createdAt: 'asc' },
    });

    if (!link) {
      try {
        await assertCanCreateSmartLink(workspace.id);
      } catch (limitError) {
        if (limitError instanceof PlanLimitError) {
          return c.json(
            { error: limitError.message, code: limitError.code, limit: limitError.limit, current: limitError.current },
            limitError.status,
          );
        }
        throw limitError;
      }
      link = await prisma.smartLink.create({
        data: {
          workspaceId: workspace.id,
          contentId: content.id,
          slug: await createUniqueSmartLinkSlug(workspace.slug, videoId),
          destination,
        },
        include: { content: true },
      });
    }

    const trackingUrl = buildSmartLinkUrl(c, workspace.slug, link.id, content.externalId, parsedBody.data.timestampSec);

    return c.json({
      success: true,
      workspaceId: workspace.id,
      workspaceSlug: workspace.slug,
      smartLink: {
        id: link.id,
        slug: link.slug,
        destination: link.destination,
        contentId: link.contentId,
        videoId: content.externalId,
        title: content.title,
        trackingUrl,
        conversionEndpoint: buildConversionUrl(c, workspace.id, link.id),
        webhookUrl: buildProviderWebhookUrl(c, workspace.slug),
        createdAt: link.createdAt.toISOString(),
        updatedAt: link.updatedAt.toISOString(),
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('YouTube SmartLink create error:', error);
    return c.json({ error: 'Failed to create YouTube tracking link' }, 500);
  }
});

app.get('/api/workspaces/:workspaceId/youtube/videos/:videoId/smart-link', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const videoId = c.req.param('videoId');

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const content = await prisma.content.findUnique({
      where: {
        workspaceId_platform_externalId: {
          workspaceId: workspace.id,
          platform: 'YOUTUBE',
          externalId: videoId,
        },
      },
      select: {
        id: true,
        title: true,
        url: true,
        externalId: true,
      },
    });

    if (!content) {
      return c.json({ error: 'YouTube video is not tracked in this workspace' }, 404);
    }

    const link = await prisma.smartLink.findFirst({
      where: {
        workspaceId: workspace.id,
        contentId: content.id,
        NOT: {
          destination: content.url,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!link || isSelfReferentialYouTubeDestination(link.destination, content.url, content.externalId)) {
      return c.json({
        workspaceId: workspace.id,
        workspaceSlug: workspace.slug,
        smartLink: null,
        timestamp: new Date().toISOString(),
      });
    }

    return c.json({
      workspaceId: workspace.id,
      workspaceSlug: workspace.slug,
      smartLink: {
        id: link.id,
        slug: link.slug,
        destination: link.destination,
        contentId: link.contentId,
        videoId: content.externalId,
        title: content.title,
        trackingUrl: buildSmartLinkUrl(c, workspace.slug, link.id, content.externalId),
        conversionEndpoint: buildConversionUrl(c, workspace.id, link.id),
        webhookUrl: buildProviderWebhookUrl(c, workspace.slug),
        createdAt: link.createdAt.toISOString(),
        updatedAt: link.updatedAt.toISOString(),
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('YouTube SmartLink read error:', error);
    return c.json({ error: 'Failed to read YouTube tracking link' }, 500);
  }
});

app.post('/api/workspaces/:workspaceId/youtube/descriptions/bulk-replace', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

    const parsedBody = bulkUpdateYouTubeDescriptionsSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsedBody.success) {
      return c.json({ error: 'Invalid bulk update payload', issues: parsedBody.error.flatten() }, 400);
    }

    const { accounts: youtubeAccounts } = await getZernioAccountsForWorkspace(workspace.id, 'youtube');
    if (!isZernioConfigured() || youtubeAccounts.length === 0) {
      return c.json({ error: 'Connect a YouTube social account before updating video descriptions.' }, 409);
    }

    const contents = await prisma.content.findMany({
      where: {
        workspaceId: workspace.id,
        platform: 'YOUTUBE',
        externalId: { in: parsedBody.data.videoIds },
      },
      select: {
        id: true,
        externalId: true,
        title: true,
        url: true,
        description: true,
        contentSource: {
          select: {
            providerAccountId: true,
            credentialsJson: true,
          },
        },
      },
    });

    const results: Array<{ videoId: string; status: 'updated' | 'skipped' | 'failed'; smartLink?: string; reason?: string }> = [];
    for (const content of contents) {
      if (!content.description?.trim()) {
        results.push({ videoId: content.externalId, status: 'skipped', reason: 'no_description' });
        continue;
      }
      if (isSelfReferentialYouTubeDestination(parsedBody.data.findUrl, content.url, content.externalId)) {
        results.push({ videoId: content.externalId, status: 'skipped', reason: 'self_referential_destination' });
        continue;
      }

      let link = await prisma.smartLink.findFirst({
        where: {
          workspaceId: workspace.id,
          contentId: content.id,
          destination: parsedBody.data.findUrl,
        },
        orderBy: { createdAt: 'asc' },
      });
      if (!link) {
        try {
          await assertCanCreateSmartLink(workspace.id);
        } catch (limitError) {
          if (limitError instanceof PlanLimitError) {
            results.push({ videoId: content.externalId, status: 'failed', reason: limitError.message });
            continue;
          }
          throw limitError;
        }
        link = await prisma.smartLink.create({
          data: {
            workspaceId: workspace.id,
            contentId: content.id,
            slug: await createUniqueSmartLinkSlug(workspace.slug, content.externalId),
            destination: parsedBody.data.findUrl,
          },
        });
      }

      const trackingUrl = buildSmartLinkUrl(c, workspace.slug, link.id, content.externalId);
      const replacement = replaceDescriptionUrl(content.description, parsedBody.data.findUrl, trackingUrl, {
        matchHostname: parsedBody.data.matchHostname,
        preserveQuery: parsedBody.data.preserveQuery,
      });
      if (!replacement.changed) {
        results.push({ videoId: content.externalId, status: 'skipped', reason: 'link_not_found' });
        continue;
      }

      const accountId =
        content.contentSource?.providerAccountId ||
        content.contentSource?.credentialsJson ||
        (youtubeAccounts.length === 1 ? youtubeAccounts[0].accountId : null);
      if (!accountId) {
        results.push({ videoId: content.externalId, status: 'failed', reason: 'account_mapping_missing' });
        continue;
      }

      try {
        await zernioUpdateYouTubeVideoMetadata({
          accountId,
          videoId: content.externalId,
          title: content.title,
          description: replacement.description,
        });
        await prisma.content.update({
          where: { id: content.id },
          data: { description: replacement.description, lastSyncedAt: new Date() },
        });
        results.push({ videoId: content.externalId, status: 'updated', smartLink: trackingUrl });
      } catch (error) {
        console.error(`YouTube description update failed for ${content.externalId}:`, error);
        results.push({
          videoId: content.externalId,
          status: 'failed',
          reason: error instanceof Error ? error.message : 'provider_update_failed',
        });
      }
    }

    const found = new Set(contents.map((content) => content.externalId));
    for (const videoId of parsedBody.data.videoIds) {
      if (!found.has(videoId)) results.push({ videoId, status: 'failed', reason: 'video_not_tracked' });
    }

    const updated = results.filter((result) => result.status === 'updated').length;
    return c.json({
      success: results.every((result) => result.status !== 'failed'),
      updated,
      skipped: results.filter((result) => result.status === 'skipped').length,
      failed: results.filter((result) => result.status === 'failed').length,
      results,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('YouTube bulk description update error:', error);
    return c.json({ error: 'Failed to bulk update YouTube descriptions' }, 500);
  }
});

app.post('/api/workspaces/:workspaceId/content/:contentId/smart-link', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const contentId = c.req.param('contentId');

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

    const content = await prisma.content.findFirst({
      where: { workspaceId: workspace.id, id: contentId },
      select: {
        id: true,
        platform: true,
        externalId: true,
        title: true,
        url: true,
      },
    });
    if (!content) return c.json({ error: 'Content not found' }, 404);

    const parsedBody = createGenericSmartLinkSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsedBody.success) {
      return c.json({ error: 'Invalid SmartLink payload', issues: parsedBody.error.flatten() }, 400);
    }

    const destination = parsedBody.data.destination;
    if (content.platform === 'YOUTUBE' && isSelfReferentialYouTubeDestination(destination, content.url, content.externalId)) {
      return c.json({
        error: 'Destination must be an offer, checkout, booking, form, product, or community URL, not the same YouTube video.',
      }, 400);
    }

    let link = await prisma.smartLink.findFirst({
      where: { workspaceId: workspace.id, contentId: content.id, destination },
      orderBy: { createdAt: 'asc' },
    });

    if (!link) {
      try {
        await assertCanCreateSmartLink(workspace.id);
      } catch (limitError) {
        if (limitError instanceof PlanLimitError) {
          return c.json(
            { error: limitError.message, code: limitError.code, limit: limitError.limit, current: limitError.current },
            limitError.status,
          );
        }
        throw limitError;
      }

      link = await prisma.smartLink.create({
        data: {
          workspaceId: workspace.id,
          contentId: content.id,
          slug: await createUniqueSmartLinkSlug(workspace.slug, content.externalId || content.id),
          destination,
        },
      });
    }

    const trackingUrl = buildSmartLinkUrl(
      c,
      workspace.slug,
      link.id,
      content.platform === 'YOUTUBE' ? content.externalId : undefined,
      parsedBody.data.timestampSec,
    );

    return c.json({
      success: true,
      workspaceId: workspace.id,
      workspaceSlug: workspace.slug,
      smartLink: {
        id: link.id,
        slug: link.slug,
        destination: link.destination,
        contentId: link.contentId,
        videoId: content.platform === 'YOUTUBE' ? content.externalId : null,
        title: content.title,
        trackingUrl,
        conversionEndpoint: buildConversionUrl(c, workspace.id, link.id),
        webhookUrl: buildProviderWebhookUrl(c, workspace.slug),
        createdAt: link.createdAt.toISOString(),
        updatedAt: link.updatedAt.toISOString(),
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Content SmartLink create error:', error);
    return c.json({ error: 'Failed to create content tracking link' }, 500);
  }
});

app.get('/api/workspaces/:workspaceId/smart-links/:linkId/analytics', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const linkId = c.req.param('linkId');
  const limit = parseLimit(c.req.query('limit'), 25, 100);

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const link = await prisma.smartLink.findFirst({
      where: {
        id: linkId,
        workspaceId: workspace.id,
      },
      include: {
        content: true,
      },
    });

    if (!link) {
      return c.json({ error: 'SmartLink not found' }, 404);
    }

    let analytics = emptySmartLinkAnalytics();
    let clickhouseStatus: 'ok' | 'error' = 'ok';
    try {
      const raw = await getSmartLinkAnalytics(workspace.id, link.id, limit);
      analytics = {
        summary: {
          clicks: Number(raw.summary.clicks ?? 0),
          uniqueVisitors: Number(raw.summary.unique_visitors ?? 0),
          conversions: Number(raw.summary.conversions ?? 0),
          revenue: Number(raw.summary.revenue ?? 0),
          lastEventAt: raw.summary.last_event_at ?? null,
        },
        countries: raw.countries.map((row) => ({
          country: row.country,
          clicks: Number(row.clicks ?? 0),
          uniqueVisitors: Number(row.unique_visitors ?? 0),
          revenue: Number(row.revenue ?? 0),
        })),
        recentEvents: raw.recentEvents.map((event) => ({
          occurredAt: event.occurred_at,
          visitorId: event.visitor_id,
          eventType: event.event_type,
          country: event.country,
          userAgent: event.user_agent,
          utmSource: event.utm_source,
          utmMedium: event.utm_medium,
          utmCampaign: event.utm_campaign,
          utmContent: event.utm_content,
          revenueUsd: event.revenue_usd == null ? null : Number(event.revenue_usd),
        })),
      };
    } catch (clickhouseError) {
      clickhouseStatus = 'error';
      console.error('SmartLink analytics read failed:', clickhouseError);
    }

    return c.json({
      workspaceId: workspace.id,
      workspaceSlug: workspace.slug,
      clickhouseStatus,
      smartLink: {
        id: link.id,
        slug: link.slug,
        destination: link.destination,
        contentId: link.contentId,
        videoId: link.content?.platform === 'YOUTUBE' ? link.content.externalId : null,
        title: link.content?.title ?? null,
        trackingUrl: buildSmartLinkUrl(
          c,
          workspace.slug,
          link.id,
          link.content?.platform === 'YOUTUBE' ? link.content.externalId : undefined,
        ),
        conversionEndpoint: buildConversionUrl(c, workspace.id, link.id),
        webhookUrl: buildProviderWebhookUrl(c, workspace.slug),
        createdAt: link.createdAt.toISOString(),
        updatedAt: link.updatedAt.toISOString(),
      },
      analytics,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('SmartLink analytics API error:', error);
    return c.json({ error: 'Failed to read SmartLink analytics' }, 500);
  }
});

app.post('/api/workspaces/:workspaceId/smart-links/:linkId/conversions', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const linkId = c.req.param('linkId');

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const link = await prisma.smartLink.findFirst({
      where: {
        id: linkId,
        workspaceId: workspace.id,
      },
      include: {
        content: true,
      },
    });

    if (!link) {
      return c.json({ error: 'SmartLink not found' }, 404);
    }

    const parsedBody = conversionCaptureSchema.safeParse(await c.req.json());
    if (!parsedBody.success) {
      return c.json({
        error: 'Invalid conversion payload',
        issues: parsedBody.error.flatten(),
      }, 400);
    }

    const body = parsedBody.data;
    const cookieVid = getCookie(c, 't1o1_vid') ?? body.visitorId ?? crypto.randomUUID();
    const captured = await captureAndQueueProviderWebhook({
      workspaceId: workspace.id,
      provider: 'custom',
      userAgent: c.req.header('user-agent') ?? undefined,
      country: extractRequestCountry(c),
      payload: {
        type: body.eventType,
        id: body.externalId,
        email: body.email,
        revenueUsd: body.revenueUsd,
        currency: body.currency,
        t1o1_visitor_id: cookieVid,
        t1o1_session_id: body.sessionId,
        t1o1_workspace_id: workspace.id,
        t1o1_workspace_slug: workspace.slug,
        t1o1_smart_link_id: link.id,
        t1o1_content_id: link.contentId,
        created_at: new Date().toISOString(),
      },
    });

    if (!captured) {
      return c.json({ error: 'Could not resolve Track1on1 attribution fields for conversion' }, 422);
    }

    return c.json({
      success: true,
      jobId: captured.jobId,
      eventId: captured.analyticsEvent.event_id,
      conversionId: captured.conversion.id,
      visitorId: captured.visitorId,
      journeyId: captured.journeyId,
      provider: captured.mapped.provider,
      eventType: captured.mapped.eventType,
      revenueUsd: captured.mapped.revenueUsd ?? null,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('SmartLink conversion capture error:', error);
    return c.json({ error: 'Failed to capture conversion' }, 500);
  }
});

/**
 * Dashboard API - YouTube timestamp heatmap from ClickHouse materialized view
 */
app.get('/api/workspaces/:workspaceId/youtube/timestamps', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const videoId = c.req.query('videoId');

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const workspaceId = workspace.id;
    const rows = await getYoutubeTimestampHeatmap(workspaceId, videoId);
    const exactRows = rows.map((row) => ({
      videoId: row.video_id,
      timestampSec: row.timestamp_sec,
      minuteBucket: row.minute_bucket,
      clicks: Number(row.clicks),
      conversions: Number(row.conversions),
      revenue: Number(row.revenue),
    }));

    let estimated: Awaited<ReturnType<typeof buildYoutubeTimeline>> | null = null;
    if (videoId) {
      const content = await prisma.content.findFirst({
        where: { workspaceId, platform: 'YOUTUBE', externalId: videoId },
        select: { durationSec: true },
      });
      const totalClicks = rows.reduce((sum, row) => sum + Number(row.clicks ?? 0), 0);
      if (content?.durationSec) {
        estimated = await buildYoutubeTimeline({
          workspaceId,
          videoId,
          durationSec: content.durationSec,
          totalContentClicks: totalClicks,
        });
      }
    }

    return c.json({
      workspaceId,
      workspaceSlug: workspace.slug,
      videoId: videoId ?? null,
      timestamps: exactRows,
      estimated,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('YouTube timestamp heatmap API error:', error);
    return c.json({
      error: 'ClickHouse unavailable',
      message: 'YouTube timestamp heatmap data cannot be read until ClickHouse is reachable.',
    }, 503);
  }
});

/**
 * Capture endpoint for YouTube timestamp clicks.
 * Intended for the Chrome extension, embedded player overlay, or timestamp-aware SmartLinks.
 */
app.post('/api/workspaces/:workspaceId/youtube/timestamp-click', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const parsedBody = youtubeTimestampClickSchema.safeParse(await c.req.json());

    if (!parsedBody.success) {
      return c.json({
        error: 'Invalid timestamp click payload',
        issues: parsedBody.error.flatten(),
      }, 400);
    }

    const body = parsedBody.data;
    const workspaceId = workspace.id;
    const cookieVid = getCookie(c, 't1o1_vid') ?? body.visitorId ?? crypto.randomUUID();
    const country = extractRequestCountry(c);

    // Honor DNT / GPC / opt-out / EU-consent and drop bots, like the other
    // tracking endpoints.
    const privacy = await shouldTrackRequest(c, workspaceId, { visitorId: cookieVid }, { country });
    if (!privacy.track || isBotUserAgent(c.req.header('user-agent'))) {
      return c.json({ success: true, tracked: false, reason: privacy.reason ?? 'bot' });
    }

    const canonicalVid = await resolveIdentity(workspaceId, [
      { type: 'COOKIE', value: cookieVid },
    ]);

    setCookie(c, 't1o1_vid', cookieVid, trackingCookieOptions());

    const timestampEvent: ClickHouseAnalyticsEvent = {
      event_id: crypto.randomUUID(),
      workspace_id: workspaceId,
      visitor_id: canonicalVid,
      session_id: toUuid(body.sessionId),
      journey_id: crypto.randomUUID(),
      content_id: body.contentId,
      smart_link_id: body.smartLinkId,
      event_type: 'video_timestamp_click',
      platform: 'youtube',
      video_id: body.videoId,
      timestamp_sec: Math.floor(body.timestampSec),
      revenue_usd: body.revenueUsd,
      user_agent: c.req.header('user-agent') ?? undefined,
      country,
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
 * DM Webhook Handler - comment-to-DM trigger for Instagram/X/Reddit/LinkedIn.
 */
/**
 * Inbound Zernio webhook (PUBLIC — verified by HMAC signature, not auth guard).
 * Turns social comments/DMs/lead-gen submissions on connected accounts into
 * Track1on1 lead profiles. Reads the raw body so the signature matches, and
 * dedupes on the event id via WebhookEvent.
 */
app.post('/webhooks/zernio', async (c) => {
  const read = await readWebhookRequest(c.req as any);
  if (!read.ok) {
    return c.json({ error: read.error ?? 'Invalid webhook body' }, (read.status ?? 400) as any);
  }
  const rawBody = read.rawBody ?? '';
  const signature = c.req.header('x-zernio-signature') ?? c.req.header('x-late-signature');

  if (config.NODE_ENV === 'production' || config.ZERNIO_WEBHOOK_SECRET) {
    if (!verifyZernioSignature(rawBody, signature)) {
      return c.json({ error: 'Invalid or missing Zernio signature' }, 401);
    }
  }

  const event = read.payload as any;
  if (!event || typeof event !== 'object') return c.json({ error: 'Invalid JSON' }, 400);

  const eventId: string | undefined =
    event?.id ?? c.req.header('x-zernio-event-id') ?? c.req.header('x-late-event-id');

  try {
    const result = await applyZernioInboxEvent(event);

    // Idempotency + audit: record the event once we know the workspace.
    if (result.workspaceId && eventId) {
      try {
        await prisma.webhookEvent.create({
          data: {
            workspaceId: result.workspaceId,
            provider: 'zernio',
            providerEventId: eventId,
            status: result.handled ? 'processed' : 'received',
            payload: event,
            processedAt: new Date(),
          },
        });
      } catch {
        // Unique violation = duplicate delivery; safe to ignore.
        return c.json({ received: true, duplicate: true });
      }
    }

    return c.json({ received: true, handled: result.handled, reason: result.reason });
  } catch (error) {
    console.error('Zernio webhook error:', error);
    return c.json({ error: 'Failed to process Zernio webhook' }, 500);
  }
});

app.post('/webhooks/:platform/comment', async (c) => {
  const authError = getServiceAuthError(c);
  if (authError) return authError;

  const platformParam = c.req.param('platform').toLowerCase();
  const allowed = ['instagram', 'twitter', 'reddit', 'linkedin'] as const;
  if (!(allowed as readonly string[]).includes(platformParam)) {
    return c.json({ error: `Unsupported DM platform: ${platformParam}` }, 400);
  }
  const platform = platformParam as (typeof allowed)[number];

  try {
    const body = await c.req.json() as any;
    const { workspaceId, commenterId, commenterUsername, commentText, postId } = body;

    if (!workspaceId || !commenterId || !commentText || !postId) {
      return c.json({ error: 'Missing required parameters' }, 400);
    }

    // Plan-based queue priority: higher tiers get faster DM processing.
    const plan = await getWorkspacePlan(workspaceId);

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
      { removeOnComplete: true, priority: plan.queuePriority }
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
 * Platform-level Stripe Connect webhook.
 * Stripe sends connected account events here with event.account = acct_...
 * Track1on1 uses that account id to find the creator workspace and then runs
 * the same attribution pipeline as manual per-workspace provider webhooks.
 */
app.post('/webhooks/stripe/connect', handleStripeConnectWebhook);

/**
 * Pipedream Connect webhooks.
 *
 * `/connect` receives account lifecycle events from the Connect token's
 * webhook_uri. `/events/:workspaceId/:provider` receives real provider events
 * emitted by deployed Pipedream triggers and routes them through the same
 * attribution pipeline as direct provider webhooks.
 */
app.post('/webhooks/pipedream/connect', handlePipedreamConnectWebhook);
app.post('/webhooks/pipedream/events', handlePipedreamEventsWebhook);
app.post('/webhooks/pipedream/events/:workspaceId/:provider', handlePipedreamEventsWebhook);
app.post('/webhooks/pipedream', handlePipedreamConnectWebhook);

/**
 * Provider conversion webhooks.
 * Configure tools to POST here, e.g. /webhooks/:workspaceSlug/stripe or
 * /webhooks/:workspaceSlug/calendly. The checkout/form/booking payload must carry
 * Track1on1 fields from the SmartLink redirect URL:
 * t1o1_smart_link_id, t1o1_content_id, t1o1_visitor_id.
 */
app.post('/webhooks/:workspaceId/:provider', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const providerParam = c.req.param('provider').toLowerCase();

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
    if (!isWebhookProvider(providerParam)) {
      return c.json({ error: `Unsupported webhook provider: ${providerParam}` }, 400);
    }

    const integrationConnection = await prisma.integrationConnection.findUnique({
      where: {
        workspaceId_provider: {
          workspaceId: workspace.id,
          provider: providerParam,
        },
      },
    });

    // Parse by content-type: JSON, x-www-form-urlencoded (ActiveCampaign et al.),
    // or multipart/form-data. Enforces the body-size limit too.
    const read = await readWebhookRequest(c.req as any);
    if (!read.ok) {
      return c.json({ error: read.error ?? 'Invalid webhook body' }, (read.status ?? 400) as any);
    }
    const payload = read.payload;
    if (!payload || typeof payload !== 'object') {
      return c.json({ error: 'Empty webhook payload' }, 400);
    }

    const signature = await verifyWebhookSignature({
      workspaceId: workspace.id,
      provider: providerParam,
      rawBody: read.rawBody ?? '',
      bearerToken: getWebhookBearerToken(c),
      signable: read.signable,
      stripeSignature: c.req.header('stripe-signature') ?? undefined,
      genericSignature:
        c.req.header('x-t1o1-signature') ??
        c.req.header('x-webhook-signature') ??
        c.req.header('x-hub-signature-256') ??
        undefined,
      standardWebhooksId: c.req.header('webhook-id') ?? undefined,
      standardWebhooksTimestamp: c.req.header('webhook-timestamp') ?? undefined,
      standardWebhooksSignature: c.req.header('webhook-signature') ?? undefined,
      clickfunnelsSignature: c.req.header('x-webhook-clickfunnels-signature') ?? undefined,
      clickfunnelsTimestamp: c.req.header('x-webhook-clickfunnels-timestamp') ?? undefined,
      closeSignature: c.req.header('close-sig-hash') ?? undefined,
      closeTimestamp: c.req.header('close-sig-timestamp') ?? undefined,
      ghlSignature: c.req.header('x-ghl-signature') ?? undefined,
      hubspotSignature: c.req.header('x-hubspot-signature-v3') ?? undefined,
      hubspotTimestamp: c.req.header('x-hubspot-request-timestamp') ?? undefined,
      calendlySignature: c.req.header('calendly-webhook-signature') ?? undefined,
      calSignature: c.req.header('x-cal-signature-256') ?? undefined,
      typeformSignature: c.req.header('typeform-signature') ?? undefined,
      tallySignature: c.req.header('tally-signature') ?? undefined,
      requestMethod: c.req.method,
      requestUri: c.req.url,
    });
    if (!signature.ok) {
      const reason = 'reason' in signature ? signature.reason : undefined;
      if (reason === 'unsignable_body') {
        return c.json(
          { error: 'Signed webhooks must be sent as JSON or x-www-form-urlencoded, not multipart/form-data', code: 'unsignable_body' },
          415,
        );
      }
      if (reason === 'no_secret_configured') {
        return c.json(
          {
            error: 'No signing secret is configured for this provider. Configure one before sending webhooks.',
            code: 'no_secret_configured',
            hint: `POST /api/workspaces/${workspace.id}/integrations/secrets with { provider: "${providerParam}", signingSecret }.`,
          },
          401,
        );
      }
      return c.json({ error: 'Invalid webhook signature', code: 'invalid_signature' }, 401);
    }

    const fallbackEventId = read.rawBody
      ? `body:${crypto.createHash('sha256').update(read.rawBody).digest('hex')}`
      : undefined;

    const result = await processProviderWebhook({
      workspaceId: workspace.id,
      provider: providerParam,
      payload,
      userAgent: c.req.header('user-agent') ?? undefined,
      country: extractRequestCountry(c),
      fallbackEventId,
      providerAccountId: integrationConnection?.providerAccountId ?? null,
    });

    const now = new Date();

    if ('duplicate' in result) {
      if (integrationConnection) {
        await prisma.integrationConnection.update({
          where: { id: integrationConnection.id },
          data: {
            lastEventAt: now,
            lastWebhookProviderEventId: result.providerEventId ?? null,
          },
        });
      }
      return c.json({
        success: true,
        duplicate: true,
        webhookEventId: result.webhookEvent.id,
        provider: providerParam,
        providerEventId: result.providerEventId,
        timestamp: new Date().toISOString(),
      });
    }

    if ('failed' in result) {
      if (integrationConnection) {
        await prisma.integrationConnection.update({
          where: { id: integrationConnection.id },
          data: {
            integrationState: 'ERROR',
            lastEventAt: now,
            lastErrorAt: now,
            lastErrorMessage: 'Could not resolve Track1on1 attribution fields from webhook payload',
            lastWebhookProviderEventId: result.providerEventId ?? null,
          },
        });
      }
      return c.json({
        error: 'Could not resolve Track1on1 attribution fields from webhook payload',
        hint: 'Include t1o1_smart_link_id, t1o1_content_id, t1o1_visitor_id, or buyer email in provider metadata/custom fields.',
        webhookEventId: result.webhookEvent.id,
      }, 422);
    }

    const { captured } = result;
    if (integrationConnection) {
      await prisma.integrationConnection.update({
        where: { id: integrationConnection.id },
        data: {
          setupStatus: integrationConnection.setupStatus === 'configured' ? undefined : 'configured',
          integrationState: 'ACTIVE',
          firstEventAt: integrationConnection.firstEventAt ?? now,
          lastEventAt: now,
          lastSuccessfulEventAt: now,
          lastErrorAt: null,
          lastErrorMessage: null,
          lastWebhookProviderEventId: result.providerEventId ?? null,
        },
      });
    }

    return c.json({
      success: true,
      webhookEventId: result.webhookEvent.id,
      providerEventId: result.providerEventId ?? null,
      provider: captured.mapped.provider,
      providerEventType: captured.mapped.providerEventType,
      eventType: captured.mapped.eventType,
      conversionId: captured.conversion.id,
      visitorId: captured.visitorId,
      journeyId: captured.journeyId,
      smartLinkId: captured.mapped.smartLinkId ?? null,
      contentId: captured.mapped.contentId ?? null,
      revenueUsd: captured.mapped.revenueUsd ?? null,
      jobId: captured.jobId,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Provider webhook attribution error:', error);
    return c.json({ error: 'Failed to capture provider webhook' }, 500);
  }
});

app.get('/webhooks/:workspaceId/:provider', async (c) => {
  const providerParam = c.req.param('provider').toLowerCase();
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const workspace = await resolveWorkspaceId(workspaceIdOrSlug);

  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  if (!isWebhookProvider(providerParam)) {
    return c.json({ error: `Unsupported webhook provider: ${providerParam}` }, 400);
  }

  return c.json({
    status: 'ok',
    message: 'This is a webhook endpoint. Configure the provider to POST JSON here; opening it in a browser only shows this check.',
    provider: providerParam,
    workspaceSlug: workspace.slug,
    method: 'POST',
    requiredAttribution: ['t1o1_smart_link_id or t1o1_content_id'],
  });
});

app.get('/api/workspaces/:workspaceId/integrations/:provider/connect', async (c) => {
  const provider = c.req.param('provider').toLowerCase();
  if (!isNativeOAuthProvider(provider)) {
    return c.json({ error: `Native OAuth is not available for ${provider}` }, 400);
  }

  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const providerConfig = NATIVE_OAUTH_CONFIGS[provider];
  const runtimeConfig = await requireOAuthRuntimeConfig(c, providerConfig, workspace.id);
  if (!runtimeConfig) {
    const requiredEnv = [providerConfig.clientIdEnv, providerConfig.clientSecretEnv].filter(Boolean);
    return c.json({
      error: `${providerConfig.label} OAuth is not configured`,
      requiredEnv,
      setupRequired: providerConfig.tenantCredentialProvider === 'workspace_secret',
    }, 503);
  }

  const authorizeUrl = providerConfig.authorizeUrl.replace('{school_id}', encodeURIComponent(runtimeConfig.schoolId ?? ''));
  const url = new URL(authorizeUrl);
  const codeVerifier = providerConfig.pkce ? createPkceVerifier() : undefined;
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', runtimeConfig.clientId);
  url.searchParams.set('redirect_uri', runtimeConfig.redirectUri);
  url.searchParams.set('state', createOAuthState(workspace.id, provider, codeVerifier ? { codeVerifier } : {}));
  if (codeVerifier) {
    url.searchParams.set('code_challenge', pkceChallenge(codeVerifier));
    url.searchParams.set('code_challenge_method', 'S256');
  }
  if (providerConfig.scopes.length > 0) {
    url.searchParams.set(
      providerConfig.requiredScopesParam ?? providerConfig.scopeParam ?? 'scope',
      providerConfig.scopes.join(providerConfig.scopeSeparator ?? ' '),
    );
  }
  for (const [key, value] of Object.entries(providerConfig.extraAuthorizeParams ?? {})) {
    url.searchParams.set(key, value);
  }

  return c.json({ provider, url: url.toString(), redirectUri: runtimeConfig.redirectUri });
});

app.get('/api/workspaces/:workspaceId/integrations/:provider/pipedream/connect', async (c) => {
  const provider = c.req.param('provider').toLowerCase();
  if (!isPipedreamProvider(provider)) {
    return c.json({
      error: `Account connection is not available for ${provider}`,
      reason: 'Provider is not mapped to a supported integration connector.',
      unsupported: true,
    }, 400);
  }
  if (!isPipedreamConfigured()) {
    return c.json({
      error: 'Account connections are not configured',
      requiredEnv: ['PIPEDREAM_CLIENT_ID', 'PIPEDREAM_CLIENT_SECRET', 'PIPEDREAM_PROJECT_ID'],
    }, 503);
  }

  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const providerConfig = PIPEDREAM_PROVIDER_CONFIGS[provider];
  const successUrl = c.req.query('successUrl') ?? c.req.query('returnTo') ?? config.PUBLIC_APP_URL ?? undefined;
  const webhookUrl = new URL('/webhooks/pipedream/connect', getConfiguredTrackingOrigin(getRequestOrigin(c))).toString();
  try {
    await ensurePipedreamProjectWebhook(webhookUrl);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not configure account connection webhook';
    return c.json({
      error: 'Account connection webhook is not ready',
      details: message,
    }, 502);
  }

  const response = await fetch(`${pipedreamHost()}/v1/connect/${encodeURIComponent(config.PIPEDREAM_PROJECT_ID ?? '')}/tokens`, {
    method: 'POST',
    headers: await pipedreamHeaders(),
    body: JSON.stringify({
      external_user_id: pipedreamExternalUserId(workspace.id),
      scope: 'connect:*',
      webhook_uri: webhookUrl,
      ...(successUrl ? { success_redirect_uri: successUrl, error_redirect_uri: successUrl } : {}),
    }),
  });

  const body = await response.json().catch(() => ({})) as {
    token?: string;
    connect_link_url?: string;
    expires_at?: string;
    error?: string;
  };
  if (!response.ok || !body.token || !body.connect_link_url) {
    return c.json({
      error: body.error ?? `Could not create account connection token (${response.status})`,
      details: body.error ?? null,
    }, response.status === 401 ? 503 : 502);
  }

  const connectUrl = new URL(body.connect_link_url);
  connectUrl.searchParams.set('app', providerConfig.pipedreamAppSlug);
  const readiness = pipedreamConnectReadiness();
  const connectMetadata = {
    ...pipedreamPublicMetadata(providerConfig),
    pipedreamExternalUserId: pipedreamExternalUserId(workspace.id),
    pipedreamConnectToken: body.token,
    pipedreamConnectTokenExpiresAt: body.expires_at ?? null,
    pipedreamConnectWebhookUrl: webhookUrl,
    pipedreamEventWebhookUrl: buildPipedreamEventsWebhookUrl(c, workspace.id, providerConfig.provider),
    pipedreamEnvironment: config.PIPEDREAM_ENVIRONMENT,
    pipedreamConnectReadiness: readiness,
  };

  await prisma.integrationConnection.upsert({
    where: { workspaceId_provider: { workspaceId: workspace.id, provider: providerConfig.provider } },
    update: {
      providerAccountId: null,
      providerAccountName: providerConfig.label,
      status: 'pending',
      setupStatus: 'pending',
      setupError: 'Connection link created. Finish connecting the account, then sync the connection.',
      integrationState: 'DISCONNECTED',
      triggerDeploymentStatus: null,
      lastErrorAt: null,
      lastErrorMessage: null,
      metadata: toPrismaJson(connectMetadata),
      disconnectedAt: null,
    },
    create: {
      workspaceId: workspace.id,
      provider: providerConfig.provider,
      providerAccountId: null,
      providerAccountName: providerConfig.label,
      status: 'pending',
      setupStatus: 'pending',
      setupError: 'Connection link created. Finish connecting the account, then sync the connection.',
      integrationState: 'DISCONNECTED',
      metadata: toPrismaJson(connectMetadata),
    },
  });

  return c.json({
    provider: providerConfig.provider,
    via: 'pipedream',
    pipedreamAppSlug: providerConfig.pipedreamAppSlug,
    authMode: providerConfig.authMode,
    token: body.token,
    url: connectUrl.toString(),
    expiresAt: body.expires_at ?? null,
    externalUserId: pipedreamExternalUserId(workspace.id),
    connectWebhookUrl: webhookUrl,
    eventWebhookUrl: buildPipedreamEventsWebhookUrl(c, workspace.id, providerConfig.provider),
    readiness,
    note: providerConfig.launchNote,
  });
});

app.post('/api/workspaces/:workspaceId/integrations/:provider/pipedream/sync', async (c) => {
  const provider = c.req.param('provider').toLowerCase();
  if (!isPipedreamProvider(provider)) {
    return c.json({
      error: `Account connection is not available for ${provider}`,
      reason: 'Provider is not mapped to a supported integration connector.',
      unsupported: true,
    }, 400);
  }
  if (!isPipedreamConfigured()) {
    return c.json({ error: 'Account connections are not configured', requiredEnv: ['PIPEDREAM_CLIENT_ID', 'PIPEDREAM_CLIENT_SECRET', 'PIPEDREAM_PROJECT_ID'] }, 503);
  }

  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const providerConfig = PIPEDREAM_PROVIDER_CONFIGS[provider];
  try {
    const accounts = await fetchPipedreamAccountsForWorkspace(workspace.id, providerConfig);
    const matching = accounts.find((account) => account.app?.name_slug === providerConfig.pipedreamAppSlug) ?? accounts[0];

    if (!matching) {
      return c.json({
        connected: false,
        provider: providerConfig.provider,
        pipedreamAppSlug: providerConfig.pipedreamAppSlug,
        message: 'No completed account connection found yet. Finish connecting the account first.',
      }, 404);
    }

    const saved = await upsertPipedreamConnection(c, workspace.id, workspace.slug, providerConfig, matching);
    const metadata = connectionMetadata(saved.metadata);
    return c.json({
      connected: saved.status === 'connected',
      activated: saved.integrationState === 'ACTIVE',
      provider: saved.provider,
      status: saved.status,
      integrationState: saved.integrationState,
      triggerDeploymentStatus: saved.triggerDeploymentStatus,
      setupStatus: saved.setupStatus,
      setupError: saved.setupError,
      connectionId: saved.providerAccountId,
      eventWebhookUrl: typeof metadata.pipedreamEventWebhookUrl === 'string' ? metadata.pipedreamEventWebhookUrl : null,
      triggers: publicPipedreamTriggerSummary(metadata),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Connection sync failed',
    }, 502);
  }
});

app.get('/api/workspaces/:workspaceId/integrations/:provider/pipedream/diagnostics', async (c) => {
  const provider = c.req.param('provider').toLowerCase();
  if (!isPipedreamProvider(provider)) {
    return c.json({
      error: `Account connection is not available for ${provider}`,
      unsupported: true,
    }, 400);
  }

  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const providerConfig = PIPEDREAM_PROVIDER_CONFIGS[provider];
  const readiness = pipedreamConnectReadiness();
  const connection = await prisma.integrationConnection.findUnique({
    where: { workspaceId_provider: { workspaceId: workspace.id, provider: providerConfig.provider } },
    select: {
      providerAccountId: true,
      providerAccountName: true,
      status: true,
      setupStatus: true,
      setupError: true,
      integrationState: true,
      triggerDeploymentStatus: true,
      firstEventAt: true,
      lastEventAt: true,
      lastSuccessfulEventAt: true,
      lastErrorAt: true,
      lastErrorMessage: true,
      providerWebhookId: true,
      metadata: true,
      lastSetupAt: true,
    },
  });
  const metadata = connectionMetadata(connection?.metadata);
  const triggerConfigs = getConfiguredPipedreamTriggerConfigs(providerConfig, metadata);
  const accountId = typeof metadata.pipedreamAccountId === 'string' && metadata.pipedreamAccountId.trim()
    ? metadata.pipedreamAccountId
    : null;
  let accountLookup: { ok: boolean; count: number; error: string | null } | null = null;
  if (readiness.configured) {
    try {
      const accounts = await fetchPipedreamAccountsForWorkspace(workspace.id, providerConfig);
      accountLookup = { ok: true, count: accounts.length, error: null };
    } catch (error) {
      accountLookup = { ok: false, count: 0, error: error instanceof Error ? error.message : 'Account lookup failed' };
    }
  }

  return c.json({
    provider: providerConfig.provider,
    pipedreamAppSlug: providerConfig.pipedreamAppSlug,
    readiness,
    docsBackedExpectation: readiness.internalTestingOnly
      ? 'Development mode is valid for internal testing, but testers may need to be signed in to pipedream.com in the same browser.'
      : 'Production mode should show only provider OAuth to external users.',
    connection: connection
      ? {
          providerAccountId: connection.providerAccountId,
          providerAccountName: connection.providerAccountName,
          status: connection.status,
          setupStatus: connection.setupStatus,
          setupError: connection.setupError,
          integrationState: connection.integrationState,
          triggerDeploymentStatus: connection.triggerDeploymentStatus,
          activated: connection.integrationState === 'ACTIVE',
          firstEventAt: connection.firstEventAt?.toISOString() ?? null,
          lastEventAt: connection.lastEventAt?.toISOString() ?? null,
          lastSuccessfulEventAt: connection.lastSuccessfulEventAt?.toISOString() ?? null,
          lastErrorAt: connection.lastErrorAt?.toISOString() ?? null,
          lastErrorMessage: connection.lastErrorMessage,
          providerWebhookId: connection.providerWebhookId,
          lastSetupAt: connection.lastSetupAt?.toISOString() ?? null,
        }
      : null,
    accountLookup,
    triggerPlan: {
      configuredTriggerCount: triggerConfigs.length,
      triggerIds: triggerConfigs.map((trigger) => trigger.id),
      blocked: Boolean(providerConfig.blocked && triggerConfigs.length === 0),
      blockedReason: providerConfig.blocked?.reason ?? null,
      providerEventDelivery: providerConfig.providerEventDelivery ?? null,
      providerWebhookEndpoint: buildConnectedProviderWebhookUrl(c, workspace.slug, providerConfig.provider as WebhookProvider),
      providerWebhookSetup: buildProviderWebhookSetup(c, workspace.slug, providerConfig.providerWebhookSetup),
      providerWebhookSetupStatus: typeof metadata.providerWebhookSetupStatus === 'string' ? metadata.providerWebhookSetupStatus : null,
      providerWebhookSetupMessage: typeof metadata.providerWebhookSetupMessage === 'string' ? metadata.providerWebhookSetupMessage : null,
      clickfunnelsWorkspaceOptions: Array.isArray(metadata.clickfunnelsWorkspaceOptions) ? metadata.clickfunnelsWorkspaceOptions : [],
      requiresConnectedAccountForDeploy: Boolean(providerConfig.appPropName),
      connectedAccountIdPresent: Boolean(accountId),
      resourceBackedTriggers: triggerConfigs
        .filter((trigger) => Boolean(trigger.resource))
        .map((trigger) => ({
          id: trigger.id,
          resourceProvider: trigger.resource?.provider,
          propName: trigger.resource?.propName,
          label: trigger.resource?.label,
        })),
    },
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/workspaces/:workspaceId/integrations/:provider/nango/connect', async (c) => {
  return c.redirect(`/api/workspaces/${encodeURIComponent(c.req.param('workspaceId'))}/integrations/${encodeURIComponent(c.req.param('provider'))}/pipedream/connect`);
});

app.post('/api/workspaces/:workspaceId/integrations/:provider/nango/sync', async (c) => {
  return c.json({
    error: 'This legacy sync endpoint has been replaced.',
    nextEndpoint: `/api/workspaces/${c.req.param('workspaceId')}/integrations/${c.req.param('provider')}/pipedream/sync`,
  }, 410);
});

app.post('/api/workspaces/:workspaceId/integrations/teachable/oauth-setup', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const parsed = z
    .object({
      schoolId: z.string().trim().min(1).max(80),
      clientId: z.string().trim().min(1).max(255),
      clientSecret: z.string().trim().min(1).max(1024),
    })
    .safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: 'schoolId, clientId and clientSecret are required', issues: parsed.error.flatten() }, 400);
  }

  await prisma.integrationConnection.upsert({
    where: { workspaceId_provider: { workspaceId: workspace.id, provider: 'teachable' } },
    update: {
      providerAccountId: parsed.data.schoolId,
      providerAccountName: `School ${parsed.data.schoolId}`,
      accessToken: encryptSecret(parsed.data.clientSecret),
      refreshToken: null,
      tokenType: null,
      scope: null,
      status: 'pending',
      setupStatus: 'manual_required',
      setupError: 'Teachable OAuth credentials saved. Click Connect to authorize this school.',
      metadata: toPrismaJson({ schoolId: parsed.data.schoolId, clientId: parsed.data.clientId }),
      disconnectedAt: null,
    },
    create: {
      workspaceId: workspace.id,
      provider: 'teachable',
      providerAccountId: parsed.data.schoolId,
      providerAccountName: `School ${parsed.data.schoolId}`,
      accessToken: encryptSecret(parsed.data.clientSecret),
      status: 'pending',
      setupStatus: 'manual_required',
      setupError: 'Teachable OAuth credentials saved. Click Connect to authorize this school.',
      metadata: toPrismaJson({ schoolId: parsed.data.schoolId, clientId: parsed.data.clientId }),
    },
  });

  return c.json({ success: true, provider: 'teachable', schoolId: parsed.data.schoolId });
});

app.get('/api/integrations/:provider/callback', async (c) => {
  const provider = c.req.param('provider').toLowerCase();
  if (!isNativeOAuthProvider(provider)) {
    return c.html('<script>window.close();</script><p>Unsupported OAuth provider.</p>', 400);
  }

  const providerConfig = NATIVE_OAUTH_CONFIGS[provider];
  const error = c.req.query('error');
  const errorDescription = c.req.query('error_description');
  if (error) {
    return c.html(`<script>window.close();</script><p>${providerConfig.label} connection failed: ${errorDescription ?? error}</p>`, 400);
  }

  const code = c.req.query('code');
  const state = parseOAuthState(c.req.query('state') ?? null, provider);
  if (!code || !state) {
    return c.html(`<script>window.close();</script><p>Invalid ${providerConfig.label} OAuth callback.</p>`, 400);
  }

  const runtimeConfig = await requireOAuthRuntimeConfig(c, providerConfig, state.workspaceId);
  if (!runtimeConfig) {
    return c.html(`<script>window.close();</script><p>${providerConfig.label} OAuth is not configured.</p>`, 503);
  }

  const tokenPayload: Record<string, string> = {
    grant_type: 'authorization_code',
    code,
    redirect_uri: runtimeConfig.redirectUri,
  };
  if (providerConfig.pkce && state.codeVerifier) {
    tokenPayload.code_verifier = state.codeVerifier;
  }
  const headers: Record<string, string> = {
    'Content-Type': providerConfig.tokenContentType === 'json' ? 'application/json' : 'application/x-www-form-urlencoded',
  };
  if (providerConfig.authStyle === 'basic') {
    headers.Authorization = `Basic ${Buffer.from(`${runtimeConfig.clientId}:${runtimeConfig.clientSecret}`).toString('base64')}`;
  } else {
    tokenPayload.client_id = runtimeConfig.clientId;
    if (!providerConfig.pkce || provider === 'teachable') {
      tokenPayload.client_secret = runtimeConfig.clientSecret;
    }
  }

  const tokenRes = await fetch(providerConfig.tokenUrl, {
    method: 'POST',
    headers,
    body: providerConfig.tokenContentType === 'json' ? JSON.stringify(tokenPayload) : new URLSearchParams(tokenPayload),
  });

  const tokenBody = await tokenRes.json().catch(() => ({})) as Record<string, unknown>;
  if (!tokenRes.ok) {
    console.error(`${providerConfig.label} OAuth token exchange failed:`, tokenBody);
    return c.html(`<script>window.close();</script><p>${providerConfig.label} connection failed during token exchange.</p>`, 502);
  }

  const accessToken = typeof tokenBody.access_token === 'string' ? tokenBody.access_token : null;
  const refreshToken = typeof tokenBody.refresh_token === 'string' ? tokenBody.refresh_token : null;
  let enrichedTokenBody = tokenBody;
  if (accessToken && providerConfig.userInfoUrl) {
    const userInfoRes = await fetch(providerConfig.userInfoUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const userInfo = await userInfoRes.json().catch(() => ({})) as Record<string, unknown>;
    if (userInfoRes.ok) {
      enrichedTokenBody = { ...tokenBody, userinfo: userInfo };
    }
  }
  const providerAccountId = firstStringByPath(enrichedTokenBody, providerConfig.accountIdKeys);
  const providerAccountName = firstStringByPath(enrichedTokenBody, providerConfig.accountNameKeys ?? []);
  if (!accessToken || !providerAccountId) {
    return c.html(`<script>window.close();</script><p>${providerConfig.label} did not return the expected account credentials.</p>`, 502);
  }
  if (providerConfig.tenantCredentialProvider === 'workspace_secret') {
    enrichedTokenBody = {
      ...enrichedTokenBody,
      oauthSetup: {
        schoolId: runtimeConfig.schoolId,
        clientId: runtimeConfig.clientId,
        clientSecret: runtimeConfig.clientSecret,
    },
  };
}

  const workspace = await prisma.workspace.findUnique({
    where: { id: state.workspaceId },
    select: { slug: true },
  });
  if (!workspace) {
    return c.html('<script>window.close();</script><p>Workspace no longer exists.</p>', 404);
  }

  const webhookEndpointUrl = buildConnectedProviderWebhookUrl(c, workspace.slug, provider as WebhookProvider);
  const setupResult = await configureConnectedIntegration({
    workspaceId: state.workspaceId,
    workspaceSlug: workspace.slug,
    provider,
    accessToken,
    webhookUrl: webhookEndpointUrl,
  });

  await prisma.integrationConnection.upsert({
    where: {
      workspaceId_provider: {
        workspaceId: state.workspaceId,
        provider,
      },
    },
    update: {
      providerAccountId,
      providerAccountName,
      accessToken: encryptSecret(accessToken),
      refreshToken: refreshToken ? encryptSecret(refreshToken) : null,
      tokenType: typeof tokenBody.token_type === 'string' ? tokenBody.token_type : null,
      scope: typeof tokenBody.scope === 'string' ? tokenBody.scope : null,
      status: 'connected',
      setupStatus: setupResult.setupStatus,
      setupError: setupResult.setupError ?? null,
      integrationState: integrationStateFromSetup('connected', setupResult.setupStatus),
      triggerDeploymentStatus: setupResult.setupStatus === 'configured' ? 'deployed' : setupResult.setupStatus,
      lastErrorAt: setupResult.setupStatus === 'failed' ? new Date() : null,
      lastErrorMessage: setupResult.setupStatus === 'failed' ? setupResult.setupError ?? null : null,
      webhookEndpointUrl,
      providerWebhookId: setupResult.providerWebhookId ?? null,
      lastSetupAt: new Date(),
      metadata: toPrismaJson(enrichedTokenBody),
      connectedAt: new Date(),
      disconnectedAt: null,
    },
    create: {
      workspaceId: state.workspaceId,
      provider,
      providerAccountId,
      providerAccountName,
      accessToken: encryptSecret(accessToken),
      refreshToken: refreshToken ? encryptSecret(refreshToken) : null,
      tokenType: typeof tokenBody.token_type === 'string' ? tokenBody.token_type : null,
      scope: typeof tokenBody.scope === 'string' ? tokenBody.scope : null,
      status: 'connected',
      setupStatus: setupResult.setupStatus,
      setupError: setupResult.setupError ?? null,
      integrationState: integrationStateFromSetup('connected', setupResult.setupStatus),
      triggerDeploymentStatus: setupResult.setupStatus === 'configured' ? 'deployed' : setupResult.setupStatus,
      lastErrorAt: setupResult.setupStatus === 'failed' ? new Date() : null,
      lastErrorMessage: setupResult.setupStatus === 'failed' ? setupResult.setupError ?? null : null,
      webhookEndpointUrl,
      providerWebhookId: setupResult.providerWebhookId ?? null,
      lastSetupAt: new Date(),
      metadata: toPrismaJson(enrichedTokenBody),
    },
  });

  return c.html(`
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: 't1o1:integration-connected', provider: '${provider}' }, '*');
      }
      window.close();
    </script>
    <p>${providerConfig.label} connected. You can close this window.</p>
  `);
});

app.delete('/api/workspaces/:workspaceId/integrations/:provider/connection', async (c) => {
  const provider = c.req.param('provider').toLowerCase();
  if (!isNativeOAuthProvider(provider)) {
    return c.json({ error: `Native OAuth is not available for ${provider}` }, 400);
  }

  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  // YouTube/Google requires programmatic token revocation + scheduled data purge.
  if (provider === 'youtube') {
    const result = await disconnectYouTube(workspace.id);
    return c.json({
      success: true,
      provider,
      tokenRevoked: result.tokenRevoked,
      revokeStatus: result.revokeStatus,
      sourcesMarked: result.sourcesMarked,
      purgeWithinDays: config.YOUTUBE_DISCONNECT_PURGE_DAYS,
      timestamp: new Date().toISOString(),
    });
  }

  await prisma.integrationConnection.updateMany({
    where: { workspaceId: workspace.id, provider },
    data: {
      status: 'disconnected',
      integrationState: 'DISCONNECTED',
      triggerDeploymentStatus: null,
      disconnectedAt: new Date(),
    },
  });

  return c.json({ success: true, provider, timestamp: new Date().toISOString() });
});

app.delete('/api/workspaces/:workspaceId/integrations/:provider/pipedream/connection', async (c) => {
  const provider = c.req.param('provider').toLowerCase();
  if (!isPipedreamProvider(provider)) {
    return c.json({ error: `Account connection is not available for ${provider}` }, 400);
  }

  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const providerConfig = PIPEDREAM_PROVIDER_CONFIGS[provider];
  const existing = await prisma.integrationConnection.findUnique({
    where: { workspaceId_provider: { workspaceId: workspace.id, provider: providerConfig.provider } },
    select: { providerAccountId: true, metadata: true },
  });
  const metadata = connectionMetadata(existing?.metadata);
  const rawAccountId = metadata.pipedreamAccountId;
  const accountId = typeof rawAccountId === 'string' && rawAccountId.trim()
    ? rawAccountId
    : existing?.providerAccountId;

  let pipedreamDeleted = false;
  if (isPipedreamConfigured() && accountId && accountId.startsWith('apn_')) {
    const pdRes = await fetch(`${pipedreamHost()}/v1/connect/${encodeURIComponent(config.PIPEDREAM_PROJECT_ID ?? '')}/accounts/${encodeURIComponent(accountId)}`, {
      method: 'DELETE',
      headers: await pipedreamHeaders(),
    });
    pipedreamDeleted = pdRes.ok || pdRes.status === 404 || pdRes.status === 204;
  }

  await prisma.integrationConnection.updateMany({
    where: { workspaceId: workspace.id, provider: providerConfig.provider },
    data: {
      status: 'disconnected',
      integrationState: 'DISCONNECTED',
      triggerDeploymentStatus: null,
      disconnectedAt: new Date(),
    },
  });

  return c.json({
    success: true,
    provider: providerConfig.provider,
    via: 'pipedream',
    pipedreamDeleted,
    timestamp: new Date().toISOString(),
  });
});

app.delete('/api/workspaces/:workspaceId/integrations/:provider/nango/connection', async (c) => {
  return c.json({
    error: 'This legacy connection endpoint has been replaced.',
    nextEndpoint: `/api/workspaces/${c.req.param('workspaceId')}/integrations/${c.req.param('provider')}/pipedream/connection`,
  }, 410);
});

app.post('/api/workspaces/:workspaceId/integrations/:provider/retry', async (c) => {
  const provider = c.req.param('provider').toLowerCase();
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  if (!isPipedreamProvider(provider)) {
    return c.json({ error: `Retry is only available for Pipedream providers; ${provider} is not brokered through Pipedream.` }, 400);
  }
  if (!isPipedreamConfigured()) {
    return c.json({ error: 'Account connections are not configured', requiredEnv: ['PIPEDREAM_CLIENT_ID', 'PIPEDREAM_CLIENT_SECRET', 'PIPEDREAM_PROJECT_ID'] }, 503);
  }

  const connection = await prisma.integrationConnection.findUnique({
    where: { workspaceId_provider: { workspaceId: workspace.id, provider } },
  });
  if (!connection || connection.status !== 'connected') {
    return c.json({ error: `${provider} is not connected` }, 404);
  }

  const providerConfig = PIPEDREAM_PROVIDER_CONFIGS[provider];
  await prisma.integrationConnection.update({
    where: { id: connection.id },
    data: {
      integrationState: 'TRIGGERS_DEPLOYING',
      triggerDeploymentAt: new Date(),
      triggerDeploymentStatus: 'retrying',
      setupError: null,
      lastErrorAt: null,
      lastErrorMessage: null,
    },
  });

  const baseSetupResult = await configurePipedreamTriggersForConnection(
    c,
    workspace.id,
    providerConfig,
    connection.metadata,
  );
  const setupResult = await configureProviderEventDeliveryForConnection({
    c,
    workspaceId: workspace.id,
    workspaceSlug: workspace.slug,
    providerConfig,
    existingMetadata: connection.metadata,
    baseSetup: baseSetupResult,
  });

  const updated = await prisma.integrationConnection.update({
    where: { id: connection.id },
    data: {
      setupStatus: setupResult.setupStatus,
      setupError: setupResult.setupError ?? null,
      integrationState: setupResult.integrationState,
      triggerDeploymentAt: new Date(),
      triggerDeploymentStatus: setupResult.triggerDeploymentStatus,
      lastErrorAt: setupResult.integrationState === 'ERROR' ? new Date() : null,
      lastErrorMessage: setupResult.integrationState === 'ERROR' ? setupResult.setupError ?? null : null,
      webhookEndpointUrl: buildConnectedProviderWebhookUrl(c, workspace.slug, providerConfig.provider as WebhookProvider),
      providerWebhookId: setupResult.providerWebhookId ?? null,
      lastSetupAt: new Date(),
      metadata: toPrismaJson(setupResult.metadata),
    },
    select: {
      provider: true,
      status: true,
      integrationState: true,
      triggerDeploymentStatus: true,
      setupStatus: true,
      setupError: true,
      providerWebhookId: true,
      metadata: true,
      lastSetupAt: true,
    },
  });
  const metadata = connectionMetadata(updated.metadata);

  return c.json({
    success: setupResult.setupStatus === 'configured',
    activated: updated.integrationState === 'ACTIVE',
    connection: {
      ...updated,
      metadata: undefined,
      eventWebhookUrl: typeof metadata.pipedreamEventWebhookUrl === 'string' ? metadata.pipedreamEventWebhookUrl : null,
      triggers: publicPipedreamTriggerSummary(metadata),
      lastSetupAt: updated.lastSetupAt?.toISOString() ?? null,
    },
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/workspaces/:workspaceId/integrations/:provider/setup', async (c) => {
  const provider = c.req.param('provider').toLowerCase();
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  if (isPipedreamProvider(provider)) {
    if (!isPipedreamConfigured()) {
      return c.json({ error: 'Account connections are not configured', requiredEnv: ['PIPEDREAM_CLIENT_ID', 'PIPEDREAM_CLIENT_SECRET', 'PIPEDREAM_PROJECT_ID'] }, 503);
    }

    const connection = await prisma.integrationConnection.findUnique({
      where: { workspaceId_provider: { workspaceId: workspace.id, provider } },
    });
    if (!connection || connection.status !== 'connected') {
      return c.json({ error: `${provider} is not connected` }, 404);
    }

    const parsedBody = pipedreamTriggerSetupSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsedBody.success) {
      return c.json({ error: 'Invalid Pipedream trigger setup payload', issues: parsedBody.error.flatten() }, 400);
    }

    const requestedTriggers = parsedBody.data?.triggers?.map((trigger) => ({
      id: trigger.id,
      configuredProps: trigger.configuredProps,
      version: trigger.version,
      emitOnDeploy: trigger.emitOnDeploy,
    })) ?? parsedBody.data?.triggerComponentIds?.map((id) => ({ id }));
    const providerConfig = PIPEDREAM_PROVIDER_CONFIGS[provider];
    await prisma.integrationConnection.update({
      where: { id: connection.id },
      data: {
        integrationState: 'TRIGGERS_DEPLOYING',
        triggerDeploymentAt: new Date(),
        triggerDeploymentStatus: 'deploying',
        lastErrorAt: null,
        lastErrorMessage: null,
      },
    });
    const baseSetupResult = await configurePipedreamTriggers(
      c,
      workspace.id,
      providerConfig,
      connection.metadata,
      requestedTriggers ?? getConfiguredPipedreamTriggerConfigs(providerConfig, connection.metadata),
    );
    const setupResult = await configureProviderEventDeliveryForConnection({
      c,
      workspaceId: workspace.id,
      workspaceSlug: workspace.slug,
      providerConfig,
      existingMetadata: connection.metadata,
      baseSetup: baseSetupResult,
      providerWebhookOptions: parsedBody.data?.providerWebhook,
    });
    const updated = await prisma.integrationConnection.update({
      where: { id: connection.id },
      data: {
        setupStatus: setupResult.setupStatus,
        setupError: setupResult.setupError ?? null,
        integrationState: setupResult.integrationState,
        triggerDeploymentAt: new Date(),
        triggerDeploymentStatus: setupResult.triggerDeploymentStatus,
        lastErrorAt: setupResult.integrationState === 'ERROR' ? new Date() : null,
        lastErrorMessage: setupResult.integrationState === 'ERROR' ? setupResult.setupError ?? null : null,
        webhookEndpointUrl: buildConnectedProviderWebhookUrl(c, workspace.slug, providerConfig.provider as WebhookProvider),
        providerWebhookId: setupResult.providerWebhookId ?? null,
        lastSetupAt: new Date(),
        metadata: toPrismaJson(setupResult.metadata),
      },
      select: {
        provider: true,
        status: true,
        setupStatus: true,
        setupError: true,
        integrationState: true,
        triggerDeploymentAt: true,
        triggerDeploymentStatus: true,
        firstEventAt: true,
        lastEventAt: true,
        lastSuccessfulEventAt: true,
        lastErrorAt: true,
        lastErrorMessage: true,
        lastWebhookProviderEventId: true,
        webhookEndpointUrl: true,
        providerWebhookId: true,
        metadata: true,
        lastSetupAt: true,
      },
    });
    const metadata = connectionMetadata(updated.metadata);

    return c.json({
      success: setupResult.setupStatus === 'configured',
      activated: updated.integrationState === 'ACTIVE',
      connection: {
        ...updated,
        metadata: undefined,
        eventWebhookUrl: typeof metadata.pipedreamEventWebhookUrl === 'string' ? metadata.pipedreamEventWebhookUrl : null,
        triggers: publicPipedreamTriggerSummary(metadata),
        lastSetupAt: updated.lastSetupAt?.toISOString() ?? null,
      },
      timestamp: new Date().toISOString(),
    });
  }

  if (!isNativeOAuthProvider(provider)) {
    return c.json({ error: `Native OAuth is not available for ${provider}` }, 400);
  }

  const connection = await prisma.integrationConnection.findUnique({
    where: {
      workspaceId_provider: {
        workspaceId: workspace.id,
        provider,
      },
    },
  });
  if (!connection || connection.status !== 'connected' || !connection.accessToken) {
    return c.json({ error: `${provider} is not connected` }, 404);
  }

  const webhookEndpointUrl = buildConnectedProviderWebhookUrl(c, workspace.slug, provider as WebhookProvider);
  const setupResult = await configureConnectedIntegration({
    workspaceId: workspace.id,
    workspaceSlug: workspace.slug,
    provider,
    accessToken: decryptSecret(connection.accessToken),
    webhookUrl: webhookEndpointUrl,
  });

  const updated = await prisma.integrationConnection.update({
    where: {
      workspaceId_provider: {
        workspaceId: workspace.id,
        provider,
      },
    },
    data: {
      setupStatus: setupResult.setupStatus,
      setupError: setupResult.setupError ?? null,
      webhookEndpointUrl,
      providerWebhookId: setupResult.providerWebhookId ?? null,
      lastSetupAt: new Date(),
    },
    select: {
      provider: true,
      status: true,
      setupStatus: true,
      setupError: true,
      webhookEndpointUrl: true,
      providerWebhookId: true,
      lastSetupAt: true,
    },
  });

  return c.json({
    success: setupResult.setupStatus === 'configured',
    connection: {
      ...updated,
      lastSetupAt: updated.lastSetupAt?.toISOString() ?? null,
    },
    timestamp: new Date().toISOString(),
  });
});

app.post('/webhooks/nango', async (c) => {
  return c.json({ error: 'Nango webhooks are no longer used. Configure Pipedream to POST /webhooks/pipedream.' }, 410);
});

/* --------------------------------- Zernio --------------------------------- */
/**
 * Zernio is Track1on1's social gateway: one platform-wide ZERNIO_API_KEY lets
 * creators connect Instagram/X/Reddit/etc. through Zernio's approved app, so we
 * never apply to Meta/X/Reddit ourselves. Each workspace maps to a Zernio
 * profile; connected socials are stored on the `zernio` IntegrationConnection.
 */

const ZERNIO_PLATFORM_ENUM: Record<string, 'INSTAGRAM' | 'TWITTER' | 'LINKEDIN' | 'REDDIT' | 'YOUTUBE' | 'TIKTOK'> = {
  instagram: 'INSTAGRAM',
  twitter: 'TWITTER',
  linkedin: 'LINKEDIN',
  reddit: 'REDDIT',
  youtube: 'YOUTUBE',
  tiktok: 'TIKTOK',
};

// Get-or-create the workspace's Zernio profile, returning its id.
async function ensureZernioProfile(workspaceId: string, name: string): Promise<string> {
  const existing = await prisma.integrationConnection.findFirst({
    where: { workspaceId, provider: 'zernio' },
    select: { providerAccountId: true, metadata: true },
  });
  const existingProfileId =
    existing?.providerAccountId ?? (existing?.metadata as { profileId?: string } | null)?.profileId;
  if (existingProfileId) return existingProfileId;

  // Multi-tenancy: each workspace gets its OWN dedicated Zernio profile, so one
  // creator never sees another's connected accounts. Never reuse the default or
  // another workspace's profile. The profile is named after the workspace.
  const profile = await zernioCreateProfile({
    name: `Track1on1 · ${name}`,
    description: `Track1on1 workspace ${workspaceId}`,
  });
  const profileId = profile._id;

  await prisma.integrationConnection.upsert({
    where: { workspaceId_provider: { workspaceId, provider: 'zernio' } },
    update: { providerAccountId: profileId, status: 'connected', metadata: toPrismaJson({ profileId }) },
    create: {
      workspaceId,
      provider: 'zernio',
      providerAccountId: profileId,
      status: 'connected',
      metadata: toPrismaJson({ profileId }),
    },
  });
  return profileId;
}

async function handleSocialConnect(c: Context) {
  if (!isZernioConfigured()) {
    return c.json({ error: 'Social account connection is not configured.', code: 'social_gateway_unconfigured' }, 503);
  }
  const workspaceParam = c.req.param('workspaceId');
  if (!workspaceParam) return c.json({ error: 'Workspace not found' }, 404);
  const workspace = await resolveWorkspaceId(workspaceParam);
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const platformParam = c.req.param('platform')?.toLowerCase();
  if (!platformParam) return c.json({ error: 'Unsupported social platform' }, 400);
  const enumPlatform = ZERNIO_PLATFORM_ENUM[platformParam];
  const zernioPlatform = enumPlatform ? toZernioPlatform(enumPlatform) : null;
  if (!zernioPlatform) {
    return c.json({ error: `Unsupported social platform: ${platformParam}` }, 400);
  }

  try {
    const profileId = await ensureZernioProfile(workspace.id, workspace.slug);
    // Where Zernio sends the user AFTER they authorize. Prefer an explicit
    // returnTo from the dashboard, else PUBLIC_APP_URL, so they land back in
    // Track1on1 (not Zernio's dashboard). Append a flag so the page auto-syncs.
    const returnTo = c.req.query('returnTo');
    const appBase = (returnTo || config.PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const redirectUrl = returnTo
      ? returnTo
      : `${appBase}/dashboard/integrations?connected=${zernioPlatform}`;
    const url = await zernioGetConnectUrl(zernioPlatform, profileId, redirectUrl);
    return c.json({ platform: zernioPlatform, profileId, url, redirectUrl });
  } catch (error) {
    console.error('Zernio connect error:', error);
    const status = typeof (error as { status?: unknown })?.status === 'number' ? (error as { status: number }).status : 502;
    const body = (error as { body?: { code?: string; reason?: string; details?: unknown } })?.body;
    return c.json(
      {
        error: error instanceof Error ? error.message : 'Failed to start social account connection',
        code: body?.code ?? 'social_connect_failed',
        reason: body?.reason,
        details: body?.details,
      },
      status === 401 || status === 403 || status === 402 ? status : 502,
    );
  }
}

// Start connecting a social account: returns the provider authorization URL to open.
app.get('/api/workspaces/:workspaceId/social/:platform/connect', handleSocialConnect);
app.get('/api/workspaces/:workspaceId/zernio/:platform/connect', handleSocialConnect);

async function handleSocialAccountsSync(c: Context) {
  if (!isZernioConfigured()) {
    return c.json({ error: 'Social account connection is not configured.', code: 'social_gateway_unconfigured' }, 503);
  }
  const workspaceParam = c.req.param('workspaceId');
  if (!workspaceParam) return c.json({ error: 'Workspace not found' }, 404);
  const workspace = await resolveWorkspaceId(workspaceParam);
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const connection = await prisma.integrationConnection.findFirst({
    where: { workspaceId: workspace.id, provider: 'zernio' },
    select: { providerAccountId: true, metadata: true },
  });
  const profileId =
    connection?.providerAccountId ?? (connection?.metadata as { profileId?: string } | null)?.profileId;
  if (!profileId) {
    return c.json({ error: 'No social profile for this workspace. Start a connection first.' }, 409);
  }

  try {
    const accounts = await zernioListAccounts(profileId);
    const mapped = accounts.map((a) => {
      const raw = a as Record<string, unknown>;
      const metadata = (raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : {}) as Record<string, unknown>;
      const channelId = firstStringByPath(raw, [
        'channelId',
        'platformId',
        'externalId',
        'providerAccountId',
        'youtubeChannelId',
        'metadata.channelId',
        'metadata.platformId',
        'metadata.externalId',
        'metadata.youtubeChannelId',
      ]);
      const handle = firstStringByPath(raw, [
        'handle',
        'username',
        'metadata.handle',
        'metadata.username',
      ]);
      return {
        platform: a.platform,
        accountId: a._id,
        username: a.username ?? a.displayName ?? null,
        displayName: a.displayName ?? a.username ?? null,
        channelId: channelId ?? null,
        handle: handle ?? null,
        metadata,
      };
    });

    // Enforce per-platform active connected-account caps for the plan. Keep the
    // full candidate list so the UI can let the creator choose the channel.
    const plan = await getWorkspacePlan(workspace.id);
    const currentMetadata = (connection?.metadata as SocialConnectionMetadata | null) ?? {};
    const selectedAccountIds =
      currentMetadata.selectedAccountIds && typeof currentMetadata.selectedAccountIds === 'object'
        ? currentMetadata.selectedAccountIds
        : {};
    const limitFor = (p: string): number => {
      switch (p) {
        case 'youtube': return plan.maxYoutube;
        case 'instagram': return plan.maxInstagram;
        case 'twitter': return plan.maxTwitter;
        case 'reddit': return plan.maxReddit;
        case 'linkedin': return plan.maxLinkedin;
        default: return -1; // uncapped platform
      }
    };
    const perPlatform: Record<string, number> = {};
    const kept: typeof mapped = [];
    const skipped: typeof mapped = [];
    const youtubeCandidates = mapped.filter((account) => account.platform.toLowerCase() === 'youtube');
    const selectedYouTubeAccountIds = selectedAccountIds.youtube ?? [];
    for (const acc of mapped) {
      if (acc.platform.toLowerCase() === 'youtube' && youtubeCandidates.length > 1 && selectedYouTubeAccountIds.length === 0) {
        skipped.push(acc);
        continue;
      }
      const selectedForPlatform = selectedAccountIds[acc.platform.toLowerCase()];
      if (Array.isArray(selectedForPlatform) && selectedForPlatform.length > 0 && !selectedForPlatform.includes(acc.accountId)) {
        skipped.push(acc);
        continue;
      }
      const limit = limitFor(acc.platform);
      const used = perPlatform[acc.platform] ?? 0;
      if (limit < 0 || used < limit) {
        kept.push(acc);
        perPlatform[acc.platform] = used + 1;
      } else {
        skipped.push(acc);
      }
    }

    await prisma.integrationConnection.update({
      where: { workspaceId_provider: { workspaceId: workspace.id, provider: 'zernio' } },
      data: {
        status: 'connected',
        metadata: toPrismaJson({
          ...currentMetadata,
          profileId,
          accounts: kept,
          availableAccounts: mapped,
          selectedAccountIds,
        }),
      },
    });

    for (const account of kept) {
      if (account.platform === 'youtube') {
        try {
          const activeYouTubeSelections = selectedAccountIds.youtube ?? [];
          if (activeYouTubeSelections.length > 0 || kept.filter((item) => item.platform === 'youtube').length === 1) {
            await activateYouTubeAccountForWorkspace(workspace.id, profileId, account, { importVideos: false });
          }
        } catch (error) {
          console.error('Failed to map connected YouTube account to channel source:', error);
          await upsertContentSourceFromZernioAccount(workspace.id, profileId, account);
        }
        continue;
      }

      try {
        await upsertContentSourceFromZernioAccount(workspace.id, profileId, account);
      } catch (error) {
        console.error('Failed to map connected social account to content source:', error);
      }
    }

    return c.json({ profileId, plan: plan.key, accounts: kept, count: kept.length, skipped });
  } catch (error) {
    console.error('Zernio account sync error:', error);
    return c.json({ error: error instanceof Error ? error.message : 'Failed to sync Zernio accounts' }, 502);
  }
}

// Pull connected accounts and persist the platform account map.
app.post('/api/workspaces/:workspaceId/social/accounts/sync', handleSocialAccountsSync);
app.post('/api/workspaces/:workspaceId/zernio/accounts/sync', handleSocialAccountsSync);

app.post('/api/workspaces/:workspaceId/social/analytics/sync', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  if (!isZernioConfigured()) {
    return c.json({ error: 'Social analytics is not configured.', code: 'social_gateway_unconfigured' }, 503);
  }

  const parsed = socialAnalyticsSyncSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: 'Invalid analytics sync payload', issues: parsed.error.flatten() }, 400);
  }

  try {
    const result = await syncZernioAnalyticsForWorkspace(workspace.id, parsed.data);
    return c.json({ success: result.errors.length === 0, ...result, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error('Social analytics sync error:', error);
    return c.json({ error: error instanceof Error ? error.message : 'Failed to sync social analytics' }, 502);
  }
});
app.post('/api/workspaces/:workspaceId/zernio/analytics/sync', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  if (!isZernioConfigured()) {
    return c.json({ error: 'Social analytics is not configured.', code: 'social_gateway_unconfigured' }, 503);
  }

  const parsed = socialAnalyticsSyncSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: 'Invalid analytics sync payload', issues: parsed.error.flatten() }, 400);
  }

  try {
    const result = await syncZernioAnalyticsForWorkspace(workspace.id, parsed.data);
    return c.json({ success: result.errors.length === 0, ...result, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error('Zernio analytics sync error:', error);
    return c.json({ error: error instanceof Error ? error.message : 'Failed to sync social analytics' }, 502);
  }
});

/**
 * Register (idempotently) the platform-wide Zernio inbox webhook so social
 * comments/DMs/leads flow into Track1on1 as leads. One webhook serves every
 * workspace (the Zernio key is platform-wide). Admin/maintenance route.
 */
app.post('/api/maintenance/zernio/webhook', async (c) => {
  if (!isZernioConfigured()) {
    return c.json({ error: 'Zernio is not configured', requiredEnv: ['ZERNIO_API_KEY'] }, 503);
  }
  const targetUrl = `${getConfiguredTrackingOrigin('http://localhost:' + config.PORT)}/webhooks/zernio`;
  const events = ['comment.received', 'message.received', 'conversation.started', 'lead.received'];
  try {
    const existing = await zernioListWebhooks();
    const already = existing.find((w) => w.url === targetUrl);
    if (already) {
      return c.json({ status: 'exists', webhookId: already._id, url: targetUrl, events: already.events });
    }
    const webhook = await zernioCreateWebhook({
      name: 'Track1on1 inbox',
      url: targetUrl,
      events,
      secret: config.ZERNIO_WEBHOOK_SECRET,
    });
    return c.json({ status: 'created', webhookId: webhook._id, url: targetUrl, events });
  } catch (error) {
    console.error('Zernio webhook register error:', error);
    return c.json({ error: error instanceof Error ? error.message : 'Failed to register Zernio webhook' }, 502);
  }
});

/**
 * Integration status: which providers have recorded conversions, breakdown by source.
 * Powers the Integrations page connected/not-connected state.
 */
app.get('/api/workspaces/:workspaceId/integrations/status', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const conversions = await prisma.conversion.findMany({
    where: { journey: { visitor: { workspaceId: workspace.id } } },
    select: {
      id: true,
      eventType: true,
      revenueUsd: true,
      occurredAt: true,
      sourceProvider: true,
    },
    orderBy: { occurredAt: 'desc' },
    take: 1000,
  });

  const byEventType: Record<string, { count: number; revenue: number; lastAt: string | null }> = {};
  // Per-provider breakdown so each integration card reflects ITS OWN real
  // events — not the same event-type total smeared across every provider.
  const bySource: Record<string, { count: number; revenue: number; lastAt: string | null }> = {};
  for (const conv of conversions) {
    const et = conv.eventType;
    if (!byEventType[et]) byEventType[et] = { count: 0, revenue: 0, lastAt: null };
    byEventType[et].count += 1;
    byEventType[et].revenue += Number(conv.revenueUsd ?? 0);
    if (!byEventType[et].lastAt || conv.occurredAt.toISOString() > byEventType[et].lastAt!) {
      byEventType[et].lastAt = conv.occurredAt.toISOString();
    }

    const src = conv.sourceProvider;
    if (src) {
      if (!bySource[src]) bySource[src] = { count: 0, revenue: 0, lastAt: null };
      bySource[src].count += 1;
      bySource[src].revenue += Number(conv.revenueUsd ?? 0);
      if (!bySource[src].lastAt || conv.occurredAt.toISOString() > bySource[src].lastAt!) {
        bySource[src].lastAt = conv.occurredAt.toISOString();
      }
    }
  }

  const [youtubeSources, smartLinkCount, integrationConnections] = await Promise.all([
    prisma.contentSource.findMany({
      where: { workspaceId: workspace.id, platform: 'YOUTUBE' },
      select: { id: true, platformId: true, displayName: true },
    }),
    prisma.smartLink.count({ where: { workspaceId: workspace.id } }),
    prisma.integrationConnection.findMany({
      where: { workspaceId: workspace.id },
      select: {
        provider: true,
        providerAccountId: true,
        providerAccountName: true,
        status: true,
        setupStatus: true,
        setupError: true,
        integrationState: true,
        triggerDeploymentAt: true,
        triggerDeploymentStatus: true,
        firstEventAt: true,
        lastEventAt: true,
        lastSuccessfulEventAt: true,
        lastErrorAt: true,
        lastErrorMessage: true,
        lastWebhookProviderEventId: true,
        webhookEndpointUrl: true,
        providerWebhookId: true,
        metadata: true,
        lastSetupAt: true,
        connectedAt: true,
        updatedAt: true,
      },
    }),
  ]);

  const host = new URL(c.req.url).origin;
  return c.json({
    workspaceId: workspace.id,
    conversions: { total: conversions.length, byEventType, bySource },
    sources: {
      youtube: youtubeSources.length > 0,
      youtubeChannels: youtubeSources.map((s) => ({ id: s.platformId, name: s.displayName })),
      smartLinks: smartLinkCount,
    },
    nativeConnections: integrationConnections.map((connection) => {
      const metadata = connectionMetadata(connection.metadata);
      const providerConfig = isPipedreamProvider(connection.provider)
        ? PIPEDREAM_PROVIDER_CONFIGS[connection.provider]
        : null;
      const broker = metadata.broker === 'pipedream'
        ? 'pipedream'
        : metadata.broker === 'nango'
          ? 'nango'
          : 'native';
      const triggerSetupRequired = metadata.pipedreamTriggerSetupRequired === true;
      const triggers = publicPipedreamTriggerSummary(metadata);
      const pipedreamLastEventStatus = typeof metadata.pipedreamLastEventStatus === 'string' ? metadata.pipedreamLastEventStatus : null;
      const pipedreamLastEventError = pipedreamLastEventStatus === 'processed'
        ? null
        : typeof metadata.pipedreamLastEventError === 'string' ? metadata.pipedreamLastEventError : null;
      const readiness = broker === 'pipedream' ? pipedreamConnectReadiness() : null;
      return {
        provider: connection.provider,
        providerAccountId: connection.providerAccountId,
        providerAccountName: connection.providerAccountName,
        status: connection.status,
        setupStatus: connection.setupStatus,
        setupError: connection.setupError,
        integrationState: connection.integrationState,
        triggerDeploymentAt: connection.triggerDeploymentAt?.toISOString() ?? null,
        triggerDeploymentStatus: connection.triggerDeploymentStatus,
        firstEventAt: connection.firstEventAt?.toISOString() ?? null,
        lastEventAt: connection.lastEventAt?.toISOString() ?? null,
        lastSuccessfulEventAt: connection.lastSuccessfulEventAt?.toISOString() ?? null,
        lastErrorAt: connection.lastErrorAt?.toISOString() ?? null,
        lastErrorMessage: connection.lastErrorMessage,
        lastWebhookProviderEventId: connection.lastWebhookProviderEventId,
        webhookEndpointUrl: connection.webhookEndpointUrl,
        providerWebhookId: connection.providerWebhookId,
        broker,
        activated: connection.integrationState === 'ACTIVE',
        pipedreamAppSlug: typeof metadata.pipedreamAppSlug === 'string' ? metadata.pipedreamAppSlug : null,
        pipedreamEventWebhookUrl: typeof metadata.pipedreamEventWebhookUrl === 'string' ? metadata.pipedreamEventWebhookUrl : null,
        pipedreamTriggers: triggers,
        pipedreamTriggerSetupRequired: triggerSetupRequired,
        pipedreamLastEventAt: typeof metadata.pipedreamLastEventAt === 'string' ? metadata.pipedreamLastEventAt : null,
        pipedreamLastAttributedEventAt: typeof metadata.pipedreamLastAttributedEventAt === 'string' ? metadata.pipedreamLastAttributedEventAt : null,
        pipedreamLastEventStatus,
        pipedreamLastEventError,
        pipedreamReadiness: readiness,
        providerEventDelivery: providerConfig?.providerEventDelivery ?? null,
        providerWebhookSetup: providerConfig?.providerWebhookSetup
          ? buildProviderWebhookSetup(c, workspace.slug, providerConfig.providerWebhookSetup)
          : null,
        providerWebhookSetupStatus: typeof metadata.providerWebhookSetupStatus === 'string' ? metadata.providerWebhookSetupStatus : null,
        providerWebhookSetupMessage: typeof metadata.providerWebhookSetupMessage === 'string' ? metadata.providerWebhookSetupMessage : null,
        clickfunnelsWorkspaceOptions: Array.isArray(metadata.clickfunnelsWorkspaceOptions) ? metadata.clickfunnelsWorkspaceOptions : [],
        nangoIntegrationId: typeof metadata.nangoIntegrationId === 'string' ? metadata.nangoIntegrationId : null,
        lastSetupAt: connection.lastSetupAt?.toISOString() ?? null,
        connectedAt: connection.connectedAt.toISOString(),
        updatedAt: connection.updatedAt.toISOString(),
      };
    }),
    webhookBase: `${host}/webhooks/${workspace.slug}`,
  });
});

app.get('/api/workspaces/:workspaceId/integrations/secrets', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const secrets = await prisma.integrationSecret.findMany({
    where: { workspaceId: workspace.id },
    select: {
      provider: true,
      allowUnsigned: true,
      enabledEvents: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return c.json({
    workspaceId: workspace.id,
    secrets: secrets.map((s) => ({
      provider: s.provider,
      hasSecret: true,
      allowUnsigned: s.allowUnsigned,
      enabledEvents: s.enabledEvents,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    })),
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/workspaces/:workspaceId/integrations/secrets', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const parsedBody = integrationSecretSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsedBody.success) {
    return c.json({ error: 'Invalid secret payload', issues: parsedBody.error.flatten() }, 400);
  }

  const body = parsedBody.data;
  const provider = body.provider.toLowerCase();
  if (!isWebhookProvider(provider)) {
    return c.json({ error: `Unsupported webhook provider: ${provider}` }, 400);
  }

  const existing = await prisma.integrationSecret.findUnique({
    where: {
      workspaceId_provider: {
        workspaceId: workspace.id,
        provider,
      },
    },
  });

  const encryptedSecret = body.signingSecret === 'existing' && existing
    ? existing.signingSecret
    : encryptSecret(body.signingSecret);

  const secret = await prisma.integrationSecret.upsert({
    where: {
      workspaceId_provider: {
        workspaceId: workspace.id,
        provider,
      },
    },
    update: {
      signingSecret: encryptedSecret,
      allowUnsigned: body.allowUnsigned,
      enabledEvents: body.enabledEvents,
    },
    create: {
      workspaceId: workspace.id,
      provider,
      signingSecret: encryptedSecret,
      allowUnsigned: body.allowUnsigned,
      enabledEvents: body.enabledEvents,
    },
  });

  return c.json({
    success: true,
    provider: secret.provider,
    allowUnsigned: secret.allowUnsigned,
    enabledEvents: secret.enabledEvents,
    timestamp: new Date().toISOString(),
  });
});

app.delete('/api/workspaces/:workspaceId/integrations/secrets/:provider', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const provider = c.req.param('provider').toLowerCase();
  if (!isWebhookProvider(provider)) {
    return c.json({ error: `Unsupported webhook provider: ${provider}` }, 400);
  }

  try {
    await prisma.integrationSecret.delete({
      where: {
        workspaceId_provider: {
          workspaceId: workspace.id,
          provider,
        },
      },
    });
  } catch (error) {
    // Gracefully ignore not found
  }

  return c.json({
    success: true,
    provider,
    timestamp: new Date().toISOString(),
  });
});

app.get('/t.js', (c) => {
  const origin = getPublicTrackingOrigin(c);
  const code = getTrackingScriptCode(origin);
  c.header('Content-Type', 'application/javascript');
  c.header('Cache-Control', 'public, max-age=86400');
  return c.body(code);
});

app.get('/api/js/latest.js', (c) => {
  const origin = getPublicTrackingOrigin(c);
  const code = getTrackingScriptCode(origin);
  c.header('Content-Type', 'application/javascript');
  c.header('Cache-Control', 'public, max-age=86400');
  return c.body(code);
});

app.post('/collect', async (c) => {
  try {
    const parsedBody = collectPayloadSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsedBody.success) {
      return c.json({ error: 'Invalid collect payload', issues: parsedBody.error.flatten() }, 400);
    }

    const body = parsedBody.data;
    const workspace = await resolveWorkspaceId(body.workspaceSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const cookieVid = getCookie(c, 't1o1_vid') ?? body.visitorId;
    const userAgent = c.req.header('user-agent') ?? undefined;
    const country = extractRequestCountry(c);

    // Privacy gate: honor DNT / GPC / opt-out / EU-consent and drop bots silently.
    const privacy = await shouldTrackRequest(c, workspace.id, { visitorId: cookieVid }, { country });
    if (!privacy.track || isBotUserAgent(userAgent)) {
      return c.json({ success: true, tracked: false, reason: privacy.reason ?? 'bot' });
    }

    const canonicalVid = await resolveIdentity(workspace.id, [
      { type: 'COOKIE', value: cookieVid },
    ]);

    setCookie(c, 't1o1_vid', cookieVid, trackingCookieOptions());

    // Parse UTM parameters from on-site URL
    let utmSource = undefined;
    let utmMedium = undefined;
    let utmCampaign = undefined;
    let utmContent = undefined;
    let keyword = undefined;

    try {
      const u = new URL(body.url);
      utmSource = u.searchParams.get('utm_source') || undefined;
      utmMedium = u.searchParams.get('utm_medium') || undefined;
      utmCampaign = u.searchParams.get('utm_campaign') || undefined;
      utmContent = u.searchParams.get('utm_content') || undefined;
      keyword = u.searchParams.get('utm_term') || undefined;
    } catch {}

    const contentPlatform = body.contentId
      ? await prisma.content.findFirst({
          where: { id: body.contentId, workspaceId: workspace.id },
          select: { platform: true, externalId: true },
        })
      : null;
    const smartLinkContent = !contentPlatform && body.smartLinkId
      ? await prisma.smartLink.findFirst({
          where: { id: body.smartLinkId, workspaceId: workspace.id },
          select: { content: { select: { platform: true, externalId: true } } },
        })
      : null;
    const resolvedContent = contentPlatform ?? smartLinkContent?.content ?? null;
    const metaLabel = firstMetadataString(body.metadata, ['label', 'text', 'title']);
    const metaHref = firstMetadataString(body.metadata, ['href', 'url']);

    const analyticsEvent = buildCanonicalJourneyEvent({
      workspaceId: workspace.id,
      visitorId: canonicalVid,
      sessionId: body.sessionId,
      contentId: body.contentId ?? undefined,
      smartLinkId: body.smartLinkId ?? undefined,
      eventType: body.eventType,
      platform: resolvedContent ? toAnalyticsPlatform(resolvedContent.platform) : toAnalyticsPlatform(utmSource),
      videoId: body.metadata?.videoId ? String(body.metadata.videoId) : resolvedContent?.externalId,
      timestampSec:
        body.metadata?.timestampSec != null && Number.isFinite(Number(body.metadata.timestampSec))
          ? Math.round(Number(body.metadata.timestampSec))
          : undefined,
      revenueUsd: body.metadata?.value ? Number(body.metadata.value) : undefined,
      utmSource,
      utmMedium: metaHref ?? utmMedium,
      utmCampaign,
      utmContent: metaLabel ?? utmContent,
      keyword,
      userAgent,
      country,
      url: body.url,
      referrer: body.referrer ?? undefined,
      pageTitle: body.title ?? undefined,
      metadata: body.metadata,
    });

    await eventsQueue.add('ingest', { events: [analyticsEvent] }, { removeOnComplete: true });

    return c.json({
      success: true,
      visitorId: canonicalVid,
      eventId: analyticsEvent.event_id,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Collect ingestion error:', error);
    return c.json({ error: 'Failed to ingest collect event' }, 500);
  }
});

/* --------------------- Piece 2: email capture (identify) ------------------ */

/**
 * POST /api/identify — links an email typed on a creator's sales page to the
 * visitor id, so a later webhook (which only carries the email) can be matched
 * back to the originating click. Public endpoint used by the on-site script.
 * Honors opt-out / DNT / GPC: a suppressed visitor is not identified.
 */
app.post('/api/identify', async (c) => {
  try {
    const parsed = identifyPayloadSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json({ error: 'Invalid identify payload', issues: parsed.error.flatten() }, 400);
    }
    const body = parsed.data;

    const workspace = await resolveWorkspaceId(body.workspaceSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

    const cookieVid = getCookie(c, 't1o1_vid') ?? body.visitorId;
    if (!cookieVid) return c.json({ error: 'No visitor id' }, 400);

    const privacy = await shouldTrackRequest(
      c,
      workspace.id,
      { visitorId: cookieVid, email: body.email },
      { country: extractRequestCountry(c) },
    );
    if (!privacy.track) {
      return c.json({ success: true, identified: false, reason: privacy.reason });
    }

    const identities: Array<{ type: 'COOKIE' | 'EMAIL' | 'PHONE'; value: string }> = [
      { type: 'COOKIE', value: cookieVid },
    ];
    if (body.email) identities.push({ type: 'EMAIL', value: body.email.trim().toLowerCase() });
    const phone = normalizePhoneToE164(body.phone);
    if (phone) identities.push({ type: 'PHONE', value: phone });

    // Stitch cookie + available identity into one canonical visitor.
    const canonicalVid = await resolveIdentity(workspace.id, identities);

    setCookie(c, 't1o1_vid', cookieVid, trackingCookieOptions());

    return c.json({ success: true, identified: true, visitorId: canonicalVid });
  } catch (error) {
    console.error('Identify error:', error);
    return c.json({ error: 'Failed to identify visitor' }, 500);
  }
});

/**
 * POST /api/track/pageview — a minimal page-view recorder for bio links and
 * lightweight embeds that don't load the full /t.js script. Shares the same
 * privacy gate and event pipeline as /collect.
 */
app.post('/api/track/pageview', async (c) => {
  try {
    const parsed = pageviewPayloadSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json({ error: 'Invalid pageview payload', issues: parsed.error.flatten() }, 400);
    }
    const body = parsed.data;

    const workspace = await resolveWorkspaceId(body.workspaceSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

    const cookieVid = getCookie(c, 't1o1_vid') ?? body.visitorId ?? crypto.randomUUID();
    const userAgent = c.req.header('user-agent') ?? undefined;
    const pvCountry = extractRequestCountry(c);

    const privacy = await shouldTrackRequest(c, workspace.id, { visitorId: cookieVid }, { country: pvCountry });
    if (!privacy.track || isBotUserAgent(userAgent)) {
      return c.json({ success: true, tracked: false, reason: privacy.reason ?? 'bot' });
    }

    const canonicalVid = await resolveIdentity(workspace.id, [{ type: 'COOKIE', value: cookieVid }]);
    setCookie(c, 't1o1_vid', cookieVid, trackingCookieOptions());

    const event = buildCanonicalJourneyEvent({
      workspaceId: workspace.id,
      visitorId: canonicalVid,
      sessionId: body.sessionId,
      contentId: body.contentId ?? undefined,
      smartLinkId: body.smartLinkId ?? undefined,
      eventType: 'page_view',
      platform: 'custom',
      userAgent,
      country: pvCountry,
      url: body.url,
      referrer: body.referrer ?? undefined,
      pageTitle: body.title ?? undefined,
      metadata: { source: 'lightweight_pageview' },
    });
    await eventsQueue.add('ingest', { events: [event] }, { removeOnComplete: true });

    return c.json({ success: true, tracked: true, visitorId: canonicalVid, eventId: event.event_id });
  } catch (error) {
    console.error('Pageview error:', error);
    return c.json({ error: 'Failed to record pageview' }, 500);
  }
});

/* ------------------------- Privacy & data-subject rights ------------------ */

function resolvePrivacyWorkspaceSlug(c: any, bodySlug?: string) {
  return bodySlug || c.req.query('workspace') || c.req.query('workspaceSlug') || undefined;
}

async function resolvePrivacyWorkspace(c: any, bodySlug?: string) {
  const workspaceSlug = resolvePrivacyWorkspaceSlug(c, bodySlug);
  if (!workspaceSlug) return null;
  return resolveWorkspaceId(workspaceSlug);
}

/**
 * Deliver a DSAR verification link to the subject's inbox. We never store or
 * return the token to the requester (that would defeat verification). If an
 * email provider is wired up, send here. In non-production we log it so it can
 * be tested locally; the response is always a generic acknowledgement.
 */
async function deliverPrivacyVerification(c: any, workspaceSlug: string, email: string, token: string) {
  const base = (config.PUBLIC_APP_URL ?? getRequestOrigin(c)).replace(/\/+$/, '');
  const verifyUrl = `${base}/api/privacy/verify?token=${encodeURIComponent(token)}`;
  // Send the verification link to the subject's inbox. When email is
  // unconfigured this is a no-op; we still log (and surface the link in dev).
  const result = await sendPrivacyVerificationEmail(email, verifyUrl, workspaceSlug);
  console.log(JSON.stringify({ level: 'info', msg: 'privacy_verification_link', workspaceSlug, email, emailSent: result.sent }));
  if (!result.sent && config.NODE_ENV !== 'production') {
    console.log(`[dev] DSAR verify link for ${email}: ${verifyUrl}`);
  }
  return verifyUrl;
}

/**
 * GET /api/privacy/status — public, COOKIE-scoped only. Reports tracking status
 * for the caller's own browser. Lookups by arbitrary email are intentionally
 * not allowed here (that would leak whether an email is in the system); use the
 * authenticated operator endpoint for that.
 */
app.get('/api/privacy/status', async (c) => {
  const workspace = await resolvePrivacyWorkspace(c);
  if (!workspace) return c.json({ error: 'workspace or workspaceSlug is required' }, 400);

  const visitorId = getCookie(c, 't1o1_vid') ?? null;
  if (!visitorId) return c.json({ workspaceId: workspace.id, optedOut: false, tracked: false, knownVisitorProfiles: 0 });
  const status = await getSubjectStatus(workspace.id, { visitorId });
  return c.json({ workspaceId: workspace.id, ...status });
});

/**
 * POST /api/privacy/optout — public. Opt out of future tracking. Email opt-out
 * is allowed because it only *adds* a suppression record (no data is exposed),
 * and erring toward "don't track" is the privacy-safe default.
 */
app.post('/api/privacy/optout', async (c) => {
  const parsed = privacySubjectSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Invalid payload', issues: parsed.error.flatten() }, 400);
  const body = parsed.data;

  const workspace = await resolvePrivacyWorkspace(c, body.workspaceSlug);
  if (!workspace) return c.json({ error: 'workspaceSlug is required' }, 400);

  const visitorId = body.visitorId ?? getCookie(c, 't1o1_vid') ?? null;
  if (!visitorId && !body.email) return c.json({ error: 'visitorId or email required' }, 400);

  const result = await recordOptOut(workspace.id, { visitorId, email: body.email ?? null }, 'user_request');
  await logPrivacyRequest(workspace.id, 'optout', { visitorId, email: body.email ?? null }, {
    status: 'completed',
    resultJson: result,
  });
  return c.json({ success: true, optedOut: true, ...result });
});

/**
 * GET /api/privacy/export — public, COOKIE-scoped self-service only. Possession
 * of the visitor cookie proves the caller is that subject. Email-based exports
 * must go through the verified /request → /verify flow.
 */
app.get('/api/privacy/export', async (c) => {
  const workspace = await resolvePrivacyWorkspace(c);
  if (!workspace) return c.json({ error: 'workspace or workspaceSlug is required' }, 400);

  if (c.req.query('email')) {
    return c.json({ error: 'Email exports require verification. Use POST /api/privacy/request.' }, 403);
  }
  const visitorId = getCookie(c, 't1o1_vid') ?? null;
  if (!visitorId) return c.json({ error: 'No visitor cookie present' }, 400);

  const data = await exportSubjectData(workspace.id, { visitorId });
  await logPrivacyRequest(workspace.id, 'access', { visitorId }, {
    status: 'completed',
    note: `self-service export (${data.conversions.length} conversions, ${data.events.length} events)`,
  });
  return c.json({ workspaceId: workspace.id, subject: { visitorId }, exportedAt: new Date().toISOString(), data });
});

/**
 * POST /api/privacy/delete — public, COOKIE-scoped self-service only. Email
 * deletions require the verified /request → /verify flow.
 */
app.post('/api/privacy/delete', async (c) => {
  const parsed = privacySubjectSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Invalid payload', issues: parsed.error.flatten() }, 400);

  const workspace = await resolvePrivacyWorkspace(c, parsed.data.workspaceSlug);
  if (!workspace) return c.json({ error: 'workspaceSlug is required' }, 400);

  if (parsed.data.email) {
    return c.json({ error: 'Email deletions require verification. Use POST /api/privacy/request.' }, 403);
  }
  const visitorId = getCookie(c, 't1o1_vid') ?? null;
  if (!visitorId) return c.json({ error: 'No visitor cookie present' }, 400);

  const result = await deleteSubjectData(workspace.id, { visitorId });
  await logPrivacyRequest(workspace.id, 'deletion', { visitorId }, { status: 'completed', resultJson: result });
  return c.json({ success: true, deleted: true, ...result });
});

/**
 * POST /api/privacy/request — initiate a verified email-based DSAR. Generates a
 * signed token, delivers it to the email out-of-band, and records a pending
 * request. Never executes here and never returns the token (response is generic
 * so the endpoint can't be used to probe which emails exist).
 */
app.post('/api/privacy/request', async (c) => {
  const schema = z.object({
    workspaceSlug: z.string().trim().min(1).max(255).optional(),
    email: z.string().trim().email().max(320),
    kind: z.enum(['export', 'delete']),
  });
  const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Invalid payload', issues: parsed.error.flatten() }, 400);
  const body = parsed.data;

  const workspace = await resolvePrivacyWorkspace(c, body.workspaceSlug);
  if (!workspace) return c.json({ error: 'workspaceSlug is required' }, 400);

  const token = createPrivacyToken(workspace.id, body.email, body.kind);
  const verifyUrl = await deliverPrivacyVerification(c, workspace.slug, body.email, token);
  await logPrivacyRequest(workspace.id, body.kind, { email: body.email }, {
    status: 'received',
    note: 'verification email dispatched',
  });

  const response: Record<string, unknown> = {
    success: true,
    message: 'If that email exists in our system, a verification link has been sent. Check your inbox.',
  };
  // Expose the link only in development to allow local end-to-end testing.
  if (config.NODE_ENV !== 'production') response.devVerifyUrl = verifyUrl;
  return c.json(response);
});

/**
 * GET /api/privacy/verify?token= — completes a verified email-based DSAR. The
 * token both authorizes the action and carries the email + kind, so only the
 * inbox owner can trigger export/deletion of that email's data.
 */
app.get('/api/privacy/verify', async (c) => {
  const token = c.req.query('token') ?? '';
  const claim = verifyPrivacyToken(token);
  if (!claim) return c.json({ error: 'Invalid or expired verification link.' }, 400);

  if (claim.kind === 'export') {
    const data = await exportSubjectData(claim.workspaceId, { email: claim.email });
    await logPrivacyRequest(claim.workspaceId, 'access', { email: claim.email }, {
      status: 'completed',
      note: 'verified email export',
    });
    return c.json({ success: true, kind: 'export', exportedAt: new Date().toISOString(), data });
  }

  const result = await deleteSubjectData(claim.workspaceId, { email: claim.email });
  await logPrivacyRequest(claim.workspaceId, 'deletion', { email: claim.email }, {
    status: 'completed',
    resultJson: result,
  });
  return c.json({ success: true, kind: 'delete', ...result });
});

/* ------- Authenticated operator DSAR tooling (workspace-scoped) ----------- */
// These live under /api/workspaces and are therefore behind the API-key guard.
// The data controller (workspace operator) may act on any subject in-scope.

app.get('/api/workspaces/:workspaceId/privacy/status', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  const status = await getSubjectStatus(workspace.id, {
    visitorId: c.req.query('visitorId') ?? null,
    email: c.req.query('email') ?? null,
  });
  return c.json({ workspaceId: workspace.id, ...status });
});

app.get('/api/workspaces/:workspaceId/privacy/export', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  const visitorId = c.req.query('visitorId') ?? null;
  const email = c.req.query('email') ?? null;
  if (!visitorId && !email) return c.json({ error: 'visitorId or email required' }, 400);
  const data = await exportSubjectData(workspace.id, { visitorId, email });
  await logPrivacyRequest(workspace.id, 'access', { visitorId, email }, {
    status: 'completed',
    note: 'operator export',
  });
  return c.json({ workspaceId: workspace.id, subject: { visitorId, email }, exportedAt: new Date().toISOString(), data });
});

app.post('/api/workspaces/:workspaceId/privacy/optout', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  const parsed = privacySubjectSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Invalid payload', issues: parsed.error.flatten() }, 400);
  if (!parsed.data.visitorId && !parsed.data.email) return c.json({ error: 'visitorId or email required' }, 400);
  const result = await recordOptOut(workspace.id, parsed.data, 'admin');
  await logPrivacyRequest(workspace.id, 'optout', parsed.data, { status: 'completed', resultJson: result });
  return c.json({ success: true, optedOut: true, ...result });
});

app.post('/api/workspaces/:workspaceId/privacy/delete', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  const parsed = privacySubjectSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Invalid payload', issues: parsed.error.flatten() }, 400);
  if (!parsed.data.visitorId && !parsed.data.email) return c.json({ error: 'visitorId or email required' }, 400);
  const result = await deleteSubjectData(workspace.id, parsed.data);
  await logPrivacyRequest(workspace.id, 'deletion', parsed.data, { status: 'completed', resultJson: result });
  return c.json({ success: true, deleted: true, ...result });
});

/**
 * GET /api/workspaces/:id/privacy/ad-audience.csv — export customer emails for
 * ad-platform audience upload, SHA-256 hashed (never raw), per §6. Excludes
 * opted-out subjects. One hashed email per line for Meta/Google Ads ingestion.
 */
app.get('/api/workspaces/:workspaceId/privacy/ad-audience.csv', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const [customers, optOuts] = await Promise.all([
    prisma.customer.findMany({
      where: { workspaceId: workspace.id, email: { not: null } },
      select: { email: true },
    }),
    prisma.privacyOptOut.findMany({
      where: { workspaceId: workspace.id, subjectType: { in: ['email', 'email_hash'] } },
      select: { subjectType: true, subjectValue: true },
    }),
  ]);

  const suppressedEmails = new Set(optOuts.filter((o) => o.subjectType === 'email').map((o) => o.subjectValue));
  const suppressedHashes = new Set(optOuts.filter((o) => o.subjectType === 'email_hash').map((o) => o.subjectValue));

  const rows = ['sha256_email'];
  const seen = new Set<string>();
  for (const cust of customers) {
    if (!cust.email) continue;
    const normalized = cust.email.trim().toLowerCase();
    if (suppressedEmails.has(normalized)) continue;
    const hash = hashEmail(normalized);
    if (suppressedHashes.has(hash) || seen.has(hash)) continue;
    seen.add(hash);
    rows.push(hash);
  }

  await recordExportAudit(workspace.id, { kind: 'ad_audience_hashed', rowCount: rows.length - 1 });

  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', 'attachment; filename="ad-audience-sha256.csv"');
  return c.body(rows.join('\n'));
});

app.post('/api/workspaces/:workspaceId/webhooks/preview', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

    const parsedBody = providerWebhookPreviewSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsedBody.success) {
      return c.json({ error: 'Invalid preview payload', issues: parsedBody.error.flatten() }, 400);
    }

    const provider = parsedBody.data.provider.toLowerCase();
    if (!isWebhookProvider(provider)) {
      return c.json({ error: `Unsupported webhook provider: ${provider}` }, 400);
    }

    const mapped = mapWebhookPayload(provider, parsedBody.data.payload);
    return c.json({
      workspaceId: workspace.id,
      workspaceSlug: workspace.slug,
      webhookUrl: buildProviderWebhookUrl(c, workspace.slug, provider),
      mapped,
      resolvable: Boolean(mapped),
      hint: mapped ? null : 'Include t1o1_smart_link_id or t1o1_content_id in provider metadata/custom fields.',
    });
  } catch (error) {
    console.error('Webhook preview error:', error);
    return c.json({ error: 'Failed to preview webhook payload' }, 500);
  }
});

app.get('/api/workspaces/:workspaceId/webhooks/events', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const provider = c.req.query('provider')?.toLowerCase();
  const status = c.req.query('status')?.toLowerCase();
  const limit = parseLimit(c.req.query('limit'), 50, 200);

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

    const events = await prisma.webhookEvent.findMany({
      where: {
        workspaceId: workspace.id,
        provider: provider || undefined,
        status: status || undefined,
      },
      orderBy: { receivedAt: 'desc' },
      take: limit,
    });

    return c.json({
      workspaceId: workspace.id,
      workspaceSlug: workspace.slug,
      events: events.map((event) => ({
        id: event.id,
        provider: event.provider,
        providerEventId: event.providerEventId,
        status: event.status,
        error: event.error,
        receivedAt: event.receivedAt.toISOString(),
        processedAt: event.processedAt?.toISOString() ?? null,
        payload: event.payload,
      })),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Webhook events list error:', error);
    return c.json({ error: 'Failed to list webhook events' }, 500);
  }
});

app.post('/api/workspaces/:workspaceId/webhooks/:eventId/replay', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const eventId = c.req.param('eventId');

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

    const event = await prisma.webhookEvent.findFirst({
      where: { id: eventId, workspaceId: workspace.id },
    });
    if (!event) return c.json({ error: 'Webhook event not found' }, 404);
    if (!isWebhookProvider(event.provider)) {
      return c.json({ error: `Unsupported webhook provider: ${event.provider}` }, 400);
    }

    if (event.status === 'processed') {
      return c.json({
        success: true,
        duplicate: true,
        webhookEventId: event.id,
        provider: event.provider,
        providerEventId: event.providerEventId,
        timestamp: new Date().toISOString(),
      });
    }

    await prisma.webhookEvent.update({
      where: { id: event.id },
      data: { status: 'replayed', error: null },
    });

    const captured = await captureAndQueueProviderWebhook({
      workspaceId: workspace.id,
      provider: event.provider,
      payload: event.payload,
      externalEventId: normalizeExternalEventId(workspace.id, event.provider, event.providerEventId),
    });

    if (!captured) {
      await prisma.webhookEvent.update({
        where: { id: event.id },
        data: {
          status: 'failed',
          error: 'Replay could not resolve Track1on1 attribution fields from webhook payload',
          processedAt: new Date(),
        },
      });
      return c.json({
        error: 'Could not resolve Track1on1 attribution fields from webhook payload',
        webhookEventId: event.id,
      }, 422);
    }

    await prisma.webhookEvent.update({
      where: { id: event.id },
      data: { status: 'processed', error: null, processedAt: new Date() },
    });

    return c.json({
      success: true,
      webhookEventId: event.id,
      provider: captured.mapped.provider,
      providerEventType: captured.mapped.providerEventType,
      eventType: captured.mapped.eventType,
      conversionId: captured.conversion.id,
      visitorId: captured.visitorId,
      journeyId: captured.journeyId,
      jobId: captured.jobId,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Webhook replay error:', error);
    return c.json({ error: 'Failed to replay webhook event' }, 500);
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
    const job = await attributionQueue.add('calculate', { workspaceId });
    return c.json({ success: true, jobId: job.id, message: 'Attribution recalculation queued' });
  } catch (error) {
    console.error('Attribution trigger error:', error);
    return c.json({ error: 'Failed to queue attribution job' }, 500);
  }
});

/**
 * Attribution timeseries: daily cash, bookings, forms, clicks + traffic-source
 * donut + top-line totals. Supports firstTouch/lastTouch attribution mode.
 */
app.get('/api/workspaces/:workspaceId/attribution/timeseries', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const rangeDays = parseLimit(c.req.query('days'), 30, 365);
  const attributionMode = (c.req.query('mode') ?? 'lastTouch') as AttributionMode;
  if (!['firstTouch', 'lastTouch'].includes(attributionMode)) {
    return c.json({ error: 'mode must be firstTouch or lastTouch' }, 400);
  }

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

    // Pull click events from ClickHouse (deeplink vs non-deeplink per day).
    let clickEvents: Array<{ occurredAt: Date; isDeeplink: boolean }> = [];
    try {
      const chRows = await getDailyClickEvents(workspace.id, rangeDays);
      for (const row of chRows ?? []) {
        const d = new Date(row.date);
        for (let i = 0; i < (row.deeplink_clicks ?? 0); i++) {
          clickEvents.push({ occurredAt: d, isDeeplink: true });
        }
        for (let i = 0; i < (row.non_deeplink_clicks ?? 0); i++) {
          clickEvents.push({ occurredAt: d, isDeeplink: false });
        }
      }
    } catch {
      // ClickHouse fallback — clicks will be 0
    }

    // Workspace-wide country distribution for the overview globe (ClickHouse).
    let countries: Array<{ country: string; clicks: number; uniqueVisitors: number; conversions: number; revenue: number }> = [];
    try {
      const rows = await getWorkspaceCountryBreakdown(workspace.id, rangeDays);
      countries = (rows ?? []).map((r) => ({
        country: r.country,
        clicks: Number(r.clicks ?? 0),
        uniqueVisitors: Number(r.unique_visitors ?? 0),
        conversions: Number(r.conversions ?? 0),
        revenue: Number(r.revenue ?? 0),
      }));
    } catch {
      // ClickHouse unavailable — globe will render with no markers
    }

    const data = await getAttributionTimeseries(workspace.id, {
      rangeDays,
      attributionMode,
      clickEvents,
      countries,
    });

    return c.json(data);
  } catch (error) {
    console.error('Attribution timeseries error:', error);
    return c.json({ error: 'Internal server error' }, 500);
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

/**
 * YouTube API Integration - Sync video metadata from YouTube Data API
 */
/**
 * POST /api/workspaces/:id/youtube/disconnect — compliance disconnect flow:
 * stop pulling data, revoke the OAuth token with Google immediately, mark the
 * sources for purge, and (optionally) delete cached YouTube data right away.
 * Pass { "deleteNow": true } to erase immediately instead of within 7 days.
 */
app.post('/api/workspaces/:workspaceId/youtube/disconnect', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const body = (await c.req.json().catch(() => ({}))) as { deleteNow?: boolean };

  const disconnect = await disconnectYouTube(workspace.id);
  const socialConnection = await prisma.integrationConnection.findUnique({
    where: { workspaceId_provider: { workspaceId: workspace.id, provider: 'zernio' } },
    select: { id: true, metadata: true },
  });
  const socialMetadata = socialConnection?.metadata as SocialConnectionMetadata | null;
  const socialAccounts = Array.isArray(socialMetadata?.accounts) ? socialMetadata.accounts : [];
  const availableSocialAccounts = Array.isArray(socialMetadata?.availableAccounts) ? socialMetadata.availableAccounts : socialAccounts;
  const youtubeAccounts = socialAccounts.filter((account) => account.platform.toLowerCase() === 'youtube');
  const keptAccounts = socialAccounts.filter((account) => account.platform.toLowerCase() !== 'youtube');
  const keptAvailableAccounts = availableSocialAccounts.filter((account) => account.platform.toLowerCase() !== 'youtube');
  const remoteYouTubeAccounts = Array.from(
    new Map(
      [...youtubeAccounts, ...availableSocialAccounts.filter((account) => account.platform.toLowerCase() === 'youtube')]
        .map((account) => [account.accountId, account]),
    ).values(),
  );
  const zernioDisconnectErrors: Array<{ accountId: string; message: string }> = [];

  if (isZernioConfigured()) {
    for (const account of remoteYouTubeAccounts) {
      try {
        await zernioDeleteAccount(account.accountId);
      } catch (error) {
        zernioDisconnectErrors.push({
          accountId: account.accountId,
          message: error instanceof Error ? error.message : 'Failed to disconnect social account',
        });
      }
    }
  }

  if (socialConnection && remoteYouTubeAccounts.length > 0) {
    await prisma.integrationConnection.update({
      where: { id: socialConnection.id },
      data: {
        status: keptAccounts.length > 0 ? 'connected' : 'disconnected',
        disconnectedAt: keptAccounts.length > 0 ? null : new Date(),
        metadata: toPrismaJson({
          ...(socialMetadata ?? {}),
          accounts: keptAccounts,
          availableAccounts: keptAvailableAccounts,
          selectedAccountIds: {
            ...(socialMetadata?.selectedAccountIds ?? {}),
            youtube: [],
          },
          lastYoutubeDisconnectAt: new Date().toISOString(),
          youtubeDisconnectErrors: zernioDisconnectErrors,
        }),
      },
    });
  }

  const deletion = body.deleteNow ? await deleteYouTubeData(workspace.id) : null;

  return c.json({
    success: true,
    provider: 'youtube',
    tokenRevoked: disconnect.tokenRevoked,
    revokeStatus: disconnect.revokeStatus,
    sourcesMarked: disconnect.sourcesMarked,
    socialAccountsRemoved: remoteYouTubeAccounts.length,
    socialDisconnectErrors: zernioDisconnectErrors,
    dataDeleted: deletion,
    purgeWithinDays: deletion ? 0 : config.YOUTUBE_DISCONNECT_PURGE_DAYS,
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/workspaces/:workspaceId/youtube/sources', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');

  if (!config.YOUTUBE_API_KEY) {
    return c.json({ error: 'YouTube API key not configured' }, 500);
  }

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const parsedBody = connectYouTubeChannelSchema.safeParse(await c.req.json());
    if (!parsedBody.success) {
      return c.json({
        error: 'Invalid YouTube channel payload',
        issues: parsedBody.error.flatten(),
      }, 400);
    }

    const channelInput = extractYouTubeChannelInput(parsedBody.data.channel);
    if (!channelInput) {
      return c.json({
        error: 'Use a YouTube channel ID, /channel/ URL, or @handle URL.',
      }, 400);
    }

    const channel = await fetchYouTubeChannelMetadata(channelInput);
    if (!channel) {
      return c.json({ error: 'YouTube channel not found' }, 404);
    }

    try {
      await assertCanAttachYouTubeChannelSource(workspace.id, channel.channelId);
    } catch (limitError) {
      if (limitError instanceof PlanLimitError) {
        return c.json(
          { error: limitError.message, code: limitError.code, limit: limitError.limit, current: limitError.current },
          limitError.status,
        );
      }
      throw limitError;
    }

    const source = await prisma.contentSource.upsert({
      where: {
        workspaceId_platform_platformId: {
          workspaceId: workspace.id,
          platform: 'YOUTUBE',
          platformId: channel.channelId,
        },
      },
      update: {
        displayName: parsedBody.data.displayName ?? channel.title,
        disconnectedAt: null,
      },
      create: {
        workspaceId: workspace.id,
        platform: 'YOUTUBE',
        platformId: channel.channelId,
        displayName: parsedBody.data.displayName ?? channel.title,
      },
    });

    const importVideos = parsedBody.data.importVideos ?? true;
    const videos = importVideos
      ? await fetchYouTubeChannelVideos(channel.channelId, parsedBody.data.maxResults ?? 10)
      : [];

    for (const video of videos) {
      await upsertYouTubeVideo(workspace.id, video, { upsertSource: false });
    }

    return c.json({
      success: true,
      workspaceId: workspace.id,
      source: {
        id: source.id,
        platformId: source.platformId,
        displayName: source.displayName,
      },
      imported: videos.length,
      videos: videos.map((video) => ({
        videoId: video.videoId,
        title: video.title,
        channelTitle: video.channelTitle,
      })),
      message: `Connected ${source.displayName}; imported ${videos.length} videos`,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('YouTube source connect error:', error);
    return c.json({
      error: 'Failed to connect YouTube channel',
      message: error instanceof Error ? error.message : 'Unknown error',
    }, 500);
  }
});

app.post('/api/workspaces/:workspaceId/youtube/select-account', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');

  if (!config.YOUTUBE_API_KEY) {
    return c.json({ error: 'YouTube API key not configured' }, 500);
  }

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

    const parsedBody = selectYouTubeAccountSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsedBody.success) {
      return c.json({ error: 'Invalid YouTube account selection', issues: parsedBody.error.flatten() }, 400);
    }

    const connection = await prisma.integrationConnection.findUnique({
      where: { workspaceId_provider: { workspaceId: workspace.id, provider: 'zernio' } },
      select: { providerAccountId: true, metadata: true },
    });
    const metadata = (connection?.metadata as SocialConnectionMetadata | null) ?? {};
    const profileId = metadata.profileId ?? connection?.providerAccountId ?? null;
    const availableAccounts = Array.isArray(metadata.availableAccounts)
      ? metadata.availableAccounts
      : Array.isArray(metadata.accounts)
        ? metadata.accounts
        : [];
    const account = availableAccounts.find(
      (item) => item.platform.toLowerCase() === 'youtube' && item.accountId === parsedBody.data.accountId,
    );
    if (!account) {
      return c.json({ error: 'Selected YouTube account is not available. Reconnect YouTube and try again.' }, 404);
    }

    const resolved = await resolveYouTubeAccountChannel(account);
    if (!resolved.platformId) {
      return c.json({ error: 'Could not resolve a channel id for the selected YouTube account.' }, 422);
    }

    try {
      await assertCanAttachYouTubeChannelSource(workspace.id, resolved.platformId);
    } catch (limitError) {
      if (limitError instanceof PlanLimitError) {
        return c.json(
          { error: limitError.message, code: limitError.code, limit: limitError.limit, current: limitError.current },
          limitError.status,
        );
      }
      throw limitError;
    }

    const selectedAccountIds = {
      ...(metadata.selectedAccountIds ?? {}),
      youtube: [account.accountId],
    };
    const activeAccounts = [
      ...(Array.isArray(metadata.accounts) ? metadata.accounts.filter((item) => item.platform.toLowerCase() !== 'youtube') : []),
      account,
    ];

    await prisma.integrationConnection.update({
      where: { workspaceId_provider: { workspaceId: workspace.id, provider: 'zernio' } },
      data: {
        status: 'connected',
        metadata: toPrismaJson({
          ...metadata,
          profileId,
          accounts: activeAccounts,
          availableAccounts,
          selectedAccountIds,
        }),
      },
    });

    const { source, videos } = await activateYouTubeAccountForWorkspace(
      workspace.id,
      profileId,
      account,
      {
        importVideos: parsedBody.data.importVideos ?? true,
        maxResults: parsedBody.data.maxResults ?? 25,
      },
    );

    return c.json({
      success: true,
      workspaceId: workspace.id,
      selectedAccountId: account.accountId,
      source: {
        id: source.id,
        platformId: source.platformId,
        displayName: source.displayName,
      },
      imported: videos.length,
      videos: videos.map((video) => ({
        videoId: video.videoId,
        title: video.title,
        channelTitle: video.channelTitle,
      })),
      message: `Selected ${source.displayName}; imported ${videos.length} videos`,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('YouTube account select error:', error);
    return c.json({
      error: 'Failed to select YouTube account',
      message: error instanceof Error ? error.message : 'Unknown error',
    }, 500);
  }
});

app.post('/api/workspaces/:workspaceId/youtube/videos', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');

  if (!config.YOUTUBE_API_KEY) {
    return c.json({ error: 'YouTube API key not configured' }, 500);
  }

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const parsedBody = addYouTubeVideoSchema.safeParse(await c.req.json());
    if (!parsedBody.success) {
      return c.json({
        error: 'Invalid YouTube video payload',
        issues: parsedBody.error.flatten(),
      }, 400);
    }

    const videoId = extractYouTubeVideoId(parsedBody.data.video);
    if (!videoId) {
      return c.json({ error: 'Use a YouTube video URL or 11-character video ID.' }, 400);
    }

    const [video] = await fetchYouTubeVideoMetadata([videoId]);
    if (!video) {
      return c.json({ error: 'YouTube video not found' }, 404);
    }

    if (video.channelId) {
      try {
        await assertCanAttachYouTubeChannelSource(workspace.id, video.channelId);
      } catch (limitError) {
        if (limitError instanceof PlanLimitError) {
          return c.json(
            { error: limitError.message, code: limitError.code, limit: limitError.limit, current: limitError.current },
            limitError.status,
          );
        }
        throw limitError;
      }
    }

    const content = await upsertYouTubeVideo(workspace.id, video);

    return c.json({
      success: true,
      workspaceId: workspace.id,
      contentId: content.id,
      video: {
        videoId: video.videoId,
        title: video.title,
        channelId: video.channelId,
        channelTitle: video.channelTitle,
        commentCount: video.commentCount,
      },
      message: `Added ${video.title}`,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('YouTube video add error:', error);
    return c.json({
      error: 'Failed to add YouTube video',
      message: error instanceof Error ? error.message : 'Unknown error',
    }, 500);
  }
});

app.post('/api/workspaces/:workspaceId/youtube/sync', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const importChannel = parseBoolean(c.req.query('importChannel'), true);
  const maxResults = parseLimit(c.req.query('maxResults'), 25, 50);
  const metadataLimit = parseLimit(c.req.query('limit'), 100, 200);

  if (!config.YOUTUBE_API_KEY) {
    return c.json({ error: 'YouTube API key not configured' }, 500);
  }

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const workspaceId = workspace.id;

    const channelImport = importChannel
      ? await importYouTubeChannelVideos(workspaceId, maxResults)
      : { sources: 0, imported: 0, videoIds: [], errors: [] };
    const metadata = await refreshTrackedYouTubeMetadata(workspaceId, metadataLimit);
    const removedPlaceholderSources = await removePlaceholderYouTubeSources(workspaceId);

    return c.json({
      success: true,
      workspaceId,
      imported: channelImport.imported,
      synced: metadata.synced,
      total: metadata.requested,
      sourceCount: channelImport.sources,
      removedPlaceholderSources,
      importErrors: channelImport.errors,
      videos: metadata.videos,
      message: `Imported ${channelImport.imported} channel videos, refreshed ${metadata.synced} tracked videos, removed ${removedPlaceholderSources} placeholder sources`,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('YouTube sync error:', error);
    return c.json({ error: 'Failed to sync YouTube metadata' }, 500);
  }
});

/**
 * YouTube API - Get video metadata for dashboard
 */
app.get('/api/workspaces/:workspaceId/youtube/videos', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const workspaceId = workspace.id;

    // Get all YouTube content for this workspace
    const youtubeContent = await prisma.content.findMany({
      where: {
        workspaceId,
        platform: 'YOUTUBE',
      },
      include: {
        attributions: {
          where: {
            attributionRun: { status: 'COMPLETED' },
          },
          orderBy: {
            calculatedAt: 'desc',
          },
          take: 1,
        },
      },
      orderBy: {
        publishedAt: 'desc',
      },
    });

    const videos = youtubeContent.map(content => ({
      videoId: content.externalId,
      title: content.title,
      url: content.url,
      thumbnailUrl: content.thumbnailUrl,
      durationSec: content.durationSec,
      views: toJsonNumber(content.viewCount),
      likeCount: toJsonNumber(content.likeCount),
      commentCount: toJsonNumber(content.commentCount),
      publishedAt: content.publishedAt,
      attributedRevenue: content.attributions.reduce((sum, attr) => sum + Number(attr.revenueUsd), 0),
    }));

    return c.json({
      workspaceId,
      videos,
      total: videos.length,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('YouTube videos API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * YouTube API - realtime sync status for dashboard polling.
 */
app.get('/api/workspaces/:workspaceId/youtube/status', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const workspaceId = workspace.id;
    const [
      sources,
      trackedVideos,
      latestVideoSync,
      syncedComments,
      topLevelComments,
      replyComments,
      commentsByContent,
      latestCommentSync,
      pendingCommentAnalysis,
      analyzedComments,
      syncStates,
      plan,
      zernioSocialConnection,
    ] = await Promise.all([
      prisma.contentSource.findMany({
        where: { workspaceId, platform: 'YOUTUBE' },
        select: {
          id: true,
          platformId: true,
          displayName: true,
          disconnectedAt: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.content.findMany({
        where: { workspaceId, platform: 'YOUTUBE' },
        select: {
          id: true,
          externalId: true,
          title: true,
          commentCount: true,
          lastSyncedAt: true,
          publishedAt: true,
        },
        orderBy: { publishedAt: 'desc' },
        take: 200,
      }),
      prisma.content.findFirst({
        where: { workspaceId, platform: 'YOUTUBE', lastSyncedAt: { not: null } },
        select: { lastSyncedAt: true },
        orderBy: { lastSyncedAt: 'desc' },
      }),
      prisma.youTubeComment.count({ where: { workspaceId } }),
      prisma.youTubeComment.count({ where: { workspaceId, parentCommentId: null } }),
      prisma.youTubeComment.count({ where: { workspaceId, parentCommentId: { not: null } } }),
      prisma.youTubeComment.groupBy({
        by: ['contentId'],
        where: { workspaceId },
        _count: { _all: true },
      }),
      prisma.youTubeComment.findFirst({
        where: { workspaceId },
        select: { syncedAt: true },
        orderBy: { syncedAt: 'desc' },
      }),
      prisma.youTubeComment.count({ where: { workspaceId, analysisStatus: 'pending' } }),
      prisma.youTubeComment.count({ where: { workspaceId, analysisStatus: 'analyzed' } }),
      prisma.youTubeSyncState.findMany({
        where: { workspaceId },
        select: {
          contentId: true,
          externalVideoId: true,
          status: true,
          syncMode: true,
          nextPageToken: true,
          lastStartedAt: true,
          lastCompletedAt: true,
          lastPageSyncedAt: true,
          lastError: true,
          pagesSynced: true,
          commentsSynced: true,
          createdComments: true,
          updatedComments: true,
          unchangedComments: true,
          totalReportedComments: true,
          exhaustedAt: true,
        },
      }),
      getWorkspacePlan(workspaceId),
      prisma.integrationConnection.findUnique({
        where: { workspaceId_provider: { workspaceId, provider: 'zernio' } },
        select: {
          status: true,
          metadata: true,
          connectedAt: true,
          updatedAt: true,
        },
      }),
    ]);
    const expectedComments = trackedVideos.reduce((sum, video) => sum + toJsonNumber(video.commentCount), 0);
    const placeholderSources = sources.filter((source) =>
      source.platformId.startsWith('UCacme') || source.platformId.toLowerCase().includes('demo')
    );
    const realSources = sources.filter((source) => source.disconnectedAt === null && !placeholderSources.some((placeholder) => placeholder.id === source.id));
    const syncStateCounts = syncStates.reduce(
      (acc, state) => {
        const key = state.status === 'quota_limited' ? 'quotaLimited' : state.status;
        acc[key] = (acc[key] ?? 0) + 1;
        return acc;
      },
      {} as Record<string, number>,
    );
    const videosExhausted = syncStates.filter((state) => state.status === 'completed' && !state.nextPageToken).length;
    const apiCursorsExhausted = trackedVideos.length > 0 && syncStates.length >= trackedVideos.length && videosExhausted >= trackedVideos.length;
    const reportedCoveragePercent = expectedComments > 0 ? Number(((syncedComments / expectedComments) * 100).toFixed(4)) : null;
    const commentsFullySynced = apiCursorsExhausted && (expectedComments === 0 || syncedComments >= expectedComments);
    const commentCountByContentId = new Map(commentsByContent.map((row) => [row.contentId, row._count._all]));
    const latestSyncError = syncStates
      .filter((state) => state.lastError)
      .sort((a, b) => (b.lastCompletedAt?.getTime() ?? 0) - (a.lastCompletedAt?.getTime() ?? 0))[0]?.lastError ?? null;
    const commentSyncQueueCounts = await youtubeCommentSyncQueue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed', 'paused');
    const repeatableCommentSyncs = await youtubeCommentSyncQueue.getRepeatableJobs();
    const dataCompleteness = {
      hasApiKey: Boolean(config.YOUTUBE_API_KEY),
      hasRealYouTubeSource: realSources.length > 0,
      hasPlaceholderSources: placeholderSources.length > 0,
      metadataSynced: trackedVideos.length > 0 && trackedVideos.some((video) => video.lastSyncedAt),
      commentsSynced: syncedComments > 0,
      commentsFullySynced,
      apiCursorsExhausted,
      commentsAnalyzed: analyzedComments > 0,
      clickhouseConnected: false,
    };

    let clickhouseStatus: 'ok' | 'error' = 'error';
    try {
      const ping = await clickhouse.ping();
      clickhouseStatus = ping.success ? 'ok' : 'error';
    } catch (error) {
      console.error('ClickHouse YouTube status check failed:', error);
    }
    dataCompleteness.clickhouseConnected = clickhouseStatus === 'ok';
    const socialMetadata = (zernioSocialConnection?.metadata as SocialConnectionMetadata | null) ?? {};
    const zernioAccounts = Array.isArray(socialMetadata.accounts) ? socialMetadata.accounts : [];
    const availableZernioAccounts = Array.isArray(socialMetadata.availableAccounts) ? socialMetadata.availableAccounts : zernioAccounts;
    const zernioYouTubeAccounts = zernioAccounts.filter((account) => account.platform.toLowerCase() === 'youtube');
    const availableYouTubeAccounts = availableZernioAccounts.filter((account) => account.platform.toLowerCase() === 'youtube');
    const selectedYouTubeAccountIds = socialMetadata.selectedAccountIds?.youtube ?? [];
    const hasYouTubeSocialConnection =
      zernioSocialConnection?.status === 'connected' && (zernioYouTubeAccounts.length > 0 || availableYouTubeAccounts.length > 0);
    const channelLimit = plan.maxYoutube < 0 ? null : plan.maxYoutube;

    return c.json({
      workspaceId,
      apiKeyConfigured: Boolean(config.YOUTUBE_API_KEY),
      connectedSources: sources.length,
      realConnectedSources: realSources.length,
      placeholderSources: placeholderSources.length,
      plan: {
        key: plan.key,
        name: plan.name,
        maxYoutube: plan.maxYoutube,
      },
      channelLimit,
      canConnectMoreChannels: channelLimit === null || realSources.length < channelLimit,
      youtubeOAuth: {
        connected: hasYouTubeSocialConnection,
        status: hasYouTubeSocialConnection ? 'connected' : (zernioSocialConnection?.status ?? 'disconnected'),
        hasAnalyticsScope: hasYouTubeSocialConnection,
        reconnectRequiredForEstimates: false,
        connectedAt: zernioSocialConnection?.connectedAt?.toISOString() ?? null,
        updatedAt: zernioSocialConnection?.updatedAt?.toISOString() ?? null,
        accounts: zernioYouTubeAccounts,
        availableAccounts: availableYouTubeAccounts,
        selectedAccountIds: selectedYouTubeAccountIds,
        selectionRequired: availableYouTubeAccounts.length > 1 && selectedYouTubeAccountIds.length === 0,
      },
      sources: sources.map((source) => ({
        id: source.id,
        platformId: source.platformId,
        displayName: source.displayName,
        isPlaceholder: source.platformId.startsWith('UCacme') || source.platformId.toLowerCase().includes('demo'),
        disconnectedAt: source.disconnectedAt?.toISOString() ?? null,
        createdAt: source.createdAt.toISOString(),
        updatedAt: source.updatedAt.toISOString(),
      })),
      trackedVideos: trackedVideos.length,
      expectedComments,
      syncedComments,
      topLevelComments,
      replyComments,
      pendingCommentAnalysis,
      analyzedComments,
      commentSync: {
        queued: syncStateCounts.queued ?? 0,
        running: syncStateCounts.running ?? 0,
        partial: syncStateCounts.partial ?? 0,
        completed: syncStateCounts.completed ?? 0,
        failed: syncStateCounts.failed ?? 0,
        quotaLimited: syncStateCounts.quotaLimited ?? 0,
        videosWithState: syncStates.length,
        videosExhausted,
        apiCursorsExhausted,
        commentsFullySynced,
        coveragePercent: reportedCoveragePercent,
        reportedCoveragePercent,
        latestError: latestSyncError,
        queue: commentSyncQueueCounts,
        realtimeEnabled: repeatableCommentSyncs.some((job) => job.name === 'realtime-sync'),
        repeatableJobs: repeatableCommentSyncs.length,
      },
      videoSyncStates: trackedVideos.map((video) => {
        const state = syncStates.find((item) => item.contentId === video.id);
        return {
          videoId: video.externalId,
          title: video.title,
          reportedComments: toJsonNumber(video.commentCount),
          status: state?.status ?? 'not_started',
          syncMode: state?.syncMode ?? null,
          hasNextPage: Boolean(state?.nextPageToken),
          pagesSynced: state?.pagesSynced ?? 0,
          commentsSynced: commentCountByContentId.get(video.id) ?? 0,
          syncAttemptsCount: state?.commentsSynced ?? 0,
          lastStartedAt: state?.lastStartedAt?.toISOString() ?? null,
          lastCompletedAt: state?.lastCompletedAt?.toISOString() ?? null,
          lastPageSyncedAt: state?.lastPageSyncedAt?.toISOString() ?? null,
          lastError: state?.lastError ?? null,
          exhaustedAt: state?.exhaustedAt?.toISOString() ?? null,
        };
      }),
      latestVideoSyncedAt: latestVideoSync?.lastSyncedAt?.toISOString() ?? null,
      latestCommentSyncedAt: latestCommentSync?.syncedAt?.toISOString() ?? null,
      clickhouseStatus,
      dataCompleteness,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('YouTube status API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * YouTube API - Unified dashboard endpoint.
 * Returns card-ready YouTube data:
 *  - YouTube metadata (title, duration, views, likes, comments, thumbnail, publishedAt)
 *  - Attribution revenue (Prisma ContentAttribution)
 *  - Engagement (clicks/leads) from ClickHouse timestamp heatmap
 *
 * Query params:
 *  - sync=true  : refresh metadata from YouTube Data API before responding
 *  - limit=N    : cap number of videos (default 50, max 200)
 */
app.get('/api/workspaces/:workspaceId/youtube/dashboard', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const shouldSync = c.req.query('sync') === 'true';
  const limitParam = Number.parseInt(c.req.query('limit') ?? '50', 10);
  const limit = Math.min(Math.max(Number.isFinite(limitParam) ? limitParam : 50, 1), 200);

  try {
    // 1. Resolve workspace by slug first, then by id (slug-friendly API)
    let workspace = await prisma.workspace.findUnique({ where: { slug: workspaceIdOrSlug } });
    if (!workspace) {
      workspace = await prisma.workspace.findUnique({ where: { id: workspaceIdOrSlug } });
    }

    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    const workspaceId = workspace.id;

    // 2. Optionally trigger YouTube metadata refresh (best-effort, non-blocking on failure)
    let synced = false;
    if (shouldSync && config.YOUTUBE_API_KEY) {
      try {
        const youtubeContent = await prisma.content.findMany({
          where: { workspaceId, platform: 'YOUTUBE' },
          select: { externalId: true },
        });
        const videoIds = youtubeContent.map(c => c.externalId).filter(Boolean);
        const metadata = await fetchYouTubeVideoMetadata(videoIds);

        for (const video of metadata) {
          await prisma.content.updateMany({
            where: { workspaceId, platform: 'YOUTUBE', externalId: video.videoId },
            data: {
              title: video.title,
              description: video.description,
              url: `https://youtube.com/watch?v=${video.videoId}`,
              thumbnailUrl: video.thumbnailUrl,
              durationSec: video.durationSec,
              viewCount: video.viewCount,
              likeCount: video.likeCount,
              commentCount: video.commentCount,
        channelTitle: video.channelTitle,
        publishedAt: new Date(video.publishedAt),
        lastSyncedAt: new Date(),
      },
          });
        }
        synced = true;
      } catch (syncError) {
        console.error('YouTube dashboard sync failed (continuing with cached data):', syncError);
      }
    }

    // 3. Load YouTube content with attribution revenue aggregates
    const youtubeContent = await prisma.content.findMany({
      where: { workspaceId, platform: 'YOUTUBE' },
      include: {
        attributions: {
          where: { attributionRun: { status: 'COMPLETED' } },
        },
      },
      orderBy: { publishedAt: 'desc' },
      take: limit,
    });

    // 4. Load ClickHouse engagement metrics (timestamp heatmap) in one round-trip
    let heatmap: Array<{ video_id: string; clicks: number; conversions: number; revenue: number }> = [];
    try {
      const rows = await getYoutubeTimestampHeatmap(workspaceId, undefined);
      heatmap = (rows || []).map((r) => ({
        video_id: r.video_id,
        clicks: Number((r as any).clicks ?? 0),
        conversions: Number((r as any).conversions ?? 0),
        revenue: Number((r as any).revenue ?? 0),
      }));
    } catch (chError) {
      console.error('ClickHouse heatmap read failed (continuing with zeros):', chError);
    }
    const engagementByVideo = new Map(heatmap.map((h) => [h.video_id, h]));

    // 5. Build card-ready payload
    const videos: YouTubeVideoCard[] = youtubeContent.map((content) => {
      const engagement = engagementByVideo.get(content.externalId);
      const attributedRevenue = content.attributions.reduce(
        (sum, attr) => sum + Number(attr.revenueUsd),
        0
      );

      // Prefer real engagement (clicks/conversions) from ClickHouse, fall back to 0
      const clicks = engagement?.clicks ?? 0;
      const leads = engagement?.conversions ?? 0;
      const revenue = attributedRevenue > 0 ? attributedRevenue : engagement?.revenue ?? 0;

      return {
        videoId: content.externalId,
        title: content.title,
        url: content.url,
        thumbnailUrl: content.thumbnailUrl ?? `https://i.ytimg.com/vi/${content.externalId}/hqdefault.jpg`,
        durationSec: content.durationSec,
        views: toJsonNumber(content.viewCount),
        likeCount: toJsonNumber(content.likeCount),
        commentCount: toJsonNumber(content.commentCount),
        publishedAt: content.publishedAt ? content.publishedAt.toISOString() : null,
        clicks,
        leads,
        revenue,
      };
    });

    const response: YouTubeDashboardResponse = {
      workspaceId,
      videos,
      total: videos.length,
      synced,
      timestamp: new Date().toISOString(),
    };

    return c.json(response);
  } catch (error) {
    console.error('YouTube dashboard API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * Video performance: dollar-per-view, dollar-per-click, CTR, booking rate,
 * purchase/booking/form counts per video — the Trakio-comparable business metrics.
 *
 * Click counts are pulled from ClickHouse heatmap (same source as dashboard).
 * Conversion counts come from ConversionTouch records in Prisma.
 */
app.get('/api/workspaces/:workspaceId/youtube/video-performance', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const limit = parseLimit(c.req.query('limit'), 100, 200);

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

    const workspaceId = workspace.id;

    // Build per-video click map from ClickHouse (graceful fallback to empty).
    const clicksByContentId = new Map<string, number>();
    try {
      const heatmapRows = await getYoutubeTimestampHeatmap(workspaceId, undefined);
      // Heatmap is keyed by externalId (video id string) — we need to map to contentId.
      // Store by videoId first, then remap after content lookup.
      const clicksByVideoId = new Map<string, number>();
      for (const row of heatmapRows ?? []) {
        const vid = row.video_id;
        clicksByVideoId.set(vid, (clicksByVideoId.get(vid) ?? 0) + Number((row as any).clicks ?? 0));
      }
      // Map externalId → contentId.
      const allContent = await prisma.content.findMany({
        where: { workspaceId, platform: 'YOUTUBE' },
        select: { id: true, externalId: true },
      });
      for (const content of allContent) {
        const chClicks = clicksByVideoId.get(content.externalId) ?? 0;
        if (chClicks > 0) clicksByContentId.set(content.id, chClicks);
      }
    } catch {
      // ClickHouse unavailable — clicks will be 0, metrics still work
    }

    const metrics = await getVideoPerformanceMetrics(workspaceId, clicksByContentId, limit);
    const funnel = await getWorkspaceFunnelSummary(workspaceId, clicksByContentId);

    return c.json({
      workspaceId,
      funnel,
      videos: metrics,
      total: metrics.length,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Video performance API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * Cross-platform content performance — powers the Funnel Analytics page.
 * Returns every piece of content grouped by platform, each with its link
 * funnel + (where present) auto-DM funnel + per-content rates, plus a
 * workspace-level totals block and a vs-prior delta for the date window.
 */
app.get('/api/workspaces/:workspaceId/funnel/content', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const daysParam = Number(c.req.query('days'));
  const sinceDays = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(daysParam, 365) : undefined;

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
    const workspaceId = workspace.id;

    // Per-content link + DM event counts from ClickHouse (graceful fallback).
    const funnelByContent = new Map<
      string,
      { clicks: number; dmSent: number; dmOpened: number; dmClicked: number }
    >();
    let priorClicks = 0;
    try {
      const window = sinceDays ?? 365;
      const rows = await getContentFunnelEvents(workspaceId, window);
      for (const r of rows) {
        funnelByContent.set(r.content_id, {
          clicks: Number(r.clicks) || 0,
          dmSent: Number(r.dm_sent) || 0,
          dmOpened: Number(r.dm_opened) || 0,
          dmClicked: Number(r.dm_clicked) || 0,
        });
      }
      // Prior window of equal length for the "vs prior" KPI delta.
      const priorRows = await getContentFunnelEvents(workspaceId, window * 2, window);
      priorClicks = priorRows.reduce((s, r) => s + (Number(r.clicks) || 0), 0);
    } catch {
      // ClickHouse unavailable — counts stay 0, conversion metrics still work.
    }

    const items = await getContentPerformanceMetrics(workspaceId, funnelByContent, { sinceDays });
    const totals = summarizeContentFunnel(items);

    // Group by platform, ordered by total cash (best-performing platform first),
    // dropping platforms with zero activity in the window.
    const byPlatform = new Map<string, typeof items>();
    for (const item of items) {
      const list = byPlatform.get(item.platform) ?? [];
      list.push(item);
      byPlatform.set(item.platform, list);
    }
    const groups = Array.from(byPlatform.entries())
      .map(([platform, list]) => {
        const sorted = [...list].sort((a, b) => b.cash - a.cash || b.clicks - a.clicks);
        const groupClicks = sorted.reduce((s, i) => s + i.clicks, 0);
        const groupCash = sorted.reduce((s, i) => s + i.cash, 0);
        return {
          platform,
          label: platformLabel(platform),
          items: sorted,
          clicks: groupClicks,
          cash: groupCash,
        };
      })
      .filter((g) => g.clicks > 0 || g.cash > 0 || g.items.some((i) => i.views > 0))
      .sort((a, b) => b.cash - a.cash || b.clicks - a.clicks);

    const clicksDelta =
      priorClicks > 0 ? Math.round(((totals.clicks - priorClicks) / priorClicks) * 100) : null;

    return c.json({
      workspaceId,
      rangeDays: sinceDays ?? null,
      totals: { ...totals, priorClicks, clicksDelta },
      groups,
      dataStatus: contentPerformanceDataStatus(items),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Funnel content performance API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

async function buildContentPerformanceReport(workspaceId: string, sinceDays?: number) {
  const funnelByContent = new Map<
    string,
    { clicks: number; dmSent: number; dmOpened: number; dmClicked: number }
  >();
  try {
    const rows = await getContentFunnelEvents(workspaceId, sinceDays ?? 365);
    for (const r of rows) {
      funnelByContent.set(r.content_id, {
        clicks: Number(r.clicks) || 0,
        dmSent: Number(r.dm_sent) || 0,
        dmOpened: Number(r.dm_opened) || 0,
        dmClicked: Number(r.dm_clicked) || 0,
      });
    }
  } catch {
    // ClickHouse unavailable: conversion metrics still export from Postgres.
  }

  const items = await getContentPerformanceMetrics(workspaceId, funnelByContent, { sinceDays, limit: 1000 });
  const totals = summarizeContentFunnel(items);
  const dataStatus = contentPerformanceDataStatus(items);
  const rows = items
    .sort((a, b) => b.cash - a.cash || b.clicks - a.clicks)
    .map((item) => ({
      content: item.title,
      platform: item.platform,
      views: item.views,
      conversions: item.forms + item.calls + item.purchases,
      ctrPct: item.ctr,
      optinPct: item.formRate,
      bookPct: item.clicks > 0 ? Math.round((item.calls / item.clicks) * 10000) / 100 : 0,
      revenue: item.cash,
      revenuePerView: item.views > 0 ? Math.round((item.cash / item.views) * 100) / 100 : 0,
      revenuePerTraffic: item.clicks > 0 ? Math.round((item.cash / item.clicks) * 100) / 100 : 0,
      viewStatus: item.dataStatus.views,
      clickStatus: item.dataStatus.clicks,
      conversionStatus: item.dataStatus.conversions,
      revenueStatus: item.dataStatus.revenue,
    }));

  return { rows, totals, dataStatus, generatedAt: new Date().toISOString(), rangeDays: sinceDays ?? null };
}

app.get('/api/workspaces/:workspaceId/reports/content-performance.csv', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  const daysParam = Number(c.req.query('days'));
  const sinceDays = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(daysParam, 365) : undefined;
  const report = await buildContentPerformanceReport(workspace.id, sinceDays);
  const header = [
    'content',
    'platform',
    'views',
    'conversions',
    'ctr_pct',
    'optin_pct',
    'book_pct',
    'revenue',
    'revenue_per_view',
    'revenue_per_traffic',
    'view_status',
    'click_status',
    'conversion_status',
    'revenue_status',
  ];
  const csv = [
    header.map(csvCell).join(','),
    ...report.rows.map((row) => [
      row.content,
      row.platform,
      row.views,
      row.conversions,
      row.ctrPct,
      row.optinPct,
      row.bookPct,
      row.revenue,
      row.revenuePerView,
      row.revenuePerTraffic,
      row.viewStatus,
      row.clickStatus,
      row.conversionStatus,
      row.revenueStatus,
    ].map(csvCell).join(',')),
  ].join('\n');
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="content-performance-${Date.now()}.csv"`);
  return c.body(csv);
});

app.get('/api/workspaces/:workspaceId/reports/content-performance.pdf', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  const daysParam = Number(c.req.query('days'));
  const sinceDays = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(daysParam, 365) : undefined;
  const report = await buildContentPerformanceReport(workspace.id, sinceDays);
  const rows = report.rows.slice(0, 500).map((row) => `
    <tr>
      <td>${escapeHtml(row.content)}</td>
      <td>${escapeHtml(row.platform)}</td>
      <td>${row.views}</td>
      <td>${row.conversions}</td>
      <td>${row.ctrPct}%</td>
      <td>${row.optinPct}%</td>
      <td>${row.bookPct}%</td>
      <td>$${row.revenue.toFixed(2)}</td>
      <td>${escapeHtml(row.viewStatus)}</td>
      <td>${escapeHtml(row.revenueStatus)}</td>
    </tr>
  `).join('');
  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Content Performance Report</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 32px; color: #111827; }
    h1 { font-size: 22px; margin: 0 0 6px; }
    .meta { color: #6b7280; font-size: 12px; margin-bottom: 20px; }
    .summary { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 22px; }
    .card { border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px; }
    .label { color: #6b7280; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; }
    .value { font-size: 18px; font-weight: 700; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border-bottom: 1px solid #e5e7eb; padding: 7px; text-align: left; vertical-align: top; }
    th { color: #6b7280; font-size: 9px; text-transform: uppercase; letter-spacing: .04em; }
    td:nth-child(n+3), th:nth-child(n+3) { text-align: right; }
    @media print { body { margin: 18mm; } }
  </style>
</head>
<body>
  <h1>Content Performance Report</h1>
  <div class="meta">Workspace: ${escapeHtml(workspace.slug)} · Range: ${report.rangeDays ?? 'all'} days · Generated: ${escapeHtml(report.generatedAt)}</div>
  <div class="summary">
    <div class="card"><div class="label">Clicks</div><div class="value">${report.totals.clicks}</div></div>
    <div class="card"><div class="label">Forms</div><div class="value">${report.totals.forms}</div></div>
    <div class="card"><div class="label">Bookings</div><div class="value">${report.totals.calls}</div></div>
    <div class="card"><div class="label">Purchases</div><div class="value">${report.totals.purchases}</div></div>
    <div class="card"><div class="label">Revenue</div><div class="value">$${report.totals.cash.toFixed(2)}</div></div>
  </div>
  <table>
    <thead><tr><th>Content</th><th>Platform</th><th>Views</th><th>Conversions</th><th>CTR</th><th>Optin</th><th>Book</th><th>Revenue</th><th>View status</th><th>Revenue status</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>`;
  c.header('Content-Type', 'text/html; charset=utf-8');
  c.header('Content-Disposition', `inline; filename="content-performance-${Date.now()}.html"`);
  return c.body(html);
});

/**
 * Single video/content analytics detail — powers /dashboard/funnel/[contentId].
 * Returns the video meta + KPI funnel metrics, the funnel stages (for the
 * descending-funnel / column-graph viz), the in-video click-timestamp
 * distribution with key-moment spikes (+ a clicks/sales split), and the
 * "recent buyers from this video" list (buyer name + the moment they clicked).
 */
app.get('/api/workspaces/:workspaceId/funnel/content-daily', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const rangeDays = parseLimit(c.req.query('days'), 30, 365);
  const metric = c.req.query('metric') ?? 'forms';
  const attributionMode = (c.req.query('mode') ?? 'lastTouch') as AttributionMode;
  const allowedMetrics = ['cash', 'bookings', 'forms', 'deeplinkClicks', 'nonDeeplinkVisits'];
  if (!allowedMetrics.includes(metric)) {
    return c.json({ error: 'metric must be cash, bookings, forms, deeplinkClicks, or nonDeeplinkVisits' }, 400);
  }
  if (!['firstTouch', 'lastTouch'].includes(attributionMode)) {
    return c.json({ error: 'mode must be firstTouch or lastTouch' }, 400);
  }

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
    const workspaceId = workspace.id;
    const start = new Date();
    start.setDate(start.getDate() - rangeDays + 1);
    start.setHours(0, 0, 0, 0);

    const content = await prisma.content.findMany({
      where: { workspaceId },
      select: { id: true, title: true, platform: true, channelTitle: true },
    });
    const contentById = new Map(content.map((item) => [item.id, item]));
    const totals = { cash: 0, bookings: 0, forms: 0, deeplinkClicks: 0, nonDeeplinkVisits: 0 };
    const sourceTotals = new Map<string, number>();
    const daily = new Map<string, Map<string, Record<keyof typeof totals, number>>>();
    const dayKey = (date: Date) => date.toISOString().slice(0, 10);

    for (let i = 0; i < rangeDays; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      daily.set(dayKey(d), new Map());
    }

    const addValue = (date: Date, sourceId: string, key: keyof typeof totals, value: number) => {
      if (value <= 0) return;
      const d = dayKey(date);
      const dayMap = daily.get(d) ?? new Map<string, Record<keyof typeof totals, number>>();
      const row = dayMap.get(sourceId) ?? { cash: 0, bookings: 0, forms: 0, deeplinkClicks: 0, nonDeeplinkVisits: 0 };
      row[key] += value;
      dayMap.set(sourceId, row);
      daily.set(d, dayMap);
      totals[key] += value;
      sourceTotals.set(sourceId, (sourceTotals.get(sourceId) ?? 0) + value);
    };

    try {
      const resultSet = await clickhouse.query({
        query: `
          SELECT
            toDate(occurred_at) as date,
            ifNull(toString(content_id), 'direct') as content_id,
            countIf(event_type = 'click' AND smart_link_id IS NOT NULL) as deeplink_clicks,
            countIf(event_type IN ('click', 'page_view') AND smart_link_id IS NULL) as non_deeplink_visits
          FROM events
          WHERE workspace_id = {workspaceId:UUID}
            AND occurred_at >= now() - INTERVAL {rangeDays:UInt32} DAY
          GROUP BY date, content_id
          HAVING deeplink_clicks > 0 OR non_deeplink_visits > 0
          ORDER BY date ASC
        `,
        query_params: { workspaceId, rangeDays },
        format: 'JSONEachRow',
      });
      const rows = await resultSet.json<{
        date: string;
        content_id: string;
        deeplink_clicks: number;
        non_deeplink_visits: number;
      }>();
      for (const row of rows) {
        const date = new Date(`${row.date}T00:00:00Z`);
        const sourceId = row.content_id || 'direct';
        addValue(date, sourceId, 'deeplinkClicks', Number(row.deeplink_clicks) || 0);
        addValue(date, sourceId, 'nonDeeplinkVisits', Number(row.non_deeplink_visits) || 0);
      }
    } catch {
      // ClickHouse unavailable: conversion metrics still render from Postgres.
    }

    const conversions = await prisma.conversion.findMany({
      where: {
        journey: { visitor: { workspaceId } },
        occurredAt: { gte: start },
      },
      select: {
        eventType: true,
        revenueUsd: true,
        occurredAt: true,
        touches: {
          select: { touchSequence: true, contentId: true },
          orderBy: { touchSequence: 'asc' },
        },
      },
    });

    for (const conversion of conversions) {
      const touch = attributionMode === 'firstTouch' ? conversion.touches[0] : conversion.touches[conversion.touches.length - 1];
      const sourceId = touch?.contentId ?? 'direct';
      if (conversion.eventType === 'purchase') addValue(conversion.occurredAt, sourceId, 'cash', Number(conversion.revenueUsd ?? 0));
      else if (conversion.eventType === 'call_booked') addValue(conversion.occurredAt, sourceId, 'bookings', 1);
      else if (conversion.eventType === 'form_submit') addValue(conversion.occurredAt, sourceId, 'forms', 1);
    }

    const palette = ['#84cc16', '#3b82f6', '#10b981', '#f59e0b', '#6d5dfc', '#94a3b8', '#f97316', '#ec4899', '#ef4444', '#06b6d4'];
    const topSourceIds = Array.from(sourceTotals.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([sourceId]) => sourceId);
    const sourceIndex = new Map(topSourceIds.map((sourceId, index) => [sourceId, index]));
    const labelFor = (sourceId: string) => {
      if (sourceId === 'direct') return 'Direct / untracked';
      const item = contentById.get(sourceId);
      return item?.title ?? item?.channelTitle ?? 'Unknown content';
    };
    const platformFor = (sourceId: string) => sourceId === 'direct' ? 'custom' : (contentById.get(sourceId)?.platform ?? 'CUSTOM').toLowerCase();
    const colorFor = (sourceId: string) => palette[sourceIndex.get(sourceId) ?? palette.length - 1] ?? '#94a3b8';

    const series = Array.from(daily.entries()).map(([date, dayMap]) => {
      const sourceValues = new Map<string, number>();
      for (const [sourceId, values] of dayMap.entries()) {
        const value = values[metric as keyof typeof totals] ?? 0;
        if (value <= 0) continue;
        const bucketId = sourceIndex.has(sourceId) ? sourceId : 'other';
        sourceValues.set(bucketId, (sourceValues.get(bucketId) ?? 0) + value);
      }
      const segments = Array.from(sourceValues.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([sourceId, value]) => ({
          sourceId,
          label: sourceId === 'other' ? 'Other creator/source content' : labelFor(sourceId),
          value: Math.round(value * 100) / 100,
          color: sourceId === 'other' ? '#94a3b8' : colorFor(sourceId),
          platform: sourceId === 'other' ? 'custom' : platformFor(sourceId),
        }));
      return {
        date,
        total: Math.round(segments.reduce((sum, segment) => sum + segment.value, 0) * 100) / 100,
        segments,
      };
    });

    const hasOther = sourceTotals.size > topSourceIds.length;
    return c.json({
      workspaceId,
      rangeDays,
      metric,
      sources: [
        ...topSourceIds.map((sourceId) => ({ id: sourceId, label: labelFor(sourceId), platform: platformFor(sourceId), color: colorFor(sourceId) })),
        ...(hasOther ? [{ id: 'other', label: 'Other creator/source content', platform: 'custom', color: '#94a3b8' }] : []),
      ],
      series,
      totals,
      dataStatus: {
        cash: totals.cash > 0 ? 'real' : 'unavailable',
        bookings: totals.bookings > 0 ? 'real' : 'unavailable',
        forms: totals.forms > 0 ? 'real' : 'unavailable',
        deeplinkClicks: totals.deeplinkClicks > 0 ? 'real' : 'unavailable',
        nonDeeplinkVisits: totals.nonDeeplinkVisits > 0 ? 'real' : 'unavailable',
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Daily content source API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

app.get('/api/workspaces/:workspaceId/funnel/content/:contentId', async (c) => {
  const workspaceIdOrSlug = c.req.param('workspaceId');
  const contentId = c.req.param('contentId');
  const daysParam = Number(c.req.query('days'));
  const sinceDays = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(daysParam, 365) : undefined;

  try {
    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
    const workspaceId = workspace.id;

    const content = await prisma.content.findFirst({ where: { id: contentId, workspaceId } });
    if (!content) return c.json({ error: 'Content not found' }, 404);

    // ---- KPI funnel metrics (reuse the cross-platform metrics engine) ----
    const funnelByContent = new Map<
      string,
      { clicks: number; dmSent: number; dmOpened: number; dmClicked: number }
    >();
    try {
      const rows = await getContentFunnelEvents(workspaceId, sinceDays ?? 365);
      for (const r of rows) {
        funnelByContent.set(r.content_id, {
          clicks: Number(r.clicks) || 0,
          dmSent: Number(r.dm_sent) || 0,
          dmOpened: Number(r.dm_opened) || 0,
          dmClicked: Number(r.dm_clicked) || 0,
        });
      }
    } catch {
      /* ClickHouse down — metrics still partly work from Postgres */
    }
    const allItems = await getContentPerformanceMetrics(workspaceId, funnelByContent, { sinceDays });
    const item = allItems.find((i) => i.contentId === contentId);
    const topCash = allItems.reduce((m, i) => Math.max(m, i.cash), 0);
    const isTopPerformer = !!item && item.cash > 0 && item.cash >= topCash;

    const clicks = item?.clicks ?? 0;
    const forms = item?.forms ?? 0;
    const calls = item?.calls ?? 0;
    const purchases = item?.purchases ?? 0;
    const cash = item?.cash ?? 0;

    const pctOf = (n: number) => (clicks > 0 ? Math.round((n / clicks) * 1000) / 10 : 0);
    const funnelStages = [
      { key: 'clicks', label: 'Link clicks', value: clicks, pct: 100 },
      { key: 'forms', label: 'Forms filled', value: forms, pct: pctOf(forms) },
      { key: 'calls', label: 'Calls booked', value: calls, pct: pctOf(calls) },
      { key: 'purchase', label: 'Purchase', value: purchases, pct: pctOf(purchases) },
    ];

    // ---- In-video click-intent distribution (YouTube) ----
    const durationSec = content.durationSec || 0;
    const timeline = content.platform === 'YOUTUBE' && durationSec > 0
      ? await buildYoutubeTimeline({
          workspaceId,
          videoId: content.externalId,
          durationSec,
          totalContentClicks: clicks,
        })
      : {
          durationSec,
          bucketSec: 0,
          bars: [],
          spike: null,
          totalClicks: 0,
          totalEstimatedClicks: 0,
          totalIntentClicks: 0,
          observedTimestampClicks: 0,
          unestimatedContentClicks: 0,
          estimateStatus: 'no_clicks',
          estimateSource: 'unavailable',
          estimateConfidence: 0,
          retentionPoints: 0,
          retentionError: null,
          biggestEstimatedMoment: null,
          hasExactTimestamps: false,
        };

    // ---- Recent buyers from this video ----
    // Window the buyers list to the same range as the purchases/cash KPIs.
    const buyersSince = sinceDays ? new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000) : null;
    const buyerTouches = await prisma.conversionTouch.findMany({
      where: {
        contentId,
        conversion: {
          eventType: 'purchase',
          ...(buyersSince ? { occurredAt: { gte: buyersSince } } : {}),
          journey: { visitor: { workspaceId } },
        },
      },
      select: {
        conversion: {
          select: {
            revenueUsd: true,
            occurredAt: true,
            journey: {
              select: {
                visitor: {
                  select: {
                    id: true,
                    customer: { select: { name: true, email: true } },
                    identityNodes: { where: { type: 'EMAIL' }, select: { value: true }, take: 1 },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { conversion: { occurredAt: 'desc' } },
      take: 60,
    });

    const visitorIds = Array.from(
      new Set(buyerTouches.map((t) => t.conversion.journey.visitor.id).filter(Boolean)),
    );
    // Map visitor -> their in-video click rows (newest first).
    const clicksByVisitor = new Map<string, Array<{ timestamp_sec: number; occurred_at: string }>>();
    if (content.platform === 'YOUTUBE' && visitorIds.length > 0) {
      try {
        const clickRows = await getVisitorVideoClicks(workspaceId, content.externalId, visitorIds);
        for (const row of clickRows) {
          const list = clicksByVisitor.get(row.visitor_id) ?? [];
          list.push({ timestamp_sec: Number(row.timestamp_sec), occurred_at: row.occurred_at });
          clicksByVisitor.set(row.visitor_id, list);
        }
      } catch {
        /* ClickHouse down — buyers still render without the clicked-at moment */
      }
    }

    const buyers = buyerTouches
      .map((t) => {
        const conv = t.conversion;
        const visitor = conv.journey.visitor;
        const name =
          visitor.customer?.name ||
          visitor.customer?.email ||
          visitor.identityNodes[0]?.value ||
          'Anonymous';
        const occurredAtMs = conv.occurredAt.getTime();
        const clickRows = clicksByVisitor.get(visitor.id) ?? [];
        // nearest click before the purchase (rows already newest-first)
        const click =
          clickRows.find((r) => new Date(r.occurred_at).getTime() <= occurredAtMs) ?? clickRows[0] ?? null;
        let clickedAtSec: number | null = null;
        let delaySec: number | null = null;
        if (click) {
          clickedAtSec = click.timestamp_sec;
          delaySec = Math.max(0, Math.round((occurredAtMs - new Date(click.occurred_at).getTime()) / 1000));
        }
        return {
          name,
          revenue: Number(conv.revenueUsd ?? 0),
          occurredAt: conv.occurredAt.toISOString(),
          clickedAtSec,
          delaySec,
        };
      })
      // Surface identified buyers (real name + the moment they clicked) first,
      // then fill with the most recent anonymous purchases.
      .sort((a, b) => {
        const rank = (x: typeof a) => (x.name !== 'Anonymous' ? 2 : 0) + (x.clickedAtSec != null ? 1 : 0);
        const dr = rank(b) - rank(a);
        if (dr !== 0) return dr;
        return new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime();
      })
      .slice(0, 8);

    return c.json({
      workspaceId,
      video: {
        contentId: content.id,
        externalId: content.externalId,
        platform: content.platform,
        title: content.title,
        url: content.url,
        thumbnailUrl:
          content.thumbnailUrl ??
          (content.platform === 'YOUTUBE' ? `https://i.ytimg.com/vi/${content.externalId}/hqdefault.jpg` : null),
        channelTitle: content.channelTitle,
        publishedAt: content.publishedAt?.toISOString() ?? null,
        durationSec,
        views: Number(content.viewCount),
        isTopPerformer,
      },
      metrics: {
        clicks,
        forms,
        calls,
        purchases,
        cash,
        ctr: item?.ctr ?? 0,
        formRate: item?.formRate ?? 0,
        callRate: forms > 0 ? Math.round((calls / forms) * 1000) / 10 : 0,
        closeRate: item?.closeRate ?? 0,
        convRate: item?.convRate ?? 0,
      },
      funnelStages,
      timeline,
      buyers,
      rangeDays: sinceDays ?? null,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Video detail API error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});



async function getBuyerDetectionOverview(workspaceIdOrSlug: string, limit = 25) {
  const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
  if (!workspace) {
    return null;
  }

  const workspaceId = workspace.id;
  const [
    totalComments,
    analyzedComments,
    buyerIntent,
    highIntent,
    warmLeads,
    negative,
    neutral,
    scoreAggregate,
    topProfiles,
    videoGroups,
    recentComments,
  ] = await Promise.all([
    prisma.youTubeComment.count({ where: { workspaceId } }),
    prisma.buyerDetectionAnalysis.count({ where: { workspaceId } }),
    prisma.buyerDetectionAnalysis.count({ where: { workspaceId, classification: 'buyer_intent' } }),
    prisma.buyerDetectionAnalysis.count({ where: { workspaceId, classification: 'high_intent' } }),
    prisma.buyerDetectionAnalysis.count({ where: { workspaceId, classification: 'warm_lead' } }),
    prisma.buyerDetectionAnalysis.count({ where: { workspaceId, classification: 'negative' } }),
    prisma.buyerDetectionAnalysis.count({ where: { workspaceId, classification: 'neutral' } }),
    prisma.buyerDetectionAnalysis.aggregate({
      where: { workspaceId },
      _avg: { leadScore: true },
    }),
    prisma.buyerDetectionProfile.findMany({
      where: { workspaceId },
      orderBy: [{ leadScore: 'desc' }, { confidence: 'desc' }, { latestCommentAt: 'desc' }],
      take: limit,
    }),
    prisma.youTubeComment.groupBy({
      by: ['contentId'],
      where: { workspaceId },
      _count: { id: true },
    }),
    prisma.youTubeComment.findMany({
      where: { workspaceId },
      include: {
        content: true,
        buyerDetectionAnalysis: true,
      },
      orderBy: { publishedAt: 'desc' },
      take: limit,
    }),
  ]);

  const contentIds = videoGroups.map((group) => group.contentId);
  const [contents, analysisByVideo] = await Promise.all([
    prisma.content.findMany({
      where: { id: { in: contentIds } },
    }),
    prisma.buyerDetectionAnalysis.findMany({
      where: {
        workspaceId,
        comment: { contentId: { in: contentIds } },
      },
      include: {
        comment: {
          select: { contentId: true },
        },
      },
    }),
  ]);

  const contentById = new Map(contents.map((content) => [content.id, content]));
  const analysisGroups = new Map<string, typeof analysisByVideo>();
  for (const analysis of analysisByVideo) {
    const group = analysisGroups.get(analysis.comment.contentId) ?? [];
    group.push(analysis);
    analysisGroups.set(analysis.comment.contentId, group);
  }

  const videoBreakdown = videoGroups
    .map((group) => {
      const content = contentById.get(group.contentId);
      const analyses = analysisGroups.get(group.contentId) ?? [];
      const count = (classification: string) =>
        analyses.filter((analysis) => analysis.classification === classification).length;
      const averageLeadScore = analyses.length
        ? analyses.reduce((sum, analysis) => sum + analysis.leadScore, 0) / analyses.length
        : 0;
      const conversionPotential =
        count('buyer_intent') * 100 +
        count('high_intent') * 70 +
        count('warm_lead') * 35 -
        count('negative') * 20;

      return {
        contentId: group.contentId,
        videoId: content?.externalId ?? group.contentId,
        title: content?.title ?? 'Unknown video',
        totalComments: group._count.id,
        buyerIntent: count('buyer_intent'),
        highIntent: count('high_intent'),
        warmLeads: count('warm_lead'),
        negative: count('negative'),
        averageLeadScore: Math.round(averageLeadScore),
        conversionPotential,
      };
    })
    .sort((a, b) => b.conversionPotential - a.conversionPotential);

  return {
    workspaceId,
    totalComments,
    analyzedComments,
    buyerIntent,
    highIntent,
    warmLeads,
    neutral,
    negative,
    averageLeadScore: Math.round(scoreAggregate._avg.leadScore ?? 0),
    topCommenters: topProfiles.map(mapBuyerProfile),
    videoBreakdown,
    recentComments: recentComments.map(mapBuyerComment),
    timestamp: new Date().toISOString(),
  };
}

const COMMENT_PIPELINE_CATEGORIES = ['all', 'buyer_intent', 'questions', 'objections', 'praise', 'spam'] as const;
type CommentPipelineCategory = typeof COMMENT_PIPELINE_CATEGORIES[number];

function parseCommentPipelineCategory(value: string | undefined): CommentPipelineCategory {
  return COMMENT_PIPELINE_CATEGORIES.includes(value as CommentPipelineCategory)
    ? value as CommentPipelineCategory
    : 'all';
}

function commentPipelineCategory(comment: ReturnType<typeof mapBuyerComment>): CommentPipelineCategory[] {
  const text = comment.text.toLowerCase();
  const categories = new Set<CommentPipelineCategory>(['all']);

  if (
    comment.classification === 'buyer_intent' ||
    comment.classification === 'high_intent' ||
    comment.intent === 'purchased' ||
    comment.intent === 'wants_to_buy' ||
    comment.intent === 'asking_price'
  ) {
    categories.add('buyer_intent');
  }
  if (
    comment.intent === 'asking_price' ||
    comment.intent === 'looking_for_alternative' ||
    /\?/.test(comment.text) ||
    /\b(how|what|where|when|why|can|does|price|cost|link|book|join)\b/i.test(comment.text)
  ) {
    categories.add('questions');
  }
  if (
    comment.classification === 'negative' ||
    comment.intent === 'complaint' ||
    /\b(expensive|scam|fake|hard|confusing|issue|problem|but|can't|cannot|not working)\b/i.test(comment.text)
  ) {
    categories.add('objections');
  }
  if (
    comment.sentiment === 'positive' ||
    /\b(thanks|thank you|love|great|helpful|amazing|awesome|nice|valuable)\b/i.test(comment.text)
  ) {
    categories.add('praise');
  }
  if (
    comment.intent === 'spam' ||
    /\b(giveaway|telegram|whatsapp|crypto|forex|investment|dm me for profit)\b/i.test(text)
  ) {
    categories.add('spam');
  }

  return Array.from(categories);
}

function commentTemperature(score: number, classification: string, intent: string) {
  if (intent === 'spam') return 'cold';
  if (score >= 75 || classification === 'buyer_intent' || classification === 'high_intent' || intent === 'purchased') return 'hot';
  if (score >= 40 || classification === 'warm_lead' || intent === 'wants_to_buy' || intent === 'asking_price') return 'warm';
  return 'cold';
}

function makeFallbackCommentReply(comment: ReturnType<typeof mapBuyerComment>) {
  const firstName = comment.authorDisplayName.replace(/^@/, '').split(/[\s_.-]/)[0] || 'there';
  if (comment.intent === 'asking_price') {
    return `Hey ${firstName}, good question. The cleanest next step is to check the link in the description, and I can clarify anything specific here.`;
  }
  if (comment.intent === 'wants_to_buy' || comment.classification === 'high_intent') {
    return `Hey ${firstName}, yes. The next step is linked in the description. If you want, reply with what you are trying to set up and I will point you to the right option.`;
  }
  if (comment.classification === 'negative' || comment.intent === 'complaint') {
    return `Fair point, ${firstName}. There is some nuance here. Tell me what part feels unclear and I will answer it directly.`;
  }
  if (comment.sentiment === 'positive') {
    return `Appreciate you, ${firstName}. Glad this helped.`;
  }
  return `Thanks for watching, ${firstName}. Appreciate the comment.`;
}

function extractOpenAiText(response: any): string | null {
  if (typeof response?.output_text === 'string') return response.output_text;
  for (const item of response?.output ?? []) {
    for (const content of item?.content ?? []) {
      if (typeof content?.text === 'string') return content.text;
    }
  }
  return null;
}

async function generateCommentReplyDraft(comment: ReturnType<typeof mapBuyerComment>, tone = 'helpful') {
  const fallback = makeFallbackCommentReply(comment);
  if (!config.OPENAI_API_KEY) return { reply: fallback, modelName: 'template-fallback' };

  try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.BUYER_DETECTION_AI_MODEL,
        instructions: [
          'Write one concise public YouTube comment reply for a creator.',
          'Do not invent offers, prices, guarantees, or private data.',
          'Match the commenter intent and keep the reply natural, helpful, and non-spammy.',
          'If the commenter asks how to buy, book, or get a link, point them to the creator-provided link/description without claiming a DM will be sent.',
          'Return only the reply text.',
        ].join(' '),
        input: [
          {
            role: 'user',
            content: [
              {
                type: 'input_text',
                text: [
                  `Tone: ${tone}`,
                  `Video: ${comment.videoTitle}`,
                  `Commenter: ${comment.authorDisplayName}`,
                  `Detected category: ${comment.classification}`,
                  `Detected intent: ${comment.intent}`,
                  `Lead score: ${comment.leadScore}`,
                  `Comment: ${comment.text}`,
                ].join('\n'),
              },
            ],
          },
        ],
        max_output_tokens: 180,
        temperature: 0.4,
      }),
    });

    if (!response.ok) throw new Error(`OpenAI reply draft failed: ${response.status}`);
    const data = await response.json();
    const reply = extractOpenAiText(data)?.trim();
    return { reply: reply || fallback, modelName: config.BUYER_DETECTION_AI_MODEL };
  } catch (error) {
    console.error('Comment reply draft failed, using fallback:', error);
    return { reply: fallback, modelName: 'template-fallback' };
  }
}

async function getCommentPipeline(workspaceIdOrSlug: string, params: {
  videoId?: string;
  days?: number;
  category?: CommentPipelineCategory;
  search?: string;
  limit?: number;
}) {
  const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
  if (!workspace) return null;

  const days = params.days && params.days > 0 ? Math.min(params.days, 3650) : undefined;
  const since = days ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : undefined;
  const limit = Math.min(Math.max(params.limit ?? 200, 1), 1000);
  const category = params.category ?? 'all';
  const search = params.search?.trim().toLowerCase();

  const allComments = await prisma.youTubeComment.findMany({
    where: {
      workspaceId: workspace.id,
      ...(since ? { publishedAt: { gte: since } } : {}),
      ...(params.videoId && params.videoId !== 'all'
        ? { content: { externalId: params.videoId } }
        : {}),
      buyerDetectionAnalysis: { isNot: null },
    },
    include: {
      content: true,
      buyerDetectionAnalysis: true,
    },
    orderBy: [{ buyerDetectionAnalysis: { leadScore: 'desc' } }, { publishedAt: 'desc' }],
    take: 1500,
  });

  const authorIds = Array.from(new Set(allComments.map((comment) => comment.authorChannelId)));
  const profiles = authorIds.length
    ? await prisma.buyerDetectionProfile.findMany({
        where: { workspaceId: workspace.id, authorChannelId: { in: authorIds } },
        select: {
          authorChannelId: true,
          totalComments: true,
          leadScore: true,
          compositeScore: true,
          bestClassification: true,
          bestIntent: true,
          outreachStatus: true,
        },
      })
    : [];
  const profileByAuthor = new Map(profiles.map((profile) => [profile.authorChannelId, profile]));

  const mapped = allComments.map((row) => {
    const comment = mapBuyerComment(row);
    const profile = profileByAuthor.get(comment.authorChannelId);
    const categories = commentPipelineCategory(comment);
    const profileScore = profile?.compositeScore ?? profile?.leadScore ?? comment.leadScore;
    const temperature = commentTemperature(
      profileScore,
      profile?.bestClassification ?? comment.classification,
      String(profile?.bestIntent ?? comment.intent),
    );
    return {
      ...comment,
      categories,
      temperature,
      profile: profile
        ? {
            totalComments: profile.totalComments,
            leadScore: profile.leadScore,
            compositeScore: profile.compositeScore,
            bestClassification: toBuyerDetectionClassification(profile.bestClassification),
            bestIntent: toBuyerDetectionIntent(profile.bestIntent),
            outreachStatus: profile.outreachStatus,
          }
        : null,
    };
  });

  const counts = COMMENT_PIPELINE_CATEGORIES.reduce((acc, item) => {
    acc[item] = mapped.filter((comment) => comment.categories.includes(item)).length;
    return acc;
  }, {} as Record<CommentPipelineCategory, number>);
  const temperatures = {
    hot: mapped.filter((comment) => comment.temperature === 'hot').length,
    warm: mapped.filter((comment) => comment.temperature === 'warm').length,
    cold: mapped.filter((comment) => comment.temperature === 'cold').length,
  };

  const videos = Array.from(new Map(mapped.map((comment) => [
    comment.videoId,
    {
      videoId: comment.videoId,
      title: comment.videoTitle,
      totalComments: 0,
      buyerIntent: 0,
      averageLeadScore: 0,
    },
  ])).values());
  for (const video of videos) {
    const rows = mapped.filter((comment) => comment.videoId === video.videoId);
    video.totalComments = rows.length;
    video.buyerIntent = rows.filter((comment) => comment.categories.includes('buyer_intent')).length;
    video.averageLeadScore = rows.length
      ? Math.round(rows.reduce((sum, comment) => sum + comment.leadScore, 0) / rows.length)
      : 0;
  }
  videos.sort((a, b) => b.buyerIntent - a.buyerIntent || b.totalComments - a.totalComments);

  const comments = mapped
    .filter((comment) => category === 'all' || comment.categories.includes(category))
    .filter((comment) => {
      if (!search) return true;
      return [
        comment.authorDisplayName,
        comment.videoTitle,
        comment.text,
        comment.intent,
        comment.classification,
        comment.temperature,
        ...comment.keywords,
      ].some((value) => String(value).toLowerCase().includes(search));
    })
    .slice(0, limit);

  return {
    workspaceId: workspace.id,
    filters: {
      category,
      videoId: params.videoId ?? 'all',
      days: days ?? null,
      search: params.search ?? '',
      limit,
    },
    stats: {
      totalComments: mapped.length,
      buyerIntent: counts.buyer_intent,
      questions: counts.questions,
      objections: counts.objections,
      praise: counts.praise,
      spam: counts.spam,
      replied: 0,
      estimatedPipeline: mapped
        .filter((comment) => comment.categories.includes('buyer_intent'))
        .reduce((sum, comment) => sum + Math.max(10, comment.leadScore) * 10, 0),
    },
    counts,
    temperatures,
    videos,
    comments,
    timestamp: new Date().toISOString(),
  };
}

async function findYouTubeCommentForAction(workspaceIdOrSlug: string, commentId: string) {
  const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
  if (!workspace) return { workspace: null, comment: null };
  const comment = await prisma.youTubeComment.findFirst({
    where: { workspaceId: workspace.id, id: commentId },
    include: { content: true, buyerDetectionAnalysis: true },
  });
  return { workspace, comment };
}

async function resolveZernioYouTubeAccountId(workspaceId: string, videoId: string) {
  const source = await prisma.contentSource.findFirst({
    where: { workspaceId, platform: 'YOUTUBE', disconnectedAt: null },
    select: { credentialsJson: true, platformId: true },
  });
  if (source?.credentialsJson) return source.credentialsJson;

  const connection = await prisma.integrationConnection.findUnique({
    where: { workspaceId_provider: { workspaceId, provider: 'zernio' } },
    select: { metadata: true },
  });
  const metadata = connection?.metadata as any;
  const accounts = Array.isArray(metadata?.accounts) ? metadata.accounts : [];
  const youtubeAccount = accounts.find((account: any) => account?.platform === 'youtube');
  return typeof youtubeAccount?.accountId === 'string' ? youtubeAccount.accountId : null;
}

async function getBuyerDetectionLeaderboard(workspaceIdOrSlug: string, limit = 50) {
  const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
  if (!workspace) return null;

  const profiles = await prisma.buyerDetectionProfile.findMany({
    where: { workspaceId: workspace.id },
    orderBy: [{ leadScore: 'desc' }, { confidence: 'desc' }, { latestCommentAt: 'desc' }],
    take: limit,
  });

  return {
    workspaceId: workspace.id,
    leaderboard: profiles.map(mapBuyerProfile),
    timestamp: new Date().toISOString(),
  };
}

async function getBuyerDetectionOpportunities(workspaceIdOrSlug: string, limit = 50) {
  const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
  if (!workspace) return null;

  const comments = await prisma.youTubeComment.findMany({
    where: {
      workspaceId: workspace.id,
      buyerDetectionAnalysis: {
        classification: { in: ['buyer_intent', 'high_intent', 'warm_lead', 'negative'] },
      },
    },
    include: {
      content: true,
      buyerDetectionAnalysis: true,
    },
    orderBy: [
      { buyerDetectionAnalysis: { leadScore: 'desc' } },
      { publishedAt: 'desc' },
    ],
    take: limit,
  });

  const opportunities = comments.map((comment) => {
    const analysis = comment.buyerDetectionAnalysis!;
    const keywords = asStringArray(analysis.keywords);
    const { type, title } = mapOpportunity({
      intent: analysis.intent,
      classification: analysis.classification,
      keywords,
    });

    return {
      id: comment.id,
      type,
      title,
      intent: toBuyerDetectionIntent(analysis.intent),
      authorDisplayName: comment.authorDisplayName,
      authorChannelId: comment.authorChannelId,
      videoTitle: comment.content.title,
      commentText: comment.textOriginal,
      leadScore: analysis.leadScore,
      confidence: analysis.confidence,
      buyerProbability: analysis.buyerProbability ?? 0,
      publishedAt: comment.publishedAt.toISOString(),
      keywords,
      reasoning: asStringArray(analysis.reasoning),
    };
  });

  return {
    workspaceId: workspace.id,
    opportunities,
    timestamp: new Date().toISOString(),
  };
}

async function getBuyerDetectionTrends(workspaceIdOrSlug: string, days = 30) {
  const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
  if (!workspace) return null;

  const start = new Date();
  start.setDate(start.getDate() - Math.min(Math.max(days, 1), 365));
  start.setHours(0, 0, 0, 0);

  const comments = await prisma.youTubeComment.findMany({
    where: {
      workspaceId: workspace.id,
      publishedAt: { gte: start },
    },
    include: { buyerDetectionAnalysis: true },
    orderBy: { publishedAt: 'asc' },
  });

  const buckets = new Map<string, {
    totalComments: number;
    buyerIntent: number;
    highIntent: number;
    warmLeads: number;
    negative: number;
    scoreTotal: number;
    scored: number;
  }>();

  for (const comment of comments) {
    const date = comment.publishedAt.toISOString().slice(0, 10);
    const bucket = buckets.get(date) ?? {
      totalComments: 0,
      buyerIntent: 0,
      highIntent: 0,
      warmLeads: 0,
      negative: 0,
      scoreTotal: 0,
      scored: 0,
    };
    bucket.totalComments++;

    const analysis = comment.buyerDetectionAnalysis;
    if (analysis) {
      if (analysis.classification === 'buyer_intent') bucket.buyerIntent++;
      if (analysis.classification === 'high_intent') bucket.highIntent++;
      if (analysis.classification === 'warm_lead') bucket.warmLeads++;
      if (analysis.classification === 'negative') bucket.negative++;
      bucket.scoreTotal += analysis.leadScore;
      bucket.scored++;
    }

    buckets.set(date, bucket);
  }

  return {
    workspaceId: workspace.id,
    trends: Array.from(buckets.entries()).map(([date, bucket]) => ({
      date,
      totalComments: bucket.totalComments,
      buyerIntent: bucket.buyerIntent,
      highIntent: bucket.highIntent,
      warmLeads: bucket.warmLeads,
      negative: bucket.negative,
      averageLeadScore: bucket.scored ? Math.round(bucket.scoreTotal / bucket.scored) : 0,
    })),
    timestamp: new Date().toISOString(),
  };
}

async function enqueueBuyerDetectionReanalysis(workspaceIdOrSlug: string, onlyPending = false) {
  const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
  if (!workspace) return null;

  const comments = await prisma.youTubeComment.findMany({
    where: {
      workspaceId: workspace.id,
      ...(onlyPending ? { analysisStatus: { in: ['pending', 'failed'] } } : {}),
    },
    select: { id: true },
    take: 10000,
  });

  const jobs = await queueBuyerDetectionAnalysis(
    workspace.id,
    comments.map((comment) => comment.id),
    'manual_reanalyze',
  );

  return {
    workspaceId: workspace.id,
    queuedComments: comments.length,
    jobs: jobs.length,
    timestamp: new Date().toISOString(),
  };
}

async function getBuyerDetectionExport(workspaceIdOrSlug: string, limit = 1000) {
  const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
  if (!workspace) return null;

  const profiles = await prisma.buyerDetectionProfile.findMany({
    where: {
      workspaceId: workspace.id,
      bestIntent: { notIn: ['general_discussion', 'spam'] },
    },
    orderBy: [{ leadScore: 'desc' }, { buyerProbability: 'desc' }, { latestCommentAt: 'desc' }],
    take: limit,
  });

  const rows = [];
  for (const profile of profiles) {
    const latestComment = await prisma.youTubeComment.findFirst({
      where: {
        workspaceId: workspace.id,
        authorChannelId: profile.authorChannelId,
      },
      include: {
        content: true,
        buyerDetectionAnalysis: true,
      },
      orderBy: [
        { buyerDetectionAnalysis: { leadScore: 'desc' } },
        { publishedAt: 'desc' },
      ],
    });

    rows.push({
      authorChannelId: profile.authorChannelId,
      authorDisplayName: profile.authorDisplayName,
      bestClassification: profile.bestClassification,
      bestIntent: profile.bestIntent,
      buyerScore: profile.leadScore,
      buyerProbability: profile.buyerProbability,
      confidence: profile.confidence,
      totalComments: profile.totalComments,
      buyerIntentComments: profile.buyerIntentComments,
      highIntentComments: profile.highIntentComments,
      warmLeadComments: profile.warmLeadComments,
      negativeComments: profile.negativeComments,
      latestCommentAt: profile.latestCommentAt?.toISOString() ?? '',
      latestVideoTitle: latestComment?.content.title ?? '',
      latestVideoId: latestComment?.content.externalId ?? '',
      latestCommentText: latestComment?.textOriginal ?? '',
      keywords: asStringArray(profile.topKeywords).join('; '),
      reasoning: asStringArray(profile.latestReasoning).join('; '),
      verifiedCustomer: profile.isVerifiedCustomer,
      verificationSource: profile.verificationSource ?? '',
    });
  }

  return {
    workspaceId: workspace.id,
    rows,
    csv: [
      [
        'authorChannelId',
        'authorDisplayName',
        'bestClassification',
        'bestIntent',
        'buyerScore',
        'buyerProbability',
        'confidence',
        'totalComments',
        'buyerIntentComments',
        'highIntentComments',
        'warmLeadComments',
        'negativeComments',
        'latestCommentAt',
        'latestVideoTitle',
        'latestVideoId',
        'latestCommentText',
        'keywords',
        'reasoning',
        'verifiedCustomer',
        'verificationSource',
      ].map(csvCell).join(','),
      ...rows.map((row) => Object.values(row).map(csvCell).join(',')),
    ].join('\n'),
  };
}

app.get('/api/workspaces/:workspaceId/buyer-detection', async (c) => {
  const limit = parseLimit(c.req.query('limit'), 25, 100);
  const overview = await getBuyerDetectionOverview(c.req.param('workspaceId'), limit);
  return overview ? c.json(overview) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/buyer-detection/leaderboard', async (c) => {
  const limit = parseLimit(c.req.query('limit'), 50, 200);
  const response = await getBuyerDetectionLeaderboard(c.req.param('workspaceId'), limit);
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/buyer-detection/opportunities', async (c) => {
  const limit = parseLimit(c.req.query('limit'), 50, 200);
  const response = await getBuyerDetectionOpportunities(c.req.param('workspaceId'), limit);
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/buyer-detection/trends', async (c) => {
  const days = parseLimit(c.req.query('days'), 30, 365);
  const response = await getBuyerDetectionTrends(c.req.param('workspaceId'), days);
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/buyer-detection/export.csv', async (c) => {
  const limit = parseLimit(c.req.query('limit'), 1000, 10000);
  const response = await getBuyerDetectionExport(c.req.param('workspaceId'), limit);
  if (!response) return c.json({ error: 'Workspace not found' }, 404);

  await recordExportAudit(response.workspaceId, {
    kind: 'buyer_detection_csv',
    rowCount: response.rows.length,
    actor: c.req.header('x-actor') ?? null,
  });

  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', 'attachment; filename="buyer-detection-leads.csv"');
  return c.body(response.csv);
});

app.post('/api/workspaces/:workspaceId/buyer-detection/reanalyze', async (c) => {
  const body = await c.req.json().catch(() => ({})) as { onlyPending?: boolean };
  const response = await enqueueBuyerDetectionReanalysis(c.req.param('workspaceId'), body.onlyPending === true);
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/comments/pipeline', async (c) => {
  const response = await getCommentPipeline(c.req.param('workspaceId'), {
    videoId: c.req.query('videoId') || 'all',
    days: c.req.query('days') ? Number.parseInt(c.req.query('days')!, 10) : undefined,
    category: parseCommentPipelineCategory(c.req.query('category')),
    search: c.req.query('search') || undefined,
    limit: parseLimit(c.req.query('limit'), 200, 1000),
  });

  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.post('/api/workspaces/:workspaceId/comments/:commentId/reply-draft', async (c) => {
  const { workspace, comment } = await findYouTubeCommentForAction(c.req.param('workspaceId'), c.req.param('commentId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  if (!comment) return c.json({ error: 'Comment not found' }, 404);

  const body = await c.req.json().catch(() => ({})) as { tone?: string };
  const result = await generateCommentReplyDraft(mapBuyerComment(comment), body.tone || 'helpful');
  return c.json({
    workspaceId: workspace.id,
    commentId: comment.id,
    reply: result.reply,
    modelName: result.modelName,
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/workspaces/:workspaceId/comments/:commentId/reply', async (c) => {
  const { workspace, comment } = await findYouTubeCommentForAction(c.req.param('workspaceId'), c.req.param('commentId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  if (!comment) return c.json({ error: 'Comment not found' }, 404);

  const body = await c.req.json().catch(() => ({})) as { text?: string; actor?: string };
  const text = body.text?.trim();
  if (!text) return c.json({ error: 'Reply text is required' }, 400);
  if (text.length > 2000) return c.json({ error: 'Reply text is too long' }, 400);

  const accountId = await resolveZernioYouTubeAccountId(workspace.id, comment.content.externalId);
  if (!accountId) {
    return c.json({
      error: 'A connected YouTube account is required before public replies can be posted.',
      action: 'Connect YouTube from YouTube Tracking and sync accounts again.',
    }, 409);
  }

  try {
    const result = await zernioReplyToComment({
      accountId,
      postId: comment.content.externalId,
      commentId: comment.youtubeCommentId,
      text,
    });

    const profile = await prisma.buyerDetectionProfile.findUnique({
      where: {
        workspaceId_authorChannelId: {
          workspaceId: workspace.id,
          authorChannelId: comment.authorChannelId,
        },
      },
      select: { id: true },
    });
    await prisma.leadActivity.create({
      data: {
        workspaceId: workspace.id,
        profileId: profile?.id ?? null,
        authorChannelId: comment.authorChannelId,
        type: 'public_comment_reply',
        detail: text,
        actor: body.actor ?? 'dashboard',
        metadata: toPrismaJson({
          provider: 'social',
          platform: 'youtube',
          contentId: comment.contentId,
          videoId: comment.content.externalId,
          youtubeCommentId: comment.youtubeCommentId,
          providerResponse: result,
        }),
      },
    });

    return c.json({
      success: true,
      workspaceId: workspace.id,
      commentId: comment.id,
      providerResponse: result,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Public comment reply failed:', error);
    return c.json({ error: error instanceof Error ? error.message : 'Failed to post reply' }, 502);
  }
});

/* ------------------------------ Lead management --------------------------- */

const leadUpdateSchema = z.object({
  outreachStatus: z.string().optional(),
  ownerName: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  reviewed: z.boolean().optional(),
  actor: z.string().nullable().optional(),
});

function buildLeadFilter(c: any): LeadFilter {
  return {
    classification: c.req.query('classification') || undefined,
    intent: c.req.query('intent') || undefined,
    outreachStatus: c.req.query('status') || undefined,
    ownerName: c.req.query('owner') || undefined,
    minScore: c.req.query('minScore') ? Number.parseInt(c.req.query('minScore'), 10) : undefined,
    verifiedOnly: parseBoolean(c.req.query('verifiedOnly'), false),
    listId: c.req.query('listId') || undefined,
    search: c.req.query('search') || undefined,
  };
}

// List/filter leads (used by dashboard filters).
app.get('/api/workspaces/:workspaceId/leads', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const limit = parseLimit(c.req.query('limit'), 200, 2000);
  const filter = buildLeadFilter(c);
  let leads = await getUnifiedLeadRows(workspace.id, limit);
  if (filter.classification) leads = leads.filter((lead: any) => lead.bestClassification === filter.classification);
  if (filter.intent) leads = leads.filter((lead: any) => lead.bestIntent === filter.intent);
  if (filter.outreachStatus) leads = leads.filter((lead: any) => lead.outreachStatus === filter.outreachStatus);
  if (filter.ownerName) leads = leads.filter((lead: any) => lead.ownerName === filter.ownerName);
  if (filter.minScore != null) leads = leads.filter((lead: any) => (lead.compositeScore ?? lead.leadScore ?? 0) >= filter.minScore!);
  if (filter.verifiedOnly) leads = leads.filter((lead: any) => lead.isVerifiedCustomer);
  if (filter.search) {
    const search = filter.search.toLowerCase();
    leads = leads.filter((lead: any) =>
      [
        lead.authorDisplayName,
        lead.authorChannelId,
        lead.unified?.email,
        lead.unified?.firstTouch?.label,
        lead.unified?.lastTouch?.label,
      ].filter(Boolean).some((value) => String(value).toLowerCase().includes(search)),
    );
  }

  return c.json({
    workspaceId: workspace.id,
    leads,
    count: leads.length,
    timestamp: new Date().toISOString(),
  });
});

// Recent analyzed leads for one content row, used by content-performance detail.
app.get('/api/workspaces/:workspaceId/content/:contentId/leads', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const contentId = c.req.param('contentId');
  const limit = parseLimit(c.req.query('limit'), 10, 100);
  const content = await prisma.content.findFirst({
    where: { id: contentId, workspaceId: workspace.id },
    select: { id: true },
  });
  if (!content) return c.json({ error: 'Content not found' }, 404);

  const comments = await prisma.youTubeComment.findMany({
    where: {
      workspaceId: workspace.id,
      contentId,
      buyerDetectionAnalysis: { isNot: null },
    },
    orderBy: { publishedAt: 'desc' },
    take: limit * 3,
    include: { buyerDetectionAnalysis: true },
  });

  const authorIds: string[] = Array.from(new Set(comments.map((comment) => comment.authorChannelId))).slice(0, limit);
  const profiles = authorIds.length
    ? await prisma.buyerDetectionProfile.findMany({
        where: { workspaceId: workspace.id, authorChannelId: { in: authorIds } },
      })
    : [];
  const profileByAuthor = new Map(profiles.map((profile) => [profile.authorChannelId, profile]));
  const latestCommentByAuthor = new Map<string, (typeof comments)[number]>();
  for (const comment of comments) {
    if (!latestCommentByAuthor.has(comment.authorChannelId)) {
      latestCommentByAuthor.set(comment.authorChannelId, comment);
    }
  }

  const leads = authorIds.map((authorChannelId) => {
    const comment = latestCommentByAuthor.get(authorChannelId);
    const analysis = comment?.buyerDetectionAnalysis;
    const profile = profileByAuthor.get(authorChannelId);
    return {
      authorChannelId,
      authorDisplayName: profile?.authorDisplayName ?? comment?.authorDisplayName ?? authorChannelId,
      authorProfileImageUrl: profile?.authorProfileImageUrl ?? comment?.authorProfileImageUrl ?? null,
      bestClassification: profile?.bestClassification ?? analysis?.classification ?? 'neutral',
      bestIntent: profile?.bestIntent ?? analysis?.intent ?? 'general_discussion',
      leadScore: profile?.leadScore ?? analysis?.leadScore ?? 0,
      compositeScore: profile?.compositeScore ?? analysis?.leadScore ?? 0,
      latestCommentAt: comment?.publishedAt.toISOString() ?? profile?.latestCommentAt?.toISOString() ?? null,
      latestComment: comment?.textOriginal ?? null,
      isVerifiedCustomer: profile?.isVerifiedCustomer ?? analysis?.isVerifiedCustomer ?? false,
      outreachStatus: profile?.outreachStatus ?? 'new',
    };
  });

  return c.json({
    workspaceId: workspace.id,
    contentId,
    leads,
    count: leads.length,
    timestamp: new Date().toISOString(),
  });
});

// Update a single lead's outreach state.
app.patch('/api/workspaces/:workspaceId/leads/:authorChannelId', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const parsed = leadUpdateSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: 'Invalid lead update', issues: parsed.error.flatten() }, 400);
  }
  if (parsed.data.outreachStatus && !isOutreachStatus(parsed.data.outreachStatus)) {
    return c.json({ error: `Invalid outreachStatus: ${parsed.data.outreachStatus}` }, 400);
  }

  const result = await updateLead(workspace.id, c.req.param('authorChannelId'), {
    outreachStatus: parsed.data.outreachStatus as any,
    ownerName: parsed.data.ownerName,
    notes: parsed.data.notes,
    reviewed: parsed.data.reviewed,
    actor: parsed.data.actor,
  });

  if (!result) return c.json({ error: 'Lead not found' }, 404);
  return c.json({ success: true, ...result, lead: mapBuyerProfile(result.profile) });
});

// Bulk update many leads.
app.post('/api/workspaces/:workspaceId/leads/bulk-update', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const body = await c.req.json().catch(() => ({})) as {
    authorChannelIds?: string[];
    update?: z.infer<typeof leadUpdateSchema>;
  };
  const ids = Array.isArray(body.authorChannelIds) ? body.authorChannelIds : [];
  const update = leadUpdateSchema.safeParse(body.update ?? {});
  if (ids.length === 0 || !update.success) {
    return c.json({ error: 'authorChannelIds and update are required' }, 400);
  }
  if (update.data.outreachStatus && !isOutreachStatus(update.data.outreachStatus)) {
    return c.json({ error: `Invalid outreachStatus: ${update.data.outreachStatus}` }, 400);
  }

  const result = await bulkUpdateLeads(workspace.id, ids, update.data as any);
  return c.json({ success: true, ...result });
});

// Lead activity + verification history.
app.get('/api/workspaces/:workspaceId/leads/:authorChannelId/activity', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const limit = parseLimit(c.req.query('limit'), 50, 500);
  const activity = await getLeadActivity(workspace.id, c.req.param('authorChannelId'), limit);
  return activity ? c.json(activity) : c.json({ error: 'Lead not found' }, 404);
});

// Per-comment drill-down for a single lead.
app.get('/api/workspaces/:workspaceId/leads/:authorChannelId/comments', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const limit = parseLimit(c.req.query('limit'), 100, 500);
  const comments = await getLeadComments(workspace.id, c.req.param('authorChannelId'), limit);
  return c.json({ authorChannelId: c.req.param('authorChannelId'), comments });
});

async function getLeadIdentityValues(workspaceId: string, authorChannelId: string) {
  const visitor = await prisma.visitor.findFirst({
    where: { workspaceId, id: authorChannelId },
    select: { id: true },
  });
  if (visitor) {
    return [{ type: 'COOKIE' as const, value: visitor.id }];
  }

  const verifications = await prisma.leadVerification.findMany({
    where: { workspaceId, authorChannelId },
    select: { source: true, externalId: true, email: true },
  });

  const values: Array<{ type: 'FINGERPRINT' | 'EMAIL' | 'STRIPE_CUST_ID'; value: string }> = [
    { type: 'FINGERPRINT', value: `yt:${authorChannelId}` },
  ];

  for (const verification of verifications) {
    if (verification.email) values.push({ type: 'EMAIL', value: verification.email.trim().toLowerCase() });
    if (verification.source === 'stripe' && verification.externalId) {
      values.push({ type: 'STRIPE_CUST_ID', value: verification.externalId });
    }
  }

  const unique = new Map(values.map((item) => [`${item.type}:${item.value}`, item]));
  return Array.from(unique.values());
}

async function resolveLeadVisitorIds(workspaceId: string, leadId: string) {
  const directVisitor = await prisma.visitor.findFirst({
    where: { workspaceId, id: leadId },
    select: { id: true, canonicalId: true },
  });
  if (directVisitor) return [directVisitor.canonicalId ?? directVisitor.id];

  const identities = await getLeadIdentityValues(workspaceId, leadId);
  const nodes = identities.length
    ? await prisma.identityNode.findMany({
        where: {
          OR: identities.map((identity) =>
            identity.type === 'COOKIE'
              ? { visitorId: identity.value }
              : { type: identity.type, value: identity.value },
          ),
          visitor: { workspaceId },
        },
        select: { visitorId: true, visitor: { select: { canonicalId: true } } },
      })
    : [];

  return Array.from(new Set(nodes.map((node) => node.visitor.canonicalId ?? node.visitorId)));
}

function journeyEventTitle(row: Awaited<ReturnType<typeof readActivityTimeline>>[number]) {
  const label = row.element_label || row.utm_content || row.utm_campaign || row.provider || row.event_type;
  return prettyLabel(`${row.event_type}${label ? `: ${label}` : ''}`);
}

function prettyLabel(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

function titleFromMetadata(metadata: unknown) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const record = metadata as Record<string, any>;
  return firstStringValue(record, [
    'title',
    'pageTitle',
    'label',
    'text',
    'campaign',
    'linkText',
    'subject',
    'source',
  ]);
}

function providerLabel(value: string | null | undefined) {
  const normalized = String(value ?? '').trim();
  if (!normalized) return 'Track1on1';
  const aliases: Record<string, string> = {
    gohighlevel: 'GoHighLevel',
    ghl: 'GoHighLevel',
    iclosed: 'iClosed',
    clickfunnels: 'ClickFunnels',
    activecampaign: 'ActiveCampaign',
    convertkit: 'ConvertKit',
    lemonsqueezy: 'LemonSqueezy',
    typeform: 'Typeform',
    tally: 'Tally',
    stripe: 'Stripe',
    whop: 'Whop',
    calendly: 'Calendly',
    cal: 'Cal.com',
    hubspot: 'HubSpot',
    salesforce: 'Salesforce',
    pipedrive: 'Pipedrive',
    close: 'Close',
    kajabi: 'Kajabi',
    teachable: 'Teachable',
    skool: 'Skool',
    youtube: 'YouTube',
    instagram: 'Instagram',
    email: 'Email',
    zernio: 'Zernio',
  };
  const compact = normalized.toLowerCase().replace(/[^a-z0-9]/g, '');
  return aliases[compact] ?? prettyLabel(normalized);
}

function normalizedJourneyKind(input: {
  source?: string | null;
  eventType?: string | null;
  provider?: string | null;
  metadata?: unknown;
  revenueUsd?: number | null;
}) {
  const eventType = String(input.eventType ?? '').toLowerCase();
  const provider = String(input.provider ?? '').toLowerCase();
  const metadata = input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata)
    ? input.metadata as Record<string, any>
    : {};
  const providerEventType = String(metadata.providerEventType ?? metadata.type ?? metadata.event_type ?? metadata.eventType ?? metadata.event ?? '').toLowerCase();
  const combined = `${eventType} ${provider} ${providerEventType}`;

  if (combined.includes('cancel')) return 'booking_cancelled';
  if (eventType === 'refund' || Number(input.revenueUsd ?? 0) < 0 || combined.includes('refund')) return 'refund';
  if (eventType === 'purchase' || combined.includes('payment') || combined.includes('order') || combined.includes('invoice')) return 'payment_received';
  if (eventType === 'call_booked' || combined.includes('booking') || combined.includes('appointment') || combined.includes('scheduled')) return 'call_booked';
  if (eventType === 'form_submit' || combined.includes('form') || combined.includes('lead')) return 'form_submitted';
  if (eventType === 'email_click') return 'email_clicked';
  if (eventType === 'email_open') return 'email_opened';
  if (eventType === 'dm_clicked') return 'dm_clicked';
  if (eventType === 'dm_sent') return 'dm_sent';
  if (eventType === 'page_view') return 'page_viewed';
  if (eventType === 'video_timestamp_click') return 'video_cta_clicked';
  if (eventType === 'click' || eventType === 'exit_popup_clicked') return 'clicked_link';
  if (input.source === 'transaction') return 'payment_received';
  return eventType || 'activity';
}

function journeyTitleForKind(kind: string, amount?: number | null, currency = 'USD') {
  if (kind === 'payment_received') {
    const value = Number(amount ?? 0);
    return value > 0
      ? `Payment received: ${new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(value)}`
      : 'Payment received';
  }
  const titles: Record<string, string> = {
    refund: 'Refund recorded',
    booking_cancelled: 'Booking cancelled',
    call_booked: 'Booked a call',
    form_submitted: 'Form submitted',
    clicked_link: 'Clicked link',
    email_clicked: 'Clicked email link',
    email_opened: 'Opened email',
    dm_clicked: 'Clicked DM link',
    dm_sent: 'DM sent',
    page_viewed: 'Viewed page',
    video_cta_clicked: 'Clicked video CTA',
    comment: 'Commented on content',
    comment_reply: 'Replied in comments',
  };
  return titles[kind] ?? prettyLabel(kind);
}

function eventDedupeKey(event: any) {
  const providerEventId = event.providerEventId ?? event.externalId;
  if (providerEventId) return `provider:${event.provider ?? event.source}:${providerEventId}`;
  return `${event.kind ?? event.type}:${event.occurredAt}:${event.visitorId ?? ''}:${event.contentId ?? ''}:${event.smartLinkId ?? ''}:${event.amount ?? event.revenueUsd ?? ''}`;
}

async function getUnifiedLeadJourney(workspaceId: string, leadId: string, limit = 200) {
  const [profile, visitorIds] = await Promise.all([
    prisma.buyerDetectionProfile.findUnique({
      where: { workspaceId_authorChannelId: { workspaceId, authorChannelId: leadId } },
      include: {
        activities: { orderBy: { createdAt: 'desc' }, take: 50 },
        verifications: { orderBy: { verifiedAt: 'desc' }, take: 50 },
      },
    }),
    resolveLeadVisitorIds(workspaceId, leadId),
  ]);

  const visitors = visitorIds.length
    ? await prisma.visitor.findMany({
        where: { workspaceId, id: { in: visitorIds } },
        include: {
          identityNodes: true,
          customer: true,
          journeys: { include: { conversions: true }, orderBy: { createdAt: 'asc' } },
        },
      })
    : [];

  const eventGroups = await Promise.all(
    visitorIds.map((visitorId) => readActivityTimeline({ workspaceId, visitorId, limit })),
  );
  const events = eventGroups.flat().sort((a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime());
  const transactions = await getLeadTransactions(workspaceId, leadId, 100);
  const comments = await getLeadComments(workspaceId, leadId, 100).catch(() => []);

  const contentIds = Array.from(new Set(events.map((event) => event.content_id).filter(Boolean)));
  const smartLinkIds = Array.from(new Set(events.map((event) => event.smart_link_id).filter(Boolean)));
  const [eventContents, eventSmartLinks] = await Promise.all([
    contentIds.length
      ? prisma.content.findMany({
          where: { workspaceId, id: { in: contentIds } },
          select: { id: true, title: true, platform: true, externalId: true, url: true },
        })
      : Promise.resolve([]),
    smartLinkIds.length
      ? prisma.smartLink.findMany({
          where: { workspaceId, id: { in: smartLinkIds } },
          select: { id: true, slug: true, destination: true, content: { select: { id: true, title: true, platform: true, externalId: true, url: true } } },
        })
      : Promise.resolve([]),
  ]);
  const contentById = new Map(eventContents.map((content) => [content.id, content]));
  const smartLinkById = new Map(eventSmartLinks.map((link) => [link.id, link]));

  const firstEvent = events[0] ?? null;
  const lastEvent = events[events.length - 1] ?? null;
  const identities = visitors.flatMap((visitor) =>
    visitor.identityNodes.map((identity) => ({
      type: identity.type,
      value: identity.value,
      visitorId: identity.visitorId,
      createdAt: identity.createdAt.toISOString(),
    })),
  );
  const primaryCustomer = visitors.map((visitor) => visitor.customer).find(Boolean);
  const email =
    primaryCustomer?.email ??
    identities.find((identity) => identity.type === 'EMAIL')?.value ??
    profile?.verifications.find((verification) => verification.email)?.email ??
    null;
  const phone = primaryCustomer?.phone ?? identities.find((identity) => identity.type === 'PHONE')?.value ?? null;

  const eventTimeline = events.map((row) => {
    const metadata = parseStoredMetadata(row.metadata_json);
    const content = row.content_id ? contentById.get(row.content_id) : null;
    const smartLink = row.smart_link_id ? smartLinkById.get(row.smart_link_id) : null;
    const sourceContent = content ?? smartLink?.content ?? null;
    const revenueUsd = row.revenue_usd == null ? null : Number(row.revenue_usd);
    const provider = row.provider || row.platform || null;
    const kind = normalizedJourneyKind({
      source: 'tracking',
      eventType: row.event_type,
      provider,
      metadata,
      revenueUsd,
    });
    const sourceTitle =
      sourceContent?.title ??
      titleFromMetadata(metadata) ??
      (row.utm_campaign ||
      row.utm_content ||
      row.element_label ||
      row.page_title ||
      smartLink?.slug ||
      row.url ||
      'Tracked touch');
    const sourceLabel = providerLabel(provider);
    const from = sourceContent
      ? `${providerLabel(sourceContent.platform)} - ${sourceContent.title}`
      : sourceTitle;
    const ua = parseUserAgentSummary(row.user_agent);

    return {
      id: `${row.visitor_id}:${row.occurred_at}:${row.event_type}:${row.provider_event_id || row.smart_link_id || row.content_id}`,
      source: 'tracking',
      kind,
      type: row.event_type,
      title: journeyTitleForKind(kind, revenueUsd, 'USD'),
      sourceLabel,
      from,
      sourceTitle,
      occurredAt: row.occurred_at,
      platform: row.platform,
      visitorId: row.visitor_id,
      contentId: row.content_id || null,
      smartLinkId: row.smart_link_id || null,
      country: row.country || 'Unknown',
      device: row.device_type || ua.device,
      browser: row.browser || ua.browser,
      os: row.os || ua.os,
      url: row.url || null,
      referrer: row.referrer || null,
      pageTitle: row.page_title || null,
      elementLabel: row.element_label || null,
      elementHref: row.element_href || null,
      scrollDepth: row.scroll_depth == null ? null : Number(row.scroll_depth),
      watchSeconds: row.watch_seconds == null ? null : Number(row.watch_seconds),
      hoverMs: row.hover_ms == null ? null : Number(row.hover_ms),
      provider,
      providerEventId: row.provider_event_id || null,
      revenueUsd,
      content: sourceContent ? {
        id: sourceContent.id,
        title: sourceContent.title,
        platform: sourceContent.platform,
        externalId: sourceContent.externalId,
        url: sourceContent.url,
      } : null,
      smartLink: smartLink ? {
        id: smartLink.id,
        slug: smartLink.slug,
        destination: smartLink.destination,
      } : null,
      metadata,
    };
  });

  const commentTimeline = comments.map((comment) => ({
    id: comment.id,
    source: 'social_comment',
    kind: comment.isReply ? 'comment_reply' : 'comment',
    type: comment.isReply ? 'comment_reply' : 'comment',
    title: comment.isReply ? 'Replied in comments' : 'Commented on content',
    sourceLabel: 'YouTube',
    from: comment.videoTitle,
    sourceTitle: comment.videoTitle,
    occurredAt: comment.publishedAt,
    platform: 'youtube',
    body: comment.text,
    contentTitle: comment.videoTitle,
    classification: comment.classification,
    intent: comment.intent,
  }));

  const activityTimeline = (profile?.activities ?? []).map((activity) => ({
    id: activity.id,
    source: 'lead_activity',
    kind: activity.type,
    type: activity.type,
    title: prettyLabel(activity.type),
    sourceLabel: activity.actor ? prettyLabel(activity.actor) : 'Track1on1',
    from: activity.detail ?? activity.actor ?? 'Lead activity',
    occurredAt: activity.createdAt.toISOString(),
    actor: activity.actor,
    detail: activity.detail,
    metadata: activity.metadata,
  }));

  const transactionTimeline = transactions.map((tx) => {
    const kind = normalizedJourneyKind({
      source: 'transaction',
      eventType: tx.eventType,
      provider: tx.provider,
      revenueUsd: tx.amount,
    });
    const sourceLabel = providerLabel(tx.provider);
    const from = tx.content
      ? `${providerLabel(tx.content.platform)} - ${tx.content.title}`
      : tx.smartLink
        ? tx.smartLink.slug
        : sourceLabel;
    return {
      id: tx.id,
      source: 'transaction',
      kind,
      type: tx.eventType,
      title: journeyTitleForKind(kind, tx.amount, tx.currency),
      sourceLabel,
      from,
      sourceTitle: tx.content?.title ?? tx.smartLink?.slug ?? sourceLabel,
      occurredAt: tx.occurredAt,
      provider: tx.provider,
      amount: tx.amount,
      revenueUsd: tx.amount,
      currency: tx.currency,
      status: tx.status,
      externalId: tx.externalId,
      content: tx.content,
      smartLink: tx.smartLink,
    };
  });

  const timelineByKey = new Map<string, any>();
  for (const event of [...eventTimeline, ...commentTimeline, ...activityTimeline, ...transactionTimeline]) {
    const key = eventDedupeKey(event);
    const existing = timelineByKey.get(key);
    if (!existing || existing.source !== 'transaction') timelineByKey.set(key, event);
  }
  const timeline = Array.from(timelineByKey.values())
    .sort((a: any, b: any) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime());

  const country = lastEvent?.country || firstEvent?.country || 'Unknown';
  return {
    workspaceId,
    leadId,
    exists: Boolean(profile || visitors.length),
    lead: {
      id: leadId,
      displayName: profile?.authorDisplayName ?? primaryCustomer?.name ?? email ?? `Visitor ${leadId.slice(0, 8)}`,
      profileImageUrl: profile?.authorProfileImageUrl ?? null,
      email,
      phone,
      country,
      visitorIds,
      firstTouch: firstEvent
        ? {
            at: firstEvent.occurred_at,
            platform: firstEvent.platform,
            label: firstEvent.utm_campaign || firstEvent.utm_content || firstEvent.element_label || firstEvent.url || firstEvent.event_type,
            contentId: firstEvent.content_id || null,
            smartLinkId: firstEvent.smart_link_id || null,
          }
        : null,
      lastTouch: lastEvent
        ? {
            at: lastEvent.occurred_at,
            platform: lastEvent.platform,
            label: lastEvent.utm_campaign || lastEvent.utm_content || lastEvent.element_label || lastEvent.url || lastEvent.event_type,
            contentId: lastEvent.content_id || null,
            smartLinkId: lastEvent.smart_link_id || null,
          }
        : null,
      score: profile?.compositeScore ?? profile?.leadScore ?? null,
      classification: profile?.bestClassification ?? null,
      intent: profile?.bestIntent ?? null,
      notes: profile?.notes ?? null,
      outreachStatus: profile?.outreachStatus ?? null,
    },
    identifiers: identities,
    transactions,
    comments,
    timeline,
    summary: {
      events: events.length,
      clicks: events.filter((event) => event.event_type === 'click').length,
      pageViews: events.filter((event) => event.event_type === 'page_view').length,
      forms: events.filter((event) => event.event_type === 'form_submit').length,
      bookings: events.filter((event) => event.event_type === 'call_booked').length,
      purchases: events.filter((event) => event.event_type === 'purchase').length,
      revenue: transactions.reduce((sum, row) => sum + Number(row.amount ?? 0), 0),
    },
    timestamp: new Date().toISOString(),
  };
}

app.get('/api/workspaces/:workspaceId/leads/:leadId/journey', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const limit = parseLimit(c.req.query('limit'), 200, 1000);
  const journey = await getUnifiedLeadJourney(workspace.id, c.req.param('leadId'), limit);
  if (!journey.exists) return c.json({ error: 'Lead not found' }, 404);
  return c.json(journey);
});

function mapLeadConversionTransaction(conversion: any, matchedBy: string) {
  const touch = conversion.touches?.[0] ?? null;
  const content = touch?.content ?? null;
  const revenue = conversion.revenueUsd == null ? null : Number(conversion.revenueUsd);
  const isRefund = conversion.eventType === 'refund' || (revenue != null && revenue < 0);
  return {
    id: conversion.id,
    kind: 'conversion',
    provider: conversion.sourceProvider ?? 'tracking',
    eventType: conversion.eventType,
    status: isRefund ? 'refunded' : 'success',
    amount: revenue ?? 0,
    currency: conversion.currency ?? 'USD',
    occurredAt: conversion.occurredAt.toISOString(),
    email: conversion.journey?.visitor?.customer?.email ?? null,
    externalId: conversion.externalEventId ?? null,
    content: content
      ? {
          id: content.id,
          title: content.title,
          platform: content.platform,
          externalId: content.externalId,
          url: content.url,
        }
      : null,
    smartLink: content?.smartLinks?.[0]
      ? {
          id: content.smartLinks[0].id,
          slug: content.smartLinks[0].slug,
          destination: content.smartLinks[0].destination,
        }
      : null,
    matchedBy,
  };
}

function mapLeadVerificationTransaction(verification: any) {
  return {
    id: verification.id,
    kind: 'verification',
    provider: verification.source,
    eventType: verification.status === 'refunded' ? 'refund' : 'purchase',
    status: verification.status === 'refunded' ? 'refunded' : verification.status === 'unverified' ? 'pending' : 'success',
    amount: verification.revenueUsd == null ? 0 : Number(verification.revenueUsd),
    currency: 'USD',
    occurredAt: verification.verifiedAt.toISOString(),
    email: verification.email ?? null,
    externalId: verification.externalId ?? null,
    content: null,
    smartLink: null,
    matchedBy: 'lead_verification',
  };
}

async function getLeadTransactions(workspaceId: string, authorChannelId: string, limit = 100) {
  const identities = await getLeadIdentityValues(workspaceId, authorChannelId);
  const nodes = identities.length
    ? await prisma.identityNode.findMany({
        where: {
          OR: identities.map((identity) =>
            identity.type === 'COOKIE'
              ? { visitorId: identity.value }
              : { type: identity.type, value: identity.value },
          ),
          visitor: { workspaceId },
        },
        select: { visitorId: true, type: true, value: true },
      })
    : [];

  const visitorIds = Array.from(new Set(nodes.map((node) => node.visitorId)));
  const matchedByVisitor = new Map(nodes.map((node) => [node.visitorId, `${node.type}:${node.value}`]));

  const [conversions, verifications] = await Promise.all([
    visitorIds.length
      ? prisma.conversion.findMany({
          where: {
            journey: { visitorId: { in: visitorIds } },
            eventType: { in: ['purchase', 'refund', 'form_submit', 'call_booked'] },
          },
          include: {
            journey: {
              include: {
                visitor: {
                  include: {
                    customer: true,
                  },
                },
              },
            },
            touches: {
              orderBy: { touchSequence: 'asc' },
              include: {
                content: {
                  include: {
                    smartLinks: true,
                  },
                },
              },
            },
          },
          orderBy: { occurredAt: 'desc' },
          take: limit,
        })
      : [],
    prisma.leadVerification.findMany({
      where: {
        workspaceId,
        authorChannelId,
        revenueUsd: { not: null },
      },
      orderBy: { verifiedAt: 'desc' },
      take: limit,
    }),
  ]);

  const byKey = new Map<string, ReturnType<typeof mapLeadConversionTransaction>>();
  for (const conversion of conversions) {
    const matchedBy = matchedByVisitor.get(conversion.journey.visitorId) ?? 'identity_graph';
    const row = mapLeadConversionTransaction(conversion, matchedBy);
    byKey.set(`conversion:${row.id}`, row);
  }
  for (const verification of verifications) {
    const row = mapLeadVerificationTransaction(verification);
    const duplicate = Array.from(byKey.values()).find((item) =>
      item.provider === row.provider &&
      item.externalId &&
      row.externalId &&
      item.externalId === row.externalId,
    );
    if (!duplicate) byKey.set(`verification:${row.id}`, row as any);
  }

  return Array.from(byKey.values())
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
    .slice(0, limit);
}

app.get('/api/workspaces/:workspaceId/leads/:authorChannelId/transactions', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const authorChannelId = c.req.param('authorChannelId');
  const [profile, visitor] = await Promise.all([
    prisma.buyerDetectionProfile.findUnique({
    where: { workspaceId_authorChannelId: { workspaceId: workspace.id, authorChannelId } },
    select: { authorDisplayName: true, authorProfileImageUrl: true },
    }),
    prisma.visitor.findFirst({
      where: { workspaceId: workspace.id, id: authorChannelId },
      include: { customer: true },
    }),
  ]);
  if (!profile && !visitor) return c.json({ error: 'Lead not found' }, 404);

  const limit = parseLimit(c.req.query('limit'), 100, 500);
  const transactions = await getLeadTransactions(workspace.id, authorChannelId, limit);
  return c.json({
    workspaceId: workspace.id,
    authorChannelId,
    lead: {
      authorDisplayName: profile?.authorDisplayName ?? visitor?.customer?.email ?? `Visitor ${authorChannelId.slice(0, 8)}`,
      authorProfileImageUrl: profile?.authorProfileImageUrl ?? null,
    },
    transactions,
    count: transactions.length,
    totalRevenue: transactions.reduce((sum, row) => sum + Number(row.amount ?? 0), 0),
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/workspaces/:workspaceId/leads/transactions', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const limit = parseLimit(c.req.query('limit'), 200, 1000);
  const leads = await getUnifiedLeadRows(workspace.id, 1000);

  const rows: any[] = [];
  for (const lead of leads as any[]) {
    if (rows.length >= limit) break;
    const transactions = await getLeadTransactions(workspace.id, lead.authorChannelId, 25);
    for (const transaction of transactions) {
      rows.push({
        ...transaction,
        lead,
      });
    }
  }

  rows.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
  const transactions = rows.slice(0, limit);
  return c.json({
    workspaceId: workspace.id,
    transactions,
    count: transactions.length,
    totalRevenue: transactions.reduce((sum, row) => sum + Number(row.amount ?? 0), 0),
    timestamp: new Date().toISOString(),
  });
});

// Push selected leads to a configured CRM webhook.
app.post('/api/workspaces/:workspaceId/leads/crm-push', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const body = await c.req.json().catch(() => ({})) as { authorChannelIds?: string[]; webhookUrl?: string; actor?: string };
  const ids = Array.isArray(body.authorChannelIds) ? body.authorChannelIds : [];
  if (ids.length === 0) return c.json({ error: 'authorChannelIds are required' }, 400);

  const webhookUrl = body.webhookUrl || config.CRM_WEBHOOK_URL;
  if (!webhookUrl) {
    return c.json({ error: 'No CRM webhook configured (set CRM_WEBHOOK_URL or pass webhookUrl)' }, 503);
  }

  const result = await pushLeadsToCrm(workspace.id, ids, webhookUrl, body.actor);
  return c.json({ success: true, ...result });
});


app.post('/api/workspaces/:workspaceId/leads/:authorChannelId/verify', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const body = await c.req.json().catch(() => ({})) as {
    source?: string;
    status?: 'verified' | 'customer' | 'refunded' | 'unverified';
    externalId?: string;
    email?: string;
    revenueUsd?: number;
    metadata?: Record<string, unknown>;
    actor?: string;
  };

  if (!isVerificationSource(body.source)) {
    return c.json({ error: `Invalid verification source: ${body.source ?? 'missing'}` }, 400);
  }

  const verification = await verifyLead(workspace.id, c.req.param('authorChannelId'), {
    source: body.source,
    status: body.status,
    externalId: body.externalId,
    email: body.email,
    revenueUsd: body.revenueUsd,
    metadata: body.metadata,
    actor: body.actor,
  });

  if (!verification) return c.json({ error: 'Lead not found' }, 404);
  return c.json({ success: true, verificationId: verification.id });
});

/**
 * Inbound verification webhook. External systems (Stripe, CRM, course/community
 * platforms) POST here with their native payload; we map it to a canonical
 * verification and record it. The integrator attaches the YouTube channel id to
 * checkout/contact metadata so we can match the customer to the commenter.
 *
 * Stripe: put authorChannelId in metadata or client_reference_id.
 */
app.post('/webhooks/:workspaceId/verification/:source', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const source = c.req.param('source');
  if (!isVerificationSource(source)) {
    return c.json({ error: `Invalid verification source: ${source}` }, 400);
  }
  if (source === 'manual' || source === 'webhook') {
    return c.json({ error: 'Manual/internal verification sources must use authenticated API routes' }, 400);
  }
  if (!isWebhookProvider(source)) {
    return c.json({ error: `Verification source is not a supported webhook provider: ${source}` }, 400);
  }

  // Size-guarded, content-type-aware read (JSON or form-encoded).
  const read = await readWebhookRequest(c.req as any);
  if (!read.ok) {
    return c.json({ error: read.error ?? 'Invalid webhook body' }, (read.status ?? 400) as any);
  }
  const payload = read.payload;
  if (!payload || typeof payload !== 'object') return c.json({ error: 'Invalid payload' }, 400);

  const signature = await verifyWebhookSignature({
    workspaceId: workspace.id,
    provider: source,
    rawBody: read.rawBody ?? '',
    bearerToken: getWebhookBearerToken(c),
    signable: read.signable,
    stripeSignature: c.req.header('stripe-signature') ?? undefined,
    genericSignature:
      c.req.header('x-t1o1-signature') ??
      c.req.header('x-webhook-signature') ??
      c.req.header('x-hub-signature-256') ??
      undefined,
    standardWebhooksId: c.req.header('webhook-id') ?? undefined,
    standardWebhooksTimestamp: c.req.header('webhook-timestamp') ?? undefined,
    standardWebhooksSignature: c.req.header('webhook-signature') ?? undefined,
    clickfunnelsSignature: c.req.header('x-webhook-clickfunnels-signature') ?? undefined,
    clickfunnelsTimestamp: c.req.header('x-webhook-clickfunnels-timestamp') ?? undefined,
    closeSignature: c.req.header('close-sig-hash') ?? undefined,
    closeTimestamp: c.req.header('close-sig-timestamp') ?? undefined,
    ghlSignature: c.req.header('x-ghl-signature') ?? undefined,
    hubspotSignature: c.req.header('x-hubspot-signature-v3') ?? undefined,
    hubspotTimestamp: c.req.header('x-hubspot-request-timestamp') ?? undefined,
    calendlySignature: c.req.header('calendly-webhook-signature') ?? undefined,
    calSignature: c.req.header('x-cal-signature-256') ?? undefined,
    typeformSignature: c.req.header('typeform-signature') ?? undefined,
    tallySignature: c.req.header('tally-signature') ?? undefined,
    requestMethod: c.req.method,
    requestUri: c.req.url,
  });
  if (!signature.ok) {
    const reason = 'reason' in signature ? signature.reason : undefined;
    if (reason === 'unsignable_body') {
      return c.json({ error: 'Signed webhooks must be sent as JSON or x-www-form-urlencoded, not multipart/form-data', code: 'unsignable_body' }, 415);
    }
    if (reason === 'no_secret_configured') {
      return c.json({
        error: 'No signing secret is configured for this verification source.',
        code: 'no_secret_configured',
        hint: `POST /api/workspaces/${workspace.id}/integrations/secrets with { provider: "${source}", signingSecret }.`,
      }, 401);
    }
    return c.json({ error: 'Invalid webhook signature', code: reason ?? 'invalid_signature' }, 401);
  }

  const mapped = mapVerificationWebhook(source, payload);
  if (!mapped) {
    return c.json({
      error: 'Could not resolve authorChannelId from payload',
      hint: 'Include authorChannelId in metadata / client_reference_id.',
    }, 422);
  }

  const verification = await verifyLead(workspace.id, mapped.authorChannelId, {
    source: mapped.source,
    status: mapped.status,
    externalId: mapped.externalId,
    email: mapped.email,
    revenueUsd: mapped.revenueUsd,
    metadata: mapped.metadata,
    actor: `webhook:${source}`,
  });

  if (!verification) {
    return c.json({ error: 'No matching lead for that authorChannelId', authorChannelId: mapped.authorChannelId }, 404);
  }
  return c.json({ success: true, verificationId: verification.id, authorChannelId: mapped.authorChannelId });
});

/**
 * Active Stripe verification: pulls a customer's paid charges from Stripe and
 * verifies the lead with the derived revenue. Requires STRIPE_SECRET_KEY.
 * Body: { authorChannelId, customerId?, email? }.
 */
app.post('/api/workspaces/:workspaceId/leads/:authorChannelId/verify/stripe', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  if (!config.STRIPE_SECRET_KEY) {
    return c.json({ error: 'Stripe is not configured (set STRIPE_SECRET_KEY)' }, 503);
  }

  const body = await c.req.json().catch(() => ({})) as { customerId?: string; email?: string };
  if (!body.customerId && !body.email) {
    return c.json({ error: 'customerId or email is required' }, 400);
  }

  let stripeData;
  try {
    stripeData = await fetchStripeCustomerRevenue(config.STRIPE_SECRET_KEY, body);
  } catch (error) {
    console.error('Stripe verification lookup failed:', error);
    return c.json({ error: 'Stripe lookup failed' }, 502);
  }
  if (!stripeData) {
    return c.json({ error: 'No matching Stripe customer found' }, 404);
  }

  const verification = await verifyLead(workspace.id, c.req.param('authorChannelId'), {
    source: 'stripe',
    status: stripeData.refunded ? 'refunded' : 'customer',
    externalId: stripeData.customerId,
    email: stripeData.email ?? undefined,
    revenueUsd: stripeData.revenueUsd,
    actor: 'stripe-connector',
  });

  if (!verification) return c.json({ error: 'Lead not found' }, 404);
  return c.json({ success: true, verificationId: verification.id, stripe: stripeData });
});


app.get('/api/workspaces/:workspaceId/lead-lists', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  return c.json({ workspaceId: workspace.id, lists: await listLeadLists(workspace.id) });
});

app.post('/api/workspaces/:workspaceId/lead-lists', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const body = await c.req.json().catch(() => ({})) as { name?: string; description?: string };
  const list = await createLeadList(workspace.id, body.name ?? '', body.description ?? null);
  if (!list) return c.json({ error: 'List name is required' }, 400);
  return c.json({ success: true, list: { id: list.id, name: list.name, description: list.description } });
});

app.delete('/api/workspaces/:workspaceId/lead-lists/:listId', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  const deleted = await deleteLeadList(workspace.id, c.req.param('listId'));
  return c.json({ success: deleted });
});

app.get('/api/workspaces/:workspaceId/lead-lists/:listId', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  const members = await getLeadListMembers(workspace.id, c.req.param('listId'));
  return members ? c.json(members) : c.json({ error: 'List not found' }, 404);
});

app.post('/api/workspaces/:workspaceId/lead-lists/:listId/members', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const body = await c.req.json().catch(() => ({})) as { authorChannelIds?: string[]; actor?: string };
  const ids = Array.isArray(body.authorChannelIds) ? body.authorChannelIds : [];
  if (ids.length === 0) return c.json({ error: 'authorChannelIds are required' }, 400);

  const result = await addLeadsToList(workspace.id, c.req.param('listId'), ids, body.actor);
  return result ? c.json({ success: true, ...result }) : c.json({ error: 'List not found' }, 404);
});

// Filtered CSV export honoring the same filters as GET /leads.
app.get('/api/workspaces/:workspaceId/leads/export.csv', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const limit = parseLimit(c.req.query('limit'), 2000, 20000);
  const profiles = await queryLeads(workspace.id, buildLeadFilter(c), limit);

  const header = [
    'authorChannelId',
    'authorDisplayName',
    'bestClassification',
    'bestIntent',
    'leadScore',
    'compositeScore',
    'buyerProbability',
    'outreachStatus',
    'ownerName',
    'isVerifiedCustomer',
    'verificationSource',
    'totalComments',
    'latestCommentAt',
    'notes',
  ];
  const csv = [
    header.map(csvCell).join(','),
    ...profiles.map((profile) =>
      [
        profile.authorChannelId,
        profile.authorDisplayName,
        profile.bestClassification,
        profile.bestIntent,
        profile.leadScore,
        profile.compositeScore,
        profile.buyerProbability,
        profile.outreachStatus,
        profile.ownerName ?? '',
        profile.isVerifiedCustomer,
        profile.verificationSource ?? '',
        profile.totalComments,
        profile.latestCommentAt?.toISOString() ?? '',
        profile.notes ?? '',
      ].map(csvCell).join(','),
    ),
  ].join('\n');

  await recordExportAudit(workspace.id, {
    kind: 'leads_filtered_csv',
    rowCount: profiles.length,
    filter: buildLeadFilter(c),
    actor: c.req.header('x-actor') ?? null,
  });

  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', 'attachment; filename="leads-filtered.csv"');
  return c.body(csv);
});

function pickIntelligenceModule(data: Awaited<ReturnType<typeof getAdvancedIntelligence>>, route: IntelligenceRoute) {
  if (!data) return null;

  if (route === 'outliers') return { workspaceId: data.workspaceId, outliers: data.outliers, timestamp: data.timestamp };
  if (route === 'audience') return { workspaceId: data.workspaceId, profiles: data.audienceOutliers, timestamp: data.timestamp };
  if (route === 'topics') return { workspaceId: data.workspaceId, topics: data.topics, timestamp: data.timestamp };
  if (route === 'formats') return { workspaceId: data.workspaceId, formats: data.formats, timestamp: data.timestamp };
  if (route === 'revenue-density') return { workspaceId: data.workspaceId, metrics: data.revenueDensity, timestamp: data.timestamp };
  if (route === 'velocity') return { workspaceId: data.workspaceId, velocity: data.velocity, timestamp: data.timestamp };
  if (route === 'journeys') return { workspaceId: data.workspaceId, journeys: data.journeys, timestamp: data.timestamp };
  if (route === 'emerging-demand') return { workspaceId: data.workspaceId, demand: data.emergingDemand, timestamp: data.timestamp };
  if (route === 'channel-score') return { workspaceId: data.workspaceId, channels: data.channelScores, timestamp: data.timestamp };
  if (route === 'creator-discovery') return { workspaceId: data.workspaceId, creators: data.creators, timestamp: data.timestamp };
  if (route === 'clusters') return { workspaceId: data.workspaceId, clusters: data.clusters, timestamp: data.timestamp };
  if (route === 'forecasting') return { workspaceId: data.workspaceId, forecasts: data.forecasts, timestamp: data.timestamp };
  if (route === 'homepage') return { workspaceId: data.workspaceId, homepage: data.homepage, summary: data.summary, timestamp: data.timestamp };

  return data;
}

async function handleWorkspaceIntelligence(workspaceIdOrSlug: string, route: IntelligenceRoute) {
  const data = await getAdvancedIntelligence(workspaceIdOrSlug);
  return pickIntelligenceModule(data, route);
}

app.get('/api/workspaces/:workspaceId/intelligence', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'overview');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/outliers', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'outliers');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/audience', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'audience');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/topics', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'topics');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/formats', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'formats');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/revenue-density', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'revenue-density');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/velocity', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'velocity');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/journeys', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'journeys');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/emerging-demand', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'emerging-demand');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/channel-score', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'channel-score');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/creator-discovery', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'creator-discovery');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/clusters', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'clusters');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/forecasting', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'forecasting');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/workspaces/:workspaceId/intelligence/homepage', async (c) => {
  const response = await handleWorkspaceIntelligence(c.req.param('workspaceId'), 'homepage');
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
});

app.get('/api/diagnostics', async (c) => {
  const queueEntries = [
    ['events', eventsQueue],
    ['buyer-detection', buyerDetectionQueue],
    ['youtube-comment-sync', youtubeCommentSyncQueue],
    ['attribution', attributionQueue],
    ['scoring', scoringQueue],
    ['dm-webhooks', dmWebhookQueue],
  ] as const;

  const queues = await Promise.all(queueEntries.map(async ([name, queue]) => ({
    name,
    counts: await queue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed', 'paused'),
  })));

  let clickhouseStatus: 'ok' | 'error' = 'error';
  try {
    const ping = await clickhouse.ping();
    clickhouseStatus = ping.success ? 'ok' : 'error';
  } catch (error) {
    console.error('Diagnostics ClickHouse ping failed:', error);
  }

  return c.json({
    services: {
      redis: redis.isOpen ? 'ok' : 'error',
      clickhouse: clickhouseStatus,
    },
    queues,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/diagnostics/failed-jobs', async (c) => {
  const limit = parseLimit(c.req.query('limit'), 25, 200);
  const queueEntries = [
    ['events', eventsQueue],
    ['buyer-detection', buyerDetectionQueue],
    ['youtube-comment-sync', youtubeCommentSyncQueue],
    ['attribution', attributionQueue],
    ['scoring', scoringQueue],
    ['dm-webhooks', dmWebhookQueue],
  ] as const;

  const queues = await Promise.all(queueEntries.map(async ([name, queue]) => {
    const jobs = await queue.getFailed(0, limit - 1);
    return {
      name,
      failedCount: jobs.length,
      jobs: jobs.map((job) => ({
        id: job.id,
        name: job.name,
        attemptsMade: job.attemptsMade,
        failedReason: job.failedReason,
        timestamp: job.timestamp ? new Date(job.timestamp).toISOString() : null,
        // A job that has exhausted all attempts is effectively dead-lettered.
        deadLettered: job.attemptsMade >= (job.opts?.attempts ?? 1),
      })),
    };
  }));

  return c.json({ queues, timestamp: new Date().toISOString() });
});

app.post('/api/maintenance/queues/retry-failed', async (c) => {
  const queueEntries = [eventsQueue, buyerDetectionQueue, youtubeCommentSyncQueue, attributionQueue, scoringQueue, dmWebhookQueue];
  let retried = 0;
  for (const queue of queueEntries) {
    const jobs = await queue.getFailed(0, 1000);
    for (const job of jobs) {
      await job.retry().then(() => { retried += 1; }).catch(() => undefined);
    }
  }
  return c.json({ success: true, retried, timestamp: new Date().toISOString() });
});

app.post('/api/workspaces/:workspaceId/leads/recompute-scores', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);
  const result = await backfillCompositeScores(workspace.id);
  return c.json({ success: true, ...result, timestamp: new Date().toISOString() });
});

/* ----------------------- Data governance & privacy ----------------------- */

// Retention purge: delete comments older than the configured window.
app.post('/api/workspaces/:workspaceId/governance/purge', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const body = await c.req.json().catch(() => ({})) as { retentionDays?: number };
  const retentionDays = body.retentionDays ?? config.DATA_RETENTION_DAYS;
  const result = await purgeOldComments(workspace.id, retentionDays);
  return c.json({ success: true, ...result });
});

// Right-to-erasure: remove everything about one author.
app.delete('/api/workspaces/:workspaceId/governance/author/:authorChannelId', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const result = await eraseAuthor(workspace.id, c.req.param('authorChannelId'));
  return c.json({ success: true, ...result });
});

// Export / governance audit log.
app.get('/api/workspaces/:workspaceId/governance/audit', async (c) => {
  const workspace = await resolveWorkspaceId(c.req.param('workspaceId'));
  if (!workspace) return c.json({ error: 'Workspace not found' }, 404);

  const limit = parseLimit(c.req.query('limit'), 100, 1000);
  return c.json({ workspaceId: workspace.id, audit: await getAuditLog(workspace.id, limit) });
});

// Manually trigger the global data-retention sweep (also runs daily on a cron).
app.post('/api/maintenance/retention/run', async (c) => {
  const summary = await runRetentionSweep();
  return c.json({ success: true, ...summary });
});

app.post('/api/maintenance/queues/clean-failed', async (c) => {
  const queueEntries = [eventsQueue, buyerDetectionQueue, youtubeCommentSyncQueue, attributionQueue, scoringQueue, dmWebhookQueue];
  const results = await Promise.all(queueEntries.map((queue) => queue.clean(0, 1000, 'failed')));

  return c.json({
    success: true,
    cleaned: {
      events: results[0].length,
      buyerDetection: results[1].length,
      youtubeCommentSync: results[2].length,
      attribution: results[3].length,
      scoring: results[4].length,
      dmWebhooks: results[5].length,
    },
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/workspaces/:workspaceId/youtube/comments/sync', async (c) => {
  try {
    const workspaceIdOrSlug = c.req.param('workspaceId');
    const videoId = c.req.query('videoId');
    const maxResults = parseLimit(c.req.query('maxResults'), 100, 100);
    const videoLimit = parseLimit(c.req.query('videoLimit'), 25, 100);
    const maxPages = parseLimit(c.req.query('maxPages'), 10, 100);
    const maxReplyPages = parseLimit(c.req.query('maxReplyPages'), 50, 500);
    const importChannel = parseBoolean(c.req.query('importChannel'), false);
    const analyze = parseBoolean(c.req.query('analyze'), false);
    const fullSync = parseBoolean(c.req.query('fullSync'), true);
    const continueUntilComplete = parseBoolean(c.req.query('continueUntilComplete'), false);
    const includeReplies = parseBoolean(c.req.query('includeReplies'), true);
    const resetCursor = parseBoolean(c.req.query('resetCursor'), false);
    const realtime = parseBoolean(c.req.query('realtime'), true);

    if (!config.YOUTUBE_API_KEY) {
      return c.json({ error: 'YouTube API key not configured' }, 500);
    }

    const workspace = await resolveWorkspaceId(workspaceIdOrSlug);
    if (!workspace) {
      return c.json({ error: 'Workspace not found' }, 404);
    }

    if (importChannel && !videoId) {
      await importYouTubeChannelVideos(workspace.id, Math.min(videoLimit, 50));
    }

    const jobs = await queueYouTubeCommentSync(workspace.id, {
      videoId: videoId || undefined,
      videoLimit,
      maxResults,
      maxPages,
      maxReplyPages,
      analyze,
      fullSync,
      continueUntilComplete,
      includeReplies,
      resetCursor,
    });

    const realtimeJob = realtime
      ? await scheduleYouTubeRealtimeCommentSync(workspace.id, {
        videoLimit,
        maxResults,
        maxReplyPages: Math.min(maxReplyPages, 10),
        analyze,
        includeReplies,
      })
      : null;

    return c.json({
      success: true,
      workspaceId: workspace.id,
      videosProcessed: jobs.length,
      queuedVideos: jobs.length,
      synced: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      analyze,
      queuedForAnalysis: 0,
      jobs: jobs.length,
      realtimeEnabled: Boolean(realtimeJob),
      fullSync,
      continueUntilComplete,
      includeReplies,
      maxResults,
      maxPages,
      maxReplyPages,
      message: `Queued ${jobs.length} YouTube comment sync jobs${realtimeJob ? ' and enabled realtime polling' : ''}`,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('YouTube comments sync queue error:', error);
    return c.json({
      error: 'Failed to queue YouTube comments sync',
      message: error instanceof Error ? error.message : 'Unknown error',
      timestamp: new Date().toISOString(),
    }, 500);
  }
});

async function handleBuyerDetectionAlias(c: any, route: BuyerDetectionRoute) {
  const workspace = c.req.query('workspace') ?? c.req.query('workspaceSlug');
  if (!workspace) return c.json({ error: 'workspace query parameter is required' }, 400);

  if (route === 'overview') {
    const response = await getBuyerDetectionOverview(workspace, parseLimit(c.req.query('limit'), 25, 100));
    return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
  }

  if (route === 'leaderboard') {
    const response = await getBuyerDetectionLeaderboard(workspace, parseLimit(c.req.query('limit'), 50, 200));
    return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
  }

  if (route === 'opportunities') {
    const response = await getBuyerDetectionOpportunities(workspace, parseLimit(c.req.query('limit'), 50, 200));
    return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
  }

  if (route === 'trends') {
    const response = await getBuyerDetectionTrends(workspace, parseLimit(c.req.query('days'), 30, 365));
    return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
  }

  const body = await c.req.json().catch(() => ({})) as { onlyPending?: boolean };
  const response = await enqueueBuyerDetectionReanalysis(workspace, body.onlyPending === true);
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
}

app.get('/buyer-detection', (c) => handleBuyerDetectionAlias(c, 'overview'));
app.get('/buyer-detection/leaderboard', (c) => handleBuyerDetectionAlias(c, 'leaderboard'));
app.get('/buyer-detection/opportunities', (c) => handleBuyerDetectionAlias(c, 'opportunities'));
app.get('/buyer-detection/trends', (c) => handleBuyerDetectionAlias(c, 'trends'));
app.get('/buyer-detection/export.csv', async (c) => {
  const workspace = c.req.query('workspace') ?? c.req.query('workspaceSlug');
  if (!workspace) return c.json({ error: 'workspace query parameter is required' }, 400);
  const limit = parseLimit(c.req.query('limit'), 1000, 10000);
  const response = await getBuyerDetectionExport(workspace, limit);
  if (!response) return c.json({ error: 'Workspace not found' }, 404);

  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', 'attachment; filename="buyer-detection-leads.csv"');
  return c.body(response.csv);
});
app.post('/buyer-detection/reanalyze', (c) => handleBuyerDetectionAlias(c, 'reanalyze'));

async function handleIntelligenceAlias(c: any, route: IntelligenceRoute) {
  const workspace = c.req.query('workspace') ?? c.req.query('workspaceSlug');
  if (!workspace) return c.json({ error: 'workspace query parameter is required' }, 400);
  const response = await handleWorkspaceIntelligence(workspace, route);
  return response ? c.json(response) : c.json({ error: 'Workspace not found' }, 404);
}

app.get('/intelligence', (c) => handleIntelligenceAlias(c, 'overview'));
app.get('/intelligence/outliers', (c) => handleIntelligenceAlias(c, 'outliers'));
app.get('/intelligence/audience', (c) => handleIntelligenceAlias(c, 'audience'));
app.get('/intelligence/topics', (c) => handleIntelligenceAlias(c, 'topics'));
app.get('/intelligence/formats', (c) => handleIntelligenceAlias(c, 'formats'));
app.get('/intelligence/revenue-density', (c) => handleIntelligenceAlias(c, 'revenue-density'));
app.get('/intelligence/velocity', (c) => handleIntelligenceAlias(c, 'velocity'));
app.get('/intelligence/journeys', (c) => handleIntelligenceAlias(c, 'journeys'));
app.get('/intelligence/emerging-demand', (c) => handleIntelligenceAlias(c, 'emerging-demand'));
app.get('/intelligence/channel-score', (c) => handleIntelligenceAlias(c, 'channel-score'));
app.get('/intelligence/creator-discovery', (c) => handleIntelligenceAlias(c, 'creator-discovery'));
app.get('/intelligence/clusters', (c) => handleIntelligenceAlias(c, 'clusters'));
app.get('/intelligence/forecasting', (c) => handleIntelligenceAlias(c, 'forecasting'));
app.get('/intelligence/homepage', (c) => handleIntelligenceAlias(c, 'homepage'));

// Plans/usage, DM-campaign CRUD, team, custom domains, VSL, competitor,
// content outliner. Registered after global middleware so they're guarded too.
registerFeatureRoutes(app);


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
    // Fail loudly if production is launched without the security controls on.
    if (config.NODE_ENV === 'production') {
      const warnings: string[] = [];
      if (!config.FORCE_HTTPS) warnings.push('FORCE_HTTPS is off — HTTP requests are not redirected to HTTPS.');
      if (!config.API_KEY) warnings.push('API_KEY is unset — /api/workspaces routes are UNAUTHENTICATED.');
      if (config.ENCRYPTION_SECRET.startsWith('a-secure-default')) warnings.push('ENCRYPTION_SECRET is the insecure dev default — set a strong secret.');
      if (!config.PUBLIC_APP_URL) warnings.push('PUBLIC_APP_URL is unset — DSAR verification links fall back to request origin.');
      for (const w of warnings) console.warn(`🔓 PRODUCTION WARNING: ${w}`);
      if (warnings.length) console.warn('🔓 Review policy.md §6 before exposing this deployment publicly.');
    }

    await connectRedis();
    console.log('✓ Connected to Redis');

    try {
      await ensurePlansSeeded();
      console.log('✓ Pricing plans seeded');
    } catch (error) {
      console.error('⚠ Failed to seed plans:', error);
    }

    try {
      await scheduleRetentionSweep();
      console.log('✓ Data-retention sweep scheduled');
    } catch (error) {
      console.error('⚠ Failed to schedule retention sweep:', error);
    }

    try {
      if (await scheduleQueuedZernioAnalyticsSync()) {
        console.log('Social analytics sync scheduled');
      }
    } catch (error) {
      console.error('Failed to schedule social analytics sync:', error);
    }

    const port = config.PORT;
    serve(
      {
        fetch: app.fetch,
        port,
      },
      (info) => {
        console.log(`✓ Track 1ON1 Backend running on http://localhost:${port}`);
        console.log(`  Health check: http://localhost:${port}/health`);
        console.log(`  SmartLink: ${getConfiguredTrackingOrigin(`http://localhost:${port}`)}/l/:workspace/:linkId`);
      }
    );
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
};

if (process.env.TRACK1ON1_NO_SERVER !== 'true') {
  startServer();
}
