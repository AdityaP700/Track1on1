import type { CanonicalWebhookEventType, WebhookProvider } from './webhook-attribution.js';

export type IntegrationState =
  | 'DISCONNECTED'
  | 'CONNECTED'
  | 'TRIGGERS_DEPLOYING'
  | 'WAITING_FOR_FIRST_EVENT'
  | 'ACTIVE'
  | 'ERROR';

export type PipedreamEnvironment = 'development' | 'production';

export type PipedreamProviderKey =
  | 'stripe'
  | 'whop'
  | 'calendly'
  | 'gohighlevel'
  | 'kajabi'
  | 'clickfunnels'
  | 'teachable'
  | 'kit'
  | 'hubspot'
  | 'close'
  | 'salesforce'
  | 'tally'
  | 'typeform'
  | 'cal';

export type PipedreamProviderConfig = {
  provider: PipedreamProviderKey;
  label: string;
  pipedreamAppSlug: string;
  authMode: 'oauth' | 'keys' | 'unknown';
  launchNote: string;
  appPropName?: string;
  triggerComponentIds?: string[];
  triggerConfigs?: PipedreamTriggerConfig[];
  providerEventDelivery?: {
    reason: string;
  };
  providerWebhookSetup?: ProviderWebhookSetupConfig;
  /**
   * Set when this project has no verified deployable trigger component for the
   * provider. The account can still be connected, but event delivery must be
   * configured through the provider's own webhook surface.
   */
  blocked?: { reason: string };
};

export type ProviderWebhookSetupKind =
  | 'provider_webhook'
  | 'workflow_webhook'
  | 'form_webhook'
  | 'payment_webhook'
  | 'automation_webhook';

export type ProviderWebhookSignatureType =
  | 'ghl_ed25519'
  | 'clickfunnels_hmac'
  | 'bearer_token'
  | 'none';

export type ProviderWebhookSetupConfig = {
  endpointProvider: WebhookProvider;
  setupKind: ProviderWebhookSetupKind;
  supportedEvents: string[];
  requiredAttributionFields: string[];
  recommendedIdentityFields: string[];
  signature: {
    supported: boolean;
    type: ProviderWebhookSignatureType;
    secretManagedBy: 'platform' | 'user' | 'not_required';
    headerName?: string;
    queryParamName?: string;
    instructions: string;
  };
  docsUrl: string;
  setupSteps: string[];
  testPayloadExample: Record<string, unknown>;
};

export type PipedreamTriggerConfig = {
  id: string;
  configuredProps?: Record<string, unknown>;
  version?: string;
  emitOnDeploy?: boolean;
  resource?: {
    provider: 'typeform' | 'tally';
    propName: string;
    label: string;
  };
};

export const PIPEDREAM_TRIGGER_DEPLOY_MAX_ATTEMPTS = 3;
export const PIPEDREAM_TRIGGER_RETRY_BASE_MS = 750;
export const UNKNOWN_PIPEDREAM_TRIGGER_COMPONENT_ID = 'UNKNOWN_REQUIRES_PIPEDREAM_LOOKUP';

export const TRACK1ON1_REQUIRED_ATTRIBUTION_FIELDS = [
  't1o1_visitor_id',
  't1o1_smart_link_id',
  't1o1_content_id',
  't1o1_session_id',
  't1o1_workspace_slug',
] as const;

export const TRACK1ON1_RECOMMENDED_IDENTITY_FIELDS = [
  'email',
  'phone',
  'customer_id',
] as const;

// User-facing setup error for providers with no verified deployable trigger
// component in this project. Deliberately avoids broker (Pipedream) wording so it
// is safe to show in the normal UI; the technical reason is kept in diagnostics.
export const BLOCKED_NO_VERIFIED_TRIGGER_ERROR =
  'Automatic event tracking is not available for this integration yet — no verified event-trigger component exists for it. Connect it for credential storage, but configure provider event delivery to the Track1on1 endpoint.';

