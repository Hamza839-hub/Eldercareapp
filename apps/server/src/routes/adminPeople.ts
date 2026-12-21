import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { CircleRole } from '@eldercare/shared';
import { db } from '../db.js';
import { HttpError, requiredString, route } from '../http.js';
import { store } from '../store.js';
import { audit, accountRoleFor, setMembership } from '../auth/circle.js';
import { createAccount, findAccountByEmail, hashPassword, normaliseEmail, validateEmail } from '../auth/accounts.js';
import { createSeniorProfile } from './seniors.js';

/**
 * Administrator tools for the three groups of people the platform serves: caregivers, seniors and riders.
 * Mounted under /admin, so only administrators reach it. Nothing here shows or returns a password hash.
 */
export const adminPeopleRouter = Router();

const FRESH_MS = 10 * 60 * 1000;
const isFresh = (at?: string) => Boolean(at) && Date.now() - Date.parse(at!) < FRESH_MS;
const CIRCLE_ROLES: CircleRole[] = ['primary', 'approver', 'active_caregiver'];
const OPEN_JOB = ['RIDER_ASSIGNED', 'FULFILLMENT_IN_PROGRESS', 'RECEIPT_PENDING_VERIFY', 'PAYMENT_CAPTURING'];

/** A password the admin reads out once. It is shown a single time and never stored in plain text. */
function temporaryPassword(): string {
  return `${randomBytes(4).toString('hex')}-${randomBytes(2).toString('hex').toUpperCase()}!`;
}

const groupOf = (role: string): 'caregiver' | 'senior' | 'rider' | 'admin' =>
  role === 'senior' ? 'senior' : role === 'rider' ? 'rider' : role === 'admin' ? 'admin' : 'caregiver';

function accountOrThrow(id: string) {
  const account = db.accounts.find((item) => item.id === id);
  if (!account) throw new HttpError(404, 'That person was not found');
  return account;
}

function caregiverSeniors(accountId: string) {
  return db.memberships
    .filter((item) => item.userId === accountId && item.status === 'active')
    .map((item) => ({
      seniorId: item.seniorId,
      name: db.state.seniors.find((senior) => senior.id === item.seniorId)?.name ?? 'Unknown',
      circleRole: item.circleRole,
    }));
}

adminPeopleRouter.get(
  '/',
  route((_req, res) => {
    // Family-observer and provider logins are hidden roles for now, so they are not listed.
    const accounts = db.accounts.filter((item) => item.role !== 'admin' && item.role !== 'viewer');

    const caregivers = accounts
      .filter((item) => groupOf(item.role) === 'caregiver')
      .map((item) => ({
        id: item.id,
        name: item.name,
        email: item.email,
        photo: item.photo,
        disabled: Boolean(item.disabled),
        createdAt: item.createdAt,
        sharing: Boolean(item.share?.position && isFresh(item.share.position.at) && (!item.share.until || Date.parse(item.share.until) > Date.now())),
        seniors: caregiverSeniors(item.id),
      }));

    const seniors = db.state.seniors.map((senior) => {
      const login = accounts.find((item) => item.role === 'senior' && item.seniorIds.includes(senior.id));
      return {
        id: senior.id,
        name: senior.name,
        photo: senior.photo,
        location: senior.location,
        battery: senior.battery,
        live: isFresh(senior.position?.at),
        lastSeen: senior.lastSeen,
        login: login ? { id: login.id, email: login.email, disabled: Boolean(login.disabled) } : null,
        caregivers: db.memberships
          .filter((item) => item.seniorId === senior.id && item.status === 'active')
          .map((item) => ({ id: item.userId, name: db.accounts.find((account) => account.id === item.userId)?.name ?? 'Unknown', circleRole: item.circleRole })),
        riderIds: senior.riderIds,
        openRequests: store.state.requests.filter((item) => item.seniorId === senior.id && !['CLOSED_COMPLETED', 'CANCELED_REFUNDED'].includes(item.status)).length,
      };
    });

    const riders = store.state.riders.map((rider) => {
      const login = accounts.find((item) => item.riderId === rider.id);
      return {
        id: rider.id,
        name: rider.name,
        photo: rider.photo,
        phone: rider.phone,
        status: rider.status,
        clearanceStatus: rider.clearanceStatus,
        clearanceLimit: rider.clearanceLimit,
        rating: rider.rating,
        jobsCompleted: rider.jobsCompleted,
        live: isFresh(rider.locationUpdatedAt),
        login: login ? { id: login.id, email: login.email, disabled: Boolean(login.disabled) } : null,
        seniors: db.state.seniors.filter((senior) => senior.riderIds.includes(rider.id)).map((senior) => ({ id: senior.id, name: senior.name })),
        openJobs: store.state.requests.filter((item) => item.riderId === rider.id && OPEN_JOB.includes(item.status)).length,
      };
    });

    res.json({ caregivers, seniors, riders });
  }),
);

