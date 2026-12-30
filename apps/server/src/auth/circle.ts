import { randomBytes } from 'node:crypto';
import type { CircleRole, Membership } from '@eldercare/shared';
import { db } from '../db.js';
import { HttpError } from '../http.js';
import type { SessionUser } from './middleware.js';

/**
 * Care-circle permissions. A capability is granted to a person for one senior, based on the role they hold in
 * that senior's circle. Every route that reads or writes a senior's records checks one of these capabilities
 * on the server; hiding a button in the app is not enough.
 */
export type Capability =
  | 'view_summary' // feed, calendar, tasks, status cards: no clinical detail
  | 'view_phi' // medications, vitals, doctors, document list, health export
  | 'manage_circle' // invite and remove members, set backup SOS contacts
  | 'manage_care_plan' // create or change medications, doctors, appointments
  | 'log_care' // append medication and vitals logs
  | 'confirm_own_meds' // a senior confirms their own reminders
  | 'vault_read' // open vault documents
  | 'vault_write' // upload, revoke or delete vault documents
  | 'break_glass' // emergency access to the medical ID (always audited)
  | 'manage_shifts' // schedule caregiver shifts
  | 'shift_checkin' // clock in and out of an own shift (EVV)
  | 'manage_tasks' // create and assign tasks
  | 'claim_task' // volunteer for an open task
  | 'book_trip' // book medical transport
  | 'request_services' // book errands, groceries, bills and rides through concierge
  | 'suggest_care' // provider review queue: submit suggestions
  | 'review_suggestion' // primary caregiver approves or rejects suggestions
  | 'spending'; // approve concierge spending holds

const ALL_CAPABILITIES: Capability[] = [
  'view_summary',
  'view_phi',
  'manage_circle',
  'manage_care_plan',
  'log_care',
  'confirm_own_meds',
  'vault_read',
  'vault_write',
  'break_glass',
  'manage_shifts',
  'shift_checkin',
  'manage_tasks',
  'claim_task',
  'book_trip',
  'request_services',
  'suggest_care',
  'review_suggestion',
  'spending',
];

const CIRCLE_CAPABILITIES: Record<CircleRole, Capability[]> = {
  primary: [
    'view_summary',
    'view_phi',
    'manage_circle',
    'manage_care_plan',
    'log_care',
    'vault_read',
    'vault_write',
    'manage_shifts',
    'manage_tasks',
    'book_trip',
    'request_services',
    'review_suggestion',
    'spending',
  ],
  approver: ['view_summary', 'view_phi', 'log_care', 'vault_read', 'book_trip', 'request_services', 'spending'],
  active_caregiver: ['view_summary', 'view_phi', 'log_care', 'shift_checkin', 'break_glass', 'book_trip', 'request_services'],
  family: ['view_summary', 'claim_task'],
  provider: ['view_summary', 'view_phi', 'vault_read', 'suggest_care'],
};

/** A senior can ask for help (errands, rides, bills). A payer still has to approve the spending hold. */
const SENIOR_CAPABILITIES: Capability[] = ['view_summary', 'view_phi', 'confirm_own_meds', 'request_services'];

/** Clinical access an active caregiver has only during an on-duty shift for that senior. */
const SHIFT_BOUND: Capability[] = ['view_phi', 'log_care'];

/** The role a person holds for one senior. `rider` is trip-scoped and holds no circle capabilities. */
export type ResolvedRole = CircleRole | 'senior' | 'rider' | 'admin';

/** Accounts created before care circles existed keep working: their global role maps to a circle role. */
function legacyCircleRole(user: SessionUser): CircleRole | null {
  switch (user.role) {
    case 'payer':
      return 'primary';
    case 'approver':
      return 'approver';
    case 'caregiver':
      return 'active_caregiver';
    case 'viewer':
      return 'family';
    default:
      return null;
  }
}

export function membershipFor(userId: string, seniorId: string): Membership | undefined {
  return db.memberships.find((item) => item.userId === userId && item.seniorId === seniorId && item.status === 'active');
}

export function resolveRole(user: SessionUser, seniorId: string): ResolvedRole | null {
  if (user.role === 'admin') return 'admin';
  const membership = membershipFor(user.id, seniorId);
  if (membership) return membership.circleRole;
  if (user.role === 'senior' && user.seniorIds.includes(seniorId)) return 'senior';
  if (user.role === 'rider') {
    const senior = db.state.seniors.find((item) => item.id === seniorId);
    return senior?.riderIds?.includes(user.riderId ?? '') ? 'rider' : null;
  }
  if (user.seniorIds.includes(seniorId)) return legacyCircleRole(user);
  return null;
}

