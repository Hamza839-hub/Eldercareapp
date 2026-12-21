import { db } from '../db.js';
import { HttpError } from '../http.js';

/**
 * Stripe card holds and captures, called through the Stripe REST API.
 *
 * Enabled only when STRIPE_SECRET_KEY is set. Use a test key (sk_test_...) while
 * developing: test cards such as pm_card_visa never move real money.
 */

const STRIPE_API = 'https://api.stripe.com/v1';

export interface StripeHold {
  id: string;
  amount: number;
  status: string;
}

export function stripeEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function stripeMode(): 'live' | 'test' | null {
  const key = process.env.STRIPE_SECRET_KEY ?? '';
  if (key.startsWith('sk_live_')) return 'live';
  if (key.startsWith('sk_test_')) return 'test';
  return null;
}

/** Dollars to the smallest currency unit, rounded to avoid float drift. */
export function toCents(dollars: number): number {
  return Math.round(dollars * 100);
}

async function stripeRequest<T>(
  method: 'POST' | 'GET',
  path: string,
  params: Record<string, string>,
  idempotencyKey?: string,
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

  const query = method === 'GET' && Object.keys(params).length ? `?${new URLSearchParams(params)}` : '';
  const response = await fetch(`${STRIPE_API}${path}${query}`, {
    method,
    headers,
    body: method === 'POST' ? new URLSearchParams(params) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
  } & T;
  if (response.status === 401) {
    throw new HttpError(502, 'The payment service key is invalid. Check STRIPE_SECRET_KEY on the server.');
  }
  if (!response.ok) {
    throw new HttpError(402, payload.error?.message ?? 'Stripe declined the request');
  }
  return payload;
}

/**
 * Authorise (but do not capture) the estimated amount on a card.
 * The card is charged only when captureHold() runs with the final receipt total.
 */
export async function createManualHold(input: {
  amount: number;
  paymentMethodId: string;
  requestId: string;
}): Promise<StripeHold> {
  const intent = await stripeRequest<{ id: string; status: string; amount: number }>(
    'POST',
    '/payment_intents',
    {
      amount: String(toCents(input.amount)),
      currency: 'usd',
      capture_method: 'manual',
      confirm: 'true',
      payment_method: input.paymentMethodId,
      'payment_method_types[0]': 'card',
      'metadata[requestId]': input.requestId,
    },
    `hold-${input.requestId}-${toCents(input.amount)}`,
  );
  if (intent.status !== 'requires_capture') {
    throw new HttpError(402, `The card needs more action before the hold can be placed (${intent.status})`);
  }
  return { id: intent.id, amount: intent.amount, status: intent.status };
}

/** Capture the exact receipt total. Stripe releases the rest of the hold automatically. */
export async function captureHold(paymentIntentId: string, amountDollars: number): Promise<{ id: string; status: string; amountReceived: number }> {
  const intent = await stripeRequest<{ id: string; status: string; amount_received: number }>(
    'POST',
    `/payment_intents/${encodeURIComponent(paymentIntentId)}/capture`,
    { amount_to_capture: String(toCents(amountDollars)) },
    `capture-${paymentIntentId}-${toCents(amountDollars)}`,
  );
  return { id: intent.id, status: intent.status, amountReceived: intent.amount_received };
}

/**
 * Creates a Stripe customer with a saved default card, the same as
 * POST /v1/customers with payment_method and invoice_settings[default_payment_method].
 * In test mode, pass pm_card_visa (or another Stripe test method) as paymentMethodId.
 */
export async function createCustomerWithPaymentMethod(input: {
  email: string;
  paymentMethodId: string;
  name?: string;
}): Promise<{ id: string; email: string | null; defaultPaymentMethod: string | null }> {
  const params: Record<string, string> = {
    email: input.email,
    payment_method: input.paymentMethodId,
    'invoice_settings[default_payment_method]': input.paymentMethodId,
  };
  if (input.name) params.name = input.name;
  const customer = await stripeRequest<{
    id: string;
    email: string | null;
    invoice_settings?: { default_payment_method: string | null };
  }>('POST', '/customers', params);
  return {
    id: customer.id,
    email: customer.email,
    defaultPaymentMethod: customer.invoice_settings?.default_payment_method ?? null,
  };
}

export function stripePublishableKey(): string | null {
  return process.env.STRIPE_PUBLISHABLE_KEY || null;
}

/** The hold placed for a request, from the database. */
export function recordHold(requestId: string, paymentIntentId: string, amount: number, sessionId?: string): void {
  db.holds = db.holds.filter((item) => item.requestId !== requestId);
  db.holds.push({ requestId, paymentIntentId, amount, ...(sessionId ? { sessionId } : {}), createdAt: new Date().toISOString() });
}

export function holdFor(requestId: string): { paymentIntentId: string; amount: number } | undefined {
  return db.holds.find((item) => item.requestId === requestId);
}

export function clearHold(requestId: string): void {
  db.holds = db.holds.filter((item) => item.requestId !== requestId);
}

/**
 * Creates a manual-capture PaymentIntent without confirming it. The browser-side Stripe.js
 * confirms it with the card, so card details never reach this server.
 */
export async function createHoldIntent(input: {
  amount: number;
  requestId: string;
}): Promise<{ id: string; clientSecret: string; amount: number }> {
  const intent = await stripeRequest<{ id: string; client_secret: string; amount: number }>(
    'POST',
    '/payment_intents',
    {
      amount: String(toCents(input.amount)),
      currency: 'usd',
      capture_method: 'manual',
      'payment_method_types[0]': 'card',
      'metadata[requestId]': input.requestId,
    },
    `intent-${input.requestId}-${toCents(input.amount)}`,
  );
  return { id: intent.id, clientSecret: intent.client_secret, amount: intent.amount };
}

/** Reads the PaymentIntent back from Stripe, so the server never trusts the client's word. */
export async function retrieveIntent(id: string): Promise<{ id: string; status: string; amount: number; metadata: Record<string, string> }> {
  return stripeRequest<{ id: string; status: string; amount: number; metadata: Record<string, string> }>(
    'GET',
    `/payment_intents/${encodeURIComponent(id)}`,
    {},
  );
}

export interface CheckoutSession {
  id: string;
  url: string | null;
  /** open: the customer has not finished. complete: they paid (a manual-capture session is complete once the card is held). expired: they ran out of time. */
  status: 'open' | 'complete' | 'expired';
  paymentStatus: string;
  amountTotal: number;
  metadata: Record<string, string>;
  paymentIntent: { id: string; status: string; amount: number } | null;
}

type RawSession = {
  id: string;
  url?: string | null;
  status: CheckoutSession['status'];
  payment_status: string;
  amount_total: number | null;
  metadata?: Record<string, string>;
  payment_intent?: string | { id: string; status: string; amount: number } | null;
};

const shapeSession = (raw: RawSession): CheckoutSession => ({
  id: raw.id,
  url: raw.url ?? null,
  status: raw.status,
  paymentStatus: raw.payment_status,
  amountTotal: raw.amount_total ?? 0,
  metadata: raw.metadata ?? {},
  paymentIntent: raw.payment_intent && typeof raw.payment_intent === 'object' ? { id: raw.payment_intent.id, status: raw.payment_intent.status, amount: raw.payment_intent.amount } : null,
});

/**
 * A Stripe Checkout page for one request. It authorises the amount on the card and holds it (manual capture): nothing is
 * charged until captureHold() runs with the final receipt total. The amount comes from the server, never from the client.
 */
export async function createCheckoutSession(input: {
  amount: number;
  requestId: string;
  title: string;
  customerEmail?: string;
  successUrl: string;
  cancelUrl: string;
}): Promise<CheckoutSession> {
  const params: Record<string, string> = {
    mode: 'payment',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(toCents(input.amount)),
    'line_items[0][price_data][product_data][name]': input.title.slice(0, 120) || 'ElderCare request',
    'line_items[0][price_data][product_data][description]': 'Held on your card now. You are charged the exact receipt total when the job is done; the rest is released.',
    'allowed_payment_method_types[0]': 'card',
    'payment_intent_data[capture_method]': 'manual',
    'payment_intent_data[metadata][requestId]': input.requestId,
    'metadata[requestId]': input.requestId,
    client_reference_id: input.requestId,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    // Stripe's minimum lifetime is 30 minutes.
    expires_at: String(Math.floor(Date.now() / 1000) + 31 * 60),
  };
  if (input.customerEmail) params.customer_email = input.customerEmail;
  return shapeSession(await stripeRequest<RawSession>('POST', '/checkout/sessions', params));
}

/** Reads a Checkout Session (with its PaymentIntent) back from Stripe, so the server never trusts the client's word. */
export async function retrieveCheckoutSession(id: string): Promise<CheckoutSession> {
  return shapeSession(await stripeRequest<RawSession>('GET', `/checkout/sessions/${encodeURIComponent(id)}`, { 'expand[]': 'payment_intent' }));
}

/** Voids a hold that was never captured. The money on the card is released. */
export async function cancelHold(paymentIntentId: string): Promise<void> {
  await stripeRequest('POST', `/payment_intents/${encodeURIComponent(paymentIntentId)}/cancel`, {}, `void-${paymentIntentId}`);
}
