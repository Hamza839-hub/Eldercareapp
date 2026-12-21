/**
 * Endpoint matrix. Seeds a fresh temp database, starts the API in this process, then calls every route as every
 * seeded account. Checks: no route returns 500; signed-out calls get 401; roles listed as allowed are not refused;
 * roles listed as denied get 403; cross-senior isolation holds (no other senior's data appears in a response).
 *
 * Denied roles run before allowed roles, so a denial is checked against untouched state; allowed roles then
 * act on resources that may already have changed, so 404 and 409 are accepted for them.
 * Run with: npm run test:endpoints   (from apps/server)
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.env.PGDATA = mkdtempSync(join(tmpdir(), 'endpoints-test-'));
delete process.env.SMTP_HOST;
delete process.env.SMTP_FROM;

execFileSync(process.execPath, [join(serverDir, '../../node_modules/tsx/dist/cli.mjs'), 'src/seed.ts'], {
  cwd: serverDir,
  env: process.env,
  stdio: 'pipe',
});

const { openDatabase, closeDatabase } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
await openDatabase();

const server = createServer(createApp());
await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()));
const port = (server.address() as { port: number }).port;
const api = `http://127.0.0.1:${port}/api/v1`;

type Json = Record<string, any>;
interface Reply {
  status: number;
  body: Json;
  raw: string;
}

async function call(method: string, path: string, token?: string, body?: unknown): Promise<Reply> {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  let parsed: Json = {};
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    parsed = { raw };
  }
  return { status: response.status, body: parsed, raw };
}

const ROLES = ['admin', 'primary', 'approver', 'caregiver', 'family', 'provider', 'senior', 'rider', 'primary2', 'caregiver2', 'senior2', 'rider2'] as const;
type Role = (typeof ROLES)[number];

const ACCOUNTS: Record<Role, { email: string; password: string }> = {
  admin: { email: 'admin@eldercare.test', password: 'Admin-2026!' },
  primary: { email: 'primary@eldercare.test', password: 'Primary-2026!' },
  approver: { email: 'approver@eldercare.test', password: 'Approver-2026!' },
  caregiver: { email: 'caregiver@eldercare.test', password: 'Caregiver-2026!' },
  family: { email: 'family@eldercare.test', password: 'Family-2026!' },
  provider: { email: 'provider@eldercare.test', password: 'Provider-2026!' },
  senior: { email: 'senior@eldercare.test', password: 'Senior-2026!' },
  rider: { email: 'rider@eldercare.test', password: 'Rider-2026!' },
  primary2: { email: 'primary2@eldercare.test', password: 'Primary2-2026!' },
  caregiver2: { email: 'caregiver2@eldercare.test', password: 'Caregiver2-2026!' },
  senior2: { email: 'senior2@eldercare.test', password: 'Senior2-2026!' },
  rider2: { email: 'rider2@eldercare.test', password: 'Rider2-2026!' },
};

const tokens = {} as Record<Role, string>;
const userIds = {} as Record<Role, string>;
for (const role of ROLES) {
  const reply = await call('POST', '/auth/login', undefined, ACCOUNTS[role]);
  if (reply.status !== 200 || !reply.body.token) throw new Error(`Sign-in failed for ${role}: ${reply.status}`);
  tokens[role] = reply.body.token;
  userIds[role] = reply.body.user?.id ?? '';
}

const M = 'senior-margaret';
const future = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

// Records created during setup. Each one is used by later cases.
const ids: Record<string, string> = {
  med: 'med-seed-1',
  doctor: 'doctor-seed-1',
  doc: '',
  doc2: '',
  task: 'task-seed-1',
  shift: 'shift-seed-margaret-grace',
  trip: '',
  request: '',
  incident: '',
  suggestion: '',
  member: '',
};

const setupNotes: string[] = [];
function pick(body: Json, key: string): string {
  return typeof body[key] === 'string' ? body[key] : '';
}

{
  const doc = await call('POST', '/vault/upload', tokens.admin, { seniorId: M, name: 'Setup record.pdf', critical: false });
  ids.doc = pick(doc.body, 'id');
  setupNotes.push(`vault upload ${doc.status} ${ids.doc}`);
  const doc2 = await call('POST', '/vault/upload', tokens.admin, { seniorId: M, name: 'Delete me.pdf', critical: false });
  ids.doc2 = pick(doc2.body, 'id');
  setupNotes.push(`vault upload (for delete) ${doc2.status} ${ids.doc2}`);

  const trip = await call('POST', '/trips', tokens.primary, {
    seniorId: M,
    tripType: 'ONE_WAY',
    pickupAddress: '14 Alder Street',
    dropoffAddress: 'General Hospital',
    scheduledAt: future(24),
  });
  ids.trip = pick(trip.body, 'id');
  setupNotes.push(`trip ${trip.status} ${ids.trip}`);
  const assign = await call('POST', `/trips/${ids.trip}/assign`, tokens.admin, { riderId: 'rider-marcus' });
  setupNotes.push(`trip assign ${assign.status}`);

  const request = await call('POST', '/concierge/requests', tokens.primary, {
    seniorId: M,
    title: 'Pick up prescriptions',
    type: 'errand',
  });
  ids.request = pick(request.body, 'id');
  setupNotes.push(`concierge request ${request.status} ${ids.request}`);

  const incident = await call('POST', '/sos/trigger', tokens.senior, { seniorId: M, reason: 'Test alert' });
  ids.incident = pick(incident.body, 'id');
  setupNotes.push(`sos trigger ${incident.status} ${ids.incident}`);

  const suggestion = await call('POST', '/provider/suggestions', tokens.provider, {
    seniorId: M,
    kind: 'note',
    detail: 'Check blood pressure again next week.',
  });
  ids.suggestion = pick(suggestion.body, 'id');
  setupNotes.push(`suggestion ${suggestion.status} ${ids.suggestion}`);

  const invite = await call('POST', '/family-circles/invite', tokens.primary, { seniorId: M, circleRole: 'family' });
  setupNotes.push(`invite ${invite.status}`);
  ids.member = userIds.family;
}

// Margaret's own family member can see her circle (positive control for the isolation checks above).
{
  const reply = await call('GET', '/family-circles/circles', tokens.family);
  if (!reply.raw.includes(M)) failures.push('positive control: family observer cannot see Margaret in their circles');
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
interface Case {
  name: string;
  method: Method;
  path: string;
  body?: () => unknown;
  /** Public routes are not checked for sign-in. */
  public?: boolean;
  /** Roles that must be refused with 403. */
  deny?: Role[];
  /** Roles that must not be refused with 401 or 403. */
  allow?: Role[];
  /** Acceptable status codes beyond the allow rule, for example 503 when email is not configured. */
  accept?: number[];
}

