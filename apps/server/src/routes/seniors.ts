import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { PERMISSIONS, type Contact, type Senior } from '@eldercare/shared';
import { db, type Invite } from '../db.js';
import { assertSenior, canSeeSenior } from '../auth/access.js';
import { assertCapability, audit } from '../auth/circle.js';
import type { CircleRole } from '@eldercare/shared';
import { requireRole } from '../auth/middleware.js';
import { HttpError, requiredString, route } from '../http.js';
import { distanceKm, store } from '../store.js';

export const seniorsRouter = Router();

const INVITE_DAYS = 7;
const AVATAR_COLOURS = ['#3778c2', '#2c7a7b', '#7a5af8', '#c48114', '#d1495b', '#228b65'];

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase())
    .slice(0, 2)
    .join('');
}

function parseContacts(value: unknown): Contact[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 10) throw new HttpError(400, 'emergencyContacts must be a list of up to 10 contacts');
  return value.map((item, index) => {
    const name = String(item?.name ?? '').trim();
    const phone = String(item?.phone ?? '').trim();
    if (!name) throw new HttpError(400, `Contact ${index + 1} needs a name`);
    if (!/^\+?[0-9 ()\-]{7,20}$/.test(phone)) throw new HttpError(400, `Contact ${index + 1} needs a valid phone number`);
    return {
      id: `contact-${randomBytes(4).toString('hex')}`,
      name,
      relation: String(item?.relation ?? '').trim() || 'Contact',
      phone,
      primary: Boolean(item?.primary),
    };
  });
}

function stringList(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new HttpError(400, 'Expected a list');
  return value.map((item) => String(item).trim()).filter(Boolean).slice(0, 30);
}

/** Creates a senior profile with empty health details. Used by caregivers and by parent sign-up. */
export function createSeniorProfile(input: {
  name: string;
  relation?: string;
  dateOfBirth?: string;
  bloodType?: string;
  allergies?: string[];
  conditions?: string[];
  physician?: string;
  emergencyContacts?: Contact[];
}): Senior {
  const age = input.dateOfBirth ? ageFrom(input.dateOfBirth) : 0;
  const senior: Senior = {
    id: `senior-${randomBytes(6).toString('hex')}`,
    name: input.name,
    relation: input.relation || 'Senior',
    initials: initialsOf(input.name) || 'SN',
    avatarColor: AVATAR_COLOURS[db.state.seniors.length % AVATAR_COLOURS.length],
    age,
    location: '',
    battery: null,
    lastSeen: 'Not yet',
    bloodType: input.bloodType ?? '',
    allergies: input.allergies ?? [],
    physician: input.physician ?? '',
    conditions: input.conditions ?? [],
    emergencyContacts: input.emergencyContacts ?? [],
    riderIds: [],
  };
  db.state.seniors.push(senior);
  return senior;
}

function ageFrom(dateOfBirth: string): number {
  const born = new Date(dateOfBirth);
  if (Number.isNaN(born.getTime())) throw new HttpError(400, 'Date of birth is not a valid date');
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  if (now < new Date(now.getFullYear(), born.getMonth(), born.getDate())) age -= 1;
  return Math.max(0, age);
}

/** Short one-time code, easy to read aloud. Avoids characters that look alike. */
function inviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(8);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}

export function createInvite(seniorId: string, role: 'parent' | 'caregiver' | 'rider', createdBy: string, circleRole?: CircleRole): Invite {
  const invite: Invite = {
    code: inviteCode(),
    seniorId,
    role,
    circleRole,
    createdBy,
    expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000).toISOString(),
  };
  db.invites.push(invite);
  return invite;
}

export function activeInvite(code: string): Invite | undefined {
  const key = code.trim().toUpperCase();
  return db.invites.find(
    (invite) => invite.code === key && !invite.usedBy && new Date(invite.expiresAt).getTime() > Date.now(),
  );
}

