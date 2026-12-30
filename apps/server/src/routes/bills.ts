import { Router } from 'express';
import type { ConciergeRequest } from '@eldercare/shared';
import { db } from '../db.js';
import { HttpError, route } from '../http.js';
import { store } from '../store.js';
import { assertCanPay, audit } from '../auth/circle.js';
import { sendPush } from '../integrations/push.js';
import { stripeEnabled } from '../integrations/stripe.js';

/**
 * Paying for an order. Nobody quotes a price up front: the rider buys, sends the real cost with a photo of the slip,
 * and the senior or a caregiver approves it and pays by card or in cash at the door. Administrators only watch.
 */
export const billsRouter = Router();

const MAX_SLIP_CHARS = 1_500_000;
const money = (value: number) => `$${value.toFixed(2)}`;

function find(id: unknown): ConciergeRequest {
  const request = store.state.requests.find((item) => item.id === String(id));
  if (!request) throw new HttpError(404, 'Request not found');
  return request;
}

function riderOf(request: ConciergeRequest) {
  return db.accounts.find((item) => item.role === 'rider' && item.riderId === request.riderId && !item.disabled);
}

function mustBeRider(user: { role: string; riderId?: string } | undefined, request: ConciergeRequest): void {
  if (user?.role !== 'rider' || !request.riderId || user.riderId !== request.riderId) throw new HttpError(403, 'Only the assigned rider can do that');
}

/** The senior on the order and their caregivers. */
export function payersOf(seniorId: string) {
  return db.accounts.filter(
    (item) =>
      !item.disabled &&
      ((item.role === 'senior' && item.seniorIds.includes(seniorId)) ||
        ((item.role === 'payer' || item.role === 'caregiver') &&
          db.memberships.some((entry) => entry.userId === item.id && entry.seniorId === seniorId && entry.status === 'active' && (entry.circleRole === 'primary' || entry.circleRole === 'active_caregiver')))),
  );
}

/** Administrators never approve or quote: the money is between the family and the rider. */
export function assertBillPayer(user: Parameters<typeof assertCanPay>[0], request: ConciergeRequest): void {
  if (user?.role === 'admin') throw new HttpError(403, 'Only the senior or their caregiver can approve a bill');
  assertCanPay(user, request);
}

export function approveBill(request: ConciergeRequest, method: 'cod' | 'card', who: string): void {
  const bill = request.bill!;
  bill.method = method;
  bill.approvedAt = new Date().toISOString();
  bill.approvedBy = who;
  bill.issue = undefined;
  request.payment = method;
  const note = `${who} approved ${money(bill.total)}, ${method === 'card' ? 'paying by card' : 'cash on delivery'}.`;
  if (request.status === 'RECEIPT_PENDING_VERIFY') store.advanceRequest(request.id, 'SAFE_ENTRY_PIN_VERIFIED', note);
  else request.timeline.push({ state: request.status, at: 'Just now', note });
}

/** Card money is in: tell the rider they can hand over. */
export function markPaid(request: ConciergeRequest): void {
  const bill = request.bill!;
  bill.paidAt = new Date().toISOString();
  request.capturedAmount = bill.total;
  request.timeline.push({ state: request.status, at: 'Just now', note: `Paid ${money(bill.total)} by card.` });
  const rider = riderOf(request);
  if (rider) sendPush(rider.id, 'Paid by card', `${request.title}: ${money(bill.total)} is paid. Hand it over.`, { type: 'job', requestId: request.id });
}

function close(request: ConciergeRequest, note: string): void {
  request.bill!.deliveredAt = new Date().toISOString();
  request.capturedAmount = request.bill!.total;
  store.advanceRequest(request.id, 'STRIPE_CAPTURE_SUCCESS', note);
  for (const person of payersOf(request.seniorId)) sendPush(person.id, 'Delivered', `${request.title}: ${money(request.bill!.total)}`, { type: 'order', requestId: request.id });
}

