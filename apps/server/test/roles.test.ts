/**
 * Role-by-role API test. Seeds a fresh database, starts the API in this process, signs in as every seeded role
 * and checks that each role can do what the spec allows and is refused everything else.
 * Run with: npm run test:roles   (from apps/server)
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.env.PGDATA = mkdtempSync(join(tmpdir(), 'roles-test-'));
delete process.env.SMTP_HOST;
delete process.env.SMTP_FROM;

// 1. Seed a fresh database with the same script the team runs.
execFileSync(process.execPath, [join(serverDir, '../../node_modules/tsx/dist/cli.mjs'), 'src/seed.ts'], {
  cwd: serverDir,
  env: process.env,
  stdio: 'pipe',
});

const { openDatabase, closeDatabase, db } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
await openDatabase();

const server = createServer(createApp());
await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', () => resolveListen()));
const port = (server.address() as { port: number }).port;
const api = `http://127.0.0.1:${port}/api/v1`;

type Json = Record<string, any>;
interface Reply {
  status: number;
  body: Json;
}

async function call(method: string, path: string, token?: string, body?: unknown): Promise<Reply> {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: Json = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  return { status: response.status, body: parsed };
}

async function signIn(email: string, password: string): Promise<string> {
  const reply = await call('POST', '/auth/login', undefined, { email, password });
  if (reply.status !== 200 || !reply.body.token) throw new Error(`Could not sign in as ${email}: ${reply.status}`);
  return reply.body.token as string;
}

const MARGARET = 'senior-margaret';
const HAROLD = 'senior-harold';

let passed = 0;
const failures: string[] = [];
function expect(name: string, actual: Reply, status: number, extra?: (body: Json) => boolean) {
  const ok = actual.status === status && (extra ? extra(actual.body) : true);
  if (ok) {
    passed += 1;
    console.log(`  ok    ${name}`);
  } else {
    failures.push(`${name}: expected ${status}, got ${actual.status} ${JSON.stringify(actual.body).slice(0, 160)}`);
    console.log(`  FAIL  ${name} (got ${actual.status})`);
  }
}

// Sign in as every seeded role.
const tokens = {
  admin: await signIn('admin@eldercare.test', 'Admin-2026!'),
  primary: await signIn('primary@eldercare.test', 'Primary-2026!'),
  approver: await signIn('approver@eldercare.test', 'Approver-2026!'),
  caregiver: await signIn('caregiver@eldercare.test', 'Caregiver-2026!'),
  family: await signIn('family@eldercare.test', 'Family-2026!'),
  provider: await signIn('provider@eldercare.test', 'Provider-2026!'),
  senior: await signIn('senior@eldercare.test', 'Senior-2026!'),
  primary2: await signIn('primary2@eldercare.test', 'Primary2-2026!'),
  caregiver2: await signIn('caregiver2@eldercare.test', 'Caregiver2-2026!'),
  senior2: await signIn('senior2@eldercare.test', 'Senior2-2026!'),
  rider: await signIn('rider@eldercare.test', 'Rider-2026!'),
  rider2: await signIn('rider2@eldercare.test', 'Rider2-2026!'),
};

console.log('Primary caregiver (Daniel, circle owner of Margaret)');
expect('creates a medicine', await call('POST', '/care-hub/meds', tokens.primary, { name: 'Amlodipine', seniorId: MARGARET, form: 'Tablet', strength: '5 mg', reminderTimes: ['09:00'] }), 201);
expect('opens the vault list', await call('GET', `/vault/documents?seniorId=${MARGARET}`, tokens.primary), 200);
expect('invites a family observer', await call('POST', '/family-circles/invite', tokens.primary, { seniorId: MARGARET, circleRole: 'family' }), 201, (b) => Boolean(b.code));
const medsAsPrimary = await call('GET', '/family-circles/circles', tokens.primary);
expect('sees circle members', medsAsPrimary, 200, (b) => b.circles.some((c: Json) => c.seniorId === MARGARET && c.members.length >= 4));

console.log('Approver (Nora)');
expect('cannot change the care plan', await call('POST', '/care-hub/meds', tokens.approver, { name: 'Nope', seniorId: MARGARET }), 403);
expect('can read the vault', await call('GET', `/vault/documents?seniorId=${MARGARET}`, tokens.approver), 200);
expect('can log a vital reading', await call('POST', '/care-hub/vitals', tokens.approver, { seniorId: MARGARET, metric: 'weight', value: 70 }), 201);

console.log('Active caregiver (Grace, shift scheduled, not clocked in)');
expect('cannot open the vault before clock-in', await call('GET', `/vault/documents?seniorId=${MARGARET}`, tokens.caregiver), 403);
expect('cannot log vitals outside a shift', await call('POST', '/care-hub/vitals', tokens.caregiver, { seniorId: MARGARET, metric: 'weight', value: 70 }), 403);
const shiftId = 'shift-seed-margaret-grace';
expect('clock-in refused away from home', await call('POST', `/shifts/${shiftId}/check-in`, tokens.caregiver, { lat: 37.80, lng: -122.45 }), 403);
expect('clock-in accepted inside the home geofence', await call('POST', `/shifts/${shiftId}/check-in`, tokens.caregiver, { lat: 37.7749, lng: -122.4194 }), 200, (b) => b.status === 'on_duty');
expect('logs a vital while on duty', await call('POST', '/care-hub/vitals', tokens.caregiver, { seniorId: MARGARET, metric: 'bloodSugar', value: 110 }), 201);
expect('opens break-glass medical ID', await call('GET', `/vault/break-glass?seniorId=${MARGARET}`, tokens.caregiver), 200, (b) => Boolean(b.card?.name));
expect('clock-out needs handoff notes', await call('POST', `/shifts/${shiftId}/check-out`, tokens.caregiver, { handoffNotes: '' }), 400);
expect('clock-out with handoff notes', await call('POST', `/shifts/${shiftId}/check-out`, tokens.caregiver, { handoffNotes: 'Ate lunch, took morning medicines.' }), 200, (b) => b.status === 'completed');
expect('clinical access ends at clock-out', await call('POST', '/care-hub/vitals', tokens.caregiver, { seniorId: MARGARET, metric: 'weight', value: 70 }), 403);

console.log('Family observer (Tom)');
const familyBootstrap = await call('GET', '/bootstrap', tokens.family);
expect('sees no medications', familyBootstrap, 200, (b) => b.medications.length === 0);
expect('sees no vitals or documents', familyBootstrap, 200, (b) => b.vitals.length === 0 && b.documents.length === 0);
expect('cannot change the care plan', await call('POST', '/care-hub/meds', tokens.family, { name: 'Nope', seniorId: MARGARET }), 403);
expect('cannot invite others', await call('POST', '/family-circles/invite', tokens.family, { seniorId: MARGARET, circleRole: 'family' }), 403);
expect('cannot open the vault', await call('GET', `/vault/documents?seniorId=${MARGARET}`, tokens.family), 403);
const taskId = 'task-seed-1';
expect('volunteers for an open task', await call('POST', `/care-hub/tasks/${taskId}/claim`, tokens.family), 200, (b) => b.assignee === 'Tom Ellis');
expect('family sees the open task board', familyBootstrap, 200, (b) => b.tasks.length >= 1);

console.log('Healthcare provider (Dr. Shah)');
expect('reads the vault', await call('GET', `/vault/documents?seniorId=${MARGARET}`, tokens.provider), 200);
expect('reads medications', await call('GET', '/bootstrap', tokens.provider), 200, (b) => b.medications.length >= 1);
expect('cannot change the care plan', await call('POST', '/care-hub/meds', tokens.provider, { name: 'Nope', seniorId: MARGARET }), 403);
expect('submits a dose suggestion', await call('POST', '/provider/suggestions', tokens.provider, { seniorId: MARGARET, kind: 'dose_change', detail: 'Lower Lisinopril to 5 mg if systolic stays under 110.' }), 201);
const suggestions = await call('GET', `/provider/suggestions?seniorId=${MARGARET}`, tokens.primary);
expect('primary sees the review queue', suggestions, 200, (b) => b.suggestions.length >= 1);
const suggestionId = suggestions.body.suggestions[0]?.id as string;
expect('primary approves the suggestion', await call('POST', `/provider/suggestions/${suggestionId}/decide`, tokens.primary, { decision: 'approve' }), 200, (b) => b.status === 'approved');
expect('a decided suggestion cannot be decided again', await call('POST', `/provider/suggestions/${suggestionId}/decide`, tokens.primary, { decision: 'reject' }), 409);

console.log('Senior (Margaret)');
const seniorBootstrap = await call('GET', '/bootstrap', tokens.senior);
expect('sees her medications', seniorBootstrap, 200, (b) => b.medications.length >= 1);
expect('cannot add a medicine', await call('POST', '/care-hub/meds', tokens.senior, { name: 'Nope', seniorId: MARGARET }), 403);
const medId = 'med-seed-1';
expect('confirms a dose she took', await call('PATCH', `/care-hub/meds/${medId}`, tokens.senior, { status: 'taken' }), 200, (b) => b.history.length >= 1);
expect('history is kept, not replaced', await call('PATCH', `/care-hub/meds/${medId}`, tokens.senior, { status: 'skipped' }), 200, (b) => b.history.length >= 2);
expect('cannot change lifecycle', await call('PATCH', `/care-hub/meds/${medId}`, tokens.senior, { lifecycle: 'paused' }), 403);
expect('cannot read Harold\'s records', await call('GET', `/care-hub/doctors?seniorId=${HAROLD}`, tokens.senior), 403);

console.log('Second circle (Sarah is primary for Harold, family for Margaret)');
expect('primary of Harold can read his vault', await call('GET', `/vault/documents?seniorId=${HAROLD}`, tokens.primary2), 200);
expect('same person has family access only to Margaret', await call('GET', `/vault/documents?seniorId=${MARGARET}`, tokens.primary2), 403);
expect('Harold\'s caregiver sees only his own circle', await call('GET', `/vault/documents?seniorId=${MARGARET}`, tokens.caregiver2), 403);
expect('Harold\'s senior login cannot open Margaret', await call('GET', `/care-hub/doctors?seniorId=${MARGARET}`, tokens.senior2), 403);

console.log('Medical rider (Marcus) and transport');
expect('rider cannot open the vault', await call('GET', `/vault/documents?seniorId=${MARGARET}`, tokens.rider), 403);
expect('rider cannot log a vital', await call('POST', '/care-hub/vitals', tokens.rider, { seniorId: MARGARET, metric: 'weight', value: 70 }), 403);
const riderSnapshot = await call('GET', '/bootstrap', tokens.rider);
expect('rider snapshot carries no medications or vitals', riderSnapshot, 200, (b) => b.medications.length === 0 && b.vitals.length === 0 && b.documents.length === 0);
expect('rider snapshot strips the senior\'s medical fields', riderSnapshot, 200, (b) => (b.seniors ?? []).every((s: Json) => !s.allergies?.length && !s.conditions?.length));

const trip = await call('POST', '/trips', tokens.primary, {
  seniorId: MARGARET,
  tripType: 'ROUND_TRIP',
  pickupAddress: '14 Alder Street',
  dropoffAddress: 'City General Hospital, Dialysis',
  mobilityFlags: ['wheelchair ramp'],
  scheduledAt: new Date(Date.now() + 3 * 3600_000).toISOString(),
});
expect('primary books a round trip', trip, 201, (b) => /^\d{4}$/.test(b.pickupPin ?? ''));
const tripId = trip.body.id as string;
const primaryTrips = await call('GET', `/trips?seniorId=${MARGARET}`, tokens.primary);
const pin = primaryTrips.body.trips.find((item: Json) => item.id === tripId)?.pickupPin as string;
expect('primary sees the pickup PIN', primaryTrips, 200, () => /^\d{4}$/.test(pin ?? ''));
expect('senior sees the pickup PIN to share', await call('GET', `/trips?seniorId=${MARGARET}`, tokens.senior), 200, (b) => b.trips.some((item: Json) => item.id === tripId && item.pickupPin === pin));
expect('rider cannot assign a trip', await call('POST', `/trips/${tripId}/assign`, tokens.rider, { riderId: 'rider-marcus' }), 403);
expect('dispatch assigns Marcus', await call('POST', `/trips/${tripId}/assign`, tokens.admin, { riderId: 'rider-marcus' }), 200, (b) => b.status === 'RIDER_ASSIGNED');
expect('Ana cannot move Marcus\'s trip', await call('POST', `/trips/${tripId}/transition`, tokens.rider2, { to: 'ACCEPTED' }), 403);
expect('Marcus accepts', await call('POST', `/trips/${tripId}/transition`, tokens.rider, { to: 'ACCEPTED' }), 200, (b) => b.status === 'ACCEPTED');
expect('cannot skip a stage', await call('POST', `/trips/${tripId}/transition`, tokens.rider, { to: 'SENIOR_ONBOARD' }), 409);
expect('Marcus heads to pickup', await call('POST', `/trips/${tripId}/transition`, tokens.rider, { to: 'EN_ROUTE' }), 200);
expect('Marcus arrives at pickup', await call('POST', `/trips/${tripId}/transition`, tokens.rider, { to: 'ARRIVED_PICKUP' }), 200);
expect('wrong pickup PIN refused', await call('POST', `/trips/${tripId}/transition`, tokens.rider, { to: 'SENIOR_ONBOARD', pin: pin === '0000' ? '1111' : '0000' }), 400);
expect('correct pickup PIN boards the senior', await call('POST', `/trips/${tripId}/transition`, tokens.rider, { to: 'SENIOR_ONBOARD', pin }), 200, (b) => b.status === 'SENIOR_ONBOARD' && b.pickupPinVerified !== false);
expect('rider snapshot never shows the PIN', await call('GET', '/trips', tokens.rider), 200, (b) => b.trips.every((item: Json) => !('pickupPin' in item) || !item.pickupPin));
expect('arrives at the hospital', await call('POST', `/trips/${tripId}/transition`, tokens.rider, { to: 'ARRIVED_FACILITY' }), 200);
expect('completion needs a drop-off note', await call('POST', `/trips/${tripId}/transition`, tokens.rider, { to: 'COMPLETED', note: '' }), 400);
expect('completes with drop-off note', await call('POST', `/trips/${tripId}/transition`, tokens.rider, { to: 'COMPLETED', note: 'Handed to clinic reception' }), 200, (b) => b.status === 'COMPLETED');

console.log('Concierge and dispatch safety');
const request = await call('POST', '/concierge/requests', tokens.primary, { seniorId: MARGARET, type: 'errand', title: 'Collect prescription' });
expect('primary creates a request', request, 201, (b) => Boolean(b.id));
expect('family cannot create a request', await call('POST', '/concierge/requests', tokens.family, { seniorId: MARGARET, type: 'errand', title: 'Nope' }), 403);
const requestId = request.body.id as string;
expect('rider cannot assign a request', await call('POST', `/dispatch/requests/${requestId}/assign`, tokens.rider, { riderId: 'rider-marcus' }), 403);
expect('primary places the spending hold on the request', await call('POST', `/concierge/requests/${requestId}/approve`, tokens.primary, { amount: 40 }), 200);
expect('dispatch assigns Marcus to the request', await call('POST', `/dispatch/requests/${requestId}/assign`, tokens.admin, { riderId: 'rider-marcus' }), 200);
expect('Ana cannot verify a PIN on Marcus\'s job', await call('POST', '/dispatch/verify-pin', tokens.rider2, { requestId, pin: '1234' }), 403);
expect('wrong safe-entry PIN refused', await call('POST', '/dispatch/verify-pin', tokens.rider, { requestId, pin: '0000' }), 400);
expect('completing without PIN is refused', await call('POST', `/concierge/requests/${requestId}/complete`, tokens.rider, {}), 409);
const seniorRequests = await call('GET', '/concierge/requests', tokens.senior);
expect('senior sees the safe-entry PIN for her own request', seniorRequests, 200, (b) => b.requests.some((item: Json) => item.id === requestId && /^\d{4}$/.test(item.safeEntryPin ?? '')));

console.log('Audit trail and admin-only areas');
const audit = await call('GET', '/audit', tokens.admin);
expect('admin reads the audit log', audit, 200, (b) => b.entries.length > 0);
expect('the audit log records break-glass access', audit, 200, (b) => b.entries.some((item: Json) => item.action === 'vault.break_glass'));
expect('primary cannot read the audit log', await call('GET', '/audit', tokens.primary), 403);
expect('primary cannot open admin tools', await call('GET', '/admin/users', tokens.primary), 403);

console.log('Joining a circle with an invite');
const invite = await call('POST', '/family-circles/invite', tokens.primary, { seniorId: MARGARET, circleRole: 'provider' });
expect('primary creates a provider invite', invite, 201);
const joined = await call('POST', '/family-circles/join', tokens.admin, { code: invite.body.code });
expect('a member joins with the invite code', joined, 201, (b) => b.circleRole === 'provider');
expect('the same invite cannot be used twice', await call('POST', '/family-circles/join', tokens.approver, { code: invite.body.code }), 400);

console.log('Sign-in protection');
let limited = 0;
for (let attempt = 0; attempt < 12; attempt += 1) {
  const reply = await call('POST', '/auth/login', undefined, { email: 'family@eldercare.test', password: 'wrong-password' });
  if (reply.status === 429) limited += 1;
}
if (limited > 0) {
  passed += 1;
  console.log('  ok    repeated wrong passwords are rate limited');
} else {
  failures.push('login rate limit: no 429 after 12 wrong passwords');
  console.log('  FAIL  repeated wrong passwords are rate limited');
}

server.close();
await closeDatabase();
void db;

console.log(`\n${passed} checks passed, ${failures.length} failed.`);
if (failures.length) {
  console.log(failures.map((item) => `  - ${item}`).join('\n'));
  process.exit(1);
}
process.exit(0);