/** Everyone in a senior's circle: active memberships first, then accounts linked before circles existed. */
function membersOf(seniorId: string) {
  const fromMemberships = db.memberships
    .filter((item) => item.seniorId === seniorId && item.status === 'active')
    .map((item) => {
      const account = db.accounts.find((candidate) => candidate.id === item.userId);
      return {
        id: item.userId,
        userId: item.userId,
        name: account?.name ?? 'Unknown',
        email: account?.email ?? '',
        circleRole: item.circleRole,
        isBackupSos: item.isBackupSos,
      };
    });
  const linked = db.accounts
    .filter((account) => account.seniorIds.includes(seniorId) && !fromMemberships.some((item) => item.id === account.id))
    .map((account) => ({
      id: account.id,
      userId: account.id,
      name: account.name,
      email: account.email,
      // A senior's own login is a member of their circle, labelled as the senior.
      circleRole: account.role === 'senior' ? 'senior' : null,
      isBackupSos: false,
    }));
  return [...fromMemberships, ...linked];
}

seniorsRouter.get(
  '/',
  route((req, res) => {
    const user = req.user!;
    res.json({
      seniors: store.state.seniors.filter((item) => canSeeSenior(user, item.id)),
      permissions: PERMISSIONS,
    });
  }),
);

/**
 * Admins only. Caregivers cannot create senior profiles: a senior's profile is created when the senior signs up
 * with a one-time code, and administrators link caregivers to it.
 */
seniorsRouter.post(
  '/',
  requireRole('admin'),
  route((req, res) => {
    const name = requiredString(req.body?.name, 'Name');
    const senior = createSeniorProfile({
      name,
      relation: String(req.body?.relation ?? '').trim() || undefined,
      dateOfBirth: req.body?.dateOfBirth ? String(req.body.dateOfBirth) : undefined,
      bloodType: String(req.body?.bloodType ?? '').trim() || undefined,
      allergies: stringList(req.body?.allergies),
      conditions: stringList(req.body?.conditions),
      physician: String(req.body?.physician ?? '').trim() || undefined,
      emergencyContacts: parseContacts(req.body?.emergencyContacts),
    });
    const creator = db.accounts.find((account) => account.id === req.user!.id);
    if (creator && !creator.seniorIds.includes(senior.id)) creator.seniorIds.push(senior.id);
    res.status(201).json(senior);
  }),
);

seniorsRouter.patch(
  '/:id',
  route((req, res) => {
    const seniorId = String(req.params.id);
    assertCapability(req.user, seniorId, 'manage_care_plan');
    const senior = store.state.seniors.find((item) => item.id === seniorId);
    if (!senior) throw new HttpError(404, 'Senior not found');
    const body = req.body ?? {};
    if (body.name !== undefined) {
      senior.name = requiredString(body.name, 'Name');
      senior.initials = initialsOf(senior.name) || senior.initials;
    }
    if (body.relation !== undefined) senior.relation = String(body.relation).trim() || senior.relation;
    if (body.location !== undefined) senior.location = String(body.location).trim() || senior.location;
    if (body.bloodType !== undefined) senior.bloodType = String(body.bloodType).trim();
    if (body.physician !== undefined) senior.physician = String(body.physician).trim();
    if (body.allergies !== undefined) senior.allergies = stringList(body.allergies);
    if (body.conditions !== undefined) senior.conditions = stringList(body.conditions);
    if (body.emergencyContacts !== undefined) senior.emergencyContacts = parseContacts(body.emergencyContacts);
    if (body.dateOfBirth !== undefined) senior.age = ageFrom(String(body.dateOfBirth));
    if (body.home !== undefined) {
      if (body.home === null) {
        senior.home = undefined;
      } else {
        const lat = Number(body.home.lat);
        const lng = Number(body.home.lng);
        const radiusM = Number(body.home.radiusM ?? 150);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || radiusM < 20 || radiusM > 2000) {
          throw new HttpError(400, 'Home needs a latitude, a longitude and a radius of 20 to 2000 metres');
        }
        senior.home = { lat, lng, radiusM };
      }
      audit(req.user, 'senior.home', 'senior', seniorId, seniorId, senior.home ? `${senior.home.radiusM} m` : 'cleared');
    }
    res.json(senior);
  }),
);

seniorsRouter.get(
  '/:id/members',
  route((req, res) => {
    const seniorId = String(req.params.id);
    assertCapability(req.user, seniorId, 'manage_circle');
    res.json({ members: membersOf(seniorId) });
  }),
);

/**
 * Creates a one-time invite code for a family member or caregiver. Only administrators can create a code
 * for a senior's own login, so caregivers never create senior accounts.
 */