const ADMIN: Role[] = ['admin'];
const CARE_TEAM: Role[] = ['admin', 'primary'];
const EVERYONE_BUT: (...excluded: Role[]) => Role[] = (...excluded) => ROLES.filter((r) => !excluded.includes(r));

const cases: Case[] = [
  // Public and session
  { name: 'system status', method: 'GET', path: '/system/status', public: true },
  { name: 'setup status', method: 'GET', path: '/auth/setup-status', public: true },
  { name: 'login (wrong password)', method: 'POST', path: '/auth/login', public: true, body: () => ({ email: 'nobody@x.test', password: 'wrong' }) },
  { name: 'signup (empty)', method: 'POST', path: '/auth/signup', public: true, body: () => ({}) },
  { name: 'signup verify (empty)', method: 'POST', path: '/auth/signup/verify', public: true, body: () => ({}) },
  // Once an administrator exists this refuses with 4xx; it must never 500.
  { name: 'setup admin (already set up)', method: 'POST', path: '/auth/setup-admin', public: true, body: () => ({ name: 'X', email: 'x@x.test', password: 'password123' }) },
  { name: 'me', method: 'GET', path: '/auth/me', allow: ROLES as unknown as Role[] },
  { name: 'bootstrap', method: 'GET', path: '/bootstrap', allow: ROLES as unknown as Role[] },

  // Seniors
  { name: 'list seniors', method: 'GET', path: '/seniors', allow: ROLES as unknown as Role[] },
  { name: 'create senior', method: 'POST', path: '/seniors', body: () => ({ name: 'Test Senior', age: 80 }), allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'update senior', method: 'PATCH', path: `/seniors/${M}`, body: () => ({ location: 'Home' }), allow: CARE_TEAM, deny: ['family', 'caregiver', 'approver', 'provider', 'senior', 'rider', 'primary2', 'caregiver2', 'senior2', 'rider2'] },
  { name: 'senior members', method: 'GET', path: `/seniors/${M}/members`, allow: CARE_TEAM, deny: ['family', 'caregiver', 'approver', 'provider', 'senior', 'rider', 'primary2', 'caregiver2', 'senior2', 'rider2'] },
  { name: 'list senior invites', method: 'GET', path: `/seniors/${M}/invites`, allow: CARE_TEAM, deny: ['family', 'caregiver', 'approver', 'provider', 'senior', 'rider'] },
  { name: 'create senior invite', method: 'POST', path: `/seniors/${M}/invites`, body: () => ({ circleRole: 'family' }), allow: CARE_TEAM, deny: ['family', 'caregiver', 'approver', 'provider', 'senior', 'rider'] },
  { name: 'nearby riders', method: 'GET', path: `/seniors/${M}/nearby-riders`, allow: ['admin', 'primary', 'approver', 'caregiver', 'senior'], deny: ['family', 'provider', 'rider', 'primary2', 'caregiver2', 'senior2', 'rider2'] },

  // Family circles
  { name: 'list circles', method: 'GET', path: '/family-circles/circles', allow: ROLES as unknown as Role[] },
  { name: 'circle invite', method: 'POST', path: '/family-circles/invite', body: () => ({ seniorId: M, circleRole: 'family' }), allow: CARE_TEAM, deny: ['family', 'caregiver', 'approver', 'provider', 'senior', 'rider', 'caregiver2', 'senior2', 'rider2'] },
  { name: 'circle join (bad code)', method: 'POST', path: '/family-circles/join', body: () => ({ code: 'NOPE-0000' }) },
  { name: 'set backup SOS', method: 'POST', path: '/family-circles/members/{member}/backup', body: () => ({ seniorId: M, isBackupSos: true }), allow: CARE_TEAM, deny: ['family', 'caregiver', 'approver', 'provider', 'senior', 'rider'] },

  // Care hub
  { name: 'care dashboard', method: 'GET', path: '/care-hub/dashboard', allow: ROLES as unknown as Role[] },
  { name: 'create medication', method: 'POST', path: '/care-hub/meds', body: () => ({ seniorId: M, name: 'Aspirin', dose: '81 mg', schedule: 'Daily · 9:00 AM', time: '9:00 AM', instructions: 'With food' }), allow: CARE_TEAM, deny: ['approver', 'family', 'caregiver', 'provider', 'senior', 'rider', 'primary2', 'caregiver2', 'senior2', 'rider2'] },
  { name: 'update medication', method: 'PATCH', path: '/care-hub/meds/{med}', body: () => ({ status: 'pending' }), allow: CARE_TEAM, deny: ['family', 'provider', 'senior', 'rider', 'caregiver2', 'senior2', 'rider2'] },
  { name: 'list doctors', method: 'GET', path: `/care-hub/doctors?seniorId=${M}`, allow: ['admin', 'primary', 'approver', 'provider', 'senior'], deny: ['family', 'caregiver', 'rider', 'senior2', 'primary2', 'caregiver2', 'rider2'] },
  { name: 'create doctor', method: 'POST', path: '/care-hub/doctors', body: () => ({ seniorId: M, name: 'Dr. Test', specialty: 'GP', clinic: 'Clinic', phone: '+1 415 555 0000' }), allow: CARE_TEAM, deny: ['family', 'caregiver', 'approver', 'provider', 'senior', 'rider'] },
  { name: 'log vital', method: 'POST', path: '/care-hub/vitals', body: () => ({ seniorId: M, metric: 'bloodSugar', value: 110, unit: 'mg/dL' }), allow: ['admin', 'primary', 'approver'], deny: ['family', 'provider', 'senior', 'rider', 'caregiver'] },
  // An active caregiver logs vitals only while on duty; the seeded shift is not on duty, so they are refused.
  { name: 'export vitals PDF', method: 'GET', path: `/care-hub/vitals/export-pdf?seniorId=${M}`, allow: ['admin', 'primary', 'approver', 'provider', 'senior'], deny: ['family', 'rider', 'caregiver'] },
  { name: 'create task', method: 'POST', path: '/care-hub/tasks', body: () => ({ seniorId: M, title: 'Buy groceries', category: 'errand', dueDate: 'Friday' }), allow: CARE_TEAM, deny: ['family', 'caregiver', 'approver', 'provider', 'senior', 'rider'] },
  { name: 'claim task', method: 'POST', path: '/care-hub/tasks/{task}/claim', allow: ['admin', 'family'], deny: ['primary', 'approver', 'caregiver', 'provider', 'senior', 'rider', 'senior2'] },
  { name: 'update task', method: 'PATCH', path: '/care-hub/tasks/{task}', body: () => ({ status: 'done' }), allow: CARE_TEAM, deny: ['family', 'provider', 'senior', 'rider', 'caregiver2', 'senior2', 'rider2'] },

  { name: 'delete doctor', method: 'DELETE', path: '/care-hub/doctors/{doctor}', allow: CARE_TEAM, deny: ['family', 'caregiver', 'approver', 'provider', 'senior', 'rider', 'senior2'] },

  // Monitoring
  { name: 'list sensors', method: 'GET', path: `/monitoring/sensors?seniorId=${M}`, allow: ['admin', 'primary', 'approver', 'caregiver', 'family', 'provider', 'senior', 'rider', 'primary2'], deny: ['caregiver2', 'senior2', 'rider2'] },
  { name: 'create sensor event', method: 'POST', path: '/monitoring/sensors', body: () => ({ seniorId: M, kind: 'first-motion', detail: 'Kitchen' }), allow: ['admin', 'senior'], deny: ['primary', 'approver', 'caregiver', 'family', 'provider', 'rider', 'senior2'] },
  { name: 'family map', method: 'GET', path: `/monitoring/family-map?seniorId=${M}` },
  { name: 'update family map', method: 'PATCH', path: '/monitoring/family-map/fam-none', body: () => ({ sharing: true }) },
  { name: 'list messages', method: 'GET', path: `/monitoring/messages?seniorId=${M}` },
  { name: 'post message', method: 'POST', path: '/monitoring/messages', body: () => ({ seniorId: M, text: 'Hello from the test' }) },
  { name: 'list reminders', method: 'GET', path: `/monitoring/reminders?seniorId=${M}` },
  { name: 'confirm reminder', method: 'POST', path: '/monitoring/reminders/rem-none/confirm', body: () => ({}) },

  // Vault
  { name: 'list documents', method: 'GET', path: `/vault/documents?seniorId=${M}`, allow: ['admin', 'primary', 'approver', 'provider'], deny: ['family', 'caregiver', 'senior', 'rider', 'senior2', 'primary2'] },
  { name: 'upload document', method: 'POST', path: '/vault/upload', body: () => ({ seniorId: M, name: 'Test.pdf', critical: false }), allow: CARE_TEAM, deny: ['approver', 'family', 'caregiver', 'provider', 'senior', 'rider', 'senior2'] },
  // Revoke is run after the denied roles, so the denied roles see the record untouched.
  { name: 'revoke document', method: 'POST', path: '/vault/documents/{doc}/revoke', allow: CARE_TEAM, deny: ['family', 'provider', 'senior', 'rider', 'caregiver', 'approver', 'senior2'] },
  // Break-glass is an emergency right of an active caregiver (always audited). The primary does not hold it.
  { name: 'break-glass', method: 'GET', path: `/vault/break-glass?seniorId=${M}`, allow: ['admin', 'caregiver'], deny: ['primary', 'family', 'provider', 'senior', 'rider', 'senior2'] },
  // The ER card holds clinical detail: an active caregiver sees it only while on duty.
  { name: 'ER card', method: 'GET', path: `/vault/er-card?seniorId=${M}`, allow: ['admin', 'primary', 'approver', 'provider', 'senior'], deny: ['family', 'rider', 'senior2', 'caregiver'] },

  { name: 'delete vault document', method: 'DELETE', path: '/vault/documents/{doc2}', allow: CARE_TEAM, deny: ['family', 'provider', 'senior', 'rider', 'caregiver', 'approver', 'senior2'] },

  // Concierge
  { name: 'list concierge requests', method: 'GET', path: '/concierge/requests', allow: ROLES as unknown as Role[] },
  { name: 'create concierge request', method: 'POST', path: '/concierge/requests', body: () => ({ seniorId: M, title: 'Buy milk', type: 'grocery' }), allow: ['admin', 'primary', 'approver', 'caregiver', 'senior'], deny: ['family', 'provider', 'rider'] },
  // Status updates come from riders and dispatchers only.
  { name: 'update concierge request', method: 'PATCH', path: '/concierge/requests/{request}', body: () => ({ status: 'RIDER_ARRIVE_STORE' }), allow: ['admin', 'rider'], deny: ['primary', 'approver', 'caregiver', 'family', 'provider', 'senior', 'rider2'] },
  { name: 'approve spending hold', method: 'POST', path: '/concierge/requests/{request}/approve', body: () => ({}), allow: ['admin', 'primary', 'approver'], deny: ['caregiver', 'family', 'provider', 'senior', 'rider'] },
  { name: 'concierge OCR', method: 'POST', path: '/concierge/requests/{request}/ocr', body: () => ({ amount: 24.5 }), allow: ['admin', 'rider'], deny: ['primary', 'approver', 'caregiver', 'family', 'provider', 'senior'] },
  { name: 'complete concierge request', method: 'POST', path: '/concierge/requests/{request}/complete', body: () => ({}), allow: ['admin', 'rider'], deny: ['primary', 'approver', 'caregiver', 'family', 'provider', 'senior'] },
  { name: 'cancel concierge request', method: 'POST', path: '/concierge/requests/{request}/cancel', body: () => ({}), allow: ['admin', 'primary', 'approver', 'caregiver'], deny: ['family', 'provider', 'rider'] },

  // Location: each device reports its own position; the server takes the identity from the token.
  { name: 'rider location ping', method: 'POST', path: '/location/rider', body: () => ({ lat: 37.776, lng: -122.418 }), allow: ['rider'], deny: EVERYONE_BUT('rider', 'rider2') },
  { name: 'senior location ping', method: 'POST', path: '/location/senior', body: () => ({ lat: 37.7749, lng: -122.4194 }), allow: ['senior', 'senior2'], deny: EVERYONE_BUT('senior', 'senior2') },

  // Dispatch (admin and riders only)
  { name: 'dispatch riders list', method: 'GET', path: '/dispatch/riders', allow: ['admin', 'rider'], deny: EVERYONE_BUT('admin', 'rider', 'rider2') },
  { name: 'dispatch find rider', method: 'POST', path: '/dispatch/find-rider', body: () => ({ seniorId: M }), allow: ['admin', 'rider'], deny: EVERYONE_BUT('admin', 'rider', 'rider2') },
  { name: 'dispatch rider status', method: 'POST', path: '/dispatch/riders/rider-ana/status', body: () => ({ status: 'online' }), allow: ['admin', 'rider2'], deny: EVERYONE_BUT('admin', 'rider2') },
  { name: 'dispatch assign request', method: 'POST', path: '/dispatch/requests/{request}/assign', body: () => ({ riderId: 'rider-ana' }), allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'dispatch verify PIN', method: 'POST', path: '/dispatch/verify-pin', body: () => ({ requestId: '{request}', pin: '0000' }), allow: ['admin', 'rider'], deny: EVERYONE_BUT('admin', 'rider', 'rider2') },

  // Payments (admin and payers/approvers)
  { name: 'payment config', method: 'GET', path: '/payments/config', allow: ['admin', 'primary', 'approver', 'primary2'], deny: ['caregiver', 'family', 'provider', 'senior', 'rider', 'caregiver2', 'senior2', 'rider2'] },
  { name: 'payment intent', method: 'POST', path: '/payments/intent', body: () => ({ requestId: '{request}' }), allow: ['admin', 'primary', 'approver'], deny: ['caregiver', 'family', 'provider', 'senior', 'rider'] },
  { name: 'payment hold', method: 'POST', path: '/payments/hold', body: () => ({ requestId: '{request}' }), allow: ['admin', 'primary', 'approver'], deny: ['caregiver', 'family', 'provider', 'senior', 'rider'] },
  { name: 'payment capture', method: 'POST', path: '/payments/capture', body: () => ({ requestId: '{request}' }), allow: ['admin', 'primary', 'approver'], deny: ['caregiver', 'family', 'provider', 'senior', 'rider'] },
  { name: 'payment ledger', method: 'GET', path: '/payments/ledger', allow: ['admin', 'primary', 'approver'], deny: ['caregiver', 'family', 'provider', 'senior', 'rider'] },

  // SOS. Resolve accepts anyone linked to the senior, and riders on the incident; close and escalate are admin only.
  { name: 'list SOS incidents', method: 'GET', path: '/sos/incidents', allow: ROLES as unknown as Role[] },
  { name: 'list SOS alerts', method: 'GET', path: '/sos/alerts', allow: ['admin', 'rider', 'rider2'], deny: EVERYONE_BUT('admin', 'rider', 'rider2') },
  { name: 'SOS dispatch rider', method: 'POST', path: '/sos/{incident}/dispatch-rider', body: () => ({}), allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'SOS rider accept', method: 'POST', path: '/sos/{incident}/rider/accept', body: () => ({}), allow: ['admin', 'rider'], deny: EVERYONE_BUT('admin', 'rider', 'rider2') },
  { name: 'SOS rider on-site', method: 'POST', path: '/sos/{incident}/rider/on-site', body: () => ({}), allow: ['admin', 'rider'], deny: EVERYONE_BUT('admin', 'rider', 'rider2') },
  { name: 'SOS rider safe', method: 'POST', path: '/sos/{incident}/rider/safe', body: () => ({}), allow: ['admin', 'rider'], deny: EVERYONE_BUT('admin', 'rider', 'rider2') },
  { name: 'SOS escalate', method: 'POST', path: '/sos/{incident}/escalate', body: () => ({}), allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'SOS dispatch welfare', method: 'POST', path: '/sos/{incident}/dispatch-welfare', body: () => ({}), allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'SOS 911 handoff', method: 'POST', path: '/sos/{incident}/911', body: () => ({}), allow: ['admin', 'rider'], deny: EVERYONE_BUT('admin', 'rider', 'rider2') },
  { name: 'SOS close', method: 'POST', path: '/sos/{incident}/close', body: () => ({}), allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'SOS resolve', method: 'POST', path: '/sos/{incident}/resolve', body: () => ({}), allow: ['admin', 'primary', 'senior'], deny: ['senior2', 'caregiver2', 'rider2'] },
  { name: 'trigger SOS', method: 'POST', path: '/sos/trigger', body: () => ({ seniorId: M, reason: 'Help' }), allow: ['senior', 'admin', 'primary', 'caregiver'], deny: ['senior2', 'caregiver2', 'rider2'] },

  // Shifts (EVV). A person sees only their own shifts, unless they manage the circle's schedule.
  { name: 'list shifts', method: 'GET', path: `/shifts?seniorId=${M}`, allow: ['admin', 'primary', 'approver', 'caregiver', 'family', 'provider', 'senior', 'rider', 'primary2'], deny: ['senior2', 'caregiver2', 'rider2'] },
  { name: 'schedule shift', method: 'POST', path: '/shifts', body: () => ({ seniorId: M, caregiverUserId: '{caregiverId}', scheduledStart: future(72), scheduledEnd: future(76) }), allow: CARE_TEAM, deny: ['approver', 'caregiver', 'family', 'provider', 'senior', 'rider'] },
  { name: 'shift check-in (not own)', method: 'POST', path: '/shifts/{shift}/check-in', body: () => ({ lat: 37.7749, lng: -122.4194 }), deny: ['primary', 'family', 'senior', 'rider', 'approver', 'provider'] },
  { name: 'shift check-out (not own)', method: 'POST', path: '/shifts/{shift}/check-out', body: () => ({ handoffNotes: 'Done' }), deny: ['primary', 'family', 'senior', 'rider', 'approver', 'provider'] },

  // Trips (NEMT)
  { name: 'list trips (senior scope)', method: 'GET', path: `/trips?seniorId=${M}`, allow: ['admin', 'primary', 'approver', 'caregiver', 'family', 'senior', 'provider', 'primary2', 'rider'], deny: ['senior2', 'caregiver2'] },
  { name: 'book trip', method: 'POST', path: '/trips', body: () => ({ seniorId: M, tripType: 'ONE_WAY', pickupAddress: 'A', dropoffAddress: 'B', scheduledAt: future(30) }), allow: ['admin', 'primary', 'approver', 'caregiver'], deny: ['family', 'provider', 'senior', 'rider'] },
  { name: 'assign trip rider', method: 'POST', path: '/trips/{trip}/assign', body: () => ({ riderId: 'rider-ana' }), allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'trip transition (rider2 not assigned)', method: 'POST', path: '/trips/{trip}/transition', body: () => ({ to: 'ACCEPTED' }), allow: ['rider'], deny: ['rider2', 'primary', 'family', 'senior', 'provider', 'admin'] },
  { name: 'trip deviation report', method: 'POST', path: '/trips/{trip}/deviation', body: () => ({ note: 'Detour' }), allow: ['rider'], deny: ['admin', 'primary', 'family', 'senior', 'provider', 'rider2'] },

  // Provider review queue
  { name: 'list suggestions', method: 'GET', path: `/provider/suggestions?seniorId=${M}`, allow: ['admin', 'primary', 'provider'], deny: ['approver', 'family', 'caregiver', 'senior', 'rider', 'senior2', 'primary2'] },
  { name: 'submit suggestion', method: 'POST', path: '/provider/suggestions', body: () => ({ seniorId: M, kind: 'note', detail: 'Review meds' }), allow: ['admin', 'provider'], deny: ['primary', 'family', 'caregiver', 'senior', 'rider'] },
  { name: 'decide suggestion', method: 'POST', path: '/provider/suggestions/{suggestion}/decide', body: () => ({ decision: 'approve' }), allow: ['admin', 'primary'], deny: ['provider', 'family', 'senior', 'rider', 'caregiver'] },

  // Audit (admin only)
  { name: 'audit log', method: 'GET', path: '/audit', allow: ADMIN, deny: EVERYONE_BUT('admin') },

  // Admin console
  { name: 'admin bootstrap', method: 'GET', path: '/admin/bootstrap', allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'admin users', method: 'GET', path: '/admin/users', allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'admin email status', method: 'GET', path: '/admin/email-status', allow: ADMIN, deny: EVERYONE_BUT('admin') },
  // The test run has no SMTP configured on purpose, so 503 ("Email is not set up") is the correct answer for admin.
  { name: 'admin email test', method: 'POST', path: '/admin/email-test', body: () => ({ to: 'nobody@example.test' }), allow: ADMIN, deny: EVERYONE_BUT('admin'), accept: [503] },
  { name: 'admin metrics', method: 'GET', path: '/admin/metrics', allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'admin rider clearance', method: 'PATCH', path: '/admin/riders/rider-ana/clearance', body: () => ({ clearanceStatus: 'cleared' }), allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'admin senior riders', method: 'PUT', path: `/admin/seniors/${M}/riders`, body: () => ({ riderIds: ['rider-marcus'] }), allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'admin get service prices', method: 'GET', path: '/admin/service-prices', allow: ADMIN, deny: EVERYONE_BUT('admin') },
  { name: 'admin put service prices', method: 'PUT', path: '/admin/service-prices', body: () => ({ errand: 40 }), allow: ADMIN, deny: EVERYONE_BUT('admin') },

  // Last: removes the family observer from the circle, so every earlier check still sees them as a member.
  { name: 'remove member', method: 'DELETE', path: `/family-circles/members/{member}?seniorId=${M}`, allow: CARE_TEAM, deny: ['family', 'caregiver', 'approver', 'provider', 'senior', 'rider'] },
];

