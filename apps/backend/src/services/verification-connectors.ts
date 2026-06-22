import { VerificationSource } from './lead-management.js';

/**
 * Verification connectors map provider-specific webhook payloads to the
 * canonical verify input used by `verifyLead`. They are pure functions so they
 * are unit-testable and provider connectors stay thin.
 *
 * The bridge between an external customer and a YouTube commenter is the
 * `authorChannelId`, which the integrator attaches to the checkout/contact
 * (Stripe `metadata.authorChannelId` / `client_reference_id`, CRM custom field).
 */

export interface CanonicalVerification {
  authorChannelId: string;
  source: VerificationSource;
  status: 'verified' | 'customer' | 'refunded' | 'unverified';
  externalId?: string;
  email?: string;
  revenueUsd?: number;
  metadata?: Record<string, unknown>;
}

function pickAuthorChannelId(obj: Record<string, any> | undefined): string | undefined {
  if (!obj) return undefined;
  return (
    obj.authorChannelId ||
    obj.author_channel_id ||
    obj.youtubeChannelId ||
    obj.client_reference_id ||
    undefined
  );
}

/** Convert cents (Stripe amounts) to whole dollars. */
function centsToUsd(amount: unknown): number | undefined {
  const n = Number(amount);
  return Number.isFinite(n) ? Math.round(n) / 100 : undefined;
}

/**
 * Map a Stripe event (checkout.session.completed, charge.refunded,
 * customer.created, invoice.paid) to a canonical verification.
 */
export function mapStripeEvent(event: any): CanonicalVerification | null {
  const type: string = event?.type ?? '';
  const object = event?.data?.object ?? event?.object ?? event;
  const metadata = object?.metadata ?? {};
  const authorChannelId = pickAuthorChannelId(metadata) ?? pickAuthorChannelId(object);

  if (!authorChannelId) return null;

  const base = {
    authorChannelId,
    source: 'stripe' as const,
    externalId: object?.customer ?? object?.id ?? undefined,
    email: object?.customer_email ?? object?.customer_details?.email ?? object?.receipt_email ?? undefined,
    metadata: { stripeType: type, ...metadata },
  };

  if (type.includes('refund')) {
    return { ...base, status: 'refunded', revenueUsd: centsToUsd(object?.amount_refunded ?? object?.amount) };
  }

  // Paid checkout/invoice/charge => confirmed customer.
  const amount =
    centsToUsd(object?.amount_total) ??
    centsToUsd(object?.amount_paid) ??
    centsToUsd(object?.amount);

  return { ...base, status: 'customer', revenueUsd: amount };
}

/**
 * Map a generic CRM / custom webhook payload. Accepts a flat shape with
 * authorChannelId plus optional email/externalId/revenue/status.
 */
export function mapGenericPayload(
  source: VerificationSource,
  payload: any,
): CanonicalVerification | null {
  const authorChannelId = pickAuthorChannelId(payload);
  if (!authorChannelId) return null;

  const statusRaw = String(payload?.status ?? 'verified').toLowerCase();
  const status = (['verified', 'customer', 'refunded', 'unverified'] as const).includes(statusRaw as any)
    ? (statusRaw as CanonicalVerification['status'])
    : 'verified';

  const revenue = payload?.revenueUsd ?? payload?.revenue ?? payload?.amount;

  return {
    authorChannelId,
    source,
    status,
    externalId: payload?.externalId ?? payload?.contactId ?? payload?.id ?? undefined,
    email: payload?.email ?? undefined,
    revenueUsd: revenue != null && Number.isFinite(Number(revenue)) ? Number(revenue) : undefined,
    metadata: payload?.metadata ?? undefined,
  };
}

/** Route a webhook payload to the right mapper based on source. */
export function mapVerificationWebhook(
  source: VerificationSource,
  payload: any,
): CanonicalVerification | null {
  if (source === 'stripe') return mapStripeEvent(payload);
  return mapGenericPayload(source, payload);
}

/**
 * Active Stripe connector: look up a customer by id or email and sum their
 * paid charges to derive verified revenue. Returns null when Stripe is not
 * configured or the customer cannot be found, so callers can fall back.
 */
export async function fetchStripeCustomerRevenue(
  stripeSecretKey: string,
  opts: { customerId?: string; email?: string },
): Promise<{ customerId: string; email: string | null; revenueUsd: number; refunded: boolean } | null> {
  const auth = { Authorization: `Bearer ${stripeSecretKey}` };

  let customerId = opts.customerId;
  let email = opts.email ?? null;

  // Resolve customer by email if no id given.
  if (!customerId && opts.email) {
    const res = await fetch(
      `https://api.stripe.com/v1/customers/search?query=${encodeURIComponent(`email:'${opts.email}'`)}`,
      { headers: auth },
    );
    if (res.ok) {
      const data = await res.json() as any;
      customerId = data?.data?.[0]?.id;
      email = data?.data?.[0]?.email ?? email;
    }
  }

  if (!customerId) return null;

  const chargesRes = await fetch(
    `https://api.stripe.com/v1/charges?customer=${encodeURIComponent(customerId)}&limit=100`,
    { headers: auth },
  );
  if (!chargesRes.ok) return null;

  const charges = await chargesRes.json() as any;
  let revenueCents = 0;
  let refunded = false;
  for (const charge of charges?.data ?? []) {
    if (charge?.paid && !charge?.refunded) revenueCents += Number(charge.amount_captured ?? charge.amount ?? 0);
    if (charge?.refunded) refunded = true;
  }

  return { customerId, email, revenueUsd: Math.round(revenueCents) / 100, refunded };
}

