import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCKED_NO_VERIFIED_TRIGGER_ERROR,
  PIPEDREAM_PROVIDER_CONFIGS,
  UNKNOWN_PIPEDREAM_TRIGGER_COMPONENT_ID,
  connectionMetadata,
  findMissingRequiredTriggerProps,
  getConfiguredPipedreamTriggerConfigs,
  integrationStateFromSetup,
  mergeConnectionMetadata,
  normalizeExternalEventId,
  pipedreamEnvironmentReadiness,
  shouldEnqueueAttributionForConversion,
} from '../services/integration-reliability.js';

describe('integration reliability state machine', () => {
  it('does not treat a connected integration as active before event delivery', () => {
    assert.equal(integrationStateFromSetup('connected', 'configured'), 'WAITING_FOR_FIRST_EVENT');
    assert.equal(integrationStateFromSetup('connected', 'pending'), 'CONNECTED');
    assert.equal(integrationStateFromSetup('pending', 'pending'), 'DISCONNECTED');
    assert.equal(integrationStateFromSetup('connected', 'manual_required', true), 'ERROR');
    assert.equal(integrationStateFromSetup('error', 'failed'), 'ERROR');
    assert.equal(integrationStateFromSetup('disconnected', 'configured'), 'DISCONNECTED');
  });

  it('keeps Pipedream development mode explicitly internal-only', () => {
    assert.deepEqual(pipedreamEnvironmentReadiness('development'), {
      environment: 'development',
      externalUsersReady: false,
      internalTestingOnly: true,
      requiresPipedreamLoginInBrowser: true,
      note: 'Development mode is for internal testing only; the tester must be signed in to pipedream.com in the same browser before opening a Connect link.',
    });
    assert.deepEqual(pipedreamEnvironmentReadiness('production'), {
      environment: 'production',
      externalUsersReady: true,
      internalTestingOnly: false,
      requiresPipedreamLoginInBrowser: false,
      note: 'Production mode supports external users without requiring them to sign in to Pipedream.',
    });
  });
});

