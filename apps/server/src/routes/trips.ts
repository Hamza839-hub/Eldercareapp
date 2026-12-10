import { Router } from 'express';
import { randomBytes, randomInt } from 'node:crypto';
import type { Trip, TripStatus, TripType } from '@eldercare/shared';
import { db } from '../db.js';
import { HttpError, route, timestamp } from '../http.js';
import { store } from '../store.js';
import { emitFeed } from '../emitter.js';
import { requireSeniorId } from '../auth/access.js';
import { assertCapability, audit, can } from '../auth/circle.js';
import type { SessionUser } from '../auth/middleware.js';

/**
 * Medical transport (NEMT). A primary caregiver books a trip; dispatch assigns a rider; the rider moves the trip
 * through its states. The senior shares a 4-digit pickup PIN that the rider must enter before the senior boards.
 */
export const tripsRouter = Router();

const TRIP_TYPES: TripType[] = ['ONE_WAY', 'ROUND_TRIP', 'WAIT_AND_RETURN'];

type Actor = 'dispatch' | 'rider' | 'circle';

interface Step {
  to: TripStatus;
  actor: Actor;
  /** Extra input the step requires: the pickup PIN, or a drop-off handoff note. */
  needs?: 'pin' | 'note';
}

/** Allowed moves. Anything not listed is refused, so a trip cannot skip a stage. */
const TRANSITIONS: Partial<Record<TripStatus, Step[]>> = {
  BOOKED: [{ to: 'CANCELLED', actor: 'circle' }],
  RIDER_ASSIGNED: [
    { to: 'ACCEPTED', actor: 'rider' },
    { to: 'BOOKED', actor: 'rider' }, // decline: the trip goes back to dispatch
    { to: 'CANCELLED', actor: 'circle' },
  ],
  ACCEPTED: [
    { to: 'EN_ROUTE', actor: 'rider' },
    { to: 'CANCELLED', actor: 'circle' },
  ],
  EN_ROUTE: [{ to: 'ARRIVED_PICKUP', actor: 'rider' }],
  ARRIVED_PICKUP: [{ to: 'SENIOR_ONBOARD', actor: 'rider', needs: 'pin' }],
  SENIOR_ONBOARD: [{ to: 'ARRIVED_FACILITY', actor: 'rider' }],
  ARRIVED_FACILITY: [
    { to: 'WAITING', actor: 'rider' },
    { to: 'RETURN_TRIP', actor: 'rider' },
    { to: 'COMPLETED', actor: 'rider', needs: 'note' },
  ],
  WAITING: [{ to: 'RETURN_TRIP', actor: 'rider' }],
  RETURN_TRIP: [{ to: 'COMPLETED', actor: 'rider', needs: 'note' }],
};

function freshPin(): string {
  return String(randomInt(1000, 10000));
}

/** What a viewer may see of a trip. Riders see addresses only while they are on the trip, never the PIN. */
function viewFor(user: SessionUser, trip: Trip): Partial<Trip> {
  const onTrip = trip.status !== 'BOOKED' && trip.status !== 'CANCELLED' && trip.status !== 'COMPLETED';
  if (user.role === 'rider') {
    return {
      id: trip.id,
      seniorId: trip.seniorId,
      tripType: trip.tripType,
      mobilityFlags: trip.mobilityFlags,
      scheduledAt: trip.scheduledAt,
      status: trip.status,
      riderId: trip.riderId,
      deviationFlag: trip.deviationFlag,
      pickupAddress: onTrip ? trip.pickupAddress : '',
      dropoffAddress: onTrip ? trip.dropoffAddress : '',
    };
  }
  const canSeePin = trip.seniorId && (user.role === 'senior' || can(user, trip.seniorId, 'manage_circle'));
  return { ...trip, pickupPin: canSeePin ? trip.pickupPin : '' };
}