seniorsRouter.post(
  '/:id/invites',
  route((req, res) => {
    const seniorId = String(req.params.id);
    assertCapability(req.user, seniorId, 'manage_circle');
    const wantsSeniorLogin = req.body?.role === 'parent';
    const circleRole: CircleRole = ['primary', 'active_caregiver', 'family', 'provider'].includes(req.body?.circleRole)
      ? req.body.circleRole
      : 'primary';
    const role = wantsSeniorLogin ? 'parent' : 'caregiver';
    const invite = createInvite(seniorId, role, req.user!.id, wantsSeniorLogin ? undefined : circleRole);
    res.status(201).json({ code: invite.code, role: invite.role, circleRole: invite.circleRole ?? null, expiresAt: invite.expiresAt });
  }),
);

seniorsRouter.get(
  '/:id/invites',
  route((req, res) => {
    const seniorId = String(req.params.id);
    assertCapability(req.user, seniorId, 'manage_circle');
    const open = db.invites
      .filter((invite) => invite.seniorId === seniorId && !invite.usedBy && new Date(invite.expiresAt).getTime() > Date.now())
      .map((invite) => ({ code: invite.code, role: invite.role, circleRole: invite.circleRole ?? null, expiresAt: invite.expiresAt }));
    res.json({ invites: open });
  }),
);

/** Cleared riders a caregiver can send to this senior, nearest first when positions are known. */
seniorsRouter.get(
  '/:id/riders',
  route((req, res) => {
    const seniorId = String(req.params.id);
    assertSenior(req.user, seniorId);
    assertCapability(req.user, seniorId, 'request_services');
    const senior = db.state.seniors.find((item) => item.id === seniorId);
    if (!senior) throw new HttpError(404, 'Senior not found');
    const origin = senior.position;
    const riders = db.state.riders
      .filter((rider) => rider.clearanceStatus === 'cleared' && rider.status !== 'offline')
      .map((rider) => ({
        id: rider.id,
        name: rider.name,
        initials: rider.initials,
        photo: rider.photo,
        rating: rider.rating,
        jobsCompleted: rider.jobsCompleted,
        status: rider.status,
        distanceKm: origin && rider.locationUpdatedAt ? Number(distanceKm(origin.lat, origin.lng, rider.lat, rider.lng).toFixed(1)) : null,
      }))
      .sort((a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9));
    res.json({ riders });
  }),
);

/**
 * Available riders near a senior, for the map on the senior's and caregivers' phones.
 * Only cleared riders who are online and have shared a position are listed. Names are first names only,
 * and positions are rounded to about 100 m, so the map shows the area, not an exact address.
 */
seniorsRouter.get(
  '/:id/nearby-riders',
  route((req, res) => {
    const seniorId = String(req.params.id);
    assertSenior(req.user, seniorId);
    // Only people who can book a ride (and the senior) see where riders are; riders and family do not.
    if (req.user?.role !== 'senior') assertCapability(req.user, seniorId, 'request_services');
    const senior = db.state.seniors.find((item) => item.id === seniorId);
    if (!senior) throw new HttpError(404, 'Senior not found');
    const radiusMeters = Math.min(20_000, Math.max(500, Number(req.query.radius ?? 5_000) || 5_000));
    if (!senior.position) {
      res.json({ origin: null, radiusMeters, riders: [], note: 'Nearby riders appear once the senior\'s phone has shared its location.' });
      return;
    }
    const origin = senior.position;
    const riders = db.state.riders
      .filter((rider) => rider.clearanceStatus === 'cleared' && rider.status === 'online' && rider.locationUpdatedAt)
      .map((rider) => ({ rider, meters: Math.round(distanceKm(origin.lat, origin.lng, rider.lat, rider.lng) * 1000) }))
      .filter((item) => item.meters <= radiusMeters)
      .sort((a, b) => a.meters - b.meters)
      .map(({ rider, meters }) => ({
        id: rider.id,
        firstName: rider.name.trim().split(/\s+/)[0] ?? rider.name,
        lat: Math.round(rider.lat * 1000) / 1000,
        lng: Math.round(rider.lng * 1000) / 1000,
        distanceMeters: meters,
      }));
    res.json({ origin: { lat: origin.lat, lng: origin.lng }, radiusMeters, riders });
  }),
);
