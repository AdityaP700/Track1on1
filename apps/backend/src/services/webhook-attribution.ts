import { prisma, Prisma, PlatformType } from 'track1on1-db';
import { ClickHouseAnalyticsEvent } from 'track1on1-types';
import {
  getLatestVisitorAttributionTouch,
  getVisitorAttributionTouches,
  type VisitorAttributionTouch,
} from 'track1on1-clickhouse';
import crypto from 'crypto';
import { IdentityInput, normalizePhoneToE164, resolveIdentity } from '../identity.js';
import config from '../config.js';
import { buildCanonicalJourneyEvent } from './journey-events.js';

const LEGACY_ENCRYPTION_ALGORITHM = 'aes-256-cbc';
const ENCRYPTION_ALGORITHM = 'aes-256-gcm';

// Derive key from ENCRYPTION_SECRET deterministically
const getEncryptionKey = () => {
  return crypto.scryptSync(config.ENCRYPTION_SECRET, 't1o1_salt', 32);
};

export function encryptSecret(text: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ENCRYPTION_ALGORITHM, getEncryptionKey(), iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const tag = cipher.getAuthTag().toString('hex');
  return `v2:${iv.toString('hex')}:${tag}:${encrypted}`;
}

export function decryptSecret(encryptedText: string): string {
  const parts = encryptedText.split(':');
  if (parts.length === 4 && parts[0] === 'v2') {
    const iv = Buffer.from(parts[1], 'hex');
    const authTag = Buffer.from(parts[2], 'hex');
    const encrypted = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv(ENCRYPTION_ALGORITHM, getEncryptionKey(), iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  if (parts.length !== 2) {
    // Fallback for unencrypted/legacy secrets
    return encryptedText;
  }
  const iv = Buffer.from(parts[0], 'hex');
  const encrypted = Buffer.from(parts[1], 'hex');
  const decipher = crypto.createDecipheriv(LEGACY_ENCRYPTION_ALGORITHM, getEncryptionKey(), iv);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final()
  ]);
  return decrypted.toString('utf8');
}

export const WEBHOOK_PROVIDERS = [
  'stripe',
  'whop',
  'paddle',
  'gumroad',
  'lemonsqueezy',
  'skool',
  'teachable',
  'kajabi',
  'thinkific',
  'podia',
  'clickfunnels',
  'gohighlevel',
  'kit',
  'convertkit',
  'activecampaign',
  'mailchimp',
  'calendly',
  'iclosed',
  'cal',
  'acuity',
  'close',
  'hubspot',
  'pipedrive',
  'salesforce',
  'webinarjam',
  'zoom',
  'demio',
  'tally',
  'typeform',
  'jotform',
  'telegram',
  'discord',
  'slack',
  'whatsapp',
  'youtube',
  'instagram',
  'twitter',
  'x',
  'cloudflare',
  'framer',
  'zapier',
  'make',
  'custom',
] as const;

export type WebhookProvider = (typeof WEBHOOK_PROVIDERS)[number];
export type CanonicalWebhookEventType = 'purchase' | 'call_booked' | 'form_submit' | 'refund';

export interface CanonicalWebhookConversion {
  provider: WebhookProvider;
  providerEventType: string;
  eventType: CanonicalWebhookEventType;
  externalId?: string;
  email?: string;
  phone?: string;
  visitorId?: string;
  sessionId?: string;
  smartLinkId?: string;
  contentId?: string;
  workspaceSlug?: string;
  revenueUsd?: number;
  currency: string;
  occurredAt: Date;
  metadata: Record<string, unknown>;
}

export interface CaptureWebhookConversionInput {
  workspaceId: string;
  provider: WebhookProvider;
  payload: unknown;
  externalEventId?: string;
  userAgent?: string;
  country?: string;
}

export function isWebhookProvider(value: unknown): value is WebhookProvider {
  return WEBHOOK_PROVIDERS.includes(String(value).toLowerCase() as WebhookProvider);
}

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
}

function parseMaybeJsonObject(value: unknown): Record<string, any> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  if (typeof value !== 'string' || !value.trim()) return {};
  try {
    return asRecord(JSON.parse(value));
  } catch {
    return {};
  }
}