export function onDuty(userId: string, seniorId: string): boolean {
  return db.shifts.some((item) => item.caregiverUserId === userId && item.seniorId === seniorId && item.status === 'on_duty');
}

export function capabilitiesFor(user: SessionUser, seniorId: string): Set<Capability> {
  const role = resolveRole(user, seniorId);
  if (!role || role === 'rider') return new Set();
  if (role === 'admin') return new Set(ALL_CAPABILITIES);
  if (role === 'senior') return new Set(SENIOR_CAPABILITIES);
  const granted = new Set(CIRCLE_CAPABILITIES[role]);
  if (role === 'active_caregiver' && !onDuty(user.id, seniorId)) {
    for (const capability of SHIFT_BOUND) granted.delete(capability);
  }
  return granted;
}

export function can(user: SessionUser | undefined, seniorId: string | undefined | null, capability: Capability): boolean {
  if (!user || !seniorId) return false;
  return capabilitiesFor(user, String(seniorId)).has(capability);
}

/** Throws 403 unless the caller holds the capability for this senior in their circle. */
export function assertCapability(user: SessionUser | undefined, seniorId: string | undefined | null, capability: Capability): void {
  if (!user) throw new HttpError(401, 'Sign in to continue');
  if (!can(user, seniorId, capability)) {
    throw new HttpError(403, 'Your role in this care circle does not allow that');
  }
}

/** Whoever made a request may pay for it; so may anyone in the circle who approves spending. */
export function assertCanPay(user: SessionUser | undefined, request: { seniorId: string; createdBy?: string }): void {
  if (user && request.createdBy === user.id && can(user, request.seniorId, 'request_services')) return;
  if ((request as { riderBills?: boolean }).riderBills && can(user, request.seniorId, 'request_services')) return;
  assertCapability(user, request.seniorId, 'spending');
}

/** Adds or updates a person's role in a circle. One active membership per person and senior. */
export function setMembership(input: { seniorId: string; userId: string; circleRole: CircleRole; isBackupSos?: boolean }): Membership {
  const existing = db.memberships.find((item) => item.userId === input.userId && item.seniorId === input.seniorId);
  if (existing) {
    existing.circleRole = input.circleRole;
    existing.isBackupSos = input.isBackupSos ?? existing.isBackupSos;
    existing.status = 'active';
    return existing;
  }
  const membership: Membership = {
    id: `mem-${randomBytes(5).toString('hex')}`,
    seniorId: input.seniorId,
    userId: input.userId,
    circleRole: input.circleRole,
    isBackupSos: input.isBackupSos ?? false,
    status: 'active',
    createdAt: new Date().toISOString(),
  };
  db.memberships.push(membership);
  return membership;
}

/** The account role a circle role maps to. Circle roles, not this value, decide what the person can see. */
export function accountRoleFor(circleRole: CircleRole): 'payer' | 'approver' | 'caregiver' | 'viewer' {
  switch (circleRole) {
    case 'primary':
      return 'payer';
    case 'approver':
      return 'approver';
    case 'active_caregiver':
      return 'caregiver';
    default:
      return 'viewer';
  }
}

/** Writes an entry to the append-only audit log. Nothing in the app edits or removes these entries. */
export function audit(
  user: SessionUser | undefined,
  action: string,
  resourceType: string,
  resourceId: string,
  seniorId?: string,
  detail?: string,
): void {
  db.audit.push({
    id: `aud-${randomBytes(6).toString('hex')}`,
    at: new Date().toISOString(),
    actorId: user?.id ?? 'system',
    actorName: user?.name ?? 'System',
    actorRole: user ? String(resolveRoleForAudit(user, seniorId)) : 'system',
    action,
    resourceType,
    resourceId,
    seniorId,
    detail,
  });
}

function resolveRoleForAudit(user: SessionUser, seniorId?: string): string {
  if (!seniorId) return user.role;
  return resolveRole(user, seniorId) ?? user.role;
}

/** The senior circles a person belongs to, with their role and capabilities in each. Used by the web and mobile apps. */
export function circlesFor(user: SessionUser): Array<{ seniorId: string; seniorName: string; circleRole: ResolvedRole | null; capabilities: Capability[] }> {
  const linked = new Set<string>([
    ...user.seniorIds,
    ...db.memberships.filter((item) => item.userId === user.id && item.status === 'active').map((item) => item.seniorId),
  ]);
  return [...linked]
    .map((seniorId) => ({ seniorId, senior: db.state.seniors.find((item) => item.id === seniorId) }))
    .filter((item) => item.senior)
    .map((item) => ({
      seniorId: item.seniorId,
      seniorName: item.senior!.name,
      circleRole: resolveRole(user, item.seniorId),
      capabilities: [...capabilitiesFor(user, item.seniorId)],
    }));
}