billsRouter.post(
  '/requests/:id/bill',
  route((req, res) => {
    const request = find(req.params.id);
    mustBeRider(req.user, request);
    if (!request.riderBills) throw new HttpError(409, 'This job does not take a bill');
    if (request.status !== 'FULFILLMENT_IN_PROGRESS' && request.status !== 'RECEIPT_PENDING_VERIFY') {
      throw new HttpError(409, 'A bill can be sent after you have bought the items and before it is approved');
    }
    const itemCost = Math.round(Number(req.body?.itemCost) * 100) / 100;
    const deliveryFee = Math.round(Number(req.body?.deliveryFee ?? 0) * 100) / 100;
    if (!Number.isFinite(itemCost) || itemCost <= 0 || itemCost > 100000) throw new HttpError(400, 'Enter what the items cost');
    if (!Number.isFinite(deliveryFee) || deliveryFee < 0 || deliveryFee > 10000) throw new HttpError(400, 'Enter the delivery fee, or 0');
    const slip = String(req.body?.slip ?? '');
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(slip)) throw new HttpError(400, 'Add a photo of the shop receipt first');
    if (slip.length > MAX_SLIP_CHARS) throw new HttpError(413, 'That photo is too large. Take it again a little further away.');

    const total = Math.round((itemCost + deliveryFee) * 100) / 100;
    request.bill = { itemCost, deliveryFee, total, slip, submittedAt: new Date().toISOString() };
    request.receiptTotal = total;
    request.estimatedAmount = total;
    const note = `${req.user!.name} sent the bill: items ${money(itemCost)} + delivery ${money(deliveryFee)} = ${money(total)}.`;
    if (request.status === 'FULFILLMENT_IN_PROGRESS') store.advanceRequest(request.id, 'UPLOAD_RECEIPT_OCR', note);
    else request.timeline.push({ state: request.status, at: 'Just now', note });
    db.chat.push({
      id: `msg-bill-${request.id}-${Date.now().toString(36)}`,
      seniorId: request.seniorId,
      requestId: request.id,
      senderId: req.user!.id,
      senderName: req.user!.name,
      senderRole: 'rider',
      kind: 'text',
      text: `Bill for ${request.title}: items ${money(itemCost)} + delivery ${money(deliveryFee)} = ${money(total)}`,
      photo: slip,
      at: new Date().toISOString(),
    });
    for (const person of payersOf(request.seniorId)) sendPush(person.id, `Bill to approve: ${money(total)}`, `${request.title}. Check the receipt and choose how to pay.`, { type: 'job', requestId: request.id });
    res.status(201).json({ id: request.id, status: request.status, total });
  }),
);

/** One tap. Card payments on a server with Stripe go through the Checkout routes instead. */
billsRouter.post(
  '/requests/:id/bill/approve',
  route((req, res) => {
    const request = find(req.params.id);
    assertBillPayer(req.user, request);
    const method = req.body?.method === 'card' ? 'card' : req.body?.method === 'cod' ? 'cod' : null;
    if (!method) throw new HttpError(400, 'Choose cash on delivery or card');
    if (!request.bill || request.bill.paidAt || (request.status !== 'RECEIPT_PENDING_VERIFY' && request.status !== 'PAYMENT_CAPTURING')) {
      throw new HttpError(409, 'There is no bill waiting for you');
    }
    if (method === 'card' && stripeEnabled()) throw new HttpError(409, 'Pay on the secure card page to approve by card');
    approveBill(request, method, req.user!.name);
    if (method === 'card') markPaid(request);
    else {
      const rider = riderOf(request);
      if (rider) sendPush(rider.id, 'Bill approved: collect cash', `${request.title}: collect ${money(request.bill.total)} at the door.`, { type: 'job', requestId: request.id });
    }
    audit(req.user, 'order.bill_approve', 'request', request.id, request.seniorId, `${method} ${request.bill.total}`);
    res.json({ id: request.id, status: request.status, method });
  }),
);

billsRouter.post(
  '/requests/:id/bill/issue',
  route((req, res) => {
    const request = find(req.params.id);
    assertBillPayer(req.user, request);
    const note = String(req.body?.note ?? '').trim().slice(0, 300);
    if (!note) throw new HttpError(400, 'Say what is wrong with the bill');
    if (!request.bill || request.status !== 'RECEIPT_PENDING_VERIFY') throw new HttpError(409, 'There is no bill waiting for you');
    request.bill.issue = note;
    request.timeline.push({ state: request.status, at: 'Just now', note: `${req.user!.name} questioned the bill: ${note}` });
    const rider = riderOf(request);
    if (rider) sendPush(rider.id, 'Check your bill', `${request.title}: ${note}`, { type: 'job', requestId: request.id });
    res.json({ id: request.id });
  }),
);

billsRouter.post(
  '/requests/:id/cash-received',
  route((req, res) => {
    const request = find(req.params.id);
    mustBeRider(req.user, request);
    if (request.bill?.method !== 'cod' || request.status !== 'PAYMENT_CAPTURING') throw new HttpError(409, 'This order is not waiting for cash');
    request.bill.paidAt = new Date().toISOString();
    close(request, `${req.user!.name} received ${money(request.bill.total)} in cash and handed over.`);
    res.json({ id: request.id, status: request.status });
  }),
);

/** A card order is already paid, so the senior's PIN proves it reached the right door. */
billsRouter.post(
  '/requests/:id/delivered',
  route((req, res) => {
    const request = find(req.params.id);
    mustBeRider(req.user, request);
    if (!request.bill?.paidAt || request.status !== 'PAYMENT_CAPTURING') throw new HttpError(409, 'This order is not ready to hand over');
    if (request.safeEntryPin && String(req.body?.pin ?? '') !== request.safeEntryPin) throw new HttpError(400, 'The PIN does not match. Ask the senior to read it again.');
    close(request, `${req.user!.name} delivered the order.`);
    res.json({ id: request.id, status: request.status });
  }),
);
