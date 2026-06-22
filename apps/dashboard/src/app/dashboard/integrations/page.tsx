'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import {
  ArrowUpRight,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Plug,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingCart,
  Users,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  authedFetch,
  getSocialAccounts,
  getSocialConnectUrl,
  syncSocialAccounts,
  type SocialAccount,
} from '@/lib/api';
import { useWorkspaceStore } from '@/lib/workspace-store';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3001';

type CategoryId = 'payments' | 'courses' | 'funnels' | 'bookings' | 'crm' | 'forms' | 'social' | 'automation';
type CaptureMode = 'oauth' | 'webhook' | 'site_script' | 'hidden_fields' | 'utm' | 'bridge';

interface ProviderWebhookSetup {
  endpointProvider: string;
  endpointUrl: string;
  setupKind: string;
  supportedEvents: string[];
  requiredAttributionFields: string[];
  recommendedIdentityFields: string[];
  signature: {
    supported: boolean;
    type: string;
    secretManagedBy: string;
    headerName?: string;
    queryParamName?: string;
    instructions: string;
  };
  docsUrl: string;
  setupSteps: string[];
  testPayloadExample?: Record<string, unknown>;
}

interface IntegrationDef {
  slug: string;
  name: string;
  category: CategoryId;
  mode: CaptureMode;
  connectProvider?: 'pipedream' | 'native' | 'manual';
  pipedreamAppSlug?: string;
  pipedreamAuthMode?: 'oauth' | 'keys' | 'unknown';
  connectionNote?: string;
  description: string;
  events: string[];
  requiredField: string;
  steps: string[];
  docsUrl: string;
  priority?: boolean;
}

type ConnectionStatus = IntegrationStatus['nativeConnections'][number] | undefined;
type ConversionSource = IntegrationStatus['conversions']['bySource'][string] | undefined;

interface IntegrationStatus {
  conversions: {
    total: number;
    byEventType: Record<string, { count: number; revenue: number; lastAt: string | null }>;
    bySource: Record<string, { count: number; revenue: number; lastAt: string | null }>;
  };
  nativeConnections: Array<{
    provider: string;
    providerAccountId: string | null;
    providerAccountName: string | null;
    status: string;
    integrationState?: 'DISCONNECTED' | 'CONNECTED' | 'TRIGGERS_DEPLOYING' | 'WAITING_FOR_FIRST_EVENT' | 'ACTIVE' | 'ERROR';
    triggerDeploymentAt?: string | null;
    triggerDeploymentStatus?: string | null;
    firstEventAt?: string | null;
    lastEventAt?: string | null;
    lastSuccessfulEventAt?: string | null;
    lastErrorAt?: string | null;
    lastErrorMessage?: string | null;
    lastWebhookProviderEventId?: string | null;
    setupStatus: string;
    setupError: string | null;
    webhookEndpointUrl: string | null;
    providerWebhookId?: string | null;
    broker?: 'native' | 'nango' | 'pipedream';
    pipedreamAppSlug?: string | null;
    activated?: boolean;
    pipedreamTriggers?: Array<{ id: string | null; componentId: string | null; name: string | null; active: boolean | null; hasSigningKey: boolean }>;
    pipedreamTriggerSetupRequired?: boolean;
    providerWebhookSetup?: ProviderWebhookSetup | null;
    providerWebhookSetupStatus?: string | null;
    providerWebhookSetupMessage?: string | null;
    clickfunnelsWorkspaceOptions?: Array<{ id: number | string; name?: string | null; teamId?: number | string | null; subdomain?: string | null }>;
  }>;
  webhookBase: string;
}

interface SecretState {
  provider: string;
  hasSecret: boolean;
  allowUnsigned: boolean;
}

const CATEGORIES: Record<CategoryId, { label: string; icon: React.ReactNode }> = {
  payments: { label: 'Payments', icon: <ShoppingCart size={13} /> },
  courses: { label: 'Courses', icon: <Users size={13} /> },
  funnels: { label: 'Funnels', icon: <Zap size={13} /> },
  bookings: { label: 'Bookings', icon: <Link2 size={13} /> },
  crm: { label: 'CRM', icon: <Plug size={13} /> },
  forms: { label: 'Forms', icon: <ShieldCheck size={13} /> },
  social: { label: 'Social', icon: <Globe size={13} /> },
  automation: { label: 'Automation', icon: <RefreshCw size={13} /> },
};

const LOGO_BY_SLUG: Record<string, string> = {
  stripe: '/logos/stripe.png',
  whop: '/logos/whop.png',
  calendly: '/logos/calendly.png',
  gohighlevel: '/logos/gohighlevel.png',
  kajabi: '/logos/kajabi.svg',
  clickfunnels: '/logos/clickfunnels.png',
  hubspot: '/logos/hubspot.svg',
  close: '/logos/close.png',
  salesforce: '/logos/salesforce.svg',
  tally: '/logos/tally.png',
  typeform: '/logos/typeform.png',
  cal: '/logos/cal.svg',
  kit: '/logos/kit.png',
  teachable: '/logos/teachable.png',
  skool: '/logos/skool.png',
  iclosed: '/logos/iclosed.svg',
  telegram: '/logos/telegram.png',
  webinarjam: '/logos/webinarjam.png',
  cloudflare: '/logos/cloudflare.svg',
  instagram: '/logos/instagram.png',
  facebook: '/logos/facebook.svg',
  reddit: '/logos/reddit.svg',
  linkedin: '/logos/linkedin.svg',
  tiktok: '/logos/tiktok.svg',
  twitter: '/logos/twitter.webp',
  youtube: '/logos/youtube.png',
};

function hasAccountConnection(connection: ConnectionStatus) {
  return connection?.status === 'connected';
}

function isTrackingActive(connection: ConnectionStatus) {
  return connection?.integrationState === 'ACTIVE';
}

function connectionHealthLabel(connection: ConnectionStatus, eventData = false) {
  if (!connection) return eventData ? 'Receiving events' : 'Not connected';
  if (connection.integrationState === 'ACTIVE') return 'Tracking active';
  if (connection.integrationState === 'TRIGGERS_DEPLOYING') return 'Setting up tracking';
  if (connection.integrationState === 'WAITING_FOR_FIRST_EVENT') return 'Waiting for first event';
  if (connection.triggerDeploymentStatus === 'provider_webhook' || connection.setupStatus === 'manual_required') return 'Event delivery setup required';
  if (connection.integrationState === 'ERROR') return 'Setup failed';
  if (connection.status === 'connected') return 'Account connected';
  return 'Not connected';
}

function connectionHealthColor(connection: ConnectionStatus, eventData = false) {
  if (isTrackingActive(connection)) return '#16a34a';
  if (connection?.integrationState === 'ERROR') return '#dc2626';
  if (connection?.integrationState === 'TRIGGERS_DEPLOYING' || connection?.integrationState === 'WAITING_FOR_FIRST_EVENT' || connection?.triggerDeploymentStatus === 'provider_webhook' || connection?.setupStatus === 'manual_required') return '#d97706';
  if (hasAccountConnection(connection)) return '#2563eb';
  return eventData ? '#16a34a' : 'var(--ef-text-dim)';
}

function hasEventData(source?: ConversionSource) {
  return (source?.count ?? 0) > 0;
}

function isProviderConnected(connection: ConnectionStatus) {
  return isTrackingActive(connection);
}

// Keep integration-broker wording (Pipedream/Nango/Zernio) out of the normal
// user-facing UI. The raw message stays available in the Diagnostics panel for
// support; here we replace any broker-mentioning message with a neutral one.
const BROKER_WORDING = /pipedream|nango|zernio/i;
function userFacingConnectionError(message: string | null | undefined): string | null {
  if (!message) return null;
  if (BROKER_WORDING.test(message)) {
    return 'Automatic tracking setup needs attention. Open Diagnostics for the technical details.';
  }
  return message;
}

