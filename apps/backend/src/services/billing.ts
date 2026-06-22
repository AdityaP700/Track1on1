import { prisma } from 'track1on1-db';
import config from '../config.js';
import { verifyStripeSignature, isStripeTimestampFresh } from './webhook-signature.js';

/**
 * Verify a raw Stripe webhook body against the configured billing signing
 * secret. Returns the parsed event when valid, else null.
 */
export function verifyAndParseBillingEvent(
  rawBody: string,
  signatureHeader: string | undefined,
): { type: string; data: { object: Record<string, any> } } | null {
  const secret = config.STRIPE_BILLING_WEBHOOK_SECRET;
  if (!secret) return null;
  if (!isStripeTimestampFresh(signatureHeader)) return null;
  if (!verifyStripeSignature(rawBody, signatureHeader, secret)) return null;
  try {
    return JSON.parse(rawBody);
  } catch {
    return null;
  }
}

/**
 * Stripe billing for workspace subscriptions.
 *
 * Dependency-free: talks to the Stripe REST API over fetch (form-encoded), so
 * there is no SDK to install/track. Webhook signature verification reuses
 * `verifyStripeSignature` in webhook-signature.ts.
 *
 * Flow:
 *   1. POST /billing/checkout creates (or reuses) a Stripe Customer for the
 *      workspace and opens a subscription Checkout Session for the chosen plan.
 *   2. On success Stripe redirects back and fires checkout.session.completed +
 *      customer.subscription.* webhooks, which flip workspace.planKey/planStatus.
 */

export type BillablePlanKey = 'starter' | 'pro' | 'agency';
export type BillingInterval = 'monthly' | 'yearly';

const STRIPE_API = 'https://api.stripe.com/v1';

export class BillingError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) {
    super(message);
    this.name = 'BillingError';
  }
}

function priceIdForPlan(planKey: BillablePlanKey, interval: BillingInterval): string | undefined {
  const monthly: Record<BillablePlanKey, string | undefined> = {
    starter: config.STRIPE_PRICE_STARTER,
    pro: config.STRIPE_PRICE_PRO,
    agency: config.STRIPE_PRICE_AGENCY,
  };
  const yearly: Record<BillablePlanKey, string | undefined> = {
    starter: config.STRIPE_PRICE_STARTER_YEARLY,
    pro: config.STRIPE_PRICE_PRO_YEARLY,
    agency: config.STRIPE_PRICE_AGENCY_YEARLY,
  };
  return (interval === 'yearly' ? yearly : monthly)[planKey];
}

/** Reverse map: a Stripe price id back to our plan key (either interval). */
export function planForPriceId(priceId: string | undefined): BillablePlanKey | null {
  if (!priceId) return null;
  if (priceId === config.STRIPE_PRICE_STARTER || priceId === config.STRIPE_PRICE_STARTER_YEARLY) return 'starter';
  if (priceId === config.STRIPE_PRICE_PRO || priceId === config.STRIPE_PRICE_PRO_YEARLY) return 'pro';
  if (priceId === config.STRIPE_PRICE_AGENCY || priceId === config.STRIPE_PRICE_AGENCY_YEARLY) return 'agency';
  return null;
}

export function isBillingConfigured(): boolean {
  return Boolean(config.STRIPE_SECRET_KEY);
}

/** Form-encode a nested params object the way Stripe expects (a[b][c]=v). */
function encodeForm(params: Record<string, unknown>, prefix = ''): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === 'object') {
      parts.push(encodeForm(value as Record<string, unknown>, name));
    } else {
      parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.filter(Boolean).join('&');
}