/** Denied roles first (against untouched state), then allowed roles, then the rest. */
function orderFor(item: Case): Role[] {
  const denied = item.deny ?? [];
  const allowed = (item.allow ?? []).filter((role) => !denied.includes(role));
  const rest = ROLES.filter((role) => !denied.includes(role) && !allowed.includes(role));
  return [...denied, ...allowed, ...rest] as Role[];
}

function resolvePath(path: string, role: Role): string {
  return path
    .replace('{med}', ids.med)
    .replace('{doctor}', ids.doctor)
    .replace('{doc}', ids.doc || 'doc-none')
    .replace('{doc2}', ids.doc2 || 'doc-none')
    .replace('{task}', ids.task)
    .replace('{shift}', ids.shift)
    .replace('{trip}', ids.trip || 'trip-none')
    .replace('{request}', ids.request || 'req-none')
    .replace('{incident}', ids.incident || 'inc-none')
    .replace('{suggestion}', ids.suggestion || 'sug-none')
    .replace('{member}', ids.member)
    .replace('{caregiverId}', userIds.caregiver)
    .replace('{role}', role);
}

const failures: string[] = [];
let checks = 0;
const rows: string[] = [];
const abbreviations = ROLES.map((role) => role.slice(0, 6).padEnd(6));

for (const item of cases) {
  const cells: Record<string, string> = {};

  if (!item.public) {
    const anon = await call(item.method, resolvePath(item.path, 'admin'), undefined, item.body?.());
    checks += 1;
    if (anon.status !== 401) failures.push(`${item.name}: signed out got ${anon.status}, expected 401`);
  }

  for (const role of orderFor(item)) {
    const path = resolvePath(item.path, role);
    const reply = await call(item.method, path, item.public ? undefined : tokens[role], item.body?.());
    cells[role] = String(reply.status);
    checks += 1;

    if (reply.status >= 500 && !item.accept?.includes(reply.status)) {
      failures.push(`${item.name} as ${role}: server error ${reply.status} ${reply.raw.slice(0, 160)}`);
      continue;
    }
    if (item.public) continue;
    if (item.allow?.includes(role) && (reply.status === 401 || reply.status === 403)) {
      failures.push(`${item.name} as ${role}: refused ${reply.status}, expected access`);
    }
    if (item.deny?.includes(role) && reply.status !== 403) {
      failures.push(`${item.name} as ${role}: got ${reply.status}, expected 403`);
    }
  }
  rows.push(
    `${item.method.padEnd(6)} ${item.path.slice(0, 46).padEnd(46)} ${ROLES.map((role, index) => (cells[role] ?? '-').padEnd(abbreviations[index].length)).join(' ')}`,
  );
}

