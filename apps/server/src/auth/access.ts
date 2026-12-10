import type { AppState } from '@eldercare/shared';
import { db } from '../db.js';
import { HttpError } from '../http.js';
import { capabilitiesFor } from './circle.js';
import type { SessionUser } from './middleware.js';

/** Riders on a senior's care team, set by an administrator. They see the profile and live location, never clinical records. */
export function isOnCareTeam(seniorId: string, riderId: string | undefined): boolean {
  if (!riderId) return false;
  const senior = db.state.seniors.find((item) => item.id === seniorId);
  return Boolean(senior?.riderIds?.includes(riderId));
}

/** Senior profiles a person is linked to: legacy account links plus active circle memberships. */
export function linkedSeniorIds(user: SessionUser): string[] {
  const fromMemberships = db.memberships
    .filter((item) => item.userId === user.id && item.status === 'active')
    .map((item) => item.seniorId);
  return [...new Set([...user.seniorIds, ...fromMemberships])];
}

/** Whether the caller may see a senior's profile at all (name, location, status). Clinical access is checked separately. */
export function canSeeSenior(user: SessionUser, seniorId: string | undefined | null): boolean {
  if (user.role === 'admin') return true;
  if (!seniorId) return false;
  if (user.role === 'rider') return isOnCareTeam(String(seniorId), user.riderId);
  return linkedSeniorIds(user).includes(String(seniorId));
}

/** Throws 403 unless the caller may see this senior profile. Use assertCapability for clinical or write access. */
export function assertSenior(user: SessionUser | undefined, seniorId: string | undefined | null): void {
  if (!user) throw new HttpError(401, 'Sign in to continue');
  if (!canSeeSenior(user, seniorId)) throw new HttpError(403, 'You do not have access to this senior');
}

/** Riders may act on requests and incidents assigned to them, or on open ones nobody has taken yet. */
/**
 * A rider may act on a job already assigned to them. An unassigned job is open only to riders on that senior's
 * care team; passing no senior is refused, so no caller can accidentally open an unassigned job to every rider.
 */
export function canActOnAssignment(user: SessionUser, riderId: string | undefined | null, seniorId?: string | null): boolean {
  if (user.role === 'admin') return true;
  if (user.role !== 'rider') return false;
  if (riderId) return riderId === user.riderId;
  return Boolean(seniorId) && isOnCareTeam(String(seniorId), user.riderId);
}

/**
 * The part of the database this account may read. Summaries go to everyone linked to a senior;
 * medications, doctors, vitals and documents go only to roles holding view_phi (and vault_read for documents).
 */
export function visibleState(user: SessionUser): AppState {
  const state = db.state;
  if (user.role === 'admin') return structuredClone(state);

  if (user.role === 'rider') {
    // Unassigned jobs are offered only to riders on that senior's care team, never to every rider.
    const openRequests = state.requests.filter(
      (item) =>
        item.riderId === user.riderId ||
        (!item.riderId && item.status !== 'CLOSED_COMPLETED' && isOnCareTeam(item.seniorId, user.riderId)),
    );
    const openIncidents = state.incidents.filter(
      (item) =>
        item.riderId === user.riderId || (!item.riderId && !item.resolvedAt && isOnCareTeam(item.seniorId, user.riderId)),
    );
    // Riders see the profiles on their care team, and the senior profile for each open job.
    // Passenger details beyond the name and location are never sent.
    const seniorIds = new Set([...openRequests, ...openIncidents].map((item) => item.seniorId));
    return {
      ...emptyLike(),
      seniors: state.seniors
        .filter((item) => seniorIds.has(item.id) || isOnCareTeam(item.id, user.riderId))
        // The main contact stays, so the rider can phone someone while on an open job. Nothing else clinical is sent.
        .map((item) => ({
          ...item,
          allergies: [],
          conditions: [],
          emergencyContacts: seniorIds.has(item.id) ? item.emergencyContacts.filter((contact) => contact.primary) : [],
          bloodType: '',
          physician: '',
        })),
      riders: state.riders.filter((item) => item.id === user.riderId),
      requests: openRequests.map(({ safeEntryPin: _pin, ...rest }) => rest),
      incidents: openIncidents,
    };
  }

  const summaryIds = linkedSeniorIds(user).filter((id) => capabilitiesFor(user, id).has('view_summary'));
  const phiIds = new Set(summaryIds.filter((id) => capabilitiesFor(user, id).has('view_phi')));
  const summaryOnly = <T extends { seniorId: string }>(items: T[]) => items.filter((item) => summaryIds.includes(item.seniorId));
  const clinical = <T extends { seniorId: string }>(items: T[]) => items.filter((item) => phiIds.has(item.seniorId));
  return {
    ...emptyLike(),
    seniors: state.seniors.filter((item) => summaryIds.includes(item.id)),
    medications: clinical(state.medications),
    doctors: clinical(state.doctors),
    appointments: summaryOnly(state.appointments),
    vitals: clinical(state.vitals),
    documents: clinical(state.documents).filter((item) => !item.revokedAt),
    feed: summaryOnly(state.feed),
    tasks: summaryOnly(state.tasks),
    requests: summaryOnly(state.requests),
    incidents: summaryOnly(state.incidents),
    // Only the riders working this circle's jobs and alerts: enough to see who is coming and to call them.
    riders: state.riders
      .filter((rider) =>
        [...summaryOnly(state.requests), ...summaryOnly(state.incidents)].some((item) => item.riderId === rider.id),
      )
      .map((rider) => ({ ...rider, lat: 0, lng: 0 })),
    sensorEvents: summaryOnly(state.sensorEvents),
    careMessages: summaryOnly(state.careMessages),
    reminders: summaryOnly(state.reminders),
  };
}

function emptyLike(): AppState {
  return {
    seniors: [],
    medications: [],
    doctors: [],
    appointments: [],
    vitals: [],
    documents: [],
    feed: [],
    tasks: [],
    requests: [],
    riders: [],
    incidents: [],
    adminUsers: [],
    sensorEvents: [],
    familyLocations: [],
    careMessages: [],
    reminders: [],
  };
}

/** Reads a senior id from a request, checks it exists and that the caller may see that profile. */
export function requireSeniorId(user: SessionUser | undefined, value: unknown): string {
  const seniorId = String(value ?? '').trim();
  if (!seniorId) throw new HttpError(400, 'seniorId is required');
  if (!db.state.seniors.some((item) => item.id === seniorId)) throw new HttpError(404, 'Senior not found');
  assertSenior(user, seniorId);
  return seniorId;
}

/** Requests: admins act on any, riders on their own or open jobs, circle members on their seniors' requests. */
export function assertRequestAccess(user: SessionUser | undefined, seniorId: string, riderId?: string): void {
  if (!user) throw new HttpError(401, 'Sign in to continue');
  if (user.role === 'admin') return;
  if (user.role === 'rider') {
    if (canActOnAssignment(user, riderId, seniorId)) return;
    throw new HttpError(403, 'This job is assigned to another rider');
  }
  assertSenior(user, seniorId);
}