tripsRouter.get(
  '/',
  route((req, res) => {
    const user = req.user!;
    if (user.role === 'rider') {
      const trips = db.trips
        .filter((item) => item.riderId === user.riderId && item.status !== 'COMPLETED' && item.status !== 'CANCELLED')
        .map((item) => viewFor(user, item));
      res.json({ trips });
      return;
    }
    if (user.role === 'admin') {
      res.json({ trips: db.trips });
      return;
    }
    const seniorId = requireSeniorId(user, req.query.seniorId);
    const trips = db.trips.filter((item) => item.seniorId === seniorId).map((item) => viewFor(user, item));
    res.json({ trips });
  }),
);

/** The primary caregiver (or an approver) books a trip for a senior in the circle. */
tripsRouter.post(
  '/',
  route((req, res) => {
    const seniorId = requireSeniorId(req.user, req.body?.seniorId);
    assertCapability(req.user, seniorId, 'book_trip');
    const tripType = String(req.body?.tripType ?? 'ONE_WAY') as TripType;
    if (!TRIP_TYPES.includes(tripType)) throw new HttpError(400, 'Choose one way, round trip or wait and return');
    const pickupAddress = String(req.body?.pickupAddress ?? '').trim();
    const dropoffAddress = String(req.body?.dropoffAddress ?? '').trim();
    if (!pickupAddress || !dropoffAddress) throw new HttpError(400, 'Enter the pickup and drop-off addresses');
    const scheduledAt = new Date(String(req.body?.scheduledAt ?? ''));
    if (Number.isNaN(scheduledAt.getTime())) throw new HttpError(400, 'Enter a valid pickup time');
    const mobilityFlags = Array.isArray(req.body?.mobilityFlags) ? req.body.mobilityFlags.map((item: unknown) => String(item)) : [];
    const trip: Trip = {
      id: `trip-${randomBytes(5).toString('hex')}`,
      seniorId,
      bookedByUserId: req.user!.id,
      tripType,
      pickupAddress,
      dropoffAddress,
      mobilityFlags,
      scheduledAt: scheduledAt.toISOString(),
      status: 'BOOKED',
      pickupPin: freshPin(),
      pickupPinVerified: false,
      deviationFlag: false,
      createdAt: new Date().toISOString(),
      timeline: [{ state: 'BOOKED', at: timestamp(), note: `${tripType} trip booked` }],
    };
    db.trips.push(trip);
    audit(req.user, 'trip.book', 'trip', trip.id, seniorId, tripType);
    store.addFeed({ seniorId, category: 'rider', title: 'Medical transport booked', description: `${tripType} · ${dropoffAddress}`, actor: req.user!.name });
    res.status(201).json(viewFor(req.user!, trip));
  }),
);

/** Dispatch assigns a cleared rider to a booked trip. */
tripsRouter.post(
  '/:id/assign',
  route((req, res) => {
    if (req.user?.role !== 'admin') throw new HttpError(403, 'Only dispatch can assign a rider to a trip');
    const trip = db.trips.find((item) => item.id === req.params.id);
    if (!trip) throw new HttpError(404, 'Trip not found');
    if (trip.status !== 'BOOKED') throw new HttpError(409, `This trip is ${trip.status.toLowerCase().replaceAll('_', ' ')}`);
    const rider = store.state.riders.find((item) => item.id === String(req.body?.riderId ?? ''));
    if (!rider) throw new HttpError(404, 'Rider not found');
    if (rider.clearanceStatus !== 'cleared') throw new HttpError(403, 'Rider is not cleared');
    trip.riderId = rider.id;
    move(trip, 'RIDER_ASSIGNED', `${rider.name} assigned by dispatch`);
    audit(req.user, 'trip.assign', 'trip', trip.id, trip.seniorId, rider.id);
    res.json(viewFor(req.user!, trip));
  }),
);

function move(trip: Trip, to: TripStatus, note: string) {
  trip.status = to;
  trip.timeline.push({ state: to, at: timestamp(), note });
}