const PROVIDERS: IntegrationDef[] = [
  {
    slug: 'stripe',
    name: 'Stripe',
    category: 'payments',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'stripe',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect Stripe securely. Billing webhooks remain configured in Track1on1.',
    priority: true,
    description: 'Attribute payments, subscriptions, and refunds to SmartLinks.',
    events: ['checkout.session.completed', 'payment_intent.succeeded', 'charge.refunded'],
    requiredField: 'client_reference_id or metadata.t1o1_smart_link_id',
    steps: ['Connect Stripe with OAuth or copy the webhook URL.', 'Add payment and refund events in Stripe.', 'Pass the SmartLink ID into Checkout.', 'Send one test payment and confirm the event appears here.'],
    docsUrl: 'https://stripe.com/docs/webhooks',
  },
  {
    slug: 'whop',
    name: 'Whop',
    category: 'payments',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'whop',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect Whop securely. Purchases and memberships still need webhook or trigger delivery for attribution.',
    priority: true,
    description: 'Attribute course, membership, and community purchases.',
    events: ['payment.succeeded', 'membership.created', 'membership.cancelled'],
    requiredField: 'metadata.t1o1_smart_link_id',
    steps: ['Copy the webhook URL into Whop.', 'Select payment and membership events.', 'Pass the SmartLink ID in metadata.', 'Send a test purchase.'],
    docsUrl: 'https://docs.whop.com',
  },
  {
    slug: 'calendly',
    name: 'Calendly',
    category: 'bookings',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'calendly_v2',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect Calendly securely. Booking conversion events still require webhook or trigger mapping.',
    priority: true,
    description: 'Connect booked calls back to the content that drove them.',
    events: ['invitee.created', 'invitee.canceled'],
    requiredField: 'tracking field carrying t1o1_smart_link_id',
    steps: ['Connect Calendly with OAuth or use the webhook URL.', 'Enable invitee.created events.', 'Carry SmartLink params into the booking page.', 'Book a test call.'],
    docsUrl: 'https://developer.calendly.com',
  },
  {
    slug: 'gohighlevel',
    name: 'GoHighLevel',
    category: 'funnels',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'gohighlevel',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect GoHighLevel securely. Conversion events come through HighLevel Workflow Custom Webhooks.',
    priority: true,
    description: 'Track funnel visits, forms, appointments, opportunities, and revenue.',
    events: ['ContactCreate', 'AppointmentCreate', 'OpportunityStatusUpdate', 'OrderCreate'],
    requiredField: 'email or phone',
    steps: [
      'Connect GoHighLevel.',
      'Install the Track1on1 script on the GHL funnel or landing page.',
      'Add the Track1on1 webhook URL to one HighLevel workflow.',
      'Submit a real test form, appointment, won opportunity, or order.',
    ],
    docsUrl: 'https://help.gohighlevel.com/support/solutions/articles/155000003305-workflow-action-custom-webhook',
  },
  {
    slug: 'kajabi',
    name: 'Kajabi',
    category: 'courses',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'kajabi',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect Kajabi securely. Purchases/forms still need hidden attribution fields and event delivery.',
    description: 'Attribute purchases, opt-ins, and member activity from Kajabi.',
    events: ['purchase.created', 'form.submitted', 'member.subscribed'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Install the tracking script on Kajabi pages.', 'Add the SmartLink ID to forms or checkout metadata.', 'Send purchase/form webhooks to Track1on1.', 'Run a test opt-in or purchase.'],
    docsUrl: 'https://help.kajabi.com',
  },
  {
    slug: 'skool',
    name: 'Skool',
    category: 'courses',
    mode: 'webhook',
    description: 'Track community joins and paid member activity.',
    events: ['member.joined', 'payment.completed'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Copy the webhook URL.', 'Add it in Skool or your automation layer.', 'Pass the SmartLink ID from the join link.', 'Confirm one test member event.'],
    docsUrl: 'https://skool.com',
  },
  {
    slug: 'teachable',
    name: 'Teachable',
    category: 'courses',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'teachable',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect Teachable securely. Conversion events come through Teachable admin webhooks.',
    description: 'Attribute course enrollments and purchases.',
    events: ['Transaction.created', 'Sale.created', 'Enrollment.created', 'EmailLead.created'],
    requiredField: 'buyer email',
    steps: [
      'Connect Teachable through Pipedream OAuth.',
      'Install the Track1on1 script on landing pages.',
      'Add the Track1on1 webhook URL in Teachable for Transaction.created, Transaction.refunded, Sale.created, Enrollment.created, EmailLead.created, and User.created.',
      'Run a real test enrollment or transaction.',
    ],
    docsUrl: 'https://docs.teachable.com/docs/available-events',
  },
  {
    slug: 'thinkific',
    name: 'Thinkific',
    category: 'courses',
    mode: 'site_script',
    description: 'Attribute online course orders and enrollments.',
    events: ['order.placed', 'enrollment.created'],
    requiredField: 'custom field t1o1_smart_link_id',
    steps: ['Install the tracking script.', 'Add a checkout custom field.', 'Send order/enrollment webhooks.', 'Run a test order.'],
    docsUrl: 'https://developers.thinkific.com',
  },
  {
    slug: 'podia',
    name: 'Podia',
    category: 'courses',
    mode: 'webhook',
    description: 'Track digital product and membership sales.',
    events: ['sale.created', 'member.joined', 'subscription.created'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Copy the webhook URL.', 'Pass SmartLink ID through URL params or metadata.', 'Send sale/member events.', 'Confirm a test sale.'],
    docsUrl: 'https://podia.com',
  },
  {
    slug: 'clickfunnels',
    name: 'ClickFunnels',
    category: 'funnels',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'clickfunnels',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect ClickFunnels securely. Funnel conversions still need hidden fields and event delivery.',
    description: 'Attribute funnel steps, forms, and purchases.',
    events: ['purchase.created', 'contact.created', 'funnel.step.completed'],
    requiredField: 'hidden field t1o1_smart_link_id',
    steps: ['Install the tracking script on funnel pages.', 'Add hidden attribution fields.', 'Send funnel webhooks to Track1on1.', 'Submit a test funnel path.'],
    docsUrl: 'https://developers.clickfunnels.com',
  },
  {
    slug: 'hubspot',
    name: 'HubSpot',
    category: 'crm',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'hubspot',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect HubSpot securely. Deal/contact conversion events still need webhooks or sync functions.',
    description: 'Attribute contacts and deals from HubSpot.',
    events: ['contact.creation', 'deal.propertyChange'],
    requiredField: 'contact/deal property t1o1_smart_link_id',
    steps: ['Connect HubSpot or configure a webhook.', 'Create the attribution property.', 'Pass SmartLink ID into the contact/deal.', 'Close a test deal.'],
    docsUrl: 'https://developers.hubspot.com',
  },
  {
    slug: 'close',
    name: 'Close CRM',
    category: 'crm',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'close',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect Close securely. Opportunity attribution still needs webhook/sync mapping.',
    description: 'Attribute leads and won opportunities from Close.',
    events: ['lead.created', 'opportunity.won'],
    requiredField: 'custom field t1o1_smart_link_id',
    steps: ['Copy the webhook URL.', 'Subscribe to lead and opportunity events.', 'Map SmartLink ID into a custom field.', 'Mark a test opportunity won.'],
    docsUrl: 'https://developer.close.com',
  },
  {
    slug: 'pipedrive',
    name: 'Pipedrive',
    category: 'crm',
    mode: 'oauth',
    connectProvider: 'native',
    connectionNote: 'Direct OAuth is available. Opportunity attribution still needs deal webhook or sync mapping.',
    description: 'Connect sales pipeline deals to content attribution.',
    events: ['deal.added', 'deal.won'],
    requiredField: 'deal custom field t1o1_smart_link_id',
    steps: ['Connect Pipedrive or use a webhook.', 'Create the custom field.', 'Map SmartLink ID into deals.', 'Win a test deal.'],
    docsUrl: 'https://pipedrive.com/api',
  },
  {
    slug: 'salesforce',
    name: 'Salesforce',
    category: 'crm',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'salesforce_rest_api',
    pipedreamAuthMode: 'keys',
    connectionNote: 'Connect Salesforce securely. Lead/opportunity attribution still needs object sync or webhook mapping.',
    description: 'Attribute leads, contacts, and opportunities.',
    events: ['lead.converted', 'opportunity.closed'],
    requiredField: 'opportunity custom field t1o1_smart_link_id',
    steps: ['Connect Salesforce or configure outbound events.', 'Create the attribution custom field.', 'Map SmartLink ID into opportunities.', 'Close a test opportunity.'],
    docsUrl: 'https://developer.salesforce.com',
  },
  {
    slug: 'tally',
    name: 'Tally',
    category: 'forms',
    mode: 'hidden_fields',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'tally',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect Tally securely. Hidden fields/webhooks still carry attribution.',
    priority: true,
    description: 'Attribute every form submission.',
    events: ['form.submitted', 'response.created'],
    requiredField: 'hidden field t1o1_smart_link_id',
    steps: ['Create a hidden field.', 'Copy the webhook URL into Tally.', 'Pass SmartLink params into the form.', 'Submit a test response.'],
    docsUrl: 'https://tally.so/help/webhooks',
  },
  {
    slug: 'typeform',
    name: 'Typeform',
    category: 'forms',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'typeform',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect Typeform securely. Full one-click setup still needs form picker and webhook install.',
    description: 'Track form responses back to content.',
    events: ['form.response'],
    requiredField: 'hidden field t1o1_smart_link_id',
    steps: ['Connect Typeform with OAuth.', 'Add hidden attribution fields.', 'Pass SmartLink params into Typeform.', 'Enable or create response webhooks.'],
    docsUrl: 'https://developer.typeform.com',
  },
  {
    slug: 'jotform',
    name: 'Jotform',
    category: 'forms',
    mode: 'hidden_fields',
    description: 'Attribute forms and payment forms.',
    events: ['form.submitted', 'payment.completed'],
    requiredField: 'hidden field t1o1_smart_link_id',
    steps: ['Add a hidden field.', 'Configure the webhook URL.', 'Pass SmartLink params.', 'Submit a test form.'],
    docsUrl: 'https://api.jotform.com',
  },
  {
    slug: 'gumroad',
    name: 'Gumroad',
    category: 'payments',
    mode: 'webhook',
    description: 'Attribute digital product sales.',
    events: ['sale.created', 'refund.created'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Copy the webhook URL.', 'Carry SmartLink ID into the purchase flow.', 'Send sale/refund webhooks.', 'Run a test sale.'],
    docsUrl: 'https://gumroad.com/api',
  },
  {
    slug: 'lemonsqueezy',
    name: 'Lemon Squeezy',
    category: 'payments',
    mode: 'webhook',
    description: 'Track orders and subscriptions.',
    events: ['order.created', 'subscription.created'],
    requiredField: 'custom_data.t1o1_smart_link_id',
    steps: ['Copy the webhook URL.', 'Pass SmartLink ID in custom data.', 'Enable order/subscription events.', 'Run a test order.'],
    docsUrl: 'https://docs.lemonsqueezy.com',
  },
  {
    slug: 'paddle',
    name: 'Paddle',
    category: 'payments',
    mode: 'webhook',
    description: 'Attribute SaaS payments and subscriptions.',
    events: ['payment.completed', 'subscription.created'],
    requiredField: 'metadata.t1o1_smart_link_id',
    steps: ['Copy the webhook URL.', 'Pass SmartLink ID in metadata.', 'Enable payment/subscription events.', 'Run a test checkout.'],
    docsUrl: 'https://developer.paddle.com',
  },
  {
    slug: 'cal',
    name: 'Cal.com',
    category: 'bookings',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'cal_com',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect Cal.com securely. Booking events still need webhook mapping.',
    description: 'Attribute bookings from Cal.com.',
    events: ['booking.created', 'booking.cancelled'],
    requiredField: 'metadata.t1o1_smart_link_id',
    steps: ['Copy the webhook URL.', 'Enable booking.created.', 'Carry SmartLink params into booking metadata.', 'Book a test event.'],
    docsUrl: 'https://cal.com/docs/api',
  },
  {
    slug: 'acuity',
    name: 'Acuity',
    category: 'bookings',
    mode: 'hidden_fields',
    description: 'Attribute appointments from Acuity.',
    events: ['appointment.scheduled', 'appointment.cancelled'],
    requiredField: 'intake field t1o1_smart_link_id',
    steps: ['Add an intake field.', 'Copy the webhook URL.', 'Map SmartLink ID into the field.', 'Schedule a test appointment.'],
    docsUrl: 'https://acuityscheduling.com/api',
  },
  {
    slug: 'iclosed',
    name: 'iClosed',
    category: 'bookings',
    mode: 'webhook',
    description: 'Track booked calls and closed deals.',
    events: ['call.completed', 'deal.closed', 'lead.created'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Copy the webhook URL.', 'Map SmartLink ID from the booking form.', 'Enable booking/deal events.', 'Run a test booking.'],
    docsUrl: 'https://iclosed.io',
  },
  {
    slug: 'kit',
    name: 'Kit',
    category: 'automation',
    mode: 'oauth',
    connectProvider: 'pipedream',
    pipedreamAppSlug: 'convertkit',
    pipedreamAuthMode: 'oauth',
    connectionNote: 'Connect Kit securely. Subscriber and purchase attribution still needs custom fields/events.',
    description: 'Attribute subscribers and purchases from email flows.',
    events: ['subscriber.created', 'purchase.created'],
    requiredField: 'subscriber field t1o1_smart_link_id',
    steps: ['Connect Kit with OAuth.', 'Create the subscriber custom field.', 'Pass SmartLink ID into the subscriber.', 'Use webhooks/automations for subscriber and purchase events.'],
    docsUrl: 'https://developers.convertkit.com',
  },
  {
    slug: 'activecampaign',
    name: 'ActiveCampaign',
    category: 'automation',
    mode: 'webhook',
    description: 'Attribute contacts, deals, and email automation.',
    events: ['contact.created', 'deal.won'],
    requiredField: 'contact custom field t1o1_smart_link_id',
    steps: ['Create the custom field.', 'Copy the webhook URL.', 'Send contact/deal events.', 'Win a test deal.'],
    docsUrl: 'https://developers.activecampaign.com',
  },
  {
    slug: 'mailchimp',
    name: 'Mailchimp',
    category: 'automation',
    mode: 'webhook',
    description: 'Track email list growth and campaign attribution.',
    events: ['subscribe', 'unsubscribe'],
    requiredField: 'merge field t1o1_smart_link_id',
    steps: ['Create the merge field.', 'Copy the webhook URL.', 'Pass SmartLink ID into subscribers.', 'Run a test subscribe event.'],
    docsUrl: 'https://mailchimp.com/developer',
  },
  {
    slug: 'zapier',
    name: 'Zapier',
    category: 'automation',
    mode: 'bridge',
    description: 'Universal fallback for tools without native webhooks.',
    events: ['custom trigger'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Create a Zap with Webhooks by Zapier.', 'Paste the provider webhook URL.', 'Map email, revenue, event type, and SmartLink ID.', 'Run a test Zap.'],
    docsUrl: 'https://zapier.com/webhooks',
  },
  {
    slug: 'make',
    name: 'Make',
    category: 'automation',
    mode: 'bridge',
    description: 'Universal automation bridge for custom workflows.',
    events: ['custom trigger'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Create a custom webhook module.', 'Paste the provider webhook URL.', 'Map attribution fields.', 'Run a test scenario.'],
    docsUrl: 'https://make.com/api',
  },
  {
    slug: 'framer',
    name: 'Framer',
    category: 'funnels',
    mode: 'site_script',
    description: 'Track landing page forms and checkout clicks.',
    events: ['form.submitted', 'site visit'],
    requiredField: 'hidden field t1o1_smart_link_id',
    steps: ['Install the tracking script.', 'Add hidden form fields.', 'Send forms to Track1on1 or Zapier/Make.', 'Submit a test form.'],
    docsUrl: 'https://www.framer.com',
  },
  {
    slug: 'youtube',
    name: 'YouTube',
    category: 'social',
    mode: 'oauth',
    description: 'Sync videos, comments, and content performance.',
    events: ['video sync', 'comment sync'],
    requiredField: 'channel connection',
    steps: ['Connect or add a YouTube channel.', 'Sync videos.', 'Create SmartLinks for descriptions or CTAs.', 'Sync comments for buyer detection.'],
    docsUrl: 'https://developers.google.com/youtube',
  },
  {
    slug: 'instagram',
    name: 'Instagram',
    category: 'social',
    mode: 'oauth',
    priority: true,
    description: 'Power DM Closer automations from Instagram comments.',
    events: ['comment.received', 'message.received'],
    requiredField: 'connected Instagram account',
    steps: ['Connect Instagram below.', 'Create a DM campaign in DM Closer.', 'Add keywords and the reply message.', 'Test on a real post comment.'],
    docsUrl: 'https://developers.facebook.com/instagram',
  },
  {
    slug: 'twitter',
    name: 'Twitter / X',
    category: 'social',
    mode: 'oauth',
    description: 'Track posts, DMs, and attribution from your connected account.',
    events: ['tweet.created', 'dm.received'],
    requiredField: 'connected X account',
    steps: ['Connect X.', 'Sync account data.', 'Use SmartLinks in posts or DMs.', 'Confirm clicks and conversions.'],
    docsUrl: 'https://developer.twitter.com',
  },
  {
    slug: 'slack',
    name: 'Slack',
    category: 'social',
    mode: 'oauth',
    description: 'Track workspace and message-based events.',
    events: ['message.sent', 'member.joined'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Connect Slack with OAuth.', 'Configure events.', 'Pass SmartLink ID in workflow payloads.', 'Run a test workflow.'],
    docsUrl: 'https://api.slack.com',
  },
  {
    slug: 'discord',
    name: 'Discord',
    category: 'social',
    mode: 'webhook',
    description: 'Track community member journeys.',
    events: ['message.created', 'member.joined'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Create a Discord webhook or bot workflow.', 'Send events to Track1on1.', 'Include SmartLink ID.', 'Run a test event.'],
    docsUrl: 'https://discord.com/developers',
  },
  {
    slug: 'whatsapp',
    name: 'WhatsApp',
    category: 'social',
    mode: 'webhook',
    description: 'Track WhatsApp Business events.',
    events: ['message.received', 'message.delivered'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Configure Meta webhook delivery.', 'Send events to Track1on1.', 'Include SmartLink ID.', 'Run a test message flow.'],
    docsUrl: 'https://developers.facebook.com/docs/whatsapp',
  },
  {
    slug: 'telegram',
    name: 'Telegram',
    category: 'social',
    mode: 'webhook',
    description: 'Track bot and community interactions.',
    events: ['message.received', 'bot.command'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Create a bot webhook.', 'Send events to Track1on1.', 'Include SmartLink ID.', 'Run a test command.'],
    docsUrl: 'https://core.telegram.org/bots/webhooks',
  },
  {
    slug: 'zoom',
    name: 'Zoom',
    category: 'bookings',
    mode: 'oauth',
    description: 'Attribute meetings and webinar registrations.',
    events: ['meeting.ended', 'webinar.registration'],
    requiredField: 'registration field t1o1_smart_link_id',
    steps: ['Connect Zoom with OAuth or webhook.', 'Subscribe to meeting/webinar events.', 'Map SmartLink ID into registration.', 'Run a test registration.'],
    docsUrl: 'https://developers.zoom.us',
  },
  {
    slug: 'webinarjam',
    name: 'WebinarJam',
    category: 'bookings',
    mode: 'webhook',
    description: 'Track webinar registrations and purchases.',
    events: ['registrant.created', 'purchase.made'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Copy the webhook URL.', 'Pass SmartLink ID into registration.', 'Send registration/purchase events.', 'Run a test registration.'],
    docsUrl: 'https://home.webinarjam.com',
  },
  {
    slug: 'demio',
    name: 'Demio',
    category: 'bookings',
    mode: 'webhook',
    description: 'Track live event registrations and attendance.',
    events: ['registrant.created', 'event.ended'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Copy the webhook URL.', 'Pass SmartLink ID into registration.', 'Send event webhooks.', 'Run a test registration.'],
    docsUrl: 'https://www.demio.com',
  },
  {
    slug: 'cloudflare',
    name: 'Cloudflare',
    category: 'automation',
    mode: 'bridge',
    description: 'Infrastructure bridge for custom tracking flows.',
    events: ['worker event'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Forward worker events to the provider URL.', 'Include attribution fields.', 'Deploy the worker.', 'Run a test request.'],
    docsUrl: 'https://developers.cloudflare.com',
  },
  {
    slug: 'custom',
    name: 'Custom Webhook',
    category: 'automation',
    mode: 'webhook',
    description: 'Use any tool that can send JSON or form-encoded events.',
    events: ['purchase', 'call_booked', 'form_submit'],
    requiredField: 't1o1_smart_link_id',
    steps: ['Copy the webhook URL.', 'Send eventType, email/customer, revenue, and SmartLink ID.', 'Store the signing secret if your sender supports HMAC.', 'Send a test event.'],
    docsUrl: '#',
  },
];

const PIPEDREAM_PROVIDERS = new Set<string>(['stripe', 'whop', 'calendly', 'gohighlevel', 'kajabi', 'clickfunnels', 'teachable', 'kit', 'hubspot', 'close', 'salesforce', 'tally', 'typeform', 'cal']);
const NATIVE_OAUTH_PROVIDERS = new Set<string>(['slack', 'youtube', 'zoom', 'pipedrive']);
const CONNECTABLE_PROVIDERS = new Set([...Array.from(PIPEDREAM_PROVIDERS), ...Array.from(NATIVE_OAUTH_PROVIDERS)]);
const ATTRIBUTION_PROVIDER_SLUGS = [
  'typeform',
  'tally',
  'stripe',
  'calendly',
  'cal',
  'kajabi',
  'whop',
  'close',
  'gohighlevel',
  'clickfunnels',
  'kit',
  'teachable',
  'salesforce',
  'hubspot',
];
const SOCIAL_CONNECT_PLATFORMS = [
  { key: 'instagram', label: 'Instagram', capabilities: ['Auto-DM', 'Inbox', 'Analytics'] },
  { key: 'facebook', label: 'Facebook', capabilities: ['Auto-DM', 'Inbox', 'Analytics'] },
  { key: 'twitter', label: 'Twitter / X', capabilities: ['Publishing', 'Analytics'] },
  { key: 'reddit', label: 'Reddit', capabilities: ['Publishing', 'Analytics'] },
  { key: 'linkedin', label: 'LinkedIn', capabilities: ['Publishing', 'Analytics'] },
  { key: 'tiktok', label: 'TikTok', capabilities: ['Publishing', 'Analytics'] },
] as const;

function providerInitial(name: string) {
  return name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
}

function providerUsesPipedream(provider: IntegrationDef) {
  return provider.connectProvider === 'pipedream' || PIPEDREAM_PROVIDERS.has(provider.slug);
}

function providerUsesNative(provider: IntegrationDef) {
  return provider.connectProvider === 'native' || NATIVE_OAUTH_PROVIDERS.has(provider.slug);
}

function providerCanConnect(provider: IntegrationDef) {
  return providerUsesPipedream(provider) || providerUsesNative(provider);
}

function useCopy(timeout = 1600) {
  const [copied, setCopied] = useState(false);
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), timeout);
  };
  return { copied, copy };
}

function CopyBox({ value, label }: { value: string; label: string }) {
  const { copied, copy } = useCopy();
  return (
    <div className="rounded-xl border p-2.5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
      <div className="mb-1 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ef-text-faint)' }}>{label}</div>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all text-xs" style={{ color: 'var(--ef-text-dim)' }}>{value}</code>
        <Button variant="outline" size="sm" className="h-8 shrink-0 gap-1" onClick={() => copy(value)}>
          <Copy size={13} />
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  );
}

function formatSetupKind(kind: string) {
  return kind.replace(/_/g, ' ');
}

function providerWebhookUrl(connection: ConnectionStatus, defaultUrl: string) {
  return connection?.providerWebhookSetup?.endpointUrl ?? connection?.webhookEndpointUrl ?? defaultUrl;
}

function ProviderWebhookSetupSummary({
  setup,
  webhookUrl,
  workspaceOptions,
  selectedWorkspaceId,
  onSelectWorkspace,
}: {
  setup: ProviderWebhookSetup;
  webhookUrl: string;
  workspaceOptions?: Array<{ id: number | string; name?: string | null; teamId?: number | string | null; subdomain?: string | null }>;
  selectedWorkspaceId?: string;
  onSelectWorkspace?: (value: string) => void;
}) {
  return (
    <div className="mt-3 space-y-3 rounded-lg border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold" style={{ color: 'var(--ef-text)' }}>Provider webhook setup required</div>
          <div className="mt-0.5 text-[11px] capitalize" style={{ color: 'var(--ef-text-dim)' }}>{formatSetupKind(setup.setupKind)}</div>
        </div>
        <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700">Waiting for event</Badge>
      </div>
      <CopyBox value={webhookUrl} label="webhook url" />
      {workspaceOptions && workspaceOptions.length > 1 && onSelectWorkspace && (
        <div className="rounded-lg border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
          <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ef-text-faint)' }}>ClickFunnels workspace</div>
          <select
            value={selectedWorkspaceId ?? ''}
            onChange={(event) => onSelectWorkspace(event.target.value)}
            className="mt-2 h-9 w-full rounded-md border px-2 text-xs"
            style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
          >
            <option value="">Select workspace</option>
            {workspaceOptions.map((workspace) => (
              <option key={String(workspace.id)} value={String(workspace.id)}>
                {workspace.name || workspace.subdomain || `Workspace ${workspace.id}`}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ef-text-faint)' }}>Events</div>
          <div className="mt-1 flex flex-wrap gap-1">
            {setup.supportedEvents.slice(0, 8).map((event) => (
              <span key={event} className="rounded-full border px-2 py-0.5 text-[10px]" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)' }}>{event}</span>
            ))}
          </div>
        </div>
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ef-text-faint)' }}>Verification</div>
          <div className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--ef-text-dim)' }}>{setup.signature.instructions}</div>
        </div>
      </div>
    </div>
  );
}

function SocialConnections() {
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [configured, setConfigured] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const applyAccounts = (result: Awaited<ReturnType<typeof getSocialAccounts>>) => {
    setAccounts(result?.accounts ?? []);
    setConfigured(result?.socialConfigured ?? false);
  };

  const load = async () => {
    const result = await getSocialAccounts();
    applyAccounts(result);
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      let syncedNotice: string | null = null;
      const params = new URLSearchParams(window.location.search);
      if (params.get('connected')) {
        window.history.replaceState({}, '', window.location.pathname);
        const syncResult = await syncSocialAccounts();
        syncedNotice = syncResult ? `Synced ${syncResult.count} connected account(s).` : 'Sync failed. Try again.';
      }
      const result = await getSocialAccounts();
      if (!alive) return;
      applyAccounts(result);
      if (syncedNotice) setNotice(syncedNotice);
    })();
    const handler = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 't1o1:social-connected') {
        void (async () => {
          const result = await getSocialAccounts();
          if (!alive) return;
          applyAccounts(result);
          setNotice('Social accounts synced.');
        })();
      }
    };
    window.addEventListener('message', handler);
    return () => {
      alive = false;
      window.removeEventListener('message', handler);
    };
  }, []);

  const accountFor = (platform: string) => accounts.find((account) => account.platform.toLowerCase() === platform);

  async function connect(platform: string) {
    setBusy(platform);
    setNotice(null);
    const returnTo = `${window.location.origin}/dashboard/integrations/callback?social=${platform}`;
    const result = await getSocialConnectUrl(platform as Parameters<typeof getSocialConnectUrl>[0], returnTo);
    if (result?.url) {
      const popup = window.open(result.url, `${platform}-connect`, 'width=620,height=760');
      if (!popup) window.location.assign(result.url);
      setNotice(`Finish connecting ${platform}, then sync accounts.`);
      setBusy(null);
    } else {
      setNotice(result?.error ?? 'Could not start connection. The social account limit or connection settings need attention.');
      setBusy(null);
    }
  }

  async function sync() {
    setBusy('sync');
    const result = await syncSocialAccounts();
    setNotice(result ? `Synced ${result.count} connected account(s).` : 'Sync failed. Try again.');
    await load();
    setBusy(null);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-[var(--foreground)]">Social accounts</div>
          <div className="text-xs text-[var(--foreground)]/55">Required for real DM Closer automations.</div>
        </div>
        <Button variant="outline" size="sm" onClick={sync} disabled={busy !== null}>
          {busy === 'sync' ? 'Syncing...' : 'Sync accounts'}
        </Button>
      </div>

      {!configured && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          Social account connection is unavailable because the backend social gateway is not configured.
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        {SOCIAL_CONNECT_PLATFORMS.map((platform) => {
          const account = accountFor(platform.key);
          const connected = Boolean(account);
          return (
            <div key={platform.key} className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-white">
                  {LOGO_BY_SLUG[platform.key] ? (
                    <Image src={LOGO_BY_SLUG[platform.key]} alt="" width={20} height={20} className="object-contain" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center rounded-md bg-[var(--foreground)] text-xs font-black text-[var(--background)]">
                      {providerInitial(platform.label)}
                    </span>
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-[var(--foreground)]">{platform.label}</div>
                  <div className={connected ? 'text-xs text-emerald-600' : 'text-xs text-[var(--foreground)]/45'}>
                    {connected ? account?.username ?? 'Connected' : 'Not connected'}
                  </div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1">
                {platform.capabilities.map((capability) => (
                  <span key={capability} className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] text-[var(--foreground)]/55">
                    {capability}
                  </span>
                ))}
              </div>
              <Button className="mt-3 w-full" variant={connected ? 'outline' : 'default'} size="sm" disabled={!configured || busy !== null} onClick={() => connect(platform.key)}>
                {busy === platform.key ? 'Opening...' : connected ? 'Reconnect' : `Connect ${platform.label}`}
              </Button>
            </div>
          );
        })}
      </div>
      {notice && <div className="text-xs text-[var(--foreground)]/60">{notice}</div>}
    </div>
  );
}

function ConnectPanel({
  provider,
  connection,
  source,
  busy,
  notice,
  confirmDisconnect,
  onConnect,
  onRequestDisconnect,
  onCancelDisconnect,
  onConfirmDisconnect,
  onSync,
  onSetup,
  onRetry,
}: {
  provider: IntegrationDef;
  connection: ConnectionStatus;
  source?: ConversionSource;
  busy: boolean;
  notice: string | null;
  confirmDisconnect: boolean;
  onConnect: () => void;
  onRequestDisconnect: () => void;
  onCancelDisconnect: () => void;
  onConfirmDisconnect: () => void;
  onSync: () => void;
  onSetup: () => void;
  onRetry: () => void;
}) {
  const accountConnected = hasAccountConnection(connection);
  const trackingActive = isTrackingActive(connection);
  const receivingData = hasEventData(source);
  const setupReady = connection?.setupStatus === 'configured';
  const usesBrokeredConnection = providerUsesPipedream(provider);
  const usesNative = providerUsesNative(provider);
  const available = providerCanConnect(provider);
  const health = connectionHealthLabel(connection, receivingData);
  const healthColor = connectionHealthColor(connection, receivingData);

  return (
    <div className="rounded-xl border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)', color: 'var(--ef-text)' }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold" style={{ color: 'var(--ef-text)' }}>
            {trackingActive ? <CheckCircle2 size={15} className="text-emerald-600" /> : <ArrowUpRight size={15} style={{ color: healthColor }} />}
            {health}
          </div>
          <div className="mt-1 text-xs" style={{ color: 'var(--ef-text-dim)' }}>
            {accountConnected
              ? connection?.providerAccountName ?? connection?.providerAccountId ?? 'Account connected'
              : available
                ? `Connect ${provider.name}, then send one tracked test event.`
                : `Use the event endpoint when ${provider.name} sends a tracked event.`}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {usesBrokeredConnection && accountConnected && (
            <Button variant="outline" size="sm" onClick={onSync} disabled={busy}>
              Refresh account
            </Button>
          )}
          {usesNative && accountConnected && !setupReady && (
            <Button variant="outline" size="sm" onClick={onSetup} disabled={busy}>
              Run setup
            </Button>
          )}
          {usesBrokeredConnection && accountConnected && connection?.integrationState === 'ERROR' && (
            <Button variant="outline" size="sm" onClick={onRetry} disabled={busy}>
              Retry setup
            </Button>
          )}
          {accountConnected ? (
            <Button variant="outline" size="sm" onClick={onRequestDisconnect} disabled={busy} className="text-rose-600">
              {busy ? 'Working...' : 'Disconnect'}
            </Button>
          ) : available ? (
            <Button variant="default" size="sm" onClick={onConnect} disabled={busy}>
              {busy ? 'Working...' : 'Connect'}
            </Button>
          ) : (
            <Badge variant="outline" className="border-slate-200 bg-white text-slate-600">Manual</Badge>
          )}
        </div>
      </div>
      {receivingData && (
        <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
          Receiving attributed events from {provider.name}.
        </div>
      )}
      {accountConnected && (
        <div className="mt-3 grid gap-2 text-xs md:grid-cols-3">
          <div className="rounded-lg border p-2" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
            <div style={{ color: 'var(--ef-text-dim)' }}>First event</div>
            <div className="mt-1 font-semibold" style={{ color: 'var(--ef-text)' }}>{connection?.firstEventAt ? new Date(connection.firstEventAt).toLocaleString() : 'Waiting'}</div>
          </div>
          <div className="rounded-lg border p-2" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
            <div style={{ color: 'var(--ef-text-dim)' }}>Last event</div>
            <div className="mt-1 font-semibold" style={{ color: 'var(--ef-text)' }}>{connection?.lastEventAt ? new Date(connection.lastEventAt).toLocaleString() : 'None yet'}</div>
          </div>
          <div className="rounded-lg border p-2" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
            <div style={{ color: 'var(--ef-text-dim)' }}>Triggers</div>
            <div className="mt-1 font-semibold" style={{ color: 'var(--ef-text)' }}>{connection?.triggerDeploymentStatus ?? connection?.setupStatus ?? 'pending'}</div>
          </div>
        </div>
      )}
      {confirmDisconnect && (
        <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3">
          <div className="text-sm font-bold text-rose-900">Disconnect {provider.name}?</div>
          <div className="mt-1 text-xs leading-relaxed text-rose-700">
            New account sync will stop. Historical attribution data stays in reports.
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={onCancelDisconnect} disabled={busy} className="bg-white">
              Cancel
            </Button>
            <Button variant="destructive" size="sm" onClick={onConfirmDisconnect} disabled={busy}>
              {busy ? 'Disconnecting...' : 'Disconnect'}
            </Button>
          </div>
        </div>
      )}
      {notice && <div className="mt-3 text-xs text-slate-500">{notice}</div>}
      {userFacingConnectionError(connection?.lastErrorMessage ?? connection?.setupError) && (
        <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
          {userFacingConnectionError(connection?.lastErrorMessage ?? connection?.setupError)}
        </div>
      )}
      {accountConnected && (
        <details className="mt-3 rounded-lg border p-3 text-xs" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
          <summary className="cursor-pointer font-semibold" style={{ color: 'var(--ef-text)' }}>Diagnostics</summary>
          <div className="mt-2 space-y-1" style={{ color: 'var(--ef-text-dim)' }}>
            <div>Provider event ID: {connection?.lastWebhookProviderEventId ?? 'None yet'}</div>
            <div>Webhook ID: {connection?.providerWebhookId ?? 'None yet'}</div>
            <div>Deployed triggers: {(connection?.pipedreamTriggers ?? []).map((trigger) => trigger.componentId ?? trigger.id).filter(Boolean).join(', ') || 'None'}</div>
            <div>Last error: {connection?.lastErrorAt ? new Date(connection.lastErrorAt).toLocaleString() : 'None'}</div>
            <div>Setup detail: {connection?.lastErrorMessage ?? connection?.setupError ?? 'None'}</div>
          </div>
        </details>
      )}
    </div>
  );
}

function ProviderLogo({ provider, connected }: { provider: Pick<IntegrationDef, 'slug' | 'name'>; connected: boolean }) {
  const logo = LOGO_BY_SLUG[provider.slug];
  const colors = [
    'from-indigo-500 to-sky-500',
    'from-orange-500 to-rose-500',
    'from-emerald-500 to-teal-500',
    'from-violet-500 to-fuchsia-500',
    'from-slate-800 to-slate-500',
  ];
  const color = colors[provider.name.length % colors.length];
  return (
    <span
      className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
        connected ? 'border-emerald-200 bg-emerald-50' : ''
      } shadow-sm`}
      style={!connected ? { borderColor: 'var(--ef-border)', background: 'var(--ef-card)' } : undefined}
    >
      {logo ? (
        <Image src={logo} alt="" width={24} height={24} className="object-contain" />
      ) : (
        <span className={`flex h-full w-full items-center justify-center rounded-xl bg-gradient-to-br ${color} text-xs font-black text-white`}>
          {providerInitial(provider.name)}
        </span>
      )}
    </span>
  );
}

function categoryTabs() {
  return [
    { id: 'all', label: 'All' },
    ...Object.entries(CATEGORIES).map(([id, category]) => ({ id, label: category.label })),
  ];
}

export default function IntegrationsPage() {
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [secrets, setSecrets] = useState<SecretState[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ provider: string; message: string } | null>(null);
  const [confirmDisconnectSlug, setConfirmDisconnectSlug] = useState<string | null>(null);
  const [selectedSlug, setSelectedSlug] = useState('stripe');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'available' | 'connected'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | CategoryId>('all');
  const [secretInput, setSecretInput] = useState('');
  const [allowUnsignedDraft, setAllowUnsignedDraft] = useState<{ provider: string; value: boolean } | null>(null);
  const [secretNotice, setSecretNotice] = useState<string | null>(null);
  const [confirmRemoveSecret, setConfirmRemoveSecret] = useState(false);
  const [providerWebhookDraft, setProviderWebhookDraft] = useState<{ provider: string; clickfunnelsWorkspaceId?: string } | null>(null);
  const activeWorkspaceSlug = useWorkspaceStore((state) => state.activeSlug);

  const selected = PROVIDERS.find((provider) => provider.slug === selectedSlug) ?? PROVIDERS[0];
  const workspaceSlug = activeWorkspaceSlug ?? null;
  const webhookBase = status?.webhookBase ?? `${API_BASE}/webhooks/${workspaceSlug ?? ''}`;
  const webhookUrl = `${webhookBase}/${selected.slug}`;
  const scriptTag = `<script src="${API_BASE}/t.js?w=${workspaceSlug ?? ''}"></script>`;
  const source = status?.conversions.bySource?.[selected.slug];
  const connection = status?.nativeConnections.find((item) => item.provider === selected.slug);
  const secret = secrets.find((item) => item.provider === selected.slug);
  const accountConnected = hasAccountConnection(connection);
  const trackingActive = isTrackingActive(connection);
  const receivingData = hasEventData(source);
  const selectedBusy = busyProvider === selected.slug;
  const selectedNotice = actionNotice?.provider === selected.slug ? actionNotice.message : null;
  const selectedConfirmDisconnect = confirmDisconnectSlug === selected.slug;
  const selectedProviderWebhookSetup = connection?.providerWebhookSetup ?? null;
  const selectedProviderWebhookUrl = providerWebhookUrl(connection, webhookUrl);
  const selectedClickFunnelsWorkspace = providerWebhookDraft?.provider === selected.slug
    ? providerWebhookDraft.clickfunnelsWorkspaceId
    : undefined;
  const allowUnsigned = allowUnsignedDraft?.provider === selected.slug
    ? allowUnsignedDraft.value
    : secret?.allowUnsigned ?? false;

  function selectProvider(providerSlug: string) {
    setSelectedSlug(providerSlug);
    setConfirmDisconnectSlug(null);
    setSecretInput('');
    setAllowUnsignedDraft(null);
    setSecretNotice(null);
    setConfirmRemoveSecret(false);
    setProviderWebhookDraft(null);
  }

  function safeConnectionMessage(raw: unknown, fallback: string) {
    const message = typeof raw === 'string' ? raw : fallback;
    if (message.toLowerCase().includes('pipedream') || message.toLowerCase().includes('nango')) {
      return fallback;
    }
    return message;
  }

  const load = async () => {
    if (!workspaceSlug) return;
    const [statusResponse, secretsResponse] = await Promise.all([
      authedFetch(`${API_BASE}/api/workspaces/${workspaceSlug}/integrations/status`),
      authedFetch(`${API_BASE}/api/workspaces/${workspaceSlug}/integrations/secrets`),
    ]);
    const statusJson = statusResponse.ok ? await statusResponse.json() : null;
    const secretsJson = secretsResponse.ok ? await secretsResponse.json() : null;
    if (statusJson) setStatus(statusJson);
    if (secretsJson?.secrets) setSecrets(secretsJson.secrets);
    setLoading(false);
  };

  async function syncConnectedProvider(provider: string) {
    if (!PIPEDREAM_PROVIDERS.has(provider) || !workspaceSlug) return;
    await authedFetch(`${API_BASE}/api/workspaces/${workspaceSlug}/integrations/${provider}/pipedream/sync`, { method: 'POST' }).catch(() => null);
  }

  async function connectProvider(provider: IntegrationDef) {
    if (!workspaceSlug) return;
    selectProvider(provider.slug);
    setConfirmDisconnectSlug(null);
    setActionNotice(null);
    if (!providerCanConnect(provider)) {
      setActionNotice({ provider: provider.slug, message: `Copy the event endpoint and send one tracked ${provider.name} event.` });
      return;
    }

    setBusyProvider(provider.slug);
    const usesBrokeredConnection = providerUsesPipedream(provider);
    const returnTo = encodeURIComponent(`${window.location.origin}/dashboard/integrations/callback?provider=${provider.slug}`);
    const endpoint = usesBrokeredConnection
      ? `${API_BASE}/api/workspaces/${workspaceSlug}/integrations/${provider.slug}/pipedream/connect?returnTo=${returnTo}`
      : `${API_BASE}/api/workspaces/${workspaceSlug}/integrations/${provider.slug}/connect`;

    try {
      const response = await authedFetch(endpoint);
      const data = await response.json().catch(() => null);
      if (response.ok && data?.url) {
        const popup = window.open(data.url, `${provider.slug}-connect`, 'width=620,height=760');
        if (!popup) {
          window.location.assign(data.url);
          return;
        }
        setActionNotice({ provider: provider.slug, message: `Finish connecting ${provider.name}. This page updates when the popup closes.` });
      } else {
        setActionNotice({
          provider: provider.slug,
          message: safeConnectionMessage(data?.reason ?? data?.error, `Could not start the ${provider.name} connection.`),
        });
      }
    } catch {
      setActionNotice({ provider: provider.slug, message: `Could not start the ${provider.name} connection.` });
    } finally {
      setBusyProvider(null);
    }
  }

  async function syncProviderAccount(provider: IntegrationDef) {
    if (!providerUsesPipedream(provider) || !workspaceSlug) return;
    setBusyProvider(provider.slug);
    setActionNotice(null);
    try {
      const response = await authedFetch(`${API_BASE}/api/workspaces/${workspaceSlug}/integrations/${provider.slug}/pipedream/sync`, { method: 'POST' });
      const data = await response.json().catch(() => null);
      const fallback = 'No completed account connection found yet. Finish connecting the account first.';
      setActionNotice({
        provider: provider.slug,
        message: response.ok ? 'Account refreshed.' : safeConnectionMessage(data?.message ?? data?.error, fallback),
      });
      await load();
    } catch {
      setActionNotice({ provider: provider.slug, message: 'Could not refresh the account connection.' });
    } finally {
      setBusyProvider(null);
    }
  }

  async function setupProvider(provider: IntegrationDef) {
    if (!workspaceSlug) return;
    setBusyProvider(provider.slug);
    setActionNotice(null);
    try {
      const clickfunnelsWorkspaceId = provider.slug === 'clickfunnels' && providerWebhookDraft?.provider === provider.slug
        ? providerWebhookDraft.clickfunnelsWorkspaceId
        : undefined;
      const response = await authedFetch(`${API_BASE}/api/workspaces/${workspaceSlug}/integrations/${provider.slug}/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(clickfunnelsWorkspaceId ? { providerWebhook: { clickfunnelsWorkspaceId } } : {}),
        }),
      });
      const data = await response.json().catch(() => null);
      setActionNotice({
        provider: provider.slug,
        message: response.ok ? 'Setup updated. Send a tracked event to activate.' : safeConnectionMessage(data?.error, `Could not run ${provider.name} setup.`),
      });
      await load();
    } finally {
      setBusyProvider(null);
    }
  }

  async function retryProvider(provider: IntegrationDef) {
    if (!workspaceSlug) return;
    setBusyProvider(provider.slug);
    setActionNotice(null);
    try {
      const response = await authedFetch(`${API_BASE}/api/workspaces/${workspaceSlug}/integrations/${provider.slug}/retry`, { method: 'POST' });
      const data = await response.json().catch(() => null);
      setActionNotice({
        provider: provider.slug,
        message: response.ok
          ? 'Trigger setup retried. Waiting for the first tracked event.'
          : safeConnectionMessage(data?.error, `Could not retry ${provider.name} setup.`),
      });
      await load();
    } catch {
      setActionNotice({ provider: provider.slug, message: `Could not retry ${provider.name} setup.` });
    } finally {
      setBusyProvider(null);
    }
  }

  function requestDisconnect(provider: IntegrationDef) {
    selectProvider(provider.slug);
    setActionNotice(null);
    setConfirmDisconnectSlug(provider.slug);
  }

  async function disconnectProvider(provider: IntegrationDef) {
    if (!workspaceSlug) return;
    setBusyProvider(provider.slug);
    setActionNotice(null);
    const endpoint = providerUsesPipedream(provider)
      ? `${API_BASE}/api/workspaces/${workspaceSlug}/integrations/${provider.slug}/pipedream/connection`
      : `${API_BASE}/api/workspaces/${workspaceSlug}/integrations/${provider.slug}/connection`;
    try {
      const response = await authedFetch(endpoint, { method: 'DELETE' });
      setActionNotice({
        provider: provider.slug,
        message: response.ok ? `${provider.name} disconnected.` : `Could not disconnect ${provider.name}.`,
      });
      await load();
    } catch {
      setActionNotice({ provider: provider.slug, message: `Could not disconnect ${provider.name}.` });
    } finally {
      setConfirmDisconnectSlug(null);
      setBusyProvider(null);
    }
  }

  useEffect(() => {
    if (!workspaceSlug) return;
    let alive = true;
    (async () => {
      window.setTimeout(() => {
        if (!alive) return;
        setLoading(true);
        setStatus(null);
        setSecrets([]);
      }, 0);
      const params = new URLSearchParams(window.location.search);
      const connectedProvider = params.get('connected');
      if (connectedProvider && PIPEDREAM_PROVIDERS.has(connectedProvider)) {
        window.history.replaceState({}, '', window.location.pathname);
        setSelectedSlug(connectedProvider);
        await syncConnectedProvider(connectedProvider);
      }
      const [statusResponse, secretsResponse] = await Promise.all([
        authedFetch(`${API_BASE}/api/workspaces/${workspaceSlug}/integrations/status`),
        authedFetch(`${API_BASE}/api/workspaces/${workspaceSlug}/integrations/secrets`),
      ]);
      const statusJson = statusResponse.ok ? await statusResponse.json() : null;
      const secretsJson = secretsResponse.ok ? await secretsResponse.json() : null;
      if (!alive) return;
      if (statusJson) setStatus(statusJson);
      if (secretsJson?.secrets) setSecrets(secretsJson.secrets);
      setLoading(false);
    })();
    const handler = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 't1o1:integration-connected') {
        if (typeof event.data.provider === 'string') setSelectedSlug(event.data.provider);
        void load();
      }
      if (event.data?.type === 't1o1:social-connected') {
        void load();
      }
    };
    window.addEventListener('message', handler);
    return () => {
      alive = false;
      window.removeEventListener('message', handler);
    };
  }, [workspaceSlug]);

  const visibleProviders = useMemo(
    () => PROVIDERS.filter((provider) => ATTRIBUTION_PROVIDER_SLUGS.includes(provider.slug)),
    [],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    let list = visibleProviders;
    if (categoryFilter !== 'all') {
      list = list.filter((provider) => provider.category === categoryFilter);
    }
    if (filter !== 'all') {
      list = list.filter((provider) => {
        const providerConnection = status?.nativeConnections.find((item) => item.provider === provider.slug);
        const isConnected = isProviderConnected(providerConnection);
        return filter === 'connected' ? isConnected : CONNECTABLE_PROVIDERS.has(provider.slug);
      });
    }
    if (!query) return list;
    return list.filter((provider) =>
      provider.name.toLowerCase().includes(query) ||
      provider.slug.includes(query) ||
      CATEGORIES[provider.category].label.toLowerCase().includes(query),
    );
  }, [categoryFilter, filter, search, status, visibleProviders]);

  const connectedCount = visibleProviders.filter((provider) => {
    const providerConnection = status?.nativeConnections.find((item) => item.provider === provider.slug);
    return isProviderConnected(providerConnection);
  }).length;
  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  async function saveSecret() {
    if (!workspaceSlug) return;
    if (!secretInput.trim() && !secret?.hasSecret) {
      setSecretNotice('Paste the provider signing secret first.');
      return;
    }
    const response = await authedFetch(`${API_BASE}/api/workspaces/${workspaceSlug}/integrations/secrets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: selected.slug,
        signingSecret: secretInput.trim() || 'existing',
        allowUnsigned,
      }),
    });
    setSecretNotice(response.ok ? 'Verification settings saved.' : 'Could not save verification settings.');
    await load();
  }

  async function removeSecret() {
    if (!workspaceSlug) return;
    const response = await authedFetch(`${API_BASE}/api/workspaces/${workspaceSlug}/integrations/secrets/${selected.slug}`, { method: 'DELETE' });
    setSecretNotice(response.ok ? 'Verification disabled.' : 'Could not remove verification.');
    setConfirmRemoveSecret(false);
    await load();
  }

  return (
    <div className="min-h-full px-6 py-6" style={{ background: 'var(--ef-bg-soft)', color: 'var(--ef-text)' }}>
      <div className="mx-auto max-w-[1480px] space-y-5">
        <section className="rounded-xl border p-5" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[24px] font-semibold tracking-tight" style={{ color: 'var(--ef-text)' }}>Integrations</h2>
              <p className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>
                Connect the tools that send bookings, forms, payments, and CRM events into attribution.
              </p>
            </div>
            <Button onClick={refresh} disabled={refreshing || loading} variant="outline" className="h-10 rounded-lg">
              <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />
              {refreshing ? 'Refreshing' : 'Refresh'}
            </Button>
          </div>

          <div className="mt-5">
            <div className="relative">
              <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" style={{ color: 'var(--ef-text-faint)' }} />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search integrations..."
                className="h-11 rounded-xl border pl-11 text-[14px]"
                style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg)', color: 'var(--ef-text)' }}
              />
            </div>
            <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
              {categoryTabs().map((tab) => {
                const active = categoryFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategoryFilter(tab.id as 'all' | CategoryId)}
                    className="h-9 shrink-0 rounded-full border px-4 text-[13px] font-semibold transition-colors"
                    style={{
                      borderColor: active ? 'var(--ef-text)' : 'var(--ef-border)',
                      background: active ? 'var(--ef-text)' : 'transparent',
                      color: active ? 'var(--ef-bg)' : 'var(--ef-text-dim)',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setFilter(filter === 'connected' ? 'all' : 'connected')}
                className="ml-auto h-9 shrink-0 rounded-full border px-4 text-[13px] font-semibold transition-colors"
                style={{
                  borderColor: filter === 'connected' ? 'var(--ef-accent)' : 'var(--ef-border)',
                  background: filter === 'connected' ? 'var(--ef-card-hover)' : 'transparent',
                  color: filter === 'connected' ? 'var(--ef-text)' : 'var(--ef-text-dim)',
                }}
              >
                Connected {loading ? '' : `(${connectedCount})`}
              </button>
            </div>
          </div>
        </section>

        {loading ? (
          <section className="grid min-h-[360px] place-items-center rounded-xl border text-[14px]" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text-dim)' }}>
            Loading integrations...
          </section>
        ) : (
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {filtered.map((provider) => {
              const providerSource = status?.conversions.bySource?.[provider.slug];
              const providerConnection = status?.nativeConnections.find((item) => item.provider === provider.slug);
              const isConnected = isProviderConnected(providerConnection);
              const eventData = hasEventData(providerSource);
              const health = connectionHealthLabel(providerConnection, eventData);
              const healthColor = connectionHealthColor(providerConnection, eventData);
              const isBusy = busyProvider === provider.slug;
              const askingDisconnect = confirmDisconnectSlug === provider.slug;
              return (
                <article
                  key={provider.slug}
                  className="flex min-h-[220px] flex-col rounded-xl border p-4 shadow-sm transition-colors hover:border-[var(--ef-accent)]"
                  style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <ProviderLogo provider={provider} connected={isConnected} />
                    <span className="rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)', background: 'var(--ef-bg-soft)' }}>
                      {CATEGORIES[provider.category].label}
                    </span>
                  </div>
                  <div className="mt-4">
                    <h3 className="text-[18px] font-semibold" style={{ color: 'var(--ef-text)' }}>{provider.name}</h3>
                    <p className="mt-1 min-h-[44px] text-[13px] leading-5" style={{ color: 'var(--ef-text-dim)' }}>{provider.description}</p>
                  </div>
                  <div className="mt-4 flex items-center gap-2 text-[12px] font-semibold" style={{ color: healthColor }}>
                    <span className="h-2 w-2 rounded-full" style={{ background: isConnected ? '#22c55e' : providerConnection?.integrationState === 'ERROR' ? '#ef4444' : 'var(--ef-text-faint)' }} />
                    {health}
                  </div>
                  {askingDisconnect && (
                    <div className="mt-3 rounded-lg border p-3" style={{ borderColor: 'rgba(244,63,94,.35)', background: 'rgba(244,63,94,.08)' }}>
                      <div className="text-[13px] font-semibold" style={{ color: 'var(--ef-text)' }}>Disconnect {provider.name}?</div>
                      <div className="mt-1 text-[12px]" style={{ color: 'var(--ef-text-dim)' }}>New account sync stops. Historical attribution stays.</div>
                      <div className="mt-3 flex gap-2">
                        <Button variant="outline" size="sm" disabled={isBusy} onClick={() => setConfirmDisconnectSlug(null)}>Cancel</Button>
                        <Button variant="destructive" size="sm" disabled={isBusy} onClick={() => disconnectProvider(provider)}>
                          {isBusy ? 'Disconnecting...' : 'Disconnect'}
                        </Button>
                      </div>
                    </div>
                  )}
                  <div className="mt-auto flex gap-2 pt-4">
                    {isConnected ? (
                      <>
                        <Button variant="outline" className="h-10 flex-1 rounded-full" onClick={() => selectProvider(provider.slug)}>
                          Manage
                        </Button>
                        <Button variant="ghost" className="h-10 rounded-full px-4" disabled={isBusy} onClick={() => void connectProvider(provider)}>
                          Reconnect
                        </Button>
                      </>
                    ) : (
                      <Button
                        className="h-10 w-full rounded-full font-semibold"
                        disabled={isBusy}
                        onClick={() => void connectProvider(provider)}
                        style={{ background: 'var(--ef-text)', color: 'var(--ef-bg)' }}
                      >
                        {isBusy ? 'Opening...' : providerCanConnect(provider) ? 'Connect' : 'View setup'}
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        )}

        <section className="rounded-xl border" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
          <div className="border-b p-5" style={{ borderColor: 'var(--ef-border)' }}>
            <div className="flex items-start gap-4">
              <ProviderLogo provider={selected} connected={trackingActive} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[20px] font-semibold" style={{ color: 'var(--ef-text)' }}>{selected.name}</h3>
                  <span className="rounded-full border px-2.5 py-1 text-[11px] font-semibold" style={{ borderColor: 'var(--ef-border)', color: 'var(--ef-text-dim)', background: 'var(--ef-bg-soft)' }}>
                    {connectionHealthLabel(connection, receivingData)}
                  </span>
                </div>
                <p className="mt-1 text-[13px]" style={{ color: 'var(--ef-text-dim)' }}>{selected.description}</p>
              </div>
            </div>
          </div>

          <div className="space-y-4 p-5">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {[
                ['Events', source?.count ?? 0],
                ['Last event', source?.lastAt ? new Date(source.lastAt).toLocaleString() : 'No event yet'],
                ['Revenue', `$${Math.round(source?.revenue ?? 0).toLocaleString()}`],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ef-text-faint)' }}>{label}</div>
                  <div className="mt-2 text-[15px] font-semibold tabular-nums" style={{ color: label === 'Revenue' ? '#16a34a' : 'var(--ef-text)' }}>{value}</div>
                </div>
              ))}
            </div>

            {CONNECTABLE_PROVIDERS.has(selected.slug) && (
              <ConnectPanel
                provider={selected}
                connection={connection}
                source={source}
                busy={selectedBusy}
                notice={selectedNotice}
                confirmDisconnect={selectedConfirmDisconnect}
                onConnect={() => void connectProvider(selected)}
                onRequestDisconnect={() => requestDisconnect(selected)}
                onCancelDisconnect={() => setConfirmDisconnectSlug(null)}
                onConfirmDisconnect={() => void disconnectProvider(selected)}
                onSync={() => void syncProviderAccount(selected)}
                onSetup={() => void setupProvider(selected)}
                onRetry={() => void retryProvider(selected)}
              />
            )}

            {selectedProviderWebhookSetup && (
              <ProviderWebhookSetupSummary
                setup={selectedProviderWebhookSetup}
                webhookUrl={selectedProviderWebhookUrl}
                workspaceOptions={connection?.clickfunnelsWorkspaceOptions}
                selectedWorkspaceId={selectedClickFunnelsWorkspace}
                onSelectWorkspace={(value) => setProviderWebhookDraft({ provider: selected.slug, clickfunnelsWorkspaceId: value || undefined })}
              />
            )}

            <div className="rounded-xl border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: 'var(--ef-card)', color: 'var(--ef-accent)' }}>
                  <Zap size={16} />
                </span>
                <div>
                  <div className="text-sm font-bold" style={{ color: 'var(--ef-text)' }}>Test the attribution path</div>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--ef-text-dim)' }}>
                    Send one real {selected.category === 'bookings' ? 'booking' : selected.category === 'payments' ? 'payment' : selected.category === 'forms' ? 'form response' : 'conversion'} carrying a SmartLink id. Events update here when Track1on1 receives them.
                  </p>
                </div>
              </div>
              <div className="mt-4 rounded-lg border p-3" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
                <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ef-text-faint)' }}>Required attribution field</div>
                <code className="mt-2 block break-all text-xs" style={{ color: 'var(--ef-text-dim)' }}>{selected.requiredField}</code>
              </div>
            </div>

            <details className="rounded-xl border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
              <summary className="cursor-pointer text-sm font-bold" style={{ color: 'var(--ef-text)' }}>Endpoint and setup details</summary>
              <div className="mt-3 space-y-4">
                {selected.mode === 'site_script' ? <CopyBox value={scriptTag} label="tracking script" /> : <CopyBox value={webhookUrl} label="webhook url" />}
                <ol className="space-y-2">
                  {selected.steps.map((step, index) => (
                    <li key={step} className="flex items-start gap-2.5 text-xs leading-relaxed" style={{ color: 'var(--ef-text-dim)' }}>
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-black" style={{ background: 'var(--ef-card-hover)', color: 'var(--ef-text)' }}>
                        {index + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
                {selected.docsUrl !== '#' && (
                  <a href={selected.docsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-[var(--ef-accent)] hover:underline">
                    <ExternalLink size={12} />
                    Provider setup docs
                  </a>
                )}
              </div>
            </details>

            <details className="rounded-xl border p-4" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-bg-soft)' }}>
              <summary className="cursor-pointer text-sm font-bold" style={{ color: 'var(--ef-text)' }}>Signature verification</summary>
              <div className="mt-3 space-y-3">
                {secret?.hasSecret && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                    Signature verification is active for {selected.name}.
                  </div>
                )}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    type="password"
                    value={secretInput}
                    onChange={(event) => setSecretInput(event.target.value)}
                    placeholder={secret?.hasSecret ? 'Leave blank to keep existing secret' : 'Provider signing secret'}
                    className="h-9"
                    style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)', color: 'var(--ef-text)' }}
                  />
                  <Button size="sm" className="h-9" onClick={saveSecret}>Save</Button>
                  {secret?.hasSecret && (
                    <Button variant="outline" size="sm" className="h-9 text-rose-600" onClick={() => setConfirmRemoveSecret(true)}>Remove</Button>
                  )}
                </div>
                {confirmRemoveSecret && (
                  <div className="rounded-lg border p-3 text-xs" style={{ borderColor: 'rgba(244,63,94,.35)', background: 'rgba(244,63,94,.08)', color: 'var(--ef-text)' }}>
                    <div className="font-bold">Remove signature verification for {selected.name}?</div>
                    <div className="mt-1" style={{ color: 'var(--ef-text-dim)' }}>Unsigned events may be accepted if test mode is enabled.</div>
                    <div className="mt-3 flex gap-2">
                      <Button variant="outline" size="sm" onClick={() => setConfirmRemoveSecret(false)}>Cancel</Button>
                      <Button variant="destructive" size="sm" onClick={removeSecret}>Remove</Button>
                    </div>
                  </div>
                )}
                <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--ef-text-dim)' }}>
                  <input type="checkbox" checked={allowUnsigned} onChange={(event) => setAllowUnsignedDraft({ provider: selected.slug, value: event.target.checked })} />
                  Allow unsigned requests for test mode
                </label>
                {secretNotice && <div className="text-xs" style={{ color: 'var(--ef-text-dim)' }}>{secretNotice}</div>}
              </div>
            </details>
          </div>
        </section>

        <section className="rounded-xl border" style={{ borderColor: 'var(--ef-border)', background: 'var(--ef-card)' }}>
          <div className="border-b p-5" style={{ borderColor: 'var(--ef-border)' }}>
            <h3 className="text-base font-semibold" style={{ color: 'var(--ef-text)' }}>DM Closer accounts</h3>
            <p className="mt-1 text-xs" style={{ color: 'var(--ef-text-dim)' }}>
              Social accounts are separate from attribution webhooks. Connect Instagram or Facebook here to enable real comment-to-DM automations.
            </p>
          </div>
          <div className="p-5">
            <SocialConnections />
          </div>
        </section>
      </div>
    </div>
  );
}
