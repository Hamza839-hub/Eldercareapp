import { Router } from 'express';
import { HttpError, route } from '../http.js';
import { emitFeed } from '../emitter.js';
import { store } from '../store.js';
import { assertRequestAccess, requireSeniorId, visibleState } from '../auth/access.js';
import { requireRole } from '../auth/middleware.js';
import { cancelHold, clearHold, holdFor, retrieveIntent, stripeEnabled, stripeMode } from '../integrations/stripe.js';
import { applyHold } from './payments.js';
import { db } from '../db.js';
import { assertCanPay, assertCapability } from '../auth/circle.js';
import { randomInt } from 'node:crypto';
import { sendPush } from '../integrations/push.js';
import { readReceipt } from '../integrations/receiptOcr.js';
import { billsRouter, payersOf } from './bills.js';
import { dispatchOrder, orderAccepted, orderDeclined, tellEveryone } from './order.js';

const SERVICE_TYPES = ['errand', 'grocery', 'bill', 'ride'] as const;
type ServiceType = (typeof SERVICE_TYPES)[number];

export const conciergeRouter = Router();
conciergeRouter.use(billsRouter);

/** Orders billed by the rider close only through the bill steps. Checked after permissions, so strangers still get 403. */
function notBilled(request: { riderBills?: boolean }): void {
  if (request.riderBills) throw new HttpError(409, 'The rider sends the bill for this order, and you approve it there');
}

conciergeRouter.get(
  '/requests',
  route((req, res) => {
    res.json({ requests: visibleState(req.user!).requests });
  }),
);

/** Who a senior can send a request to: the caregivers on their team, and the riders on their team. */
function recipientsFor(seniorId: string) {
  const senior = store.state.seniors.find((item) => item.id === seniorId);
  const caregivers = db.memberships
    .filter((item) => item.seniorId === seniorId && item.status === 'active' && (item.circleRole === 'primary' || item.circleRole === 'active_caregiver'))
    .map((item) => db.accounts.find((account) => account.id === item.userId))
    .filter((account): account is NonNullable<typeof account> => Boolean(account) && !account!.disabled && (account!.role === 'payer' || account!.role === 'caregiver'))
    .map((account) => ({ id: account.id, name: account.name }));
  const riders = store.state.riders
    .filter((rider) => senior?.riderIds.includes(rider.id))
    .map((rider) => ({ riderId: rider.id, name: rider.name, status: rider.status }));
  return { caregivers, riders };
}

conciergeRouter.get(
  '/recipients',
  route((req, res) => {
    const seniorId = requireSeniorId(req.user, req.query.seniorId);
    assertCapability(req.user, seniorId, 'request_services');
    res.json(recipientsFor(seniorId));
  }),
);