export const PIPEDREAM_PROVIDER_CONFIGS: Record<PipedreamProviderKey, PipedreamProviderConfig> = {
  stripe: {
    provider: 'stripe',
    label: 'Stripe Connect',
    pipedreamAppSlug: 'stripe',
    authMode: 'oauth',
    appPropName: 'app',
    launchNote: 'Stripe is connected. Billing webhooks still stay in Track1on1.',
    triggerConfigs: [
      {
        id: 'stripe-custom-webhook-events',
        configuredProps: {
          enabledEvents: [
            'checkout.session.completed',
            'payment_intent.succeeded',
            'invoice.paid',
            'charge.succeeded',
            'customer.subscription.created',
            'customer.subscription.updated',
            'customer.subscription.deleted',
            'refund.created',
            'charge.refunded',
          ],
        },
      },
    ],
  },
  whop: {
    provider: 'whop',
    label: 'Whop',
    pipedreamAppSlug: 'whop',
    authMode: 'oauth',
    appPropName: 'whop',
    launchNote: 'Whop is connected. Purchases/memberships still need webhook or trigger delivery for attribution.',
    triggerComponentIds: ['whop-new-payment-succeeded-instant', 'whop-new-membership-validated-instant'],
  },
  calendly: {
    provider: 'calendly',
    label: 'Calendly',
    pipedreamAppSlug: 'calendly_v2',
    authMode: 'oauth',
    appPropName: 'app',
    launchNote: 'Calendly is connected. Booking events are polled automatically unless an instant webhook override is configured.',
    triggerConfigs: [
      // Calendly's instant invitee triggers register Calendly webhook
      // subscriptions and Calendly rejects that on lower-tier accounts with:
      // "Please upgrade your Calendly account to Standard". The polling trigger
      // works with the same OAuth account and still delivers scheduled bookings
      // into Track1on1 for attribution.
      { id: 'calendly_v2-new-event-scheduled', configuredProps: { scope: 'authenticatedUser' } },
    ],
  },
  gohighlevel: {
    provider: 'gohighlevel',
    label: 'HighLevel',
    pipedreamAppSlug: 'gohighlevel',
    authMode: 'oauth',
    appPropName: 'gohighlevel',
    launchNote: 'GoHighLevel is connected. Use HighLevel workflow custom webhooks to send contacts, appointments, opportunities, and orders to Track1on1.',
    // Verified against the live Pipedream project: app auth is available, but no
    // deployable trigger components are exposed. GHL still works through its
    // native Workflow Webhook action posting to Track1on1.
    providerEventDelivery: {
      reason: 'Pipedream handles HighLevel account auth in this project. HighLevel conversion events are delivered through Workflow Custom Webhook actions pointed at the Track1on1 provider endpoint.',
    },
    providerWebhookSetup: {
      endpointProvider: 'gohighlevel',
      setupKind: 'workflow_webhook',
      supportedEvents: ['ContactCreate', 'AppointmentCreate', 'OpportunityStatusUpdate', 'OrderCreate', 'OrderStatusUpdate'],
      requiredAttributionFields: [...TRACK1ON1_REQUIRED_ATTRIBUTION_FIELDS],
      recommendedIdentityFields: [...TRACK1ON1_RECOMMENDED_IDENTITY_FIELDS],
      signature: {
        supported: true,
        type: 'bearer_token',
        secretManagedBy: 'user',
        headerName: 'X-T1O1-Webhook-Token',
        queryParamName: 't1o1_token',
        instructions: 'Marketplace webhooks are verified with X-GHL-Signature automatically. For HighLevel Workflow Custom Webhook actions, save a shared token in Track1on1 and send it as Authorization: Bearer, X-T1O1-Webhook-Token, or t1o1_token.',
      },
      docsUrl: 'https://help.gohighlevel.com/support/solutions/articles/155000003305-workflow-action-custom-webhook',
      setupSteps: [
        'Connect GoHighLevel.',
        'Install the Track1on1 script on the HighLevel funnel or landing page.',
        'Add one HighLevel workflow Custom Webhook action using POST and paste the Track1on1 webhook URL.',
        'Send the Track1on1 webhook token as Authorization: Bearer, X-T1O1-Webhook-Token, or t1o1_token.',
        'Submit a real test form, appointment, opportunity win, or order and confirm Track1on1 moves from waiting to active only after the event is processed.',
      ],
      testPayloadExample: {
        type: 'ContactCreate',
        email: 'buyer@example.com',
        phone: '+15551234567',
        t1o1_smart_link_id: 'smart_link_id_from_redirect',
        t1o1_visitor_id: 'visitor_id_from_redirect',
        t1o1_content_id: 'content_id_from_redirect',
      },
    },
  },
  kajabi: {
    provider: 'kajabi',
    label: 'Kajabi',
    pipedreamAppSlug: 'kajabi',
    authMode: 'oauth',
    appPropName: 'kajabi',
    launchNote: 'Kajabi is connected. Purchases/forms still need hidden attribution fields and webhook delivery.',
    providerEventDelivery: {
      reason: 'Pipedream exposes no Kajabi event trigger in this project. Configure Kajabi webhook event delivery to the Track1on1 provider endpoint.',
    },
    providerWebhookSetup: {
      endpointProvider: 'kajabi',
      setupKind: 'provider_webhook',
      supportedEvents: ['purchase_created', 'payment_succeeded', 'cart_purchase', 'form_submission'],
      requiredAttributionFields: [...TRACK1ON1_REQUIRED_ATTRIBUTION_FIELDS],
      recommendedIdentityFields: [...TRACK1ON1_RECOMMENDED_IDENTITY_FIELDS],
      signature: {
        supported: false,
        type: 'bearer_token',
        secretManagedBy: 'user',
        headerName: 'X-T1O1-Webhook-Token',
        queryParamName: 't1o1_token',
        instructions: 'Kajabi outbound webhooks do not document a native signature header. Save a shared token in Track1on1 and append it as t1o1_token on the webhook URL when Kajabi cannot send custom headers.',
      },
      docsUrl: 'https://help.kajabi.com/articles/api-integrations/webhooks/webhooks-explained',
      setupSteps: [
        'In Kajabi, create outbound webhooks for Payment Succeeded and Cart Purchase; add Purchase Created when offer-level purchase events matter.',
        'For lead capture, add the same Track1on1 webhook URL to the relevant Kajabi form webhook settings.',
        'Add the Track1on1 tracking script to Kajabi pages and pass t1o1_* fields through forms, checkout fields, or URL parameters where Kajabi preserves them.',
        'If Kajabi cannot send custom headers, append the saved Track1on1 token as t1o1_token on the webhook URL.',
        'Run one real form submission and one test purchase, then confirm the integration becomes active only after Track1on1 processes the event.',
      ],
      testPayloadExample: {
        event: 'payment_succeeded',
        payload: [
          { type: 'transactions', attributes: { amount_in_cents: 10000, currency: 'USD', state: 'succeeded' } },
          { type: 'customers', attributes: { email: 'buyer@example.com' } },
        ],
        t1o1_smart_link_id: 'smart_link_id_from_redirect',
        t1o1_visitor_id: 'visitor_id_from_redirect',
      },
    },
  },
  clickfunnels: {
    provider: 'clickfunnels',
    label: 'ClickFunnels',
    pipedreamAppSlug: 'clickfunnels',
    authMode: 'oauth',
    appPropName: 'clickfunnels',
    launchNote: 'ClickFunnels is connected. Track1on1 installs the official ClickFunnels outgoing webhook endpoint through the connected account when a single workspace can be resolved.',
    providerEventDelivery: {
      reason: 'Track1on1 uses Pipedream for ClickFunnels OAuth and API proxy access, then installs ClickFunnels outgoing webhook event delivery directly in the connected workspace.',
    },
    providerWebhookSetup: {
      endpointProvider: 'clickfunnels',
      setupKind: 'provider_webhook',
      supportedEvents: [
        'contact.identified',
        'form_submission.created',
        'one-time-order.completed',
        'one-time-order.invoice.paid',
        'subscription.first_payment_received',
        'subscription.invoice.paid',
        'appointments/scheduled_event.created',
      ],
      requiredAttributionFields: [...TRACK1ON1_REQUIRED_ATTRIBUTION_FIELDS],
      recommendedIdentityFields: [...TRACK1ON1_RECOMMENDED_IDENTITY_FIELDS],
      signature: {
        supported: true,
        type: 'clickfunnels_hmac',
        secretManagedBy: 'platform',
        instructions: 'When Track1on1 creates the ClickFunnels endpoint, it captures the one-time webhook_secret and verifies X-Webhook-ClickFunnels-Signature with X-Webhook-ClickFunnels-Timestamp. If the endpoint was created outside Track1on1, save that secret in Signature verification.',
      },
      docsUrl: 'https://developers.myclickfunnels.com/docs/webhooks',
      setupSteps: [
        'Connect ClickFunnels. Track1on1 will list the connected teams and workspaces through the Pipedream API proxy.',
        'If the account has exactly one workspace, Track1on1 creates a ClickFunnels Webhook Endpoint automatically.',
        'Subscribe to contact.identified, form_submission.created, order/payment, subscription invoice, and appointment events.',
        'If ClickFunnels returns multiple workspaces, select the correct workspace and rerun setup before testing.',
        'Make sure funnel forms and checkout contacts keep t1o1_* hidden fields or custom attributes from the SmartLink redirect.',
        'Submit a real funnel lead and a test order, then confirm Track1on1 becomes active only after the event is processed.',
      ],
      testPayloadExample: {
        event_type: 'one-time-order.completed',
        data: {
          id: 'order_123',
          total_amount: 10000,
          currency: 'USD',
          contact: {
            email_address: 'buyer@example.com',
            custom_attributes: {
              t1o1_smart_link_id: 'smart_link_id_from_redirect',
              t1o1_visitor_id: 'visitor_id_from_redirect',
            },
          },
        },
      },
    },
  },
  teachable: {
    provider: 'teachable',
    label: 'Teachable',
    pipedreamAppSlug: 'teachable',
    authMode: 'oauth',
    appPropName: 'teachable',
    launchNote: 'Teachable is connected. Enrollment/payment attribution uses Teachable webhooks plus Track1on1 identity stitching.',
    // Verified against the live Pipedream project: Teachable action components
    // exist, but no deployable event trigger components are exposed.
    providerEventDelivery: {
      reason: 'Pipedream handles Teachable account auth in this project. Teachable conversion events are delivered through Teachable admin webhooks pointed at the Track1on1 provider endpoint.',
    },
    providerWebhookSetup: {
      endpointProvider: 'teachable',
      setupKind: 'provider_webhook',
      supportedEvents: ['Transaction.created', 'Transaction.refunded', 'Sale.created', 'Enrollment.created', 'EmailLead.created', 'User.created'],
      requiredAttributionFields: [...TRACK1ON1_REQUIRED_ATTRIBUTION_FIELDS],
      recommendedIdentityFields: [...TRACK1ON1_RECOMMENDED_IDENTITY_FIELDS],
      signature: {
        supported: false,
        type: 'bearer_token',
        secretManagedBy: 'user',
        headerName: 'X-T1O1-Webhook-Token',
        queryParamName: 't1o1_token',
        instructions: 'Teachable webhooks do not document a native signature header. Save a shared token in Track1on1 and append it as t1o1_token on the webhook URL when Teachable cannot send custom headers.',
      },
      docsUrl: 'https://docs.teachable.com/docs/available-events',
      setupSteps: [
        'Connect Teachable.',
        'Install the Track1on1 script on landing pages that send visitors to Teachable.',
        'In Teachable admin, add the Track1on1 webhook URL for Transaction.created, Transaction.refunded, Sale.created, Enrollment.created, EmailLead.created, and User.created.',
        'Include a saved Track1on1 token as t1o1_token on the webhook URL if custom headers are unavailable.',
        'Run one test enrollment or transaction and confirm the first processed event activates the integration.',
      ],
      testPayloadExample: {
        type: 'Transaction.created',
        hook_event_id: 12345678,
        created: '2026-06-21T00:00:00Z',
        object: {
          id: 12345,
          final_price: 10000,
          currency: 'USD',
          user: { email: 'buyer@example.com' },
          metadata: {
            t1o1_smart_link_id: 'smart_link_id_from_redirect',
            t1o1_visitor_id: 'visitor_id_from_redirect',
          },
        },
      },
    },
  },
  kit: {
    provider: 'kit',
    label: 'Kit',
    pipedreamAppSlug: 'convertkit',
    authMode: 'oauth',
    appPropName: 'convertkit',
    launchNote: 'Kit is connected. Subscriber and purchase attribution still needs custom fields/events.',
    triggerConfigs: [
      { id: 'convertkit-webhook-events', configuredProps: { event: 'subscriber.form_subscribe' } },
      { id: 'convertkit-webhook-events', configuredProps: { event: 'subscriber.link_click' } },
      { id: 'convertkit-webhook-events', configuredProps: { event: 'purchase.purchase_create' } },
    ],
  },
  hubspot: {
    provider: 'hubspot',
    label: 'HubSpot',
    pipedreamAppSlug: 'hubspot',
    authMode: 'oauth',
    appPropName: 'hubspot',
    launchNote: 'HubSpot is connected. Deal/contact conversion events still need webhooks or sync functions.',
    triggerConfigs: [
      { id: 'hubspot-new-or-updated-deal', configuredProps: { newOnly: true } },
    ],
  },
  close: {
    provider: 'close',
    label: 'Close CRM',
    pipedreamAppSlug: 'close',
    authMode: 'oauth',
    appPropName: 'close',
    launchNote: 'Close CRM is connected. Opportunity and lead events feed attribution when they carry Track1on1 identifiers.',
    triggerConfigs: [
      { id: 'close-new-opportunity' },
      { id: 'close-new-lead' },
    ],
  },
  salesforce: {
    provider: 'salesforce',
    label: 'Salesforce',
    pipedreamAppSlug: 'salesforce_rest_api',
    authMode: 'oauth',
    appPropName: 'salesforce',
    launchNote: 'Salesforce is connected. Outbound messages feed attribution when they carry Track1on1 identifiers.',
    triggerConfigs: [
      { id: 'salesforce_rest_api-new-outbound-message' },
    ],
  },
  tally: {
    provider: 'tally',
    label: 'Tally',
    pipedreamAppSlug: 'tally',
    authMode: 'keys',
    appPropName: 'tally',
    launchNote: 'Tally is connected. Hidden fields/webhooks still carry attribution.',
    triggerConfigs: [
      { id: 'tally-new-response', resource: { provider: 'tally', propName: 'formId', label: 'Tally form' } },
    ],
  },
  typeform: {
    provider: 'typeform',
    label: 'Typeform',
    pipedreamAppSlug: 'typeform',
    authMode: 'oauth',
    appPropName: 'typeform',
    launchNote: 'Typeform is connected. Full self-serve still needs form picker and webhook install.',
    triggerConfigs: [
      { id: 'typeform-new-submission', resource: { provider: 'typeform', propName: 'formId', label: 'Typeform form' } },
    ],
  },
  cal: {
    provider: 'cal',
    label: 'Cal.com',
    pipedreamAppSlug: 'cal_com',
    authMode: 'oauth',
    appPropName: 'calCom',
    launchNote: 'Cal.com is connected. Booking events still need webhook mapping.',
    triggerConfigs: [
      { id: 'cal_com-booking-created' },
      { id: 'cal_com-booking-cancelled' },
    ],
  },
};