describe('source-controlled Pipedream trigger mappings', () => {
  const requiredProviders = ['stripe', 'calendly', 'cal', 'typeform', 'tally', 'kit', 'whop'] as const;

  it('includes trigger defaults for providers that can be auto-deployed today', () => {
    for (const provider of requiredProviders) {
      const config = PIPEDREAM_PROVIDER_CONFIGS[provider];
      const triggers = getConfiguredPipedreamTriggerConfigs(config, {}, undefined);
      assert.ok(triggers.length, `${provider} should have trigger configs`);
      assert.ok(
        triggers.every((trigger) => trigger.id !== UNKNOWN_PIPEDREAM_TRIGGER_COMPONENT_ID),
        `${provider} should not use the unknown placeholder`,
      );
    }
  });

  it('uses provider webhook event delivery for auth-supported apps without Pipedream triggers', () => {
    // Verified against the live project: these apps can connect accounts, but no
    // deployable trigger components are exposed for automatic event delivery.
    for (const provider of ['gohighlevel', 'kajabi', 'teachable'] as const) {
      const config = PIPEDREAM_PROVIDER_CONFIGS[provider];
      assert.ok(config.providerEventDelivery, `${provider} should document provider event delivery`);
      assert.ok(config.providerWebhookSetup, `${provider} should expose provider webhook setup`);
      assert.equal(config.blocked, undefined);
      assert.equal(
        getConfiguredPipedreamTriggerConfigs(config, {}, undefined).length,
        0,
        `${provider} should have no source-controlled trigger configs`,
      );
    }
  });

  it('keeps GHL and Teachable setup copy free of manual attribution-field instructions', () => {
    for (const provider of ['gohighlevel', 'teachable'] as const) {
      const setup = PIPEDREAM_PROVIDER_CONFIGS[provider].providerWebhookSetup;
      assert.ok(setup);
      const copy = setup.setupSteps.join(' ').toLowerCase();
      assert.equal(copy.includes('t1o1_*'), false);
      assert.equal(copy.includes('hidden'), false);
      assert.equal(copy.includes('custom field'), false);
      assert.equal(copy.includes('payload editing'), false);
      assert.equal(copy.includes('webhook payload'), false);
    }
  });

  it('configures ClickFunnels triggers but relies on preflight for required workspace props', () => {
    // Verified against the live project: ClickFunnels triggers exist, but they
    // require teamId + workspaceId + name, which must not be invented.
    const config = PIPEDREAM_PROVIDER_CONFIGS.clickfunnels;
    assert.equal(config.blocked, undefined);
    assert.ok(config.providerWebhookSetup, 'clickfunnels should document provider webhook setup');
    assert.deepEqual(getConfiguredPipedreamTriggerConfigs(config, {}, undefined), []);
  });

  it('lets a verified override supply required ClickFunnels trigger props', () => {
    // A DB metadata override can narrow to a real trigger config and supply the
    // required props. Preflight then allows deployment.
    const configs = getConfiguredPipedreamTriggerConfigs(
      PIPEDREAM_PROVIDER_CONFIGS.clickfunnels,
      { pipedreamTriggerConfigs: [{ id: 'clickfunnels-new-one-time-order-paid-instant', configuredProps: { teamId: 't', workspaceId: 'w', name: 'n' } }] },
      undefined,
    );
    assert.equal(configs.length, 1);
    assert.equal(configs[0].id, 'clickfunnels-new-one-time-order-paid-instant');
  });

  it('uses DB metadata overrides before environment and source defaults', () => {
    const providerConfig = PIPEDREAM_PROVIDER_CONFIGS.stripe;
    const env = JSON.stringify({
      stripe: [{ id: 'env-trigger' }],
    });

    const configs = getConfiguredPipedreamTriggerConfigs(
      providerConfig,
      { pipedreamTriggerConfigs: [{ id: 'db-trigger', configuredProps: { account: 'acct_1' } }] },
      env,
    );

    assert.deepEqual(configs, [
      { id: 'db-trigger', configuredProps: { account: 'acct_1' }, version: undefined, emitOnDeploy: undefined },
    ]);
  });

  it('uses env overrides before source-controlled defaults', () => {
    const providerConfig = PIPEDREAM_PROVIDER_CONFIGS.calendly;
    const env = JSON.stringify({
      calendly_v2: [{ id: 'env-calendly-trigger', configured_props: { organization: 'org_1' }, emit_on_deploy: true }],
    });

    assert.deepEqual(getConfiguredPipedreamTriggerConfigs(providerConfig, {}, env), [
      {
        id: 'env-calendly-trigger',
        configuredProps: { organization: 'org_1' },
        version: undefined,
        emitOnDeploy: true,
      },
    ]);
  });

  it('falls back to source-controlled defaults when no override exists', () => {
    assert.deepEqual(getConfiguredPipedreamTriggerConfigs(PIPEDREAM_PROVIDER_CONFIGS.calendly, {}, undefined), [
      { id: 'calendly_v2-new-event-scheduled', configuredProps: { scope: 'authenticatedUser' } },
    ]);
    assert.deepEqual(getConfiguredPipedreamTriggerConfigs(PIPEDREAM_PROVIDER_CONFIGS.typeform, {}, undefined), [
      { id: 'typeform-new-submission', resource: { provider: 'typeform', propName: 'formId', label: 'Typeform form' } },
    ]);
  });

  it('uses source-controlled provider defaults that include required static trigger props', () => {
    assert.deepEqual(getConfiguredPipedreamTriggerConfigs(PIPEDREAM_PROVIDER_CONFIGS.kit, {}, undefined), [
      { id: 'convertkit-webhook-events', configuredProps: { event: 'subscriber.form_subscribe' } },
      { id: 'convertkit-webhook-events', configuredProps: { event: 'subscriber.link_click' } },
      { id: 'convertkit-webhook-events', configuredProps: { event: 'purchase.purchase_create' } },
    ]);
    assert.deepEqual(getConfiguredPipedreamTriggerConfigs(PIPEDREAM_PROVIDER_CONFIGS.tally, {}, undefined), [
      { id: 'tally-new-response', resource: { provider: 'tally', propName: 'formId', label: 'Tally form' } },
    ]);
    assert.deepEqual(getConfiguredPipedreamTriggerConfigs(PIPEDREAM_PROVIDER_CONFIGS.close, {}, undefined), [
      { id: 'close-new-opportunity' },
      { id: 'close-new-lead' },
    ]);
  });
});