conciergeRouter.post(
  '/requests',
  route((req, res) => {
    const title = String(req.body?.title ?? '').trim();
    if (!title) throw new HttpError(400, 'Request title is required');
    const type = String(req.body?.type ?? 'errand') as ServiceType;
    if (!SERVICE_TYPES.includes(type)) throw new HttpError(400, 'Unknown request type');
    // Nobody quotes a price here: the rider sends the real one with the slip. For a utility bill the person asking
    // may say what is due, so the rider knows how much to carry.
    const expected = type === 'bill' ? Number(req.body?.estimatedAmount) : 0;
    const estimatedAmount = Number.isFinite(expected) && expected > 0 ? expected : 0;
    const seniorId = requireSeniorId(req.user, req.body?.seniorId);
    assertCapability(req.user, seniorId, 'request_services');

    // Optional: the senior picks a caregiver to ask, or a rider they would like to do it. Either way the
    // caregiver approves and pays first, so this only says who was asked.
    let sentTo: { role: 'caregiver' | 'rider'; name: string; accountId?: string; riderId?: string } | undefined;
    const target = req.body?.sentTo as { role?: string; accountId?: string; riderId?: string } | undefined;
    if (target?.role) {
      const options = recipientsFor(seniorId);
      if (target.role === 'caregiver') {
        const match = options.caregivers.find((item) => item.id === target.accountId);
        if (!match) throw new HttpError(400, 'That caregiver is not on this care team');
        sentTo = { role: 'caregiver', name: match.name, accountId: match.id };
      } else if (target.role === 'rider') {
        if (target.riderId) {
          const match = options.riders.find((item) => item.riderId === target.riderId);
          if (!match) throw new HttpError(400, 'That rider is not on this care team');
          sentTo = { role: 'rider', name: match.name, riderId: match.riderId };
        } else {
          // No rider named: the nearest rider who is online is asked.
          sentTo = { role: 'rider', name: 'the nearest rider' };
        }
      } else {
        throw new HttpError(400, 'Choose a caregiver or a rider');
      }
    }
    const request = {
      id: `REQ-${2044 + store.state.requests.length}`,
      type,
      seniorId,
      title,
      description: String(req.body?.description ?? ''),
      estimatedAmount,
      status: 'DRAFT_PENDING_APPROVAL' as const,
      createdBy: req.user!.id,
      ...(sentTo ? { sentTo } : {}),
      safeEntryPin: String(randomInt(1000, 10000)),
      createdAt: 'Just now',
      timeline: [
        {
          state: 'DRAFT_PENDING_APPROVAL',
          at: 'Just now',
          note: `Request created${sentTo ? ` and sent to ${sentTo.name}` : ''}. Estimate ${estimatedAmount.toFixed(2)} from the service price list.`,
        },
      ],
    };
    store.state.requests.unshift(request);
    const stored = store.state.requests[0]!;
    if (req.body?.payment === 'cod' || req.body?.payment === 'card') stored.payment = req.body.payment;
    const needs = stored.description || title;

    if (sentTo?.role === 'caregiver') {
      // The caregiver does this one themselves, so it waits for their answer.
      sendPush(sentTo.accountId!, `${req.user!.name} needs: ${title}`, needs, { type: 'job', requestId: stored.id });
      store.addFeed({ seniorId, category: 'rider', title: `New request: ${title}`, description: `Waiting for ${sentTo.name}`, actor: 'Concierge' });
    } else {
      // The order goes to a rider at once. The price is approved later, when the rider sends the bill.
      const lines = stored.description.split(/[\n,;]+/).map((line) => line.trim()).filter(Boolean).slice(0, 20);
      stored.items = (lines.length ? lines : [title]).map((name) => ({ name: name.slice(0, 60), quantity: '1', kind: type === 'grocery' ? 'grocery' as const : 'task' as const }));
      stored.riderBills = true;
      store.advanceRequest(stored.id, 'PAYER_APPROVE', `Order placed by ${req.user!.name}.`);
      for (const person of payersOf(seniorId)) {
        if (person.id !== req.user!.id) sendPush(person.id, `${req.user!.name} needs: ${title}`, needs, { type: 'job', requestId: stored.id });
      }
      dispatchOrder(stored.id);
    }
    emitFeed({ id: stored.id, seniorId, title, status: stored.status });
    res.status(201).json(stored);
  }),
);

/** Status updates from rider apps (for example RIDER_ARRIVE_STORE). */
conciergeRouter.patch(
  '/requests/:id',
  requireRole('admin', 'rider'),
  route((req, res) => {
    const request = store.state.requests.find((item) => item.id === String(req.params.id));
    if (!request) throw new HttpError(404, 'Request not found');
    assertRequestAccess(req.user, request.seniorId, request.riderId);
    // Dispatch consoles send the state-machine event; rider apps send the target status.
    const event = String(req.body?.event ?? '');
    if (event) {
      if (request.riderBills && req.user!.role === 'rider' && event !== 'RIDER_ARRIVE_STORE') throw new HttpError(409, 'Send the bill to move this order on');
      const status = store.advanceRequest(request.id, event, req.body?.note ? String(req.body.note) : undefined);
      res.json({ ...request, status });
      return;
    }
    const status = String(req.body?.status ?? '');
    if (!status) throw new HttpError(400, 'A target status is required');
    if (request.riderBills && req.user!.role === 'rider' && !(status === 'FULFILLMENT_IN_PROGRESS' && request.status === 'RIDER_ASSIGNED')) {
      throw new HttpError(409, 'Send the bill to move this order on');
    }
    request.status = status as typeof request.status;
    request.timeline.push({
      state: status,
      at: 'Just now',
      note: String(req.body?.note ?? 'Status updated by rider or dispatcher.'),
    });
    res.json(request);
  }),
);

/**
 * Approval places the estimate on the payer's card as a manual-capture hold.
 * With Stripe enabled, the server reads the PaymentIntent back from Stripe and checks it
 * before approving, so a client cannot approve a request without a real hold.
 */
