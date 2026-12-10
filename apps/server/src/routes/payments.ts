import { Router } from 'express';
import { HttpError, route } from '../http.js';
import { store } from '../store.js';
import { assertRequestAccess, visibleState } from '../auth/access.js';
import {
  captureHold,
  clearHold,
  createHoldIntent,
  createManualHold,
  holdFor,
  recordHold,
  stripeEnabled,
  stripeMode,
  stripePublishableKey,
  toCents,
} from '../integrations/stripe.js';

export const paymentsRouter = Router();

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