describe('trigger preflight: required prop validation', () => {
  // Mirrors the live ClickFunnels component schema (verified 2026-06-21).
  const clickfunnelsProps = [
    { name: 'clickfunnels', type: 'app', app: 'clickfunnels' },
    { name: 'teamId', type: 'string' },
    { name: 'workspaceId', type: 'string' },
    { name: 'name', type: 'string' },
  ];

  it('reports required props that are not supplied (ClickFunnels stays blocked)', () => {
    const missing = findMissingRequiredTriggerProps(
      clickfunnelsProps,
      { clickfunnels: { authProvisionId: 'apn_x' } },
      { appPropName: 'clickfunnels' },
    );
    assert.deepEqual(missing, ['teamId', 'workspaceId', 'name']);
  });

  it('passes once the required props are configured', () => {
    const missing = findMissingRequiredTriggerProps(
      clickfunnelsProps,
      { clickfunnels: { authProvisionId: 'apn_x' }, teamId: 't', workspaceId: 'w', name: 'n' },
      { appPropName: 'clickfunnels' },
    );
    assert.deepEqual(missing, []);
  });

  it('ignores app, $.interface/$.service, alert, and optional props', () => {
    // Mirrors the live HubSpot deal trigger schema: app + timer ($.interface) +
    // info (alert) are auto-provided/display-only; the rest are optional.
    const hubspotProps = [
      { name: 'hubspot', type: 'app', app: 'hubspot' },
      { name: 'timer', type: '$.interface.timer' },
      { name: 'info', type: 'alert' },
      { name: 'properties', type: 'string[]', optional: true },
      { name: 'newOnly', type: 'boolean', optional: true },
    ];
    assert.deepEqual(
      findMissingRequiredTriggerProps(hubspotProps, { hubspot: { authProvisionId: 'apn_x' } }, { appPropName: 'hubspot' }),
      [],
    );
    // Salesforce outbound-message: app + infoBox (alert) only.
    const salesforceProps = [
      { name: 'salesforce', type: 'app', app: 'salesforce_rest_api' },
      { name: 'infoBox', type: 'alert' },
    ];
    assert.deepEqual(
      findMissingRequiredTriggerProps(salesforceProps, { salesforce: { authProvisionId: 'apn_x' } }, { appPropName: 'salesforce' }),
      [],
    );
  });

  it('treats empty strings and empty arrays as missing', () => {
    const props = [
      { name: 'app', type: 'app', app: 'stripe' },
      { name: 'enabledEvents', type: 'string[]' },
      { name: 'scope', type: 'string' },
    ];
    assert.deepEqual(
      findMissingRequiredTriggerProps(props, { enabledEvents: [], scope: '   ' }, { appPropName: 'app' }),
      ['enabledEvents', 'scope'],
    );
    assert.deepEqual(
      findMissingRequiredTriggerProps(props, { enabledEvents: ['checkout.session.completed'], scope: 'user' }, { appPropName: 'app' }),
      [],
    );
  });

  it('returns no missing props when the schema is unavailable (never false-blocks)', () => {
    assert.deepEqual(findMissingRequiredTriggerProps(undefined, {}), []);
    assert.deepEqual(findMissingRequiredTriggerProps(null, { foo: 'bar' }), []);
  });
});

describe('canonical webhook dedupe and queue rules', () => {
  it('uses provider + provider account + event id as the canonical cross-route dedupe key', () => {
    assert.equal(
      normalizeExternalEventId('workspace_a', 'stripe', 'evt_1', 'acct_1'),
      'stripe:acct_1:evt_1',
    );
  });

  it('falls back to workspace-scoped dedupe when provider account is unavailable', () => {
    assert.equal(
      normalizeExternalEventId('workspace_a', 'typeform', 'evt_1', null),
      'workspace_a:typeform:evt_1',
    );
    assert.equal(normalizeExternalEventId('workspace_a', 'typeform', null, 'acct_1'), undefined);
  });

  it('enqueues attribution for purchases, bookings, and forms', () => {
    assert.equal(shouldEnqueueAttributionForConversion('purchase'), true);
    assert.equal(shouldEnqueueAttributionForConversion('refund'), true);
    assert.equal(shouldEnqueueAttributionForConversion('call_booked'), true);
    assert.equal(shouldEnqueueAttributionForConversion('form_submit'), true);
    assert.equal(shouldEnqueueAttributionForConversion('page_view'), false);
  });
});

describe('connection metadata helpers', () => {
  it('only treats plain objects as metadata', () => {
    assert.deepEqual(connectionMetadata(null), {});
    assert.deepEqual(connectionMetadata(['x']), {});
    assert.deepEqual(connectionMetadata({ broker: 'pipedream' }), { broker: 'pipedream' });
  });

  it('merges metadata without dropping existing diagnostics', () => {
    assert.deepEqual(
      mergeConnectionMetadata({ broker: 'pipedream', pipedreamLastEventStatus: 'failed' }, { pipedreamLastEventStatus: 'processed' }),
      { broker: 'pipedream', pipedreamLastEventStatus: 'processed' },
    );
  });
});