conciergeRouter.post(
  '/requests/:id/approve',
  requireRole('admin', 'payer', 'approver', 'senior', 'caregiver'),
  route(async (req, res) => {
    const id = String(req.params.id);
    const request = store.state.requests.find((item) => item.id === id);
    if (!request) throw new HttpError(404, 'Request not found');
    assertRequestAccess(req.user, request.seniorId, request.riderId);
    if (req.user!.role !== 'admin') assertCanPay(req.user, request);
    notBilled(request);

    if (req.body?.method === 'cod') {
      request.payment = 'cod';
      const paid = store.advanceRequest(id, 'PAYER_APPROVE', `Pay on delivery chosen by ${req.user!.name}. No card was charged.`);
      if (request.items) dispatchOrder(id);
      res.json({ id, status: request.status || paid, hold: { mode: 'cod' } });
      return;
    }

    if (stripeEnabled()) {
      const paymentIntentId = String(req.body?.paymentIntentId ?? '');
      if (!paymentIntentId) {
        throw new HttpError(409, 'The payer must add a card and place the hold before this request can be approved');
      }
      const intent = await retrieveIntent(paymentIntentId);
      if (intent.metadata?.requestId !== id) throw new HttpError(400, 'This card hold belongs to a different request');
      if (intent.status !== 'requires_capture') {
        throw new HttpError(409, `The card hold is not in place yet (status: ${intent.status})`);
      }
      const held = intent.amount / 100;
      applyHold(request, intent.id, held, `Card hold of $${held.toFixed(2)} placed with Stripe.`);
      const status = request.status;
      res.json({ id, status, hold: { paymentIntentId: intent.id, amount: held, mode: stripeMode() } });
      return;
    }

    store.advanceRequest(
      id,
      'PAYER_APPROVE',
      `Manual-capture hold simulated for $${Number(req.body?.amount ?? 0).toFixed(2)}.`,
    );
    if (request.payment === 'card' && request.items) dispatchOrder(id);
    res.json({ id, status: request.status, hold: { mode: 'simulated' } });
  }),
);

/** Reads the total and store name off a receipt photo. Nothing is saved: the rider confirms it with /ocr. */
conciergeRouter.post(
  '/requests/:id/receipt-scan',
  route(async (req, res) => {
    const request = store.state.requests.find((item) => item.id === String(req.params.id));
    if (!request) throw new HttpError(404, 'Request not found');
    assertRequestAccess(req.user, request.seniorId, request.riderId);
    if (req.user!.role !== 'admin' && req.user!.role !== 'rider') {
      throw new HttpError(403, 'Only the assigned rider or an administrator can do that');
    }
    const image = String(req.body?.imageBase64 ?? '').replace(/^data:[^;]+;base64,/, '');
    const reading = await readReceipt(image, String(req.body?.mediaType ?? 'image/jpeg'));
    res.json({ requestId: request.id, reading });
  }),
);

/**
 * Records the receipt total a rider enters from a photographed store or utility receipt.
 * No OCR engine is connected, so nothing is read from the image: the values come from the request.
 */
conciergeRouter.post(
  '/requests/:id/ocr',
  route((req, res) => {
    const request = store.state.requests.find((item) => item.id === String(req.params.id));
    if (!request) throw new HttpError(404, 'Request not found');
    assertRequestAccess(req.user, request.seniorId, request.riderId);
    if (req.user!.role !== 'admin' && req.user!.role !== 'rider') {
      throw new HttpError(403, 'Only the assigned rider or an administrator can do that');
    }
    notBilled(request);
    if (request.priceChange?.status === 'pending') throw new HttpError(409, 'Wait for the caregiver to approve the new total first');
    const amount = Number(req.body?.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'A receipt total is required');
    request.receiptTotal = amount;
    if (request.status === 'FULFILLMENT_IN_PROGRESS') {
      store.advanceRequest(request.id, 'UPLOAD_RECEIPT_OCR', `OCR extracted $${amount.toFixed(2)}.`);
    }
    res.json({
      requestId: request.id,
      extraction: {
        vendor: req.body?.vendor ? String(req.body.vendor).trim() : null,
        total: amount,
        source: 'entered',
      },
    });
  }),
);