/** Add a caregiver, a senior login or a rider. The admin gets a temporary password to hand over. */
adminPeopleRouter.post(
  '/',
  route((req, res) => {
    const kind = String(req.body?.kind ?? '');
    if (!['caregiver', 'senior', 'rider'].includes(kind)) throw new HttpError(400, 'Choose caregiver, senior or rider');
    const name = requiredString(req.body?.name, 'Name');
    const email = validateEmail(requiredString(req.body?.email, 'Email'));
    if (findAccountByEmail(email)) throw new HttpError(409, 'An account with this email already exists');
    const password = temporaryPassword();
    const seniorId = req.body?.seniorId ? String(req.body.seniorId) : '';
    if (seniorId && !db.state.seniors.some((item) => item.id === seniorId)) throw new HttpError(404, 'That senior was not found');

    let created;
    if (kind === 'caregiver') {
      created = createAccount({ name, email, password, role: seniorId ? accountRoleFor('active_caregiver') : 'payer' });
      if (seniorId) setMembership({ seniorId, userId: created.id, circleRole: 'active_caregiver' });
    } else if (kind === 'senior') {
      const id = seniorId || createSeniorProfile({ name, relation: 'Senior' }).id;
      if (db.accounts.some((item) => item.role === 'senior' && item.seniorIds.includes(id))) throw new HttpError(409, 'That senior already has a login');
      created = createAccount({ name, email, password, role: 'senior', seniorIds: [id] });
    } else {
      const riderId = `rider-${db.state.riders.length + 1}-${Date.now().toString(36)}`;
      created = createAccount({ name, email, password, role: 'rider', riderId });
      db.state.riders.push({
        id: riderId,
        name,
        initials: name.split(/\s+/).filter(Boolean).map((part) => part[0]!.toUpperCase()).slice(0, 2).join(''),
        phone: String(req.body?.phone ?? ''),
        status: 'offline',
        clearanceLimit: 0,
        clearanceStatus: 'pending',
        rating: 0,
        jobsCompleted: 0,
        lat: 0,
        lng: 0,
      });
    }
    audit(req.user, 'admin.person_created', 'account', created.id, seniorId || undefined, `${kind} ${email}`);
    res.status(201).json({ id: created.id, name: created.name, email: created.email, temporaryPassword: password });
  }),
);

adminPeopleRouter.patch(
  '/:id',
  route((req, res) => {
    const account = accountOrThrow(String(req.params.id));
    if (account.role === 'admin') throw new HttpError(403, 'Administrator accounts are not changed here');
    if (req.body?.name !== undefined) {
      const name = requiredString(req.body.name, 'Name');
      account.name = name;
      const rider = db.state.riders.find((item) => item.id === account.riderId);
      if (rider) {
        rider.name = name;
        rider.initials = name.split(/\s+/).filter(Boolean).map((part) => part[0]!.toUpperCase()).slice(0, 2).join('');
      }
    }
    if (req.body?.email !== undefined) {
      const email = normaliseEmail(validateEmail(requiredString(req.body.email, 'Email')));
      const other = findAccountByEmail(email);
      if (other && other.id !== account.id) throw new HttpError(409, 'An account with this email already exists');
      account.email = email;
    }
    audit(req.user, 'admin.person_updated', 'account', account.id);
    res.json({ id: account.id, name: account.name, email: account.email });
  }),
);

/** Suspending blocks sign-in and ends any open session straight away. A suspended rider also goes offline. */
adminPeopleRouter.post(
  '/:id/suspend',
  route((req, res) => {
    const account = accountOrThrow(String(req.params.id));
    if (account.role === 'admin') throw new HttpError(403, 'Administrator accounts are not changed here');
    const suspended = req.body?.suspended !== false;
    account.disabled = suspended;
    if (suspended) {
      delete account.share;
      const rider = db.state.riders.find((item) => item.id === account.riderId);
      if (rider) rider.status = 'offline';
    }
    audit(req.user, suspended ? 'admin.person_suspended' : 'admin.person_restored', 'account', account.id);
    res.json({ id: account.id, disabled: suspended });
  }),
);

