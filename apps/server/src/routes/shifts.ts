import { Router } from 'express';
import type { Shift } from '@eldercare/shared';
import { randomBytes } from 'node:crypto';
import { db } from '../db.js';
import { HttpError, route } from '../http.js';
import { requireSeniorId } from '../auth/access.js';
import { assertCapability, audit, can, resolveRole } from '../auth/circle.js';
import { store } from '../store.js';

/**
 * Electronic Visit Verification (EVV). A caregiver clocks in only inside the senior's home geofence and
 * clocks out with handoff notes. Clinical access for a caregiver exists only while their shift is on duty.
 */
export const shiftsRouter = Router();

function metresBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

shiftsRouter.get(
  '/',
  route((req, res) => {
    const seniorId = requireSeniorId(req.user, req.query.seniorId);
    const all = db.shifts.filter((item) => item.seniorId === seniorId);
    const shifts = can(req.user, seniorId, 'manage_shifts')
      ? all
      : all.filter((item) => item.caregiverUserId === req.user!.id);
    res.json({ shifts });
  }),
);

/** The primary caregiver schedules a shift for an active caregiver in the circle. */
shiftsRouter.post(
  '/',
  route((req, res) => {
    const seniorId = requireSeniorId(req.user, req.body?.seniorId);
    assertCapability(req.user, seniorId, 'manage_shifts');
    const caregiverUserId = String(req.body?.caregiverUserId ?? '');
    const caregiver = db.accounts.find((item) => item.id === caregiverUserId);
    if (!caregiver) throw new HttpError(404, 'Caregiver not found');
    const caregiverSession = { id: caregiver.id, name: caregiver.name, email: caregiver.email, role: caregiver.role, seniorIds: caregiver.seniorIds, seniorId: caregiver.seniorIds[0], riderId: caregiver.riderId, account: caregiver };
    if (resolveRole(caregiverSession, seniorId) !== 'active_caregiver') {
      throw new HttpError(400, 'Only an active caregiver in this circle can be scheduled');
    }
    const start = new Date(String(req.body?.scheduledStart ?? ''));
    const end = new Date(String(req.body?.scheduledEnd ?? ''));
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      throw new HttpError(400, 'Enter a valid start and end time, with the end after the start');
    }
    const shift: Shift = {
      id: `shift-${randomBytes(5).toString('hex')}`,
      seniorId,
      caregiverUserId,
      scheduledStart: start.toISOString(),
      scheduledEnd: end.toISOString(),
      status: 'scheduled',
    };
    db.shifts.push(shift);
    audit(req.user, 'shift.schedule', 'shift', shift.id, seniorId, caregiver.name);
    res.status(201).json(shift);
  }),
);

function ownShift(userId: string, id: string): Shift {
  const shift = db.shifts.find((item) => item.id === id);
  if (!shift) throw new HttpError(404, 'Shift not found');
  if (shift.caregiverUserId !== userId) throw new HttpError(403, 'This is not your shift');
  return shift;
}

/** Clock in. The phone's GPS must be inside the home geofence set by the primary caregiver. */
shiftsRouter.post(
  '/:id/check-in',
  route((req, res) => {
    const shift = ownShift(req.user!.id, String(req.params.id));
    assertCapability(req.user, shift.seniorId, 'shift_checkin');
    if (shift.status !== 'scheduled') throw new HttpError(409, 'This shift is not waiting to start');
    const senior = store.state.seniors.find((item) => item.id === shift.seniorId);
    if (!senior?.home) throw new HttpError(409, 'The home location is not set yet. The primary caregiver must set it first.');
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new HttpError(400, 'Share your GPS position to clock in');
    const distance = metresBetween(lat, lng, senior.home.lat, senior.home.lng);
    if (distance > senior.home.radiusM) {
      throw new HttpError(403, `You are ${Math.round(distance)} m from the home. Clock in from inside the geofence.`);
    }
    shift.status = 'on_duty';
    shift.checkInAt = new Date().toISOString();
    shift.checkInLat = lat;
    shift.checkInLng = lng;
    audit(req.user, 'shift.check_in', 'shift', shift.id, shift.seniorId, `${Math.round(distance)} m from home`);
    store.addFeed({
      seniorId: shift.seniorId,
      category: 'care-needs',
      title: `${req.user!.name} clocked in`,
      description: 'Verified inside the home geofence',
      actor: req.user!.name,
    });
    res.json(shift);
  }),
);

/** Clock out. Handoff notes are required; clinical access for this caregiver ends here. */
shiftsRouter.post(
  '/:id/check-out',
  route((req, res) => {
    const shift = ownShift(req.user!.id, String(req.params.id));
    if (shift.status !== 'on_duty') throw new HttpError(409, 'Clock in before you clock out');
    const handoffNotes = String(req.body?.handoffNotes ?? '').trim();
    if (!handoffNotes) throw new HttpError(400, 'Write handoff notes before you clock out');
    shift.status = 'completed';
    shift.checkOutAt = new Date().toISOString();
    shift.handoffNotes = handoffNotes;
    audit(req.user, 'shift.check_out', 'shift', shift.id, shift.seniorId);
    store.addFeed({
      seniorId: shift.seniorId,
      category: 'care-needs',
      title: `${req.user!.name} clocked out`,
      description: `Handoff: ${handoffNotes.slice(0, 140)}`,
      actor: req.user!.name,
    });
    res.json(shift);
  }),
);