conciergeRouter.post(
  '/requests/:id/complete',
  route((req, res) => {
    const request = store.state.requests.find((item) => item.id === String(req.params.id));
    if (!request) throw new HttpError(404, 'Request not found');
    assertRequestAccess(req.user, request.seniorId, request.riderId);
    if (req.user!.role !== 'admin' && req.user!.role !== 'rider') {
      throw new HttpError(403, 'Only the assigned rider or an administrator can do that');
    }
    notBilled(request);
    if (request.status !== 'PAYMENT_CAPTURING') {
      throw new HttpError(409, 'The safe-entry PIN must be verified before this job can be completed');
    }
    if (request.status === 'PAYMENT_CAPTURING') {
      store.advanceRequest(request.id, 'STRIPE_CAPTURE_SUCCESS');
    }
    request.capturedAmount = request.receiptTotal ?? request.estimatedAmount;
    tellEveryone(request, 'Job finished', `"${request.title}" was delivered.`);
    res.json({ id: request.id, status: request.status, capturedAmount: request.capturedAmount });
  }),
);

/** The caregiver hands an approved errand to a rider. The rider joins the senior's care team so they can see it. */
conciergeRouter.post(
  '/requests/:id/send-rider',
  route((req, res) => {
    const request = store.state.requests.find((item) => item.id === String(req.params.id));
    if (!request) throw new HttpError(404, 'Request not found');
    if (req.user!.role === 'rider') throw new HttpError(403, 'Your account cannot perform this action');
    assertCapability(req.user, request.seniorId, 'spending');
    if (request.status !== 'HOLD_AUTHORIZED') throw new HttpError(409, 'Approve the request first, then send a rider');
    const wanted = String(req.body?.riderId ?? '');
    const pool = store.state.riders.filter((item) => item.clearanceStatus === 'cleared' && item.status !== 'offline');
    const rider = wanted ? pool.find((item) => item.id === wanted) : pool[0];
    if (!rider) throw new HttpError(409, wanted ? 'That rider is not available' : 'No cleared rider is available right now');
    const senior = store.state.seniors.find((item) => item.id === request.seniorId);
    if (senior && !senior.riderIds.includes(rider.id)) senior.riderIds.push(rider.id);
    if (!holdFor(request.id)) request.riderBills = true;
    request.riderId = rider.id;
    rider.status = 'on_job';
    store.advanceRequest(request.id, 'DISPATCH_RIDER', `${rider.name} sent by ${req.user?.name ?? 'the caregiver'}.`);
    notifyRider(rider.id, 'New job for you', request.title, request.id);
    res.json({ id: request.id, status: request.status, riderId: rider.id, riderName: rider.name });
  }),
);

function minutesBetween(rider: { lat?: number; lng?: number }, senior?: { position?: { lat: number; lng: number } }): number {
  if (rider.lat === undefined || rider.lng === undefined || !senior?.position) return 15;
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(senior.position.lat - rider.lat);
  const dLng = toRad(senior.position.lng - rider.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(rider.lat)) * Math.cos(toRad(senior.position.lat)) * Math.sin(dLng / 2) ** 2;
  const km = 6371 * 2 * Math.asin(Math.sqrt(h));
  return Math.max(5, Math.round((km / 30) * 60));
}

function notifyRider(riderId: string | undefined, title: string, body: string, requestId: string): void {
  const account = riderId ? db.accounts.find((item) => item.role === 'rider' && item.riderId === riderId && !item.disabled) : undefined;
  if (account) sendPush(account.id, title, body, { type: 'job', requestId });
}

function assignedRiderRequest(req: { params: Record<string, unknown>; user?: { role: string; riderId?: string } }) {
  const request = store.state.requests.find((item) => item.id === String(req.params.id));
  if (!request) throw new HttpError(404, 'Request not found');
  if (req.user!.role !== 'rider' || !request.riderId || request.riderId !== req.user!.riderId) {
    throw new HttpError(403, 'Only the assigned rider can do that');
  }
  return request;
}

/** The rider takes the job. Caregivers and the senior then see their name and how long they will be. */
conciergeRouter.post(
  '/requests/:id/rider-accept',
  route((req, res) => {
    const request = assignedRiderRequest(req);
    if (request.status !== 'RIDER_ASSIGNED') throw new HttpError(409, 'This job is not waiting for you to accept');
    const rider = store.state.riders.find((item) => item.id === request.riderId);
    const senior = store.state.seniors.find((item) => item.id === request.seniorId);
    request.riderAccepted = true;
    request.etaMinutes = rider ? minutesBetween(rider, senior) : 15;
    request.timeline.push({ state: request.status, at: 'Just now', note: `${rider?.name ?? 'The rider'} accepted and is about ${request.etaMinutes} minutes away.` });
    orderAccepted(request);
    res.json({ id: request.id, status: request.status, etaMinutes: request.etaMinutes });
  }),
);