export const PIPEDREAM_PROVIDER_KEYS = Object.keys(PIPEDREAM_PROVIDER_CONFIGS) as PipedreamProviderKey[];

export function isPipedreamProvider(provider: string): provider is PipedreamProviderKey {
  return provider in PIPEDREAM_PROVIDER_CONFIGS;
}

export function connectionMetadata(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function mergeConnectionMetadata(existing: unknown, patch: Record<string, unknown>) {
  return {
    ...connectionMetadata(existing),
    ...patch,
  };
}

export function integrationStateFromSetup(status: string, setupStatus: string, triggerSetupRequired = false): IntegrationState {
  if (status === 'disconnected') return 'DISCONNECTED';
  if (status === 'error' || setupStatus === 'failed' || triggerSetupRequired) return 'ERROR';
  if (status !== 'connected') return 'DISCONNECTED';
  if (setupStatus === 'configured') return 'WAITING_FOR_FIRST_EVENT';
  return 'CONNECTED';
}

export function pipedreamEnvironmentReadiness(environment: PipedreamEnvironment) {
  const development = environment === 'development';
  return {
    environment,
    externalUsersReady: !development,
    internalTestingOnly: development,
    requiresPipedreamLoginInBrowser: development,
    note: development
      ? 'Development mode is for internal testing only; the tester must be signed in to pipedream.com in the same browser before opening a Connect link.'
      : 'Production mode supports external users without requiring them to sign in to Pipedream.',
  };
}

export function getMetadataTriggerConfigs(metadata: unknown): PipedreamTriggerConfig[] | null {
  const value = connectionMetadata(metadata).pipedreamTriggerConfigs;
  if (!Array.isArray(value)) return null;
  const configs = value
    .map((item) => {
      if (typeof item === 'string' && item.trim()) return { id: item.trim() };
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const record = item as Record<string, unknown>;
      const id = typeof record.id === 'string' ? record.id.trim() : '';
      if (!id) return null;
      return {
        id,
        configuredProps: record.configuredProps && typeof record.configuredProps === 'object' && !Array.isArray(record.configuredProps)
          ? record.configuredProps as Record<string, unknown>
          : undefined,
        version: typeof record.version === 'string' && record.version.trim() ? record.version.trim() : undefined,
        emitOnDeploy: typeof record.emitOnDeploy === 'boolean' ? record.emitOnDeploy : undefined,
      };
    })
    .filter((item): item is PipedreamTriggerConfig => Boolean(item));
  return configs.length > 0 ? configs : null;
}

export function parsePipedreamTriggerConfigArray(value: unknown): PipedreamTriggerConfig[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === 'string' && item.trim()) return { id: item.trim() };
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const record = item as Record<string, unknown>;
      const id = typeof record.id === 'string' ? record.id.trim() : '';
      if (!id) return null;
      const configuredProps = record.configuredProps && typeof record.configuredProps === 'object' && !Array.isArray(record.configuredProps)
        ? record.configuredProps as Record<string, unknown>
        : record.configured_props && typeof record.configured_props === 'object' && !Array.isArray(record.configured_props)
          ? record.configured_props as Record<string, unknown>
          : undefined;
      return {
        id,
        configuredProps,
        version: typeof record.version === 'string' && record.version.trim() ? record.version.trim() : undefined,
        emitOnDeploy: typeof record.emitOnDeploy === 'boolean'
          ? record.emitOnDeploy
          : typeof record.emit_on_deploy === 'boolean'
            ? record.emit_on_deploy
            : undefined,
      };
    })
    .filter((item): item is PipedreamTriggerConfig => Boolean(item));
}

