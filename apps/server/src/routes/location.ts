import { Router } from 'express';
import { HttpError, route } from '../http.js';
import { requireRole } from '../auth/middleware.js';
import { emitLocation, emitSeniorLocation } from '../emitter.js';
import { store } from '../store.js';
import { refreshTrips } from './live.js';

/**
 * Live GPS from phones. Riders and seniors send their own position; the server takes the
 * identity from the signed token, so nobody can send a position for someone else.
 */
export const locationRouter = Router();

function parseFix(body: unknown): { lat: number; lng: number; accuracy?: number } {
  const input = (body ?? {}) as { lat?: unknown; lng?: unknown; accuracy?: unknown };
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw new HttpError(400, 'Latitude must be between -90 and 90');
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) throw new HttpError(400, 'Longitude must be between -180 and 180');
  const accuracy = input.accuracy === undefined ? undefined : Number(input.accuracy);
  if (accuracy !== undefined && (!Number.isFinite(accuracy) || accuracy < 0)) {
    throw new HttpError(400, 'Accuracy must be a positive number of metres');
  }
  return { lat, lng, accuracy };
}

/** Rider app: the rider's own phone reports where they are. */
locationRouter.post(
  '/rider',
  requireRole('rider'),
  route((req, res) => {
    const riderId = req.user?.riderId;
    const rider = store.state.riders.find((item) => item.id === riderId);
    if (!rider) throw new HttpError(400, 'This account is not linked to a rider profile');
    const fix = parseFix(req.body);
    const at = new Date().toISOString();
    rider.lat = fix.lat;
    rider.lng = fix.lng;
    rider.locationUpdatedAt = at;
    emitLocation({ riderId: rider.id, name: rider.name, lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, at, status: rider.status });
    refreshTrips(rider.id);
    res.json({ id: rider.id, lat: rider.lat, lng: rider.lng, locationUpdatedAt: at });
  }),
);

/** Senior app: the senior's phone reports its position, used for SOS and nearby-rider search. */
locationRouter.post(
  '/senior',
  requireRole('senior'),
  route((req, res) => {
    const seniorId = req.user?.seniorId;
    const senior = store.state.seniors.find((item) => item.id === seniorId);
    if (!senior) throw new HttpError(400, 'This account is not linked to a senior profile');
    const fix = parseFix(req.body);
    const at = new Date().toISOString();
    senior.position = { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, at };
    senior.lastSeen = 'Just now';
    emitSeniorLocation({ seniorId: senior.id, name: senior.name, lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, at });
    res.json({ seniorId: senior.id, position: senior.position });
  }),
);