/** The rider hands a job back before starting. It returns to the caregiver to send to someone else. */
conciergeRouter.post(
  '/requests/:id/rider-decline',
  route((req, res) => {
    const request = assignedRiderRequest(req);
    if (request.status !== 'RIDER_ASSIGNED') throw new HttpError(409, 'You can only hand a job back before you start it');
    const rider = store.state.riders.find((item) => item.id === request.riderId);
    // An order made by voice moves to the next nearest rider by itself.
    if (orderDeclined(request)) {
      res.json({ id: request.id, status: request.status });
      return;
    }
    if (rider) rider.status = 'online';
    request.timeline.push({ state: 'HOLD_AUTHORIZED', at: 'Just now', note: `${rider?.name ?? 'The rider'} could not take this job. It needs another rider.` });
    request.riderId = undefined;
    request.riderAccepted = false;
    request.etaMinutes = undefined;
    request.status = 'HOLD_AUTHORIZED';
    store.releaseRider(rider?.id);
    res.json({ id: request.id, status: request.status });
  }),
);

/** The rider found a different price. Nothing is bought until the caregiver approves the new total. */
conciergeRouter.post(
  '/requests/:id/price-change',
  route((req, res) => {
    const request = assignedRiderRequest(req);
    notBilled(request);
    if (request.status !== 'RIDER_ASSIGNED' && request.status !== 'FULFILLMENT_IN_PROGRESS') {
      throw new HttpError(409, 'A price change can only be sent while you are shopping');
    }
    const amount = Number(req.body?.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'Enter the new total');
    const note = String(req.body?.note ?? '').trim().slice(0, 300);
    if (!note) throw new HttpError(400, 'Say what changed, for example an item is out of stock');
    request.priceChange = { amount, note, status: 'pending' };
    for (const person of recipientsFor(request.seniorId).caregivers) sendPush(person.id, 'Price changed: your answer is needed', `${request.title}: $${amount.toFixed(2)}. ${note}`, { type: 'request', requestId: request.id });
    request.timeline.push({ state: request.status, at: 'Just now', note: `Rider asks to change the total to $${amount.toFixed(2)}: ${note}` });
    res.json({ id: request.id, priceChange: request.priceChange });
  }),
);

/** The caregiver approves or declines the rider's new total. */
conciergeRouter.post(
  '/requests/:id/price-change/respond',
  route((req, res) => {
    const request = store.state.requests.find((item) => item.id === String(req.params.id));
    if (!request) throw new HttpError(404, 'Request not found');
    if (req.user!.role === 'rider') throw new HttpError(403, 'Your account cannot perform this action');
    assertCapability(req.user, request.seniorId, 'spending');
    if (request.priceChange?.status !== 'pending') throw new HttpError(409, 'There is no price change waiting');
    const approve = req.body?.approve === true;
    request.priceChange.status = approve ? 'approved' : 'declined';
    if (approve) request.estimatedAmount = request.priceChange.amount;
    notifyRider(request.riderId, approve ? 'New total approved' : 'New total declined', request.title, request.id);
    request.timeline.push({
      state: request.status,
      at: 'Just now',
      note: approve ? `${req.user?.name ?? 'Caregiver'} approved the new total of $${request.priceChange.amount.toFixed(2)}.` : `${req.user?.name ?? 'Caregiver'} declined the new total.`,
    });
    res.json({ id: request.id, priceChange: request.priceChange, estimatedAmount: request.estimatedAmount });
  }),
);