// Isolation: the other senior's name or id must never appear in a response for these callers.
const isolation: Array<{ name: string; role: Role; path: string; forbidden: string[] }> = [
  { name: 'senior2 care dashboard has no Margaret data', role: 'senior2', path: '/care-hub/dashboard', forbidden: [M, 'Margaret Ellis'] },
  { name: 'senior2 concierge list has no Margaret data', role: 'senior2', path: '/concierge/requests', forbidden: [M] },
  { name: 'senior2 trips list has no Margaret data', role: 'senior2', path: '/trips', forbidden: [M] },
  { name: 'caregiver2 circle has no Margaret data', role: 'caregiver2', path: '/family-circles/circles', forbidden: [M] },
  { name: 'rider2 trips have no Margaret data', role: 'rider2', path: '/trips', forbidden: [M] },
];
for (const check of isolation) {
  const reply = await call('GET', check.path, tokens[check.role]);
  checks += 1;
  if (reply.status >= 500) {
    failures.push(`${check.name}: server error ${reply.status}`);
    continue;
  }
  for (const token of check.forbidden) {
    if (reply.raw.includes(token)) failures.push(`${check.name}: response contains "${token}"`);
  }
}

// Regression: the members list must carry a userId for every member, or the portal's remove and backup buttons break.
{
  const reply = await call('GET', `/seniors/${M}/members`, tokens.primary);
  checks += 1;
  const members: Array<{ userId?: unknown }> = reply.body.members ?? [];
  if (reply.status !== 200 || members.length === 0) failures.push('members list: expected members for primary, got ' + reply.status);
  for (const member of members) {
    if (typeof member.userId !== 'string' || member.userId === '') failures.push('members list: an entry has no userId');
  }
}

// Every action above was audited; the log must have grown.
const audit = await call('GET', '/audit', tokens.admin);
checks += 1;
const entries = Array.isArray(audit.body.entries) ? audit.body.entries : Array.isArray(audit.body) ? audit.body : [];
if (entries.length === 0) failures.push('audit log is empty after the matrix ran');

console.log('Setup:');
for (const note of setupNotes) console.log(`  ${note}`);
console.log(`\nStatus by role (${ROLES.join(' ')}):`);
console.log(`${'METHOD'.padEnd(6)} ${'PATH'.padEnd(46)} ${abbreviations.join(' ')}`);
for (const row of rows) console.log(row);
console.log(`\nRoutes exercised: ${cases.length}`);
console.log(`Checks run: ${checks}`);
console.log(`Audit entries after matrix: ${entries.length}`);
console.log(`Failures: ${failures.length}`);
for (const failure of failures) console.log(`  FAIL ${failure}`);

await closeDatabase();
server.close();
process.exit(failures.length === 0 ? 0 : 1);