export function getConfiguredPipedreamTriggerConfigs(
  providerConfig: PipedreamProviderConfig,
  existingMetadata: unknown,
  envTriggerConfigJson?: string | null,
): PipedreamTriggerConfig[] {
  const dbOverride = getMetadataTriggerConfigs(existingMetadata);
  if (dbOverride) return dbOverride;

  if (envTriggerConfigJson?.trim()) {
    try {
      const parsed = JSON.parse(envTriggerConfigJson) as Record<string, unknown>;
      const value = parsed[providerConfig.provider] ?? parsed[providerConfig.pipedreamAppSlug];
      const envOverride = parsePipedreamTriggerConfigArray(value);
      if (envOverride.length > 0) return envOverride;
    } catch (error) {
      console.warn('Invalid PIPEDREAM_TRIGGER_CONFIG_JSON; ignoring trigger config:', error);
    }
  }

  if (providerConfig.triggerConfigs?.length) return providerConfig.triggerConfigs;
  const ids = providerConfig.triggerComponentIds ?? [];
  return ids.map((id) => ({ id }));
}

export function normalizeExternalEventId(
  workspaceId: string,
  provider: WebhookProvider,
  providerEventId?: string | null,
  providerAccountId?: string | null,
) {
  if (!providerEventId) return undefined;
  return providerAccountId
    ? `${provider}:${providerAccountId}:${providerEventId}`
    : `${workspaceId}:${provider}:${providerEventId}`;
}

