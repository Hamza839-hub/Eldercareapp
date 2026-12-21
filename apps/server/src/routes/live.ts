import { Router } from 'express';
import type { LivePerson, LiveSnapshot, LiveTrip } from '@eldercare/shared';
import { db } from '../db.js';
import { assertSenior } from '../auth/access.js';
import { HttpError, route } from '../http.js';
import { distanceKm, store } from '../store.js';
import { emitFeed } from '../emitter.js';

/**
 * Live location in the style of a ride app: who is where, and how far the rider still has to come.
 * People share on purpose and for a set time. A rider only shows on the map while they are on a job for that senior.
 */
export const liveRouter = Router();

const FRESH_MS = 10 * 60 * 1000; // a position older than this is treated as "not live"
const ARRIVED_METERS = 150;
const CITY_SPEED_KMH = 25;
const ON_THE_WAY = ['RIDER_ASSIGNED', 'FULFILLMENT_IN_PROGRESS', 'RECEIPT_PENDING_VERIFY'];

const roundMeters = (km: number) => Math.round(km * 1000);
export const etaFor = (meters: number) => Math.max(1, Math.ceil((meters / 1000 / CITY_SPEED_KMH) * 60));

function parsePoint(body: unknown): { lat: number; lng: number; accuracy?: number } {
  const input = (body ?? {}) as { lat?: unknown; lng?: unknown; accuracy?: unknown };
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw new HttpError(400, 'Latitude must be between -90 and 90');
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) throw new HttpError(400, 'Longitude must be between -180 and 180');
  const accuracy = input.accuracy === undefined ? undefined : Number(input.accuracy);
  return { lat, lng, accuracy: accuracy !== undefined && Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : undefined };
}

function destinationOf(seniorId: string): LiveTrip['destination'] {
  const senior = store.state.seniors.find((item) => item.id === seniorId);
  if (!senior) return null;
  const point = senior.position ?? senior.home;
  return point ? { lat: point.lat, lng: point.lng, label: senior.location || `${senior.name.split(' ')[0]}'s home` } : null;
}

const riderHasFix = (rider: { locationUpdatedAt?: string }) =>
  Boolean(rider.locationUpdatedAt) && Date.now() - Date.parse(rider.locationUpdatedAt!) < FRESH_MS;

/** Works out one rider's distance and arrival time for a job. Does not change anything. */
function tripFor(request: (typeof store.state.requests)[number]): LiveTrip | null {
  const rider = store.state.riders.find((item) => item.id === request.riderId);
  if (!rider || !request.riderAccepted) return null;
  const destination = destinationOf(request.seniorId);
  const live = riderHasFix(rider);
  const meters = live && destination ? roundMeters(distanceKm(rider.lat, rider.lng, destination.lat, destination.lng)) : null;
  const arrived = Boolean(request.arrivedAt) || request.status === 'RECEIPT_PENDING_VERIFY' || (meters !== null && meters <= ARRIVED_METERS);
  return {
    requestId: request.id,
    title: request.title,
    riderId: rider.id,
    riderName: rider.name,
    rider: live ? { lat: rider.lat, lng: rider.lng, at: rider.locationUpdatedAt! } : null,
    destination,
    distanceMeters: meters,
    etaMinutes: arrived ? 0 : meters === null ? (request.etaMinutes ?? null) : etaFor(meters),
    arrived,
  };
}

/**
 * Called whenever a rider's phone reports a position: keeps each job's ETA current, and tells the family once
 * when the rider has reached the senior's door.
 */
export function refreshTrips(riderId: string): void {
  for (const request of store.state.requests) {
    if (request.riderId !== riderId || !ON_THE_WAY.includes(request.status)) continue;
    const trip = tripFor(request);
    if (!trip) continue;
    if (trip.etaMinutes !== null) request.etaMinutes = trip.etaMinutes;
    if (trip.arrived && !request.arrivedAt && trip.distanceMeters !== null && trip.distanceMeters <= ARRIVED_METERS) {
      request.arrivedAt = new Date().toISOString();
      store.addFeed({
        seniorId: request.seniorId,
        category: 'rider',
        title: `${trip.riderName.split(' ')[0]} has arrived`,
        description: `The rider for "${request.title}" is at ${trip.destination?.label ?? 'the door'}.`,
        actor: trip.riderName,
      });
      emitFeed({ seniorId: request.seniorId, kind: 'rider-arrived', requestId: request.id });
    }
  }
}

/** Start or stop sharing the caller's own live location. Caregivers choose how long. */
liveRouter.post(
  '/share',
  route((req, res) => {
    const user = req.user!;
    const account = db.accounts.find((item) => item.id === user.id);
    if (!account) throw new HttpError(401, 'Sign in to continue');
    if (user.role === 'rider' || user.role === 'senior') throw new HttpError(400, 'Your phone shares automatically while the app is open');
    const on = req.body?.on !== false;
    if (!on) {
      delete account.share;
      res.json({ sharing: false });
      return;
    }
    const minutes = Number(req.body?.minutes ?? 60);
    const until = minutes > 0 ? new Date(Date.now() + Math.min(minutes, 24 * 60) * 60_000).toISOString() : null;
    account.share = { until, position: account.share?.position };
    res.json({ sharing: true, until: until ?? undefined });
  }),
);