/** The caregiver rates the rider after a finished job. The rider's average moves with every rating. */
conciergeRouter.post(
  '/requests/:id/rate',
  route((req, res) => {
    const request = store.state.requests.find((item) => item.id === String(req.params.id));
    if (!request) throw new HttpError(404, 'Request not found');
    if (req.user!.role === 'rider') throw new HttpError(403, 'Your account cannot perform this action');
    assertCapability(req.user, request.seniorId, 'spending');
    if (request.status !== 'CLOSED_COMPLETED' || !request.riderId) throw new HttpError(409, 'Only a finished job with a rider can be rated');
    if (request.riderRating) throw new HttpError(409, 'This job is already rated');
    const stars = Number(req.body?.stars);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new HttpError(400, 'Choose 1 to 5 stars');
    const rider = store.state.riders.find((item) => item.id === request.riderId);
    if (rider) {
      const count = rider.ratingCount ?? (rider.rating > 0 ? Math.max(rider.jobsCompleted - 1, 1) : 0);
      rider.rating = Number(((rider.rating * count + stars) / (count + 1)).toFixed(2));
      rider.ratingCount = count + 1;
    }
    request.riderRating = stars;
    request.timeline.push({ state: request.status, at: 'Just now', note: `${req.user?.name ?? 'Caregiver'} rated the rider ${stars} out of 5.` });
    res.json({ id: request.id, riderRating: stars, riderAverage: rider?.rating });
  }),
);

/**
 * The caregiver does the errand themselves. Walks the same steps a rider would, in one action:
 * the receipt total is recorded and the exact amount is charged.
 */
conciergeRouter.post(
  '/requests/:id/fulfil',
  route((req, res) => {
    const request = store.state.requests.find((item) => item.id === String(req.params.id));
    if (!request) throw new HttpError(404, 'Request not found');
    if (req.user!.role === 'rider') throw new HttpError(403, 'Your account cannot perform this action');
    assertCapability(req.user, request.seniorId, 'spending');
    notBilled(request);
    if (request.status !== 'HOLD_AUTHORIZED') {
      throw new HttpError(409, 'Approve the request first, then mark it done');
    }
    const raw = req.body?.amount;
    const amount = raw === undefined || raw === '' || raw === null ? request.estimatedAmount : Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'Enter what it actually cost');
    const who = req.user?.name ?? 'Caregiver';
    request.receiptTotal = amount;
    store.advanceRequest(request.id, 'DISPATCH_RIDER', `${who} is handling this request.`);
    store.advanceRequest(request.id, 'RIDER_ARRIVE_STORE', `${who} started the errand.`);
    store.advanceRequest(request.id, 'UPLOAD_RECEIPT_OCR', `Total entered by ${who}: $${amount.toFixed(2)}.`);
    store.advanceRequest(request.id, 'SAFE_ENTRY_PIN_VERIFIED', `${who} handed it over in person.`);
    store.advanceRequest(request.id, 'STRIPE_CAPTURE_SUCCESS', `Exact total $${amount.toFixed(2)} charged; the rest of the hold is released.`);
    request.capturedAmount = amount;
    res.json({ id: request.id, status: request.status, capturedAmount: amount });
  }),
);

conciergeRouter.post(
  '/requests/:id/cancel',
  route(async (req, res) => {
    const request = store.state.requests.find((item) => item.id === String(req.params.id));
    if (!request) throw new HttpError(404, 'Request not found');
    assertCapability(req.user, request.seniorId, 'request_services');
    // A senior can withdraw their own request only until a payer has approved it.
    if (req.user!.role === 'senior' && request.status !== 'DRAFT_PENDING_APPROVAL') {
      throw new HttpError(403, 'Ask your caregiver to cancel a request that is already approved');
    }
    if (request.status === 'CLOSED_COMPLETED' || request.status === 'CANCELED_REFUNDED') {
      throw new HttpError(409, 'This request is already finished and cannot be canceled');
    }
    if (request.bill && req.user!.role !== 'admin') throw new HttpError(409, 'The rider has already bought this. Question the bill if something is wrong.');
    // Release the money on the card first. If Stripe cannot void it, the request stays open so nothing is left held.
    const hold = holdFor(request.id);
    if (hold && stripeEnabled()) {
      await cancelHold(hold.paymentIntentId);
      clearHold(request.id);
    }
    request.timeline.push({
      state: 'CANCELED_REFUNDED',
      at: 'Just now',
      note: hold && stripeEnabled() ? 'Stripe hold voided and circle notified.' : 'Request canceled and circle notified.',
    });
    request.status = 'CANCELED_REFUNDED';
    notifyRider(request.riderId, 'Job canceled', request.title, request.id);
    store.releaseRider(request.riderId);
    res.json({ id: request.id, status: request.status });
  }),
);