/**
 * Moves a trip to its next state. The body names the target state; the server checks the caller, the current state,
 * and any PIN or handoff note the step requires.
 */
tripsRouter.post(
  '/:id/transition',
  route((req, res) => {
    const user = req.user!;
    const trip = db.trips.find((item) => item.id === req.params.id);
    if (!trip) throw new HttpError(404, 'Trip not found');
    const to = String(req.body?.to ?? '') as TripStatus;
    const steps = TRANSITIONS[trip.status] ?? [];
    const step = steps.find((item) => item.to === to);
    if (!step) throw new HttpError(409, `A trip that is ${trip.status.toLowerCase().replaceAll('_', ' ')} cannot move to ${to.toLowerCase().replaceAll('_', ' ')}`);

    if (step.actor === 'rider') {
      if (user.role !== 'rider' || trip.riderId !== user.riderId) throw new HttpError(403, 'Only the rider on this trip can do that');
    } else if (step.actor === 'circle') {
      assertCapability(user, trip.seniorId, 'book_trip');
    } else {
      throw new HttpError(403, 'Dispatch assigns riders; this step is not available here');
    }

    if (step.needs === 'pin') {
      const pin = String(req.body?.pin ?? '');
      if (!/^\d{4}$/.test(pin)) throw new HttpError(400, 'Enter the 4-digit pickup PIN the senior shares');
      if (pin !== trip.pickupPin) throw new HttpError(400, 'The PIN does not match. Ask the senior to read it again.');
      trip.pickupPinVerified = true;
    }
    if (step.needs === 'note') {
      const note = String(req.body?.note ?? '').trim();
      if (!note) throw new HttpError(400, 'Write the drop-off confirmation (for example, handed to clinic reception)');
      trip.handoffNote = note;
    }

    if (to === 'BOOKED') {
      // A declined trip returns to dispatch with no rider.
      trip.riderId = undefined;
      move(trip, 'BOOKED', `${user.name} declined. Returned to dispatch.`);
    } else {
      move(trip, to, `${user.name} moved the trip to ${to.toLowerCase().replaceAll('_', ' ')}`);
    }
    audit(user, `trip.${to.toLowerCase()}`, 'trip', trip.id, trip.seniorId, trip.handoffNote ?? '');
    if (to === 'SENIOR_ONBOARD' || to === 'COMPLETED') {
      store.addFeed({ seniorId: trip.seniorId, category: 'rider', title: `Trip ${to === 'COMPLETED' ? 'completed' : 'underway'}`, description: trip.handoffNote ?? 'Passenger boarded', actor: user.name });
      emitFeed({ seniorId: trip.seniorId, category: 'rider', title: `Trip ${to.toLowerCase()}` });
    }
    res.json(viewFor(user, trip));
  }),
);

/** The rider reports a route deviation or a stop over 10 minutes. The primary caregiver is alerted in the feed. */
tripsRouter.post(
  '/:id/deviation',
  route((req, res) => {
    const trip = db.trips.find((item) => item.id === req.params.id);
    if (!trip) throw new HttpError(404, 'Trip not found');
    if (req.user?.role !== 'rider' || trip.riderId !== req.user.riderId) throw new HttpError(403, 'Only the rider on this trip can report a deviation');
    trip.deviationFlag = true;
    const note = String(req.body?.note ?? 'Route deviation or long stop reported').slice(0, 160);
    trip.timeline.push({ state: trip.status, at: timestamp(), note });
    audit(req.user, 'trip.deviation', 'trip', trip.id, trip.seniorId, note);
    store.addFeed({ seniorId: trip.seniorId, category: 'safety', title: 'Transport safety check', description: note, actor: req.user.name });
    emitFeed({ seniorId: trip.seniorId, category: 'safety', title: 'Transport safety check' });
    res.json(viewFor(req.user, trip));
  }),
);