/** A caregiver's phone reports its position. Ignored unless that person chose to share. */
liveRouter.post(
  '/position',
  route((req, res) => {
    const user = req.user!;
    const account = db.accounts.find((item) => item.id === user.id);
    if (!account?.share || (account.share.until && Date.parse(account.share.until) < Date.now())) {
      res.json({ sharing: false });
      return;
    }
    const fix = parsePoint(req.body);
    account.share.position = { ...fix, at: new Date().toISOString() };
    res.json({ sharing: true });
  }),
);

/**
 * The private family map for administrators: everyone who is sharing a fresh position right now.
 * Only people who chose to share appear: a senior whose phone is sending, a caregiver who started sharing
 * (and has not run out their time), and a rider whose phone is reporting. Nobody else is ever listed.
 */
liveRouter.get(
  '/admin/people',
  route((req, res) => {
    if (req.user?.role !== 'admin') throw new HttpError(403, 'Your account cannot perform this action');
    const fresh = (at?: string) => Boolean(at) && Date.now() - Date.parse(at!) < FRESH_MS;
    const people: LivePerson[] = [];
    for (const senior of store.state.seniors) {
      if (senior.position && fresh(senior.position.at)) people.push({ id: senior.id, name: senior.name, role: 'senior', lat: senior.position.lat, lng: senior.position.lng, accuracy: senior.position.accuracy, at: senior.position.at });
    }
    for (const account of db.accounts) {
      const share = account.share;
      if (!share?.position || account.role === 'senior' || account.role === 'rider') continue;
      if (share.until && Date.parse(share.until) < Date.now()) continue;
      if (!fresh(share.position.at)) continue;
      people.push({ id: account.id, name: account.name, role: 'caregiver', lat: share.position.lat, lng: share.position.lng, accuracy: share.position.accuracy, at: share.position.at, until: share.until ?? undefined });
    }
    for (const rider of store.state.riders) {
      if (riderHasFix(rider)) people.push({ id: rider.id, name: rider.name, role: 'rider', lat: rider.lat, lng: rider.lng, at: rider.locationUpdatedAt! });
    }
    res.json({ people, at: new Date().toISOString() });
  }),
);

liveRouter.get(
  '/:seniorId',
  route((req, res) => {
    const seniorId = String(req.params.seniorId);
    assertSenior(req.user, seniorId);
    const user = req.user!;
    const senior = store.state.seniors.find((item) => item.id === seniorId);
    if (!senior) throw new HttpError(404, 'Senior not found');
    const people: LivePerson[] = [];
    const fresh = (at?: string) => Boolean(at) && Date.now() - Date.parse(at!) < FRESH_MS;

    if (senior.position && fresh(senior.position.at)) {
      people.push({ id: senior.id, name: senior.name, role: 'senior', lat: senior.position.lat, lng: senior.position.lng, accuracy: senior.position.accuracy, at: senior.position.at });
    }
    if (user.role !== 'rider') {
      for (const account of db.accounts) {
        const share = account.share;
        if (!share?.position || account.role === 'senior' || account.role === 'rider') continue;
        if (share.until && Date.parse(share.until) < Date.now()) continue;
        if (!fresh(share.position.at)) continue;
        const linked =
          db.memberships.some((item) => item.userId === account.id && item.seniorId === seniorId && item.status === 'active') ||
          account.seniorIds.includes(seniorId);
        if (!linked) continue;
        people.push({ id: account.id, name: account.name, role: 'caregiver', lat: share.position.lat, lng: share.position.lng, accuracy: share.position.accuracy, at: share.position.at, until: share.until ?? undefined });
      }
    }

    const trips = store.state.requests
      .filter((item) => item.seniorId === seniorId && item.riderId && ON_THE_WAY.includes(item.status))
      .filter((item) => user.role !== 'rider' || item.riderId === user.riderId)
      .map(tripFor)
      .filter((item): item is LiveTrip => item !== null);
    for (const trip of trips) {
      if (trip.rider && !people.some((item) => item.role === 'rider' && item.id === trip.riderId)) people.push({ id: trip.riderId, name: trip.riderName, role: 'rider', lat: trip.rider.lat, lng: trip.rider.lng, at: trip.rider.at });
    }

    const mine = db.accounts.find((item) => item.id === user.id)?.share;
    const sharing = Boolean(mine && (!mine.until || Date.parse(mine.until) > Date.now()));
    const seniorLive = Boolean(senior.position && fresh(senior.position.at));
    const snapshot: LiveSnapshot = { seniorId, people, trips, senior: { name: senior.name, live: seniorLive, at: senior.position?.at }, me: { sharing, until: sharing ? (mine?.until ?? undefined) : undefined }, at: new Date().toISOString() };
    res.json(snapshot);
  }),
);