adminPeopleRouter.post(
  '/:id/reset-password',
  route((req, res) => {
    const account = accountOrThrow(String(req.params.id));
    if (account.role === 'admin') throw new HttpError(403, 'Administrator accounts are not changed here');
    const password = temporaryPassword();
    account.passwordHash = hashPassword(password);
    audit(req.user, 'admin.password_reset', 'account', account.id);
    res.json({ id: account.id, temporaryPassword: password });
  }),
);

/** Link a caregiver to a senior, or change their role in that circle. */
adminPeopleRouter.post(
  '/:id/seniors',
  route((req, res) => {
    const account = accountOrThrow(String(req.params.id));
    if (groupOf(account.role) !== 'caregiver') throw new HttpError(400, 'Only caregivers are linked to seniors here');
    const seniorId = requiredString(req.body?.seniorId, 'Senior');
    if (!db.state.seniors.some((item) => item.id === seniorId)) throw new HttpError(404, 'That senior was not found');
    const circleRole = (String(req.body?.circleRole ?? 'active_caregiver') as CircleRole);
    if (!CIRCLE_ROLES.includes(circleRole)) throw new HttpError(400, 'Choose primary, approver or active caregiver');
    setMembership({ seniorId, userId: account.id, circleRole });
    audit(req.user, 'admin.caregiver_linked', 'membership', account.id, seniorId, circleRole);
    res.json({ seniors: caregiverSeniors(account.id) });
  }),
);

adminPeopleRouter.delete(
  '/:id/seniors/:seniorId',
  route((req, res) => {
    const account = accountOrThrow(String(req.params.id));
    const seniorId = String(req.params.seniorId);
    const membership = db.memberships.find((item) => item.userId === account.id && item.seniorId === seniorId && item.status === 'active');
    if (!membership) throw new HttpError(404, 'That caregiver is not on this senior\'s team');
    const primaries = db.memberships.filter((item) => item.seniorId === seniorId && item.status === 'active' && item.circleRole === 'primary');
    if (membership.circleRole === 'primary' && primaries.length === 1) {
      throw new HttpError(409, 'This is the only primary caregiver. Make someone else primary first.');
    }
    membership.status = 'revoked';
    audit(req.user, 'admin.caregiver_unlinked', 'membership', account.id, seniorId);
    res.json({ seniors: caregiverSeniors(account.id) });
  }),
);

/** Removes a person's login. A rider with open jobs, or the only primary caregiver of a senior, must be handled first. */
adminPeopleRouter.delete(
  '/:id',
  route((req, res) => {
    const account = accountOrThrow(String(req.params.id));
    if (account.role === 'admin') throw new HttpError(403, 'Administrator accounts are not removed here');
    if (account.id === req.user?.id) throw new HttpError(400, 'You cannot remove your own account');
    if (account.role === 'rider') {
      if (store.state.requests.some((item) => item.riderId === account.riderId && OPEN_JOB.includes(item.status))) {
        throw new HttpError(409, 'This rider has an errand in progress. Wait for it to finish or hand it back first.');
      }
      for (const senior of db.state.seniors) senior.riderIds = senior.riderIds.filter((id) => id !== account.riderId);
      const index = db.state.riders.findIndex((item) => item.id === account.riderId);
      if (index >= 0) db.state.riders.splice(index, 1);
    } else {
      for (const membership of db.memberships.filter((item) => item.userId === account.id && item.status === 'active')) {
        const primaries = db.memberships.filter((item) => item.seniorId === membership.seniorId && item.status === 'active' && item.circleRole === 'primary');
        if (membership.circleRole === 'primary' && primaries.length === 1) {
          throw new HttpError(409, 'This person is the only primary caregiver for a senior. Make someone else primary first.');
        }
      }
      for (const membership of db.memberships.filter((item) => item.userId === account.id)) membership.status = 'revoked';
    }
    db.accounts.splice(db.accounts.indexOf(account), 1);
    audit(req.user, 'admin.person_removed', 'account', account.id, undefined, `${account.role} ${account.email}`);
    res.json({ removed: true });
  }),
);
