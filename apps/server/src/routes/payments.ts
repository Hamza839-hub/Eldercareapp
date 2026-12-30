import { Router, type Request } from 'express';
import type { ConciergeRequest } from '@eldercare/shared';
import { db } from '../db.js';
import { HttpError, route } from '../http.js';
import { store } from '../store.js';
import { assertRequestAccess, visibleState } from '../auth/access.js';
import { assertCanPay } from '../auth/circle.js';
import {
  cancelHold,
  captureHold,
  clearHold,
  createCheckoutSession,
  createCustomerWithPaymentMethod,
  createHoldIntent,
  createManualHold,
  holdFor,
  recordHold,
  retrieveCheckoutSession,
  stripeEnabled,
  stripeMode,
  stripePublishableKey,
  toCents,
} from '../integrations/stripe.js';
import { dispatchOrder } from './order.js';
import { approveBill, assertBillPayer, markPaid } from './bills.js';
import { sendPush } from '../integrations/push.js';

export const paymentsRouter = Router();

/** Seniors and caregivers only pay their own requests by card; the hold and capture tools stay with payers. */
paymentsRouter.use((req, _res, next) => {
  const payerOnly = ['/customer', '/intent', '/hold', '/capture', '/ledger'].includes(req.path);
  if (payerOnly && (req.user?.role === 'senior' || req.user?.role === 'caregiver')) return next(new HttpError(403, 'Your account cannot perform this action'));
  next();
});

/**
 * The one place a verified card hold approves a request: the hold is saved, the request moves to HOLD_AUTHORIZED, and an
 * order made by voice (which has a list) is offered to the nearest rider straight away.
 */
export function applyHold(request: ConciergeRequest, paymentIntentId: string, amount: number, note: string, sessionId?: string): void {
  recordHold(request.id, paymentIntentId, amount, sessionId);
  store.advanceRequest(request.id, 'PAYER_APPROVE', note);
  if (request.items) dispatchOrder(request.id);
  else if (request.payment === 'card' && request.sentTo?.accountId) sendPush(request.sentTo.accountId, 'Paid job for you', request.title, { type: 'job', requestId: request.id });
}

const billAwaitingCard = (request: ConciergeRequest) => Boolean(request.bill) && !request.bill!.paidAt && (request.status === 'RECEIPT_PENDING_VERIFY' || request.status === 'PAYMENT_CAPTURING');

interface Verdict { state: 'pending' | 'paid' | 'expired' | 'failed'; requestId: string; requestStatus?: string; amount?: number; message?: string }

/**
 * Turns what Stripe says about a Checkout session into a decision, and approves the request when the card is held.
 * Idempotent: a session that was already applied just reports paid. Everything up to applyHold() is synchronous after
 * the read from Stripe, so two overlapping checks can never apply the same session twice.
 */
async function settleSession(request: ConciergeRequest, session: Awaited<ReturnType<typeof retrieveCheckoutSession>>, payerName: string): Promise<Verdict> {
  const applied = db.holds.find((item) => item.sessionId === session.id);
  if (applied) return { state: 'paid', requestId: request.id, requestStatus: request.status, amount: applied.amount };
  if (session.status === 'open') return { state: 'pending', requestId: request.id };
  if (session.status === 'expired') return { state: 'expired', requestId: request.id, message: 'The payment page timed out. Start again.' };

  // The customer finished. A manual-capture session is complete once the card is authorised, so the PaymentIntent is the proof.
  const intent = session.paymentIntent;
  if (!intent || intent.status !== 'requires_capture') {
    return { state: 'failed', requestId: request.id, message: `The card hold did not go through (status: ${intent?.status ?? 'unknown'}). Try again.` };
  }
  if (request.riderBills ? !billAwaitingCard(request) : request.status !== 'DRAFT_PENDING_APPROVAL') {
    // Approved by someone else, or canceled while the customer was paying: do not keep money held for nothing.
    await cancelHold(intent.id);
    throw new HttpError(409, 'This request is no longer waiting for payment, so the hold was released.');
  }
  if (intent.amount !== toCents(request.estimatedAmount)) {
    await cancelHold(intent.id);
    throw new HttpError(409, 'The held amount does not match this request, so the hold was released. Try again.');
  }
  const held = intent.amount / 100;
  if (request.riderBills) {
    // The bill is final, so the card is charged now, not just held.
    await captureHold(intent.id, held);
    recordHold(request.id, intent.id, held, session.id);
    approveBill(request, 'card', payerName);
    markPaid(request);
    return { state: 'paid', requestId: request.id, requestStatus: request.status, amount: held };
  }
  applyHold(request, intent.id, held, `Card hold of $${held.toFixed(2)} placed with Stripe Checkout.`, session.id);
  return { state: 'paid', requestId: request.id, requestStatus: request.status, amount: held };
}