function firstString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function firstNumber(...values: unknown[]) {
  for (const value of values) {
    if (value == null || value === '') continue;
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function centsToUsd(value: unknown) {
  const n = firstNumber(value);
  return n == null ? undefined : Math.round(n) / 100;
}

function normalizeCurrency(value: unknown) {
  const currency = firstString(value)?.toUpperCase();
  return currency && /^[A-Z]{3}$/.test(currency) ? currency : 'USD';
}

function parseDate(value: unknown) {
  const raw = firstString(value);
  if (!raw) return new Date();
  const asMillis = Number(raw);
  const date = Number.isFinite(asMillis) && asMillis > 1000000000
    ? new Date(asMillis < 100000000000 ? asMillis * 1000 : asMillis)
    : new Date(raw);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function toPlatformType(value: string | null | undefined, fallback: PlatformType = 'CUSTOM'): PlatformType {
  const upper = String(value ?? '').toUpperCase();
  return Object.values(PlatformType).includes(upper as PlatformType) ? upper as PlatformType : fallback;
}

function flattenCandidates(payload: Record<string, any>) {
  const data = asRecord(payload.data);
  const nestedPayload = asRecord(payload.payload);
  const formResponse = asRecord(payload.form_response ?? nestedPayload.form_response ?? data.form_response);
  const attributes = asRecord(data.attributes ?? payload.attributes);
  const object = asRecord(data.object ?? payload.object ?? nestedPayload.object ?? formResponse ?? attributes);
  const passthrough = parseMaybeJsonObject(payload.passthrough ?? object.passthrough ?? data.passthrough);
  // LemonSqueezy puts checkout custom data under `meta.custom_data` (JSON:API).
  const meta = asRecord(payload.meta ?? data.meta);
  const customData = asRecord(payload.custom_data ?? payload.customData ?? object.custom_data ?? object.customData ?? data.custom_data ?? attributes.custom_data ?? meta.custom_data);
  // Gumroad sends buyer-supplied URL params under `url_params` (form-encoded).
  const urlParams = asRecord(payload.url_params ?? payload.urlParams ?? object.url_params);
  // Typeform hidden fields live at `form_response.hidden` (an object).
  const hidden = asRecord(payload.hidden ?? formResponse.hidden ?? nestedPayload.hidden ?? object.hidden);
  const metadata = asRecord(payload.metadata ?? object.metadata ?? data.metadata ?? nestedPayload.metadata ?? nestedPayload.tracking ?? attributes.metadata ?? customData ?? passthrough);
  const customFields = asRecord(payload.custom_fields ?? payload.customFields ?? object.custom_fields ?? object.customFields ?? data.custom_fields ?? data.customFields ?? object.properties ?? payload.properties ?? data.properties);
  const query = asRecord(payload.query ?? payload.queryParams);
  const tracking = asRecord(payload.tracking ?? payload.attribution ?? object.tracking ?? object.attribution ?? nestedPayload.tracking ?? passthrough);
  // Kajabi/Calendly nest the meaningful body one level down under `payload`;
  // ActiveCampaign & similar CRMs use a `contact`/`member` object (often form-encoded).
  const member = asRecord(payload.member ?? object.member ?? nestedPayload.member ?? data.member);
  const contact = asRecord(payload.contact ?? object.contact ?? nestedPayload.contact ?? data.contact);
  const customer = asRecord(payload.customer ?? object.customer ?? object.customer_details ?? data.customer ?? attributes.customer ?? nestedPayload.customer);
  const invitee = asRecord(payload.invitee ?? object.invitee ?? nestedPayload.invitee);
  const event = asRecord(payload.event ?? object.event);
  const resource = asRecord(payload.resource ?? object.resource ?? nestedPayload.resource);
  const paymentTx = asRecord(nestedPayload.payment_transaction ?? object.payment_transaction ?? payload.payment_transaction ?? data.payment_transaction);

  // Tally sends fields as data.fields[] = { key, label, type, value }. Flatten
  // them into a label/key -> value record so attribution + email lookups work.
  const tallyFields: Record<string, any> = {};
  const fieldArr = Array.isArray(data.fields) ? data.fields : Array.isArray(nestedPayload.fields) ? nestedPayload.fields : [];
  for (const f of fieldArr) {
    const rec = asRecord(f);
    const k = firstString(rec.key, rec.label);
    if (k && rec.value != null && typeof rec.value !== 'object') tallyFields[k] = rec.value;
    // email field by type (Tally uses INPUT_EMAIL)
    if (/email/i.test(String(rec.type ?? '')) && typeof rec.value === 'string') tallyFields.email = rec.value;
  }

  // Cross-provider attribution passthrough sources, flattened into one record so
  // pickAttributionField can find t1o1_* keys regardless of provider:
  //   • ClickFunnels 2.0 → data.contact.custom_attributes (string→string map)
  //     and UTM under data.visits.last_visit.* / last_visit_with_utm.*
  //   • GoHighLevel ContactCreate → customFields[] array of { id, value }
  //   • GoHighLevel orders → source.meta (untyped object)
  const cfContact = asRecord(data.contact ?? object.contact);
  const cfCustomAttributes = asRecord(cfContact.custom_attributes);
  const cfVisits = asRecord(data.visits ?? cfContact.visits);
  const cfUtm = asRecord(asRecord(cfVisits.last_visit_with_utm).utm_content != null ? cfVisits.last_visit_with_utm : cfVisits.last_visit);
  const ghlSourceMeta = asRecord(asRecord(payload.source).meta ?? asRecord(object.source).meta);
  // GHL customFields[] = [{ id, value }] — index by id so a t1o1_* field id resolves.
  const ghlCustomFields: Record<string, any> = {};
  const ghlCfArr = Array.isArray(payload.customFields) ? payload.customFields : Array.isArray(object.customFields) ? object.customFields : [];
  for (const f of ghlCfArr) {
    const rec = asRecord(f);
    const k = firstString(rec.id, rec.key, rec.name);
    if (k && rec.value != null && typeof rec.value !== 'object') ghlCustomFields[k] = rec.value;
  }
  // Kit (ConvertKit): subscriber custom fields live at subscriber.fields, a
  // key→string map keyed by the field's internal key (e.g. t1o1_smart_link_id).
  const kitFields = asRecord(asRecord(payload.subscriber).fields ?? object.fields);
  const attributionExtra = { ...cfUtm, ...cfCustomAttributes, ...ghlSourceMeta, ...ghlCustomFields, ...kitFields };

  return { data, object, metadata, customFields, query, tracking, customer, member, contact, invitee, event, resource, paymentTx, formResponse, customData, passthrough, attributes, meta, urlParams, hidden, tallyFields, attributionExtra, nested: nestedPayload };
}

function pickAttributionField(field: string, payload: Record<string, any>) {
  const { object, metadata, customFields, query, tracking, customer, invitee, resource, formResponse, customData, passthrough, data, attributes, nested, member, contact, hidden, urlParams, tallyFields, attributionExtra } = flattenCandidates(payload);
  return firstString(
    payload[field],
    nested[field],
    object[field],
    metadata[field],
    customFields[field],
    query[field],
    tracking[field],
    customer[field],
    member[field],
    contact[field],
    invitee[field],
    resource[field],
    formResponse[field],
    customData[field],
    passthrough[field],
    hidden[field],
    urlParams[field],
    tallyFields[field],
    attributionExtra[field],
    data[field],
    attributes[field],
    findAnswerValueByField(formResponse.answers, [field]),
  );
}

function findAnswerValueByField(answers: unknown, fieldRefs: string[]) {
  if (!Array.isArray(answers)) return undefined;
  for (const answer of answers) {
    const record = asRecord(answer);
    const field = asRecord(record.field);
    const key = firstString(field.ref, field.id, record.name, record.label);
    if (!key || !fieldRefs.some((ref) => key.toLowerCase() === ref.toLowerCase())) continue;
    return firstString(record.email, record.text, record.value, record.url, record.phone_number, record.number);
  }
  return undefined;
}

export function extractProviderEventId(provider: WebhookProvider, rawPayload: unknown) {
  const payload = asRecord(rawPayload);
  const { data, object, resource, event } = flattenCandidates(payload);

  if (provider === 'stripe') {
    return firstString(payload.id);
  }

  return firstString(
    payload.id,
    payload.eventId,
    payload.event_id,
    payload.webhookId,
    payload.webhook_id,
    data.id,
    data.eventId,
    data.event_id,
    object.id,
    event.id,
    resource.id,
  );
}

function inferEventType(provider: WebhookProvider, providerEventType: string): CanonicalWebhookEventType {
  const type = providerEventType.toLowerCase();

  // Refunds always take priority regardless of provider.
  if (type.includes('refund') || type.includes('cancelled') || type.includes('canceled')) return 'refund';

  // ── Booking & calendar providers ──
  if (['calendly', 'cal', 'acuity', 'iclosed'].includes(provider)) {
    return 'call_booked';
  }
  // Zoom registration === booked, meeting.ended === attended
  if (provider === 'zoom' && (type.includes('registration') || type.includes('meeting'))) return 'call_booked';
  if (provider === 'demio' && type.includes('registrant')) return 'call_booked';
  if (provider === 'webinarjam' && type.includes('registrant')) return 'call_booked';

  // ── Whop ── (Standard Webhooks envelope; type is the exact string from the doc)
  if (provider === 'whop') {
    if (type === 'payment.succeeded') return 'purchase';
    if (type === 'membership.activated') return 'purchase';
    if (type === 'refund.created' || type === 'dispute.created') return 'refund';
    if (type === 'entry.created') return 'form_submit'; // waitlist join
    // membership.deactivated is filtered out in mapWebhookPayload (not a purchase)
    return 'purchase';
  }

  // ── Form providers ──
  if (['tally', 'typeform', 'jotform'].includes(provider)) return 'form_submit';
  if (['kit', 'convertkit', 'mailchimp'].includes(provider)) {
    // Kit: purchase.purchase_create / subscriber.product_purchase → purchase;
    // subscriber.* (activate, form_subscribe, …) → lead/form_submit.
    if (type.includes('purchase') || type.includes('sale') || type.includes('payment')) return 'purchase';
    return 'form_submit';
  }
  if (provider === 'activecampaign') {
    // deal_add / deal_update → purchase (won-gated on deal[status] in mapWebhookPayload).
    // subscribe / update / tag_added / list_add → lead/form_submit.
    if (type.includes('deal')) return 'purchase';
    return 'form_submit';
  }

  // ── CRM providers ──
  if (provider === 'close') {
    // Close event = `${object_type}.${action}` (built in mapWebhookPayload).
    // A won opportunity is signaled by data.status_type === 'won', NOT the event
    // name — that gating happens in mapWebhookPayload. Here: opportunity → purchase.
    if (type.includes('opportunity') || type.includes('status_change')) return 'purchase';
    if (type.includes('call') || type.includes('meeting') || type.includes('appointment')) return 'call_booked';
    return 'form_submit'; // lead.created, contact.created
  }
  if (provider === 'hubspot') {
    if (type.includes('deal') || type.includes('amount')) return 'purchase';
    return 'form_submit'; // contact.creation
  }
  if (provider === 'pipedrive') {
    if (type.includes('deal') && type.includes('won')) return 'purchase';
    return 'form_submit';
  }
  if (provider === 'salesforce') {
    // Salesforce CDC/middleware JSON: OpportunityChangeEvent → purchase (won-gated
    // in mapWebhookPayload via IsWon/StageName). Lead/Contact → form_submit.
    if (type.includes('opportunity') || type.includes('deal')) return 'purchase';
    return 'form_submit';
  }

  // ── Course / community ──
  if (provider === 'teachable') {
    // Teachable verified events (the `type` field): Sale.created /
    // Transaction.created → purchase; Transaction.refunded /
    // Sale.subscription_canceled → refund (caught at top); Enrollment.created →
    // fires on purchase OR manual add (no amount) — treat as form_submit so a
    // free/manual enrollment isn't booked as revenue; the paired Sale/Transaction
    // event carries the money. User.created / EmailLead.created → form_submit.
    if (type.includes('sale') || type.includes('transaction')) return 'purchase';
    if (type.includes('enrollment') || type.includes('user') || type.includes('lead') || type.includes('admission')) return 'form_submit';
    return 'form_submit';
  }
  if (['skool', 'kajabi', 'thinkific', 'podia'].includes(provider)) {
    if (type.includes('payment') || type.includes('purchase') || type.includes('sale') || type.includes('order')) return 'purchase';
    if (type.includes('enrollment') || type.includes('member') || type.includes('subscribed')) return 'purchase';
    if (type.includes('form') || type.includes('submitted')) return 'form_submit';
    return 'purchase';
  }

  // ── Funnel / marketing ──
  if (provider === 'clickfunnels') {
    // ClickFunnels 2.0 verified event_type strings (subject.action):
    //   order.completed / *invoice.paid / *first_payment_received / sales/opportunity.closed → purchase
    //   contact.created / contact.identified                                                 → form_submit
    //   form_submission.created                                                              → form_submit
    //   appointments/scheduled_event.created                                                 → call_booked
    if (type.includes('order') || type.includes('invoice.paid') || type.includes('payment_received') || type.includes('opportunity.closed')) return 'purchase';
    if (type.includes('appointment') || type.includes('scheduled_event')) return 'call_booked';
    if (type.includes('form_submission') || type.includes('contact')) return 'form_submit';
    return 'purchase';
  }
  if (provider === 'gohighlevel') {
    // GHL verified event types: OrderStatusUpdate / OrderCreate → purchase;
    // OpportunityStatusUpdate → purchase (won-gated in mapWebhookPayload);
    // AppointmentCreate → call_booked; ContactCreate → form_submit.
    if (type.includes('order')) return 'purchase';
    if (type.includes('opportunity')) return 'purchase';
    if (type.includes('appointment') || type.includes('booked')) return 'call_booked';
    if (type.includes('form') || type.includes('submitted')) return 'form_submit';
    if (type.includes('contact') || type.includes('created')) return 'form_submit';
    return 'form_submit';
  }

  // ── Messaging ──
  if (['telegram', 'discord', 'slack', 'whatsapp'].includes(provider)) {
    if (type.includes('payment') || type.includes('purchase')) return 'purchase';
    if (type.includes('command') || type.includes('message')) return 'form_submit';
    return 'form_submit';
  }

  // ── Social ──
  if (['youtube', 'instagram', 'twitter', 'x'].includes(provider)) {
    return 'form_submit';
  }

  // ── Generic keyword matching (last resort) ──
  if (type.includes('booking') || type.includes('appointment') || type.includes('invitee') || type.includes('scheduled')) return 'call_booked';
  if (type.includes('form') || type.includes('response') || type.includes('subscriber') || type.includes('contact') || type.includes('lead')) return 'form_submit';

  return 'purchase';
}

function pickRevenueUsd(provider: WebhookProvider, payload: Record<string, any>) {
  const { object, resource, event, data, customer, invitee, customData, passthrough, attributes, nested, paymentTx } = flattenCandidates(payload);

  // ── Providers that report in cents ──
  if (provider === 'stripe') {
    return centsToUsd(object.amount_total ?? object.amount_paid ?? object.amount_captured ?? object.amount_refunded ?? object.amount);
  }
  if (provider === 'paddle') {
    // Paddle Billing (v2): amount is a cents STRING at data.details.totals.total
    // (or grand_total). Paddle Classic used a top-level `sale_gross`/`balance_earnings`.
    const totals = asRecord(data.details?.totals ?? object.details?.totals);
    return centsToUsd(
      totals.total ?? totals.grand_total ?? totals.subtotal ??
      object.amount_total ?? object.amount ?? data.amount_total ?? data.amount ??
      payload.sale_gross ?? payload.balance_gross_amount,
    );
  }

  // ── Gumroad: cents. Sale ping uses `price`; subscription_updated upgrades
  // carry `new_plan.price_cents` (per Gumroad resource-subscription docs). ──
  if (provider === 'gumroad') {
    const newPlan = asRecord(payload.new_plan);
    return centsToUsd(payload.price ?? newPlan.price_cents ?? object.price ?? object.amount ?? payload.amount);
  }
  // ── LemonSqueezy: cents ──
  if (provider === 'lemonsqueezy') {
    return centsToUsd(object.amount ?? object.price ?? object.charged_amount ?? object.total ?? object.total_usd ?? attributes.total ?? attributes.total_usd ?? payload.price ?? payload.amount);
  }
  if (provider === 'whop') {
    // Whop Payment resource (docs.whop.com/api-reference/payments/payment):
    // amounts are DECIMAL in the payment's currency (NOT cents).
    //   settlement_amount = total charged to the customer (incl. tax, after discounts)
    //   usd_total / total  = creator-facing totals (excl. buyer fees)
    //   refunded_amount    = present on refund events
    return firstNumber(
      data.settlement_amount, data.usd_total, data.total, data.amount_after_fees, data.subtotal,
      data.refunded_amount, data.amount,
      object.settlement_amount, object.usd_total, object.total,
    );
  }

  // ── CRM: deal / opportunity value ──
  if (provider === 'close') {
    // Close stores ALL monetary amounts in CENTS (verified: value 100000 = $1,000).
    // The opportunity object is at payload.event.data.
    const closeData = asRecord(event.data);
    return centsToUsd(closeData.value ?? object.value ?? resource.value);
  }
  if (provider === 'hubspot') {
    // HubSpot deal amount arrives as the `amount` property (string DOLLARS, e.g.
    // "1500.00", NOT cents). After array-merge it lives under properties.amount.
    const props = asRecord(payload.properties ?? object.properties);
    return firstNumber(props.amount, props.deal_amount, props.deal_value, object.amount);
  }
  if (provider === 'activecampaign') {
    // ActiveCampaign deal[value] is in CENTS (Deals API stores 45600 = $456.00).
    // Form-encoded deal[value] expands to payload.deal.value.
    const deal = asRecord(payload.deal ?? object.deal);
    return centsToUsd(deal.value);
  }
  if (provider === 'kit' || provider === 'convertkit') {
    // Kit purchase webhook is FLAT; total/subtotal are DECIMAL (dollars-style),
    // NOT cents — do not divide by 100.
    return firstNumber(payload.total, payload.subtotal, object.total, object.subtotal);
  }
  if (provider === 'pipedrive') {
    return firstNumber(object.value, object.deal_value, object.weighted_value, object.amount);
  }
  if (provider === 'salesforce') {
    // Salesforce Opportunity.Amount is in WHOLE currency units (dollars, decimal),
    // NOT cents. Outbound Messages are SOAP/XML; this path handles CDC/middleware
    // JSON where record fields are flat (payload.Amount) or nested under .payload.
    return firstNumber(payload.Amount, payload.amount, nested.Amount, data.Amount, object.Amount, object.amount, resource.Amount, resource.amount);
  }
  if (provider === 'gohighlevel') {
    // GHL amounts are in MAJOR units (dollars, decimal), NOT cents.
    //   OrderStatusUpdate/OrderCreate → `amount`
    //   OpportunityStatusUpdate       → `monetaryValue`
    return firstNumber(payload.amount, payload.monetaryValue, object.amount, object.monetaryValue, resource.amount);
  }

  // ── Course / community ──
  if (provider === 'teachable') {
    // Teachable money fields (under `object`): documented fields are decimal in
    // the store currency. Prefer net_charge_usd (explicitly USD), then the
    // documented Sale/Transaction decimals. The embedded Stripe block
    // object.data.amount is in CENTS (Stripe convention) — only used as a fallback.
    const flat = firstNumber(object.net_charge_usd, object.final_price, object.price, object.net_charge);
    if (flat != null) return flat;
    const topLevel = firstNumber(payload.amount, payload.total_amount, payload.price, payload.revenue, payload.net_charge_usd, payload.final_price);
    if (topLevel != null) return topLevel;
    return centsToUsd(asRecord(object.data).amount);
  }
  if (provider === 'kajabi') {
    // Kajabi reports monetary amounts in the currency's SMALLEST unit (cents):
    // payment_transaction.amount_paid / subtotal. Check those first so a real
    // payload (e.g. amount_paid: 49700 → $497.00) is never mis-read as dollars.
    // Only if no payment_transaction is present do we fall back to flat fields.
    const cents = centsToUsd(paymentTx.amount_paid ?? paymentTx.subtotal ?? nested.amount_paid ?? nested.subtotal);
    if (cents != null) return cents;
    return firstNumber(object.price, object.revenue, object.amount, object.total, data.price, data.amount, payload.price, payload.amount, nested.price, nested.amount, nested.total);
  }
  if (['teachable', 'kajabi', 'thinkific', 'podia', 'skool'].includes(provider)) {
    const flat = firstNumber(object.price, object.revenue, object.amount, object.total, object.purchase?.amount, data.price, data.revenue, data.amount, payload.price, payload.revenue, payload.amount, nested.price, nested.revenue, nested.amount, nested.total);
    if (flat != null) return flat;
    // Kajabi reports payment_transaction amounts in the currency's smallest unit (cents).
    return centsToUsd(paymentTx.amount_paid ?? paymentTx.subtotal ?? nested.amount_paid ?? nested.subtotal);
  }
  if (provider === 'clickfunnels') {
    // ClickFunnels 2.0: total_amount is a DECIMAL STRING in dollars (e.g. "396.00"),
    // NOT cents and NOT a `total` key. firstNumber() coerces the string.
    return firstNumber(data.total_amount, object.total_amount, data.amount, object.amount, object.total, resource.amount);
  }

  // ── Bookings ──
  if (['calendly', 'cal', 'acuity'].includes(provider)) {
    return firstNumber(object.price, object.amount, object.payment?.amount, event.price, invitee?.payment?.amount);
  }
  if (provider === 'iclosed') {
    return firstNumber(object.deal_value, object.revenue, object.amount, resource.revenue, resource.amount);
  }

  // ── Webinars ──
  if (provider === 'webinarjam') {
    return firstNumber(object.purchase?.amount, object.price, object.amount, payload.amount);
  }
  if (['zoom', 'demio'].includes(provider)) {
    return firstNumber(object.price, object.amount, object.registration?.price, resource.price, resource.amount);
  }

  // ── Forms ──
  if (['tally', 'typeform', 'jotform'].includes(provider)) {
    return firstNumber(object.payment?.amount, object.price, object.amount, payload.amount, resource.amount);
  }

  // ── Generic fallback: flat amounts first, nested after, cents as last resort ──
  const flat = firstNumber(
    payload.revenueUsd, payload.revenue_usd, payload.revenue, payload.revenue_amount,
    payload.amountUsd, payload.amount_usd, payload.total, payload.total_amount,
    payload.price,
    object.revenueUsd, object.revenue_usd, object.revenue, object.revenue_amount,
    object.amountUsd, object.amount_usd, object.total, object.total_amount, object.price,
    resource.revenueUsd, resource.revenue_usd, resource.amount, resource.price,
    customData.revenueUsd, customData.revenue_usd, customData.amount, customData.price,
    passthrough.revenueUsd, passthrough.revenue_usd, passthrough.amount, passthrough.price,
    attributes.revenueUsd, attributes.revenue_usd, attributes.amount, attributes.price, attributes.total,
    data.total_amount, data.amount_total, data.revenue,
  );
  if (flat != null) return flat;

  // Try cents as fallback for unknown payment providers.
  const cents = centsToUsd(object.amount_total ?? object.amount ?? object.amount_paid ?? object.total ?? data.amount_total ?? payload.amount_total);
  if (cents != null) return cents;

  // No documented amount field matched. Return undefined rather than guess —
  // every supported provider has an explicit revenue mapping above.
  return undefined;
}

export function mapWebhookPayload(provider: WebhookProvider, rawPayload: unknown): CanonicalWebhookConversion | null {
  if (Array.isArray(rawPayload)) {
    // HubSpot delivers a batch of single-property events (each carries one
    // propertyName/propertyValue). Merge events that share an objectId into one
    // synthetic record with a `properties` map, so a deal's amount + its
    // t1o1_smart_link_id (which arrive as SEPARATE propertyChange events for the
    // same deal) attribute together. Events for different objects stay separate.
    if (provider === 'hubspot') {
      const byObject = new Map<string, Record<string, any>>();
      for (const ev of rawPayload) {
        const rec = asRecord(ev);
        const oid = firstString(rec.objectId, rec.objectid) ?? `idx_${byObject.size}`;
        const merged = byObject.get(oid) ?? { ...rec, properties: { ...asRecord(rec.properties) } };
        const pn = firstString(rec.propertyName);
        if (pn) merged.properties[pn] = rec.propertyValue;
        merged.subscriptionType = merged.subscriptionType ?? rec.subscriptionType;
        byObject.set(oid, merged);
      }
      for (const merged of byObject.values()) {
        const mapped = mapWebhookPayload('hubspot', merged);
        if (mapped) return mapped;
      }
      return null;
    }
    // Other providers: map the first array element that yields attribution.
    for (const item of rawPayload) {
      const mapped = mapWebhookPayload(provider, item);
      if (mapped) return mapped;
    }
    return null;
  }
  const payload = asRecord(rawPayload);
  const { data, object, metadata, customFields, customer, member, contact, invitee, resource, event, formResponse, customData, passthrough, attributes, nested, tallyFields } = flattenCandidates(payload);
  let providerEventType = firstString(payload.type, payload.event, payload.event_type, payload.eventType, payload.subscriptionType, data.type, data.event_type, data.eventType, object.type, resource.type, metadata.event_name) ?? 'webhook.received';

  // Close wraps events as { event: { object_type, action, data } } — there's no
  // single dotted type string, so build one: `${object_type}.${action}`.
  if (provider === 'close') {
    const ot = firstString(event.object_type, payload.object_type);
    const act = firstString(event.action, payload.action);
    if (ot) providerEventType = act ? `${ot}.${act}` : ot;
  }
  // Salesforce CDC nests the change type in ChangeEventHeader.changeType and the
  // entity in entityName; synthesize an `${entityName}.${changeType}` string.
  if (provider === 'salesforce') {
    const header = asRecord(asRecord(nested).ChangeEventHeader ?? payload.ChangeEventHeader);
    const entity = firstString(header.entityName, payload.entityName);
    if (entity) providerEventType = `${entity}.${firstString(header.changeType) ?? 'change'}`.toLowerCase();
  }
  // Kit's purchase webhook delivery payload carries NO event-type field (the event
  // name is set at subscription time, not in the body). Detect it by its shape:
  // a flat payload with transaction_id + total/products is purchase.purchase_create.
  // Subscriber events arrive wrapped under { subscriber: {...} }.
  if ((provider === 'kit' || provider === 'convertkit') && providerEventType === 'webhook.received') {
    if (payload.transaction_id != null || payload.products != null || payload.total != null) {
      providerEventType = 'purchase.purchase_create';
    } else if (payload.subscriber != null) {
      providerEventType = 'subscriber.event';
    }
  }

  let smartLinkId = pickAttributionField('t1o1_smart_link_id', payload) ?? pickAttributionField('smartLinkId', payload);

  // Salesforce custom fields carry a `__c` suffix and preserve label casing
  // (e.g. `T1o1_Smart_Link_Id__c`). Resolve our t1o1_* keys case-insensitively,
  // tolerating that suffix, by scanning the flat record fields.
  if (provider === 'salesforce') {
    const sfFields = { ...asRecord(nested), ...data, ...object, ...payload };
    const findSf = (want: string) => {
      const target = want.toLowerCase();
      for (const [k, v] of Object.entries(sfFields)) {
        const norm = k.toLowerCase().replace(/__c$/, '');
        if (norm === target && v != null && typeof v !== 'object') return String(v);
      }
      return undefined;
    };
    smartLinkId = smartLinkId ?? findSf('t1o1_smart_link_id');
  }

  // Stripe convenience mapping: client_reference_id -> t1o1_smart_link_id
  if (!smartLinkId && provider === 'stripe') {
    smartLinkId = firstString(object.client_reference_id, payload.client_reference_id);
  }

  const contentId = pickAttributionField('t1o1_content_id', payload) ?? pickAttributionField('contentId', payload);

  // Booking/payment providers (Calendly, Kajabi, …) carry the SmartLink id in a
  // platform-native passthrough rather than a t1o1_* key. Fall back to those.
  if (!smartLinkId) {
    smartLinkId = pickAttributionField('salesforce_uuid', payload) ?? pickAttributionField('utm_content', payload);
  }

  // Cal.com (and similar) put the guest under an attendees[] array.
  const attendees = (Array.isArray(nested.attendees) ? nested.attendees
    : Array.isArray(object.attendees) ? object.attendees
    : Array.isArray(payload.attendees) ? payload.attendees
    : []) as unknown[];
  const attendeeEmail = firstString(...attendees.map((a) => asRecord(a).email));

  // Close stores emails on contacts as data.contacts[].emails[] = { type, email }.
  // On a lead webhook the contacts are embedded; on a contact webhook data.emails[]
  // is at the top of the object. Opportunity webhooks carry only contact_id (no email).
  const closeData = provider === 'close' ? asRecord(event.data) : {};
  const closeContacts = Array.isArray(closeData.contacts) ? closeData.contacts : [];
  const closeEmail = firstString(
    ...closeContacts.flatMap((ct) => (Array.isArray(asRecord(ct).emails) ? asRecord(ct).emails : []).map((e: unknown) => asRecord(e).email)),
    ...(Array.isArray(closeData.emails) ? closeData.emails.map((e: unknown) => asRecord(e).email) : []),
  );

  // GoHighLevel: OrderStatusUpdate nests buyer email under contactSnapshot.email;
  // ContactCreate has it flat at top-level `email` (already covered by payload.email).
  const ghlEmail = provider === 'gohighlevel'
    ? firstString(asRecord(payload.contactSnapshot).email, asRecord(object.contactSnapshot).email)
    : undefined;

  // ClickFunnels 2.0: buyer email lives at data.contact.email_address.
  const cfEmail = provider === 'clickfunnels'
    ? firstString(asRecord(data.contact).email_address, asRecord(object.contact).email_address)
    : undefined;

  // Kit (ConvertKit): subscriber events wrap as { subscriber: { email_address } };
  // purchase events are FLAT with a top-level email_address.
  const kitEmail = (provider === 'kit' || provider === 'convertkit')
    ? firstString(payload.email_address, asRecord(payload.subscriber).email_address, object.email_address)
    : undefined;

  // Teachable: { type, object } — buyer email at object.user.email (Sale/Transaction/
  // Enrollment), with object.sale.user.email and the Stripe block as fallbacks.
  const teachableEmail = provider === 'teachable'
    ? firstString(asRecord(object.user).email, asRecord(asRecord(object.sale).user).email, asRecord(asRecord(object.data).billing_details).email)
    : undefined;

  // HubSpot: the email property arrives as its own propertyChange event; after the
  // array-merge it lives at properties.email.
  const hubspotEmail = provider === 'hubspot'
    ? firstString(asRecord(payload.properties).email, asRecord(object.properties).email)
    : undefined;

  // ActiveCampaign (form-encoded → expanded): subscribe → contact[email]
  // (contact.email, already covered); deals → deal[contact_email].
  const acEmail = provider === 'activecampaign'
    ? firstString(asRecord(payload.deal).contact_email, asRecord(object.deal).contact_email)
    : undefined;

  const email =
    firstString(
      payload.email,
      payload.user_email,
      nested.email,
      attendeeEmail,
      closeEmail,
      ghlEmail,
      cfEmail,
      kitEmail,
      teachableEmail,
      hubspotEmail,
      acEmail,
      object.email,
      object.customer_email,
      object.receipt_email,
      object.customer_details?.email,
      object.billing_details?.email,
      customer.email,
      member.email,
      contact.email,
      invitee.email,
      resource.email,
      formResponse.email,
      findAnswerValueByField(formResponse.answers, ['email']),
      customData.email,
      passthrough.email,
      // Whop Payment resource: user object is nested under data.user
      asRecord(data.user).email,
      data.email,
      data.customer_email,
      customFields.email,
      attributes.user_email,
      attributes.email,
      tallyFields.email,
    );

  const phone = normalizePhoneToE164(firstString(
    payload.phone,
    payload.phone_number,
    payload.phoneNumber,
    nested.phone,
    nested.phone_number,
    object.phone,
    object.phone_number,
    customer.phone,
    member.phone,
    contact.phone,
    resource.phone,
    customData.phone,
    passthrough.phone,
    data.phone,
    data.phone_number,
    customFields.phone,
    attributes.phone,
  ));

  if (!smartLinkId && !contentId && !email && !phone) {
    return null;
  }

  // Negate revenue for refunds
  let revenueUsd = pickRevenueUsd(provider, payload);
  let eventType = inferEventType(provider, providerEventType);

  // Whop: membership.deactivated is a lifecycle event (failed payment, cancellation,
  // leaving) — not a purchase or refund we want to attribute.
  if (provider === 'whop' && providerEventType === 'membership.deactivated') {
    return null;
  }

  // Close: an opportunity is only revenue once WON (data.status_type === 'won').
  // Open/lost opportunities and pure status changes that aren't a win must not be
  // attributed as purchases. Non-opportunity events (lead/contact/call) pass through.
  if (provider === 'close' && eventType === 'purchase') {
    const statusType = firstString(closeData.status_type, object.status_type);
    if (statusType && statusType.toLowerCase() !== 'won') {
      return null; // open or lost — not a sale
    }
    // If status_type is absent (non-opportunity object reached this branch), keep
    // as purchase only when a value is present; otherwise it's not a sale.
    if (!statusType && revenueUsd == null) {
      return null;
    }
  }

  // GoHighLevel: OpportunityStatusUpdate is only a sale when status === 'won'.
  // Order events are already purchases regardless (payment happened).
  if (provider === 'gohighlevel' && providerEventType.toLowerCase().includes('opportunity')) {
    const status = firstString(payload.status, object.status);
    if (status && status.toLowerCase() !== 'won') {
      return null;
    }
  }

  // Salesforce: an OpportunityChangeEvent is only a sale when the deal is won.
  // Check IsWon (boolean) first, then StageName containing 'won' (label is
  // org-customizable but 'Closed Won' is the convention).
  if (provider === 'salesforce' && eventType === 'purchase') {
    const isWon = nested.IsWon ?? data.IsWon ?? payload.IsWon ?? object.IsWon;
    const stage = firstString(nested.StageName, data.StageName, payload.StageName, object.StageName);
    const won = isWon === true || String(isWon).toLowerCase() === 'true' || (stage != null && stage.toLowerCase().includes('won'));
    if (!won) {
      return null;
    }
  }

  // ActiveCampaign: a deal is only revenue once WON. deal[status] is 0=open,
  // 1=won, 2=lost. Only status 1 (or a 'won' label) counts as a purchase.
  if (provider === 'activecampaign' && eventType === 'purchase') {
    const status = firstString(asRecord(payload.deal).status, asRecord(object.deal).status);
    if (status != null && status !== '1' && status.toLowerCase() !== 'won') {
      return null;
    }
  }

  // Gumroad has no event-type field — sale/refund/subscription pings are all
  // flat form-encoded POSTs distinguished by boolean/marker fields (per the
  // Gumroad Ping + resource-subscription docs):
  //   • refunded / dispute (not won)        → refund (negate revenue)
  //   • cancellation / ended / downgrade    → subscription churn, NOT a sale
  //   • everything else (incl. recurring)   → purchase
  if (provider === 'gumroad') {    const truthy = (v: unknown) => v === true || String(v).toLowerCase() === 'true';
    const isRefund = truthy(payload.refunded) || (truthy(payload.disputed) && !truthy(payload.dispute_won));
    const isChurn =
      truthy(payload.cancelled) ||
      payload.ended_reason != null ||
      payload.ended_at != null ||
      payload.restarted_at != null ||
      payload.type === 'downgrade';
    if (isRefund) {
      eventType = 'refund';
    } else if (isChurn) {
      // Lifecycle event, not a purchase — don't attribute revenue to it.
      return null;
    }
  }

  if (eventType === 'refund' && revenueUsd != null) {
    revenueUsd = -Math.abs(revenueUsd);
  }

  return {
    provider,
    providerEventType,
    eventType,
    externalId: firstString(payload.id, payload.externalId, payload.external_id, object.id, object.customer, customer.id, event.id, resource.id),
    email: email?.toLowerCase(),
    phone: phone ?? undefined,
    visitorId: pickAttributionField('t1o1_visitor_id', payload) ?? pickAttributionField('visitorId', payload),
    sessionId: pickAttributionField('t1o1_session_id', payload) ?? pickAttributionField('sessionId', payload),
    smartLinkId,
    contentId,
    workspaceSlug: pickAttributionField('t1o1_workspace_slug', payload) ?? pickAttributionField('workspaceSlug', payload),
    revenueUsd,
    currency: normalizeCurrency(
      payload.currency ?? object.currency ?? metadata.currency ??
      asRecord(payload.deal).currency ?? data.currency, // ActiveCampaign deal[currency], CDC/data
    ),
    occurredAt: parseDate(
      payload.created ?? payload.created_at ?? payload.occurredAt ?? payload.date_time ??
      payload.transaction_time ?? object.created ?? object.created_at ?? resource.created_at,
    ),
    metadata: payload,
  };
}

export async function captureWebhookConversion(input: CaptureWebhookConversionInput) {
  const mapped = mapWebhookPayload(input.provider, input.payload);
  if (!mapped) return null;

  // Try smartLinkId first, fall back to contentId. Explicit Track1on1 IDs are
  // only trusted after resolving inside the current workspace; otherwise a
  // webhook posted to one tenant could carry another tenant's IDs and produce a
  // misleading API response, even if the FK-backed attribution touch is blocked.
  const link = mapped.smartLinkId
    ? await prisma.smartLink.findFirst({
        where: { id: mapped.smartLinkId, workspaceId: input.workspaceId },
        include: { content: true },
      })
    : null;

  const content = !link && mapped.contentId
    ? await prisma.content.findFirst({
        where: { id: mapped.contentId, workspaceId: input.workspaceId },
      })
    : null;

  const contentId = link?.contentId ?? content?.id;
  const rawPlatform = (link?.content?.platform ?? content?.platform ?? 'CUSTOM') as string;
  const trustedMapped: CanonicalWebhookConversion = {
    ...mapped,
    smartLinkId: link?.id,
    contentId,
  };

  return persistConversion(input, trustedMapped, contentId, rawPlatform.toUpperCase() as PlatformType, link?.id);
}

type MaterializedConversionTouch = {
  contentId?: string;
  keywordId?: string;
  platform: PlatformType;
  touchedAt: Date;
  touchSequence: number;
};

function isUuid(value: string | null | undefined) {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value));
}

function normalizeLatestTouch(
  touch: Awaited<ReturnType<typeof getLatestVisitorAttributionTouch>> | null,
): VisitorAttributionTouch | null {
  return touch
    ? {
        content_id: touch.content_id,
        smart_link_id: touch.smart_link_id,
        platform: touch.platform,
        event_type: 'click',
        keyword: null,
        video_id: touch.video_id,
        timestamp_sec: touch.timestamp_sec,
        occurred_at: touch.occurred_at,
      }
    : null;
}

async function getIdentityVisitorIds(workspaceId: string, visitorId: string) {
  const visitor = await prisma.visitor.findFirst({
    where: { id: visitorId, workspaceId },
    select: {
      id: true,
      mergedVisitors: { select: { id: true } },
    },
  });
  if (!visitor) return [visitorId];
  return [visitor.id, ...visitor.mergedVisitors.map((merged) => merged.id)];
}

async function materializeConversionTouches(params: {
  workspaceId: string;
  visitorId: string;
  conversionAt: Date;
  fallbackContentId?: string;
  fallbackPlatform: PlatformType;
}): Promise<{
  touches: MaterializedConversionTouch[];
  latestTouch: VisitorAttributionTouch | null;
}> {
  let rawTouches: VisitorAttributionTouch[] = [];
  try {
    rawTouches = await getVisitorAttributionTouches({
      workspaceId: params.workspaceId,
      visitorId: params.visitorId,
      visitorIds: await getIdentityVisitorIds(params.workspaceId, params.visitorId),
      occurredBefore: params.conversionAt,
      lookbackDays: 90,
      limit: 200,
    });
  } catch (error) {
    console.warn('Visitor attribution touch history lookup failed:', error);
  }

  let latestTouch: VisitorAttributionTouch | null = rawTouches[rawTouches.length - 1] ?? null;
  if (!latestTouch) {
    try {
      const fallbackTouch = normalizeLatestTouch(await getLatestVisitorAttributionTouch(params.workspaceId, params.visitorId, 90));
      latestTouch = fallbackTouch;
      rawTouches = fallbackTouch ? [fallbackTouch] : [];
    } catch (error) {
      console.warn('Visitor attribution touch lookup failed:', error);
    }
  }

  const smartLinkIds = Array.from(new Set(rawTouches.map((touch) => touch.smart_link_id).filter(isUuid))) as string[];
  const contentIds = Array.from(new Set([
    ...rawTouches.map((touch) => touch.content_id).filter(isUuid),
    params.fallbackContentId,
  ].filter(isUuid))) as string[];
  const keywords = Array.from(new Set(rawTouches.map((touch) => touch.keyword?.trim().toLowerCase()).filter(Boolean))) as string[];

  const [links, contents, dmKeywords] = await Promise.all([
    smartLinkIds.length
      ? prisma.smartLink.findMany({
          where: { id: { in: smartLinkIds }, workspaceId: params.workspaceId },
          select: { id: true, contentId: true, content: { select: { platform: true } } },
        })
      : Promise.resolve([]),
    contentIds.length
      ? prisma.content.findMany({
          where: { id: { in: contentIds }, workspaceId: params.workspaceId },
          select: { id: true, platform: true },
        })
      : Promise.resolve([]),
    keywords.length
      ? prisma.dMKeyword.findMany({
          where: {
            keyword: { in: keywords },
            campaign: { workspaceId: params.workspaceId },
          },
          select: { id: true, keyword: true, campaign: { select: { platform: true } } },
        })
      : Promise.resolve([]),
  ]);

  const linkById = new Map(links.map((link) => [link.id, link]));
  const contentById = new Map(contents.map((content) => [content.id, content]));
  const keywordByValue = new Map(dmKeywords.map((keyword) => [keyword.keyword.toLowerCase(), keyword]));
  const touches: MaterializedConversionTouch[] = [];
  const seen = new Set<string>();

  for (const rawTouch of rawTouches) {
    const link = rawTouch.smart_link_id ? linkById.get(rawTouch.smart_link_id) : undefined;
    const rawContentId = rawTouch.content_id && contentById.has(rawTouch.content_id) ? rawTouch.content_id : undefined;
    const contentId = link?.contentId ?? rawContentId;
    const content = contentId ? contentById.get(contentId) : undefined;
    const keyword = rawTouch.keyword ? keywordByValue.get(rawTouch.keyword.toLowerCase()) : undefined;
    const platform = content?.platform ?? link?.content?.platform ?? keyword?.campaign.platform ?? toPlatformType(rawTouch.platform, params.fallbackPlatform);

    if (!contentId && !keyword?.id) continue;

    const touchedAt = new Date(rawTouch.occurred_at);
    const normalizedTouchedAt = Number.isNaN(touchedAt.getTime()) ? params.conversionAt : touchedAt;
    const dedupeKey = `${contentId ?? ''}:${keyword?.id ?? ''}:${platform}:${Math.floor(normalizedTouchedAt.getTime() / 1000)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    touches.push({
      contentId,
      keywordId: keyword?.id,
      platform,
      touchedAt: normalizedTouchedAt,
      touchSequence: touches.length + 1,
    });
  }

  if (touches.length === 0 && params.fallbackContentId) {
    const content = contentById.get(params.fallbackContentId);
    touches.push({
      contentId: params.fallbackContentId,
      platform: content?.platform ?? params.fallbackPlatform,
      touchedAt: params.conversionAt,
      touchSequence: 1,
    });
  }

  return { touches, latestTouch };
}

async function persistConversion(
  input: CaptureWebhookConversionInput,
  mapped: CanonicalWebhookConversion,
  contentId: string | undefined,
  platform: PlatformType,
  linkId?: string,
) {
  const primaryIdentities: IdentityInput[] = [];
  if (mapped.visitorId) primaryIdentities.push({ type: 'COOKIE', value: mapped.visitorId });
  if (mapped.email) primaryIdentities.push({ type: 'EMAIL', value: mapped.email });
  if (input.provider === 'stripe' && mapped.externalId) primaryIdentities.push({ type: 'STRIPE_CUST_ID', value: mapped.externalId });

  let visitorId: string;
  if (primaryIdentities.length > 0) {
    visitorId = await resolveIdentity(input.workspaceId, primaryIdentities);
    if (mapped.phone) {
      await resolveIdentity(input.workspaceId, [
        { type: 'COOKIE', value: visitorId },
        { type: 'PHONE', value: mapped.phone },
      ]);
    }
  } else if (mapped.phone) {
    visitorId = await resolveIdentity(input.workspaceId, [{ type: 'PHONE', value: mapped.phone }]);
  } else {
    visitorId = await resolveIdentity(input.workspaceId, [{ type: 'COOKIE', value: `webhook:${input.provider}:${mapped.externalId ?? crypto.randomUUID()}` }]);
  }
  let resolvedContentId = contentId;
  let resolvedPlatform = platform;
  let resolvedLinkId = linkId;

  let latestTouch: VisitorAttributionTouch | null = null;
  try {
    latestTouch = normalizeLatestTouch(await getLatestVisitorAttributionTouch(input.workspaceId, visitorId, 90));
  } catch (error) {
    console.warn('Visitor attribution touch lookup failed:', error);
  }

  if (!resolvedContentId && !resolvedLinkId && latestTouch) {
    if (latestTouch.smart_link_id) resolvedLinkId = latestTouch.smart_link_id;
    if (latestTouch.content_id) resolvedContentId = latestTouch.content_id;
    if (latestTouch.platform) resolvedPlatform = toPlatformType(latestTouch.platform, resolvedPlatform);
  }

  if (resolvedLinkId && !resolvedContentId) {
    const link = await prisma.smartLink.findFirst({
      where: { id: resolvedLinkId, workspaceId: input.workspaceId },
      include: { content: true },
    });
    if (link?.contentId) resolvedContentId = link.contentId;
    if (link?.content?.platform) resolvedPlatform = link.content.platform;
  }

  if (resolvedContentId) {
    const content = await prisma.content.findFirst({
      where: { id: resolvedContentId, workspaceId: input.workspaceId },
      select: { platform: true },
    });
    if (content?.platform) resolvedPlatform = content.platform;
  }

  const materialized = await materializeConversionTouches({
    workspaceId: input.workspaceId,
    visitorId,
    conversionAt: mapped.occurredAt,
    fallbackContentId: resolvedContentId,
    fallbackPlatform: resolvedPlatform,
  });
  latestTouch = materialized.latestTouch ?? latestTouch;

  if (latestTouch) {
    if (!resolvedLinkId && latestTouch.smart_link_id) resolvedLinkId = latestTouch.smart_link_id;
    if (!resolvedContentId && latestTouch.content_id) resolvedContentId = latestTouch.content_id;
    if (latestTouch.platform) resolvedPlatform = toPlatformType(latestTouch.platform, resolvedPlatform);
  }

  if (resolvedLinkId && !resolvedContentId) {
    const link = await prisma.smartLink.findFirst({
      where: { id: resolvedLinkId, workspaceId: input.workspaceId },
      include: { content: true },
    });
    if (link?.contentId) resolvedContentId = link.contentId;
    if (link?.content?.platform) resolvedPlatform = link.content.platform;
  }

  if (resolvedContentId) {
    const content = await prisma.content.findFirst({
      where: { id: resolvedContentId, workspaceId: input.workspaceId },
      select: { platform: true },
    });
    if (content?.platform) resolvedPlatform = content.platform;
  }

  const journey = await prisma.journey.findFirst({
    where: { visitorId },
    orderBy: { createdAt: 'asc' },
  }) ?? await prisma.journey.create({ data: { visitorId } });

  let conversion;
  try {
    conversion = await prisma.conversion.create({
      data: {
        journeyId: journey.id,
        externalEventId: input.externalEventId,
        eventType: mapped.eventType,
        sourceProvider: input.provider,
        revenueUsd: mapped.revenueUsd != null ? mapped.revenueUsd.toString() : null,
        currency: mapped.currency,
        occurredAt: mapped.occurredAt,
        touches: materialized.touches.length > 0
          ? {
              create: materialized.touches.map((touch) => ({
                contentId: touch.contentId,
                keywordId: touch.keywordId,
                platform: touch.platform,
                touchedAt: touch.touchedAt,
                touchSequence: touch.touchSequence,
              })),
            }
          : undefined,
      },
      include: { touches: true },
    });
  } catch (error) {
    // Two concurrent deliveries of the same provider event can both pass the
    // upfront externalEventId duplicate check and race here. The loser hits the
    // unique constraint — that's just a duplicate, not a failure, so swallow it
    // (a 500 would put the provider into a retry loop).
    if (
      input.externalEventId &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return null;
    }
    throw error;
  }

  const analyticsEvent = buildCanonicalJourneyEvent({
    workspaceId: input.workspaceId,
    visitorId,
    sessionId: mapped.sessionId ?? crypto.randomUUID(),
    journeyId: journey.id,
    contentId: resolvedContentId,
    smartLinkId: resolvedLinkId,
    eventType: mapped.eventType,
    platform: resolvedPlatform.toLowerCase(),
    // Stamp the originating YouTube moment so the timestamp heatmap can credit
    // this revenue to the exact second the buyer clicked from.
    videoId: resolvedPlatform === 'YOUTUBE' ? (latestTouch?.video_id ?? undefined) : undefined,
    timestampSec: resolvedPlatform === 'YOUTUBE' ? (latestTouch?.timestamp_sec ?? undefined) : undefined,
    revenueUsd: mapped.revenueUsd,
    currency: mapped.currency,
    userAgent: input.userAgent,
    country: input.country,
    provider: input.provider,
    providerEventId: input.externalEventId ?? mapped.externalId,
    metadata: mapped.metadata,
    occurredAt: mapped.occurredAt,
  });

  return { mapped, conversion, visitorId, journeyId: journey.id, analyticsEvent };
}