async function stripeRequest<T>(path: string, body: Record<string, unknown>): Promise<T> {
  if (!config.STRIPE_SECRET_KEY) {
    throw new BillingError('billing_not_configured', 'Stripe is not configured on this server.', 503);
  }
  const res = await fetch(`${STRIPE_API}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: encodeForm(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: string } };
  if (!res.ok) {
    throw new BillingError(json?.error?.code ?? 'stripe_error', json?.error?.message ?? `Stripe request failed (${res.status})`, 502);
  }
  return json;
}

async function ensureCustomer(workspace: { id: string; name: string; slug: string; stripeCustomerId: string | null }): Promise<string> {
  if (workspace.stripeCustomerId) return workspace.stripeCustomerId;
  const customer = await stripeRequest<{ id: string }>('/customers', {
    name: workspace.name,
    metadata: { workspaceId: workspace.id, workspaceSlug: workspace.slug },
  });
  await prisma.workspace.update({ where: { id: workspace.id }, data: { stripeCustomerId: customer.id } });
  return customer.id;
}

/** Create a subscription Checkout Session; returns the hosted Checkout URL. */
export async function createCheckoutSession(
  workspaceId: string,
  planKey: BillablePlanKey,
  interval: BillingInterval = 'monthly',
): Promise<{ url: string }> {
  const priceId = priceIdForPlan(planKey, interval);
  if (!priceId) {
    throw new BillingError(
      'price_not_configured',
      `No Stripe ${interval} price configured for the ${planKey} plan.`,
      503,
    );
  }
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, name: true, slug: true, stripeCustomerId: true },
  });
  if (!workspace) throw new BillingError('workspace_not_found', 'Workspace not found.', 404);

  const customerId = await ensureCustomer(workspace);
  const appUrl = (config.PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');

  const session = await stripeRequest<{ url: string }>('/checkout/sessions', {
    mode: 'subscription',
    customer: customerId,
    client_reference_id: workspace.id,
    success_url: `${appUrl}/dashboard/settings?billing=success`,
    cancel_url: `${appUrl}/dashboard/settings?billing=cancelled`,
    'line_items[0][price]': priceId,
    'line_items[0][quantity]': 1,
    'subscription_data[metadata][workspaceId]': workspace.id,
    'subscription_data[metadata][planKey]': planKey,
    'subscription_data[metadata][interval]': interval,
    'metadata[workspaceId]': workspace.id,
    'metadata[planKey]': planKey,
    'metadata[interval]': interval,
    allow_promotion_codes: true,
  });
  if (!session.url) throw new BillingError('no_checkout_url', 'Stripe did not return a Checkout URL.', 502);
  return { url: session.url };
}

/** Create a Billing Portal session so a customer can manage/cancel their sub. */
export async function createPortalSession(workspaceId: string): Promise<{ url: string }> {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { stripeCustomerId: true },
  });
  if (!workspace?.stripeCustomerId) {
    throw new BillingError('no_customer', 'This workspace has no billing account yet.', 400);
  }
  const appUrl = (config.PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const session = await stripeRequest<{ url: string }>('/billing_portal/sessions', {
    customer: workspace.stripeCustomerId,
    return_url: `${appUrl}/dashboard/settings`,
  });
  return { url: session.url };
}

/**
 * Apply a verified Stripe billing webhook event to the workspace. Idempotent:
 * re-applying the same event yields the same state.
 */
export async function applyBillingEvent(event: { type: string; data: { object: Record<string, any> } }): Promise<void> {
  const obj = event.data?.object ?? {};

  switch (event.type) {
    case 'checkout.session.completed': {
      const workspaceId = obj.client_reference_id || obj.metadata?.workspaceId;
      const planKey = (obj.metadata?.planKey as BillablePlanKey) || null;
      if (!workspaceId) return;
      await prisma.workspace.updateMany({
        where: { id: workspaceId },
        data: {
          stripeCustomerId: obj.customer ?? undefined,
          stripeSubscriptionId: obj.subscription ?? undefined,
          planKey: planKey ?? undefined,
          planStatus: 'active',
        },
      });
      return;
    }
    case 'customer.subscription.updated':
    case 'customer.subscription.created': {
      const workspaceId = obj.metadata?.workspaceId;
      const priceId = obj.items?.data?.[0]?.price?.id;
      const planKey = (obj.metadata?.planKey as BillablePlanKey) || planForPriceId(priceId);
      const status = mapSubscriptionStatus(obj.status);
      const where = workspaceId ? { id: workspaceId } : { stripeCustomerId: obj.customer };
      await prisma.workspace.updateMany({
        where,
        data: {
          stripeSubscriptionId: obj.id ?? undefined,
          planKey: planKey ?? undefined,
          planStatus: status,
        },
      });
      return;
    }
    case 'customer.subscription.deleted': {
      const workspaceId = obj.metadata?.workspaceId;
      const where = workspaceId ? { id: workspaceId } : { stripeCustomerId: obj.customer };
      // Subscription ended — drop to the entry tier and mark canceled.
      await prisma.workspace.updateMany({
        where,
        data: { planStatus: 'canceled', planKey: 'starter', stripeSubscriptionId: null },
      });
      return;
    }
    default:
      return;
  }
}

function mapSubscriptionStatus(stripeStatus: string | undefined): string {
  switch (stripeStatus) {
    case 'active':
    case 'trialing':
      return 'active';
    case 'past_due':
    case 'unpaid':
      return 'past_due';
    case 'canceled':
    case 'incomplete_expired':
      return 'canceled';
    default:
      return 'inactive';
  }
}