/** Where Stripe sends the customer after the Checkout page. A browser tab or phone WebView lands on it, so it must be a page. */
const publicBase = (req: Request) => (process.env.PUBLIC_API_URL ?? `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

/** Step 1: a Stripe Checkout page for this request's estimate. The amount is read from the request, never from the client. */
paymentsRouter.post(
  '/checkout',
  route(async (req, res) => {
    if (!stripeEnabled()) throw new HttpError(409, 'Card payments are not enabled on this server');
    const request = store.state.requests.find((item) => item.id === String(req.body?.requestId ?? ''));
    if (!request) throw new HttpError(404, 'Request not found');
    assertRequestAccess(req.user, request.seniorId, request.riderId);
    if (request.riderBills) assertBillPayer(req.user, request);
    else if (req.user!.role !== 'admin') assertCanPay(req.user, request);
    if (request.riderBills ? !billAwaitingCard(request) : request.status !== 'DRAFT_PENDING_APPROVAL') throw new HttpError(409, 'This request is not waiting for payment');
    if (db.holds.some((item) => item.requestId === request.id)) throw new HttpError(409, 'A card hold is already in place for this request');

    // Look at this request's earlier sessions first: one that is still open is resumed, and one that was paid but never
    // confirmed (the sheet was closed too soon) is confirmed now, so the card is never held twice.
    for (const prior of db.checkoutSessions.filter((item) => item.requestId === request.id).slice(-3).reverse()) {
      try {
        const earlier = await retrieveCheckoutSession(prior.sessionId);
        const verdict = await settleSession(request, earlier, req.user!.name);
        if (verdict.state === 'paid') {
          res.json({ alreadyPaid: true, requestId: request.id, requestStatus: request.status });
          return;
        }
        if (verdict.state === 'pending' && earlier.url) {
          res.json({ sessionId: earlier.id, url: earlier.url, amount: request.estimatedAmount, mode: stripeMode(), resumed: true });
          return;
        }
      } catch {
        // That session cannot be used. Fall through to a fresh one.
      }
    }

    const base = `${publicBase(req)}/api/v1/payments/return`;
    const session = await createCheckoutSession({
      amount: request.estimatedAmount,
      requestId: request.id,
      title: request.title,
      customerEmail: req.user!.email,
      successUrl: `${base}?result=success&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${base}?result=cancel`,
    });
    if (!session.url) throw new HttpError(502, 'Stripe did not return a payment page. Try again.');
    db.checkoutSessions.push({ requestId: request.id, sessionId: session.id, createdAt: new Date().toISOString() });
    res.status(201).json({ sessionId: session.id, url: session.url, amount: request.estimatedAmount, mode: stripeMode() });
  }),
);

/**
 * Step 2: the app asks whether the session was paid. The server reads the session back from Stripe by its id (no webhook)
 * and only then approves the request. Safe to call again and again: the same session is never applied twice.
 * state: pending (still on the Stripe page), paid, expired, or failed.
 */
paymentsRouter.post(
  '/checkout/verify',
  route(async (req, res) => {
    if (!stripeEnabled()) throw new HttpError(409, 'Card payments are not enabled on this server');
    const sessionId = String(req.body?.sessionId ?? '');
    if (!/^cs_(test|live)_[A-Za-z0-9_]+$/.test(sessionId)) throw new HttpError(400, 'A Checkout session id (cs_...) is required');

    const session = await retrieveCheckoutSession(sessionId).catch((error: unknown) => {
      if (error instanceof HttpError && /No such/i.test(error.message)) throw new HttpError(404, 'That payment session was not found.');
      throw error;
    });
    const request = store.state.requests.find((item) => item.id === session.metadata.requestId);
    if (!request) throw new HttpError(404, 'This payment does not belong to any request');
    assertRequestAccess(req.user, request.seniorId, request.riderId);
    if (request.riderBills) assertBillPayer(req.user, request);
    else if (req.user!.role !== 'admin') assertCanPay(req.user, request);

    res.json(await settleSession(request, session, req.user!.name));
  }),
);

/** Public: the browser needs the publishable key to load Stripe.js. Never the secret key. */
paymentsRouter.get(
  '/config',
  route((_req, res) => {
    const live = stripeEnabled();
    res.json({
      mode: live ? (stripeMode() ?? 'unknown') : 'simulated',
      publishableKey: live ? stripePublishableKey() : null,
    });
  }),
);

/** Saves a card on a new Stripe customer (test mode: paymentMethodId "pm_card_visa"). */
paymentsRouter.post(
  '/customer',
  route(async (req, res) => {
    if (!stripeEnabled()) throw new HttpError(409, 'Card payments are not enabled on this server');
    const email = String(req.body?.email ?? '').trim();
    const paymentMethodId = String(req.body?.paymentMethodId ?? '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'A valid email is required');
    if (!paymentMethodId.startsWith('pm_')) throw new HttpError(400, 'A card payment method (pm_...) is required');
    const name = req.body?.name ? String(req.body.name) : undefined;
    const customer = await createCustomerWithPaymentMethod({ email, paymentMethodId, name });
    res.status(201).json({ mode: stripeMode(), ...customer });
  }),
);

/** Step 1 of approval: a manual-capture PaymentIntent for the estimate. The card is entered in Stripe.js. */
paymentsRouter.post(
  '/intent',
  route(async (req, res) => {
    if (!stripeEnabled()) throw new HttpError(409, 'Card payments are not enabled on this server');
    if (!stripePublishableKey()) throw new HttpError(409, 'STRIPE_PUBLISHABLE_KEY is not set on this server');
    const requestId = String(req.body?.requestId ?? '');
    const amount = Number(req.body?.amount ?? 0);
    if (!requestId) throw new HttpError(400, 'requestId is required');
    if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'A positive amount is required');
    const intentFor = store.state.requests.find((item) => item.id === requestId);
    if (!intentFor) throw new HttpError(404, 'Request not found');
    assertRequestAccess(req.user, intentFor.seniorId, intentFor.riderId);
    const intent = await createHoldIntent({ amount, requestId });
    res.status(201).json({ id: intent.id, clientSecret: intent.clientSecret, amount });
  }),
);

/**
 * Stripe PaymentIntent with capture_method: 'manual'.
 * With STRIPE_SECRET_KEY set, this places a real authorisation (test or live key).
 * Without it, the hold is simulated so the app still runs locally.
 */
paymentsRouter.post(
  '/hold',
  route(async (req, res) => {
    const requestId = String(req.body?.requestId ?? '');
    const amount = Number(req.body?.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'A positive hold amount is required');
    if (!requestId) throw new HttpError(400, 'requestId is required');
    const held = store.state.requests.find((item) => item.id === requestId);
    if (!held) throw new HttpError(404, 'Request not found');
    assertRequestAccess(req.user, held.seniorId, held.riderId);

    if (!stripeEnabled()) {
      res.status(201).json({
        mode: 'simulated',
        id: `pi_sim_${Date.now()}`,
        amount,
        currency: 'usd',
        captureMethod: 'manual',
        status: 'requires_capture',
        requestId,
      });
      return;
    }

    const paymentMethodId = String(req.body?.paymentMethodId ?? '');
    if (!paymentMethodId.startsWith('pm_')) {
      throw new HttpError(400, 'A card payment method (pm_...) is required to place a hold');
    }
    const hold = await createManualHold({ amount, paymentMethodId, requestId });
    recordHold(requestId, hold.id, amount);
    res.status(201).json({
      mode: stripeMode(),
      id: hold.id,
      amount,
      currency: 'usd',
      captureMethod: 'manual',
      status: hold.status,
      requestId,
    });
  }),
);

/** Captures the exact receipt total and releases the remainder of the hold. */
paymentsRouter.post(
  '/capture',
  route(async (req, res) => {
    const request = store.state.requests.find((item) => item.id === String(req.body?.requestId));
    if (!request) throw new HttpError(404, 'Request not found');
    assertRequestAccess(req.user, request.seniorId, request.riderId);
    if (request.riderBills) throw new HttpError(409, 'This order is paid from the rider bill');
    const exactAmount = Number(req.body?.amount ?? request.receiptTotal ?? request.estimatedAmount);
    if (!Number.isFinite(exactAmount) || exactAmount <= 0) throw new HttpError(400, 'A positive capture amount is required');

    if (stripeEnabled()) {
      const hold = holdFor(request.id);
      if (!hold) throw new HttpError(409, 'No card hold exists for this request. Place the hold first.');
      if (toCents(exactAmount) > toCents(hold.amount)) {
        throw new HttpError(409, `Receipt total $${exactAmount.toFixed(2)} exceeds the held amount $${hold.amount.toFixed(2)}`);
      }
      const captured = await captureHold(hold.paymentIntentId, exactAmount);
      clearHold(request.id);
      request.capturedAmount = exactAmount;
      res.json({
        mode: stripeMode(),
        id: captured.id,
        capturedAmount: exactAmount,
        releasedHoldAmount: Number((hold.amount - exactAmount).toFixed(2)),
        status: captured.status,
        archivedInVault: true,
      });
      return;
    }

    const released = Math.max(0, request.estimatedAmount - exactAmount);
    request.capturedAmount = exactAmount;
    res.json({
      mode: 'simulated',
      id: `pi_capture_${Date.now()}`,
      capturedAmount: exactAmount,
      releasedHoldAmount: Number(released.toFixed(2)),
      status: 'succeeded',
      archivedInVault: true,
    });
  }),
);

paymentsRouter.get(
  '/ledger',
  route((req, res) => {
    const entries = visibleState(req.user!).requests
      .filter((item) => item.capturedAmount !== undefined)
      .map((item) => ({
        id: item.id,
        title: item.title,
        seniorId: item.seniorId,
        estimatedAmount: item.estimatedAmount,
        capturedAmount: item.capturedAmount ?? 0,
        releasedAmount: Number(Math.max(0, item.estimatedAmount - (item.capturedAmount ?? 0)).toFixed(2)),
        status: item.status,
      }));
    res.json({
      mode: stripeEnabled() ? stripeMode() : 'simulated',
      entries,
      totals: {
        captured: entries.reduce((sum, item) => sum + item.capturedAmount, 0),
        released: entries.reduce((sum, item) => sum + item.releasedAmount, 0),
      },
    });
  }),
);
