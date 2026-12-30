import type { DmConnection, DmRole } from '@eldercare/shared';
import { membershipFor, setMembership } from '../auth/circle.js';
import { db, type AccountRecord } from '../db.js';
import { emitToUser } from '../emitter.js';
import { store } from '../store.js';

/**
 * Who is linked to whom. Anyone can send a request to anyone in another role. Accepting it also links the care
 * team (the senior's circle and rider list), which is what opens records, visits, errands and alerts.
 */

/** The three roles that can chat. Admin and the hidden family roles are not part of this. */
export function dmRoleOf(account: AccountRecord): DmRole | null {
  if (account.role === 'senior') return 'senior';
  if (account.role === 'rider') return 'rider';
  if (account.role === 'payer' || account.role === 'caregiver') return 'caregiver';
  return null;
}

let counter = 0;
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(counter += 1)}`;

/** Every senior this account is on the team of: its own links and active caregiver memberships, or for a rider the seniors that listed it. */
export function seniorsOf(account: AccountRecord): string[] {
  if (account.role === 'rider') return store.state.seniors.filter((item) => item.riderIds?.includes(account.riderId ?? '')).map((item) => item.id);
  const linked = db.memberships
    .filter((item) => item.userId === account.id && item.status === 'active' && (item.circleRole === 'primary' || item.circleRole === 'active_caregiver'))
    .map((item) => item.seniorId);
  return [...new Set([...account.seniorIds, ...linked])];
}

const seniorLogins = (seniorId: string) => db.accounts.filter((item) => item.role === 'senior' && !item.disabled && item.seniorIds.includes(seniorId));
const riderLogin = (riderId: string) => db.accounts.find((item) => item.role === 'rider' && item.riderId === riderId && !item.disabled);
export const caregiversOf = (seniorId: string) =>
  db.accounts.filter((item) => !item.disabled && dmRoleOf(item) === 'caregiver' && seniorsOf(item).includes(seniorId));

/** People on the same care team as this account, with the senior that links them. */
export function teamMates(me: AccountRecord): Map<string, { account: AccountRecord; seniorName: string }> {
  const found = new Map<string, { account: AccountRecord; seniorName: string }>();
  for (const seniorId of seniorsOf(me)) {
    const senior = store.state.seniors.find((item) => item.id === seniorId);
    const riders = (senior?.riderIds ?? []).map(riderLogin);
    for (const account of [...seniorLogins(seniorId), ...caregiversOf(seniorId), ...riders]) {
      if (!account || account.id === me.id || account.disabled || !dmRoleOf(account)) continue;
      if (!found.has(account.id)) found.set(account.id, { account, seniorName: senior?.name ?? '' });
    }
  }
  return found;
}

export function connectionBetween(a: string, b: string): DmConnection | undefined {
  return db.connections.find((item) => (item.senderId === a && item.receiverId === b) || (item.senderId === b && item.receiverId === a));
}

/** Opens a live chat between two people because of a booking. A block is always respected. */
function autoConnect(a: AccountRecord, b: AccountRecord): void {
  const roleA = dmRoleOf(a);
  const roleB = dmRoleOf(b);
  if (a.id === b.id || !roleA || !roleB) return;
  const existing = connectionBetween(a.id, b.id);
  if (existing?.status === 'accepted' || existing?.status === 'blocked') return;
  const now = new Date().toISOString();
  let connection = existing;
  if (connection) {
    connection.status = 'accepted';
    connection.auto = true;
    connection.respondedAt = now;
  } else {
    connection = { id: newId('con'), senderId: a.id, senderRole: roleA, receiverId: b.id, receiverRole: roleB, status: 'accepted', auto: true, createdAt: now, respondedAt: now };
    db.connections.push(connection);
  }
  emitToUser(a.id, 'dm:threads', {});
  emitToUser(b.id, 'dm:threads', {});
}

const DONE = ['CLOSED_COMPLETED', 'CANCELED_REFUNDED'];
/** A job has been taken by its rider: either they tapped Accept, or it has moved past that step. */
const UNDER_WAY = ['FULFILLMENT_IN_PROGRESS', 'RECEIPT_PENDING_VERIFY', 'PAYMENT_CAPTURING'];
const TRIP_TAKEN = (status: string) => !['BOOKED', 'RIDER_ASSIGNED', 'COMPLETED', 'CANCELLED'].includes(status);

/** A rider on a senior's job is connected to the senior and their caregivers, and those two to each other. */
function connectJob(seniorId: string, riderId: string): void {
  const rider = riderLogin(riderId);
  const seniors = seniorLogins(seniorId);
  const caregivers = caregiversOf(seniorId);
  for (const senior of seniors) for (const caregiver of caregivers) autoConnect(caregiver, senior);
  if (rider) for (const other of [...seniors, ...caregivers]) autoConnect(rider, other);
}

/**
 * Connects everyone who shares a booking. Safe to run any number of times, so it runs after every change the API
 * accepts instead of being wired into each of the places that can assign a rider or a caregiver.
 */
export function syncBookingConnections(): void {
  for (const request of store.state.requests) {
    if (DONE.includes(request.status)) continue;
    if (request.sentTo?.role === 'caregiver') {
      const caregiver = db.accounts.find((item) => item.id === request.sentTo?.accountId && !item.disabled);
      if (caregiver) for (const senior of seniorLogins(request.seniorId)) autoConnect(senior, caregiver);
    }
    if (request.riderId && (request.riderAccepted || UNDER_WAY.includes(request.status))) connectJob(request.seniorId, request.riderId);
  }
  for (const incident of store.state.incidents) {
    if (incident.riderId && !incident.resolvedAt) connectJob(incident.seniorId, incident.riderId);
  }
  for (const trip of db.trips) {
    if (trip.riderId && TRIP_TAKEN(trip.status)) connectJob(trip.seniorId, trip.riderId);
  }
  for (const shift of db.shifts) {
    if (shift.status !== 'scheduled' && shift.status !== 'on_duty') continue;
    const caregiver = db.accounts.find((item) => item.id === shift.caregiverUserId && !item.disabled);
    if (caregiver) for (const senior of seniorLogins(shift.seniorId)) autoConnect(senior, caregiver);
  }
  linkCareTeams();
}

function pairOf(connection: DmConnection): Partial<Record<'senior' | 'caregiver' | 'rider', AccountRecord>> {
  const pair: Partial<Record<'senior' | 'caregiver' | 'rider', AccountRecord>> = {};
  for (const id of [connection.senderId, connection.receiverId]) {
    const account = db.accounts.find((item) => item.id === id && !item.disabled);
    const role = account && dmRoleOf(account);
    if (account && role) pair[role] = account;
  }
  return pair;
}

const isPrimaryFor = (account: AccountRecord, seniorId: string) => (membershipFor(account.id, seniorId)?.circleRole ?? (account.role === 'payer' ? 'primary' : '')) === 'primary';

function announceCareTeam(seniorId: string, accountId: string): void {
  for (const id of [accountId, ...seniorLogins(seniorId).map((item) => item.id), ...caregiversOf(seniorId).map((item) => item.id)]) {
    emitToUser(id, 'care:changed', { seniorId });
    emitToUser(id, 'dm:threads', {});
  }
}

/** A caregiver joins the senior's circle: as the primary if there is none yet. */
function addCaregiver(seniorId: string, caregiver: AccountRecord): boolean {
  if (caregiversOf(seniorId).some((item) => item.id === caregiver.id) || membershipFor(caregiver.id, seniorId)) return false;
  const hasPrimary = caregiversOf(seniorId).some((item) => isPrimaryFor(item, seniorId));
  setMembership({ seniorId, userId: caregiver.id, circleRole: hasPrimary ? 'active_caregiver' : 'primary' });
  return true;
}

/** A rider joins the senior's rider list. Being taken on by the care team also clears a new rider for jobs. */
function addRider(seniorId: string, login: AccountRecord): boolean {
  const senior = store.state.seniors.find((item) => item.id === seniorId);
  const rider = store.state.riders.find((item) => item.id === login.riderId);
  if (!senior || !rider || senior.riderIds.includes(rider.id)) return false;
  if (seniorLogins(seniorId).some((item) => connectionBetween(item.id, login.id)?.status === 'blocked')) return false;
  senior.riderIds.push(rider.id);
  // A rider whose clearance an administrator revoked stays revoked.
  if (rider.clearanceStatus === 'pending') {
    rider.clearanceStatus = 'cleared';
    rider.clearanceLimit = Math.max(rider.clearanceLimit, 100);
  }
  return true;
}

/**
 * Turns accepted requests into care team links. Each connection links a senior only once (`linked`), so someone
 * who is later removed from a care team is not put straight back.
 */
export function linkCareTeams(): void {
  const accepted = db.connections.filter((item) => item.status === 'accepted' && !item.auto).map((connection) => ({ connection, ...pairOf(connection) }));
  const link = (connection: DmConnection, seniorId: string, other: AccountRecord, add: () => boolean) => {
    if (connection.linked?.includes(seniorId)) return;
    (connection.linked ??= []).push(seniorId);
    if (!add()) return;
    (connection.added ??= []).push(seniorId);
    announceCareTeam(seniorId, other.id);
  };
  // Caregivers first, so a rider added below reaches the seniors a caregiver has only just joined.
  for (const { connection, senior, caregiver } of accepted) {
    if (senior && caregiver) for (const seniorId of senior.seniorIds) link(connection, seniorId, caregiver, () => addCaregiver(seniorId, caregiver));
  }
  for (const { connection, senior, caregiver, rider } of accepted) {
    if (!rider) continue;
    const seniorIds = senior ? senior.seniorIds : caregiver ? seniorsOf(caregiver).filter((id) => isPrimaryFor(caregiver, id)) : [];
    for (const seniorId of seniorIds) link(connection, seniorId, rider, () => addRider(seniorId, rider));
  }
}

/** Blocking someone also takes away the care team access that came with them. */
export function unlinkCareTeams(connection: DmConnection): void {
  const { senior, caregiver, rider } = pairOf(connection);
  // A senior's block covers their own team however the link was made; otherwise only undo what this chat added.
  const seniorIds = senior ? senior.seniorIds : (connection.added ?? []);
  for (const seniorId of seniorIds) {
    if (rider) {
      if (!senior && seniorLogins(seniorId).some((item) => connectionBetween(item.id, rider.id)?.status === 'accepted')) continue;
      const profile = store.state.seniors.find((item) => item.id === seniorId);
      if (!profile?.riderIds.includes(rider.riderId ?? '')) continue;
      profile.riderIds = profile.riderIds.filter((id) => id !== rider.riderId);
      announceCareTeam(seniorId, rider.id);
    } else if (caregiver && !caregiver.seniorIds.includes(seniorId)) {
      const membership = membershipFor(caregiver.id, seniorId);
      if (!membership) continue;
      membership.status = 'revoked';
      announceCareTeam(seniorId, caregiver.id);
    }
  }
}
