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

  const response = await fetch(`${STRIPE_API}${path}`, {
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

export function stripePublishableKey(): string | null {
  return process.env.STRIPE_PUBLISHABLE_KEY || null;
}

/** Holds placed for each concierge request: requestId → Stripe PaymentIntent. */
const holdsByRequest = new Map<string, { paymentIntentId: string; amount: number }>();

export function recordHold(requestId: string, paymentIntentId: string, amount: number): void {
  holdsByRequest.set(requestId, { paymentIntentId, amount });
}

export function holdFor(requestId: string): { paymentIntentId: string; amount: number } | undefined {
  return holdsByRequest.get(requestId);
}

export function clearHold(requestId: string): void {
  holdsByRequest.delete(requestId);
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