export function shouldEnqueueAttributionForConversion(eventType: CanonicalWebhookEventType | string) {
  return ['purchase', 'refund', 'call_booked', 'form_submit'].includes(eventType);
}

/**
 * A single entry from a Pipedream trigger component's `configurable_props`.
 * Only the fields we reason about during preflight are typed.
 */
export type PipedreamConfigurableProp = {
  name?: string;
  type?: string;
  optional?: boolean;
  app?: string;
};

/**
 * Props Pipedream provides automatically and that therefore never need a value
 * from us during preflight:
 *  - `app`        → the connected account, supplied via { authProvisionId }
 *  - `$.*`        → runtime interfaces/services (e.g. $.interface.http,
 *                   $.interface.timer, $.service.db)
 *  - `alert`      → display-only UI notice (e.g. HubSpot `info`, Salesforce
 *                   `infoBox`); has no value to configure
 */
export function isAutoProvidedTriggerProp(prop: PipedreamConfigurableProp): boolean {
  const type = typeof prop.type === 'string' ? prop.type : '';
  return type === 'app' || type === 'alert' || type.startsWith('$.');
}

function triggerPropIsSatisfied(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/**
 * Preflight check: given a trigger component's configurable_props and the props
 * we plan to deploy with, return the names of REQUIRED props we are not
 * supplying. Auth/app props (provided through appPropName/authProvisionId),
 * Pipedream runtime interfaces, alert/notice props, and optional props are all
 * ignored. A non-empty result means the trigger must NOT be deployed.
 */
export function findMissingRequiredTriggerProps(
  configurableProps: unknown,
  providedProps: Record<string, unknown> = {},
  options: { appPropName?: string } = {},
): string[] {
  if (!Array.isArray(configurableProps)) return [];
  const provided = providedProps && typeof providedProps === 'object' && !Array.isArray(providedProps)
    ? providedProps as Record<string, unknown>
    : {};
  const missing: string[] = [];
  for (const raw of configurableProps) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const prop = raw as PipedreamConfigurableProp;
    const name = typeof prop.name === 'string' ? prop.name.trim() : '';
    if (!name) continue;
    if (prop.optional === true) continue;
    if (isAutoProvidedTriggerProp(prop)) continue;
    // The provider's auth prop is satisfied by { authProvisionId } injection.
    if (options.appPropName && name === options.appPropName) continue;
    if (!triggerPropIsSatisfied(provided[name])) missing.push(name);
  }
  return missing;
}


