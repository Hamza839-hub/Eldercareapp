import { Router } from 'express';
import { HttpError, route } from '../http.js';
import { emitLocation } from '../emitter.js';
import { seniorPoint, store } from '../store.js';

export const dispatchRouter = Router();

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** In-memory stand-in for the PostGIS ST_DWithin proximity query. */
dispatchRouter.post(
  '/find-rider',
  route((req, res) => {
    const origin = req.body?.seniorId ? seniorPoint(String(req.body.seniorId)) : null;
    const lat = Number(req.body?.lat ?? origin?.lat);
    const lng = Number(req.body?.lng ?? origin?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new HttpError(400, 'Send a position, or a senior who has shared GPS');
    const radius = Number(req.body?.radius ?? 5000);
    const nearest = store.state.riders
      .filter((rider) => rider.status !== 'offline' && rider.clearanceStatus === 'cleared')
      .map((rider) => ({
        rider,
        distanceMeters: Math.round(distanceMeters(lat, lng, rider.lat, rider.lng)),
      }))
      .filter((item) => item.distanceMeters <= radius)
      .sort((a, b) => a.distanceMeters - b.distanceMeters)[0];
    if (!nearest) throw new HttpError(404, 'No cleared rider within range');
    res.json({ rider: nearest.rider, distanceMeters: nearest.distanceMeters });
  }),
);

dispatchRouter.get(
  '/riders',
  route((req, res) => {
    const riders = req.user?.role === 'admin' ? store.state.riders : store.state.riders.filter((item) => item.id === req.user?.riderId);
    res.json({ riders });
  }),
);

dispatchRouter.post(
  '/riders/:id/status',
  route((req, res) => {
    const rider = store.state.riders.find((item) => item.id === req.params.id);
    if (!rider) throw new HttpError(404, 'Rider not found');
    if (req.user?.role === 'rider' && req.user.riderId !== rider.id) throw new HttpError(403, 'You can only change your own status');
    const status = String(req.body?.status ?? 'online');
    if (!['online', 'offline', 'on_job'].includes(status)) throw new HttpError(400, 'Invalid rider status');
    rider.status = status as typeof rider.status;
    emitLocation({ riderId: rider.id, lat: rider.lat, lng: rider.lng, status });
    res.json(rider);
  }),
);

dispatchRouter.post(
  '/requests/:id/assign',
  route((req, res) => {
    if (req.user?.role !== 'admin') throw new HttpError(403, 'Only dispatch can assign riders');
    const request = store.state.requests.find((item) => item.id === req.params.id);
    const rider = store.state.riders.find((item) => item.id === String(req.body?.riderId));
    if (!request || !rider) throw new HttpError(404, 'Request or rider not found');
    if (rider.clearanceStatus !== 'cleared') throw new HttpError(403, 'Rider is not cash-cleared');
    if (request.estimatedAmount === 0) request.riderBills = true;
    request.riderId = rider.id;
    rider.status = 'on_job';
    store.advanceRequest(request.id, 'DISPATCH_RIDER', `${rider.name} assigned by dispatcher.`);
    res.json({ request, rider });
  }),
);

dispatchRouter.post(
  '/verify-pin',
  route((req, res) => {
    const pin = String(req.body?.pin ?? '');
    if (!/^\d{4}$/.test(pin)) throw new HttpError(400, 'Safe-Entry PIN must be 4 digits');
    const id = String(req.body?.requestId ?? '');
    const request = store.state.requests.find((item) => item.id === id);
    if (!request) throw new HttpError(404, 'Request not found');
    if (req.user?.role === 'rider' && request.riderId !== req.user.riderId) {
      throw new HttpError(403, 'This job is not assigned to you');
    }
    if (!request.safeEntryPin || request.safeEntryPin !== pin) {
      throw new HttpError(400, 'The PIN does not match. Ask the senior to read it again.');
    }
    if (request.riderBills) throw new HttpError(409, 'Finish this order from the bill');
    if (request.status === 'RECEIPT_PENDING_VERIFY') {
      store.advanceRequest(id, 'SAFE_ENTRY_PIN_VERIFIED', '4-digit Safe-Entry PIN verified at doorstep.');
    }
    res.json({ requestId: id, verified: true });
  }),
);
