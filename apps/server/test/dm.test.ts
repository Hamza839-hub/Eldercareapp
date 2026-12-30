/**
 * Cross-role chat test over real HTTP and real sockets. For every pair (senior-caregiver, caregiver-rider,
 * senior-rider) it checks: request -> live "dm:request" on the receiver's socket -> accept -> live "dm:accepted"
 * on the sender -> live messages in both directions. Also checks that a bad token cannot open the socket.
 * Run with: npm run test:dm   (from apps/server)
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { io, type Socket } from 'socket.io-client';

const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.env.PGDATA = mkdtempSync(join(tmpdir(), 'dm-test-'));
delete process.env.SMTP_HOST;
delete process.env.SMTP_FROM;
delete process.env.BREVO_API_KEY;
delete process.env.RESEND_API_KEY;
// No email provider in tests: the sign-up code comes back in the reply.
process.env.OTP_DEV_FALLBACK = 'true';
execFileSync(process.execPath, [join(serverDir, '../../node_modules/tsx/dist/cli.mjs'), 'src/seed.ts'], { cwd: serverDir, env: process.env, stdio: 'pipe' });

const { openDatabase, closeDatabase } = await import('../src/db.js');
const { store } = await import('../src/store.js');
const { createApp } = await import('../src/app.js');
const { createRealtime } = await import('../src/realtime.js');
const { setEmitter } = await import('../src/emitter.js');
await openDatabase();
const server = createServer(createApp());
setEmitter(createRealtime(server));
await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

type Json = Record<string, any>;
const call = async (method: string, path: string, token: string, body?: unknown): Promise<{ status: number; body: Json }> => {
  const response = await fetch(`${base}/api/v1${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : {} };
};
const login = async (email: string, password: string) => {
  const response = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const payload = (await response.json()) as Json;
  if (!payload.token) throw new Error(`login failed for ${email}`);
  return { token: payload.token as string, id: payload.user.id as string };
};
const connect = (token: string) =>
  new Promise<Socket>((done, fail) => {
    const socket = io(`${base}/dm`, { path: '/socket.io', auth: { token }, transports: ['websocket'], reconnection: false });
    socket.on('connect', () => done(socket));
    socket.on('connect_error', fail);
  });
const waitFor = (socket: Socket, events: string[], ms = 3000) =>
  new Promise<{ event: string; payload: Json }>((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`no ${events.join('/')} within ${ms}ms`)), ms);
    for (const event of events) socket.once(event, (payload: Json) => { clearTimeout(timer); done({ event, payload }); });
  });

let passed = 0;
const failures: string[] = [];
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) { passed += 1; console.log(`  ok    ${name}`); } else { failures.push(`${name} ${detail}`); console.log(`  FAIL  ${name} ${detail}`); }
};

const people = {
  caregiver: await login('primary@eldercare.test', 'Primary-2026!'),
  senior: await login('senior@eldercare.test', 'Senior-2026!'),
  rider: await login('rider@eldercare.test', 'Rider-2026!'),
};
const sockets = {
  caregiver: await connect(people.caregiver.token),
  senior: await connect(people.senior.token),
  rider: await connect(people.rider.token),
};

try {
  await connect('not-a-real-token');
  check('a bad token cannot open the chat socket', false);
} catch (error) {
  check('a bad token cannot open the chat socket', /sign in/i.test((error as Error).message));
}

type Name = keyof typeof people;
const pairs: Array<[Name, Name]> = [['senior', 'caregiver'], ['caregiver', 'rider'], ['senior', 'rider']];
for (const [from, to] of pairs) {
  console.log(`${from} -> ${to}`);
  const reachable = await call('GET', '/dm/people', people[from].token);
  const target = (reachable.body.people as Json[] | undefined)?.find((item) => item.id === people[to].id);
  check(`${to} is on ${from}'s care team`, Boolean(target));
  if (!target) continue;
  const incoming = waitFor(sockets[to], ['dm:request', 'dm:message']);
  const created = await call('POST', '/dm/requests', people[from].token, { receiverId: people[to].id, text: `hello ${to} from ${from}` });
  check('request is created', created.status === 201 || created.status === 200, String(created.status));
  const connectionId = created.body.connectionId as string;
  if (created.body.status === 'pending') {
    check('receiver hears the request live', (await incoming).event === 'dm:request');
    const threads = await call('GET', '/dm/threads', people[to].token);
    check('request appears in the receiver inbox', (threads.body.requests as Json[]).some((item) => item.connectionId === connectionId));
    const accepted = waitFor(sockets[from], ['dm:accepted']);
    check('receiver accepts', (await call('POST', `/dm/connections/${connectionId}/accept`, people[to].token)).status === 200);
    check('sender hears the acceptance live', Boolean(await accepted));
  } else {
    check('active booking connects them at once', (await incoming).event === 'dm:message');
  }
  const toReceiver = waitFor(sockets[to], ['dm:message']);
  check('sender can message', (await call('POST', `/dm/connections/${connectionId}/messages`, people[from].token, { text: 'first live message' })).status === 201);
  check('receiver gets the message live', (await toReceiver).payload.message?.text === 'first live message');
  const toSender = waitFor(sockets[from], ['dm:message']);
  check('receiver can reply', (await call('POST', `/dm/connections/${connectionId}/messages`, people[to].token, { text: 'reply' })).status === 201);
  check('sender gets the reply live', (await toSender).payload.message?.text === 'reply');
  const both = await Promise.all([from, to].map((name) => call('GET', `/dm/connections/${connectionId}/messages`, people[name as Name].token)));
  check('both sides read the same stored conversation', both[0].body.messages.length === both[1].body.messages.length && both[0].body.messages.length >= 3);
}

Object.values(sockets).forEach((socket) => socket.disconnect());

// ---- Three brand-new accounts: no invite code, no shared care team. ----
console.log('new accounts, no invite codes');
const signUp = async (accountType: string, fullName: string, extra: Json = {}) => {
  const email = `${fullName.toLowerCase().replaceAll(' ', '.')}@example.test`;
  const started = await call('POST', '/auth/signup', '', { accountType, fullName, email, password: 'Password-2026!', acceptTerms: true, ...extra });
  const done = await call('POST', '/auth/signup/verify', '', { signupToken: started.body.signupToken, code: started.body.devCode });
  if (!done.body.token) throw new Error(`sign-up failed for ${fullName}: ${JSON.stringify([started.body, done.body])}`);
  return { token: done.body.token as string, id: done.body.user.id as string, riderId: done.body.user.riderId as string, seniorId: done.body.user.seniorIds[0] as string, city: done.body.user.city as string };
};
const fresh = {
  senior: await signUp('parent', 'Nadia Senior', { city: 'Lahore' }),
  caregiver: await signUp('caregiver', 'Omar Caregiver', { city: 'Lahore' }),
  rider: await signUp('rider', 'Bilal Rider', { city: 'Karachi', phone: '+92 300 1234567' }),
};
type Fresh = keyof typeof fresh;
check('the city typed at sign-up is kept', fresh.senior.city === 'Lahore');
const live = { senior: await connect(fresh.senior.token), caregiver: await connect(fresh.caregiver.token), rider: await connect(fresh.rider.token) };
const directory = async (who: Fresh, query = '') => (await call('GET', `/dm/directory${query}`, fresh[who].token)).body.people as Json[];
const threadsOf = async (who: Fresh) => (await call('GET', '/dm/threads', fresh[who].token)).body;

check('directory finds by name', (await directory('senior', '?q=bilal')).some((item) => item.id === fresh.rider.id));
check('directory filters by city', (await directory('rider', '?city=lahore&q=nadia')).length === 1);
check('directory filters by role', (await directory('senior', '?role=rider')).every((item) => item.role === 'rider'));
check('directory shows who is online', (await directory('caregiver', '?online=1&q=nadia'))[0]?.online === true);
check('directory never lists your own role', (await directory('senior')).every((item) => item.role !== 'senior'));
const listed = JSON.stringify(await directory('rider'));
check('directory gives no email, phone or health detail', !/@|phone|allerg|passwordHash/i.test(listed));

const freshPairs: Array<[Fresh, Fresh]> = [['senior', 'caregiver'], ['caregiver', 'rider'], ['rider', 'senior']];
const links: Record<string, string> = {};
for (const [from, to] of freshPairs) {
  const asked = waitFor(live[to], ['dm:request']);
  const sent = await call('POST', '/dm/requests', fresh[from].token, { receiverId: fresh[to].id });
  check(`${from} connects to ${to} with one tap`, sent.status === 201 && sent.body.status === 'pending', JSON.stringify(sent.body));
  await asked;
  const id = sent.body.connectionId as string;
  links[`${from}-${to}`] = id;
  check(`it is under ${to}'s Requests, not Chats`, (await threadsOf(to)).requests.some((item: Json) => item.connectionId === id));
  check('no messaging before acceptance', (await call('POST', `/dm/connections/${id}/messages`, fresh[from].token, { text: 'too soon' })).status === 409);
  const accepted = waitFor(live[from], ['dm:accepted']);
  await call('POST', `/dm/connections/${id}/accept`, fresh[to].token);
  await accepted;
  check('both now have it under Chats', (await threadsOf(to)).chats.some((item: Json) => item.connectionId === id) && (await threadsOf(from)).chats.some((item: Json) => item.connectionId === id));
  for (const [a, b] of [[from, to], [to, from]] as Array<[Fresh, Fresh]>) {
    const heard = waitFor(live[b], ['dm:message']);
    const posted = await call('POST', `/dm/connections/${id}/messages`, fresh[a].token, { text: `hi from ${a}` });
    check(`${a} -> ${b} live message`, posted.status === 201 && (await heard).payload.message?.text === `hi from ${a}`);
  }
}

console.log('accepting links the care team for every pair');
const seniorIdsSeen = async (token: string) => ((await call('GET', '/bootstrap', token)).body.seniors as Json[]).map((item) => item.id as string);
const ridersOf = (seniorId: string) => store.state.seniors.find((item) => item.id === seniorId)!.riderIds;
check('caregiver sees the senior', (await seniorIdsSeen(fresh.caregiver.token)).includes(fresh.senior.seniorId));
check('rider is on the senior care team', ridersOf(fresh.senior.seniorId).includes(fresh.rider.riderId));
check('rider sees the senior', (await seniorIdsSeen(fresh.rider.token)).includes(fresh.senior.seniorId));
check('the new rider is cleared for jobs', store.state.riders.find((item) => item.id === fresh.rider.riderId)!.clearanceStatus === 'cleared');
check('caregiver cannot add themselves', (await call('POST', `/dm/connections/${links['senior-caregiver']}/care-team`, fresh.caregiver.token)).status === 403);
check('senior can take the caregiver off', (await call('DELETE', `/dm/connections/${links['senior-caregiver']}/care-team`, fresh.senior.token)).status === 200);
await call('GET', '/dm/threads', fresh.caregiver.token);
check('and they stay off', (await seniorIdsSeen(fresh.caregiver.token)).length === 0);
check('senior can add them back', (await call('POST', `/dm/connections/${links['senior-caregiver']}/care-team`, fresh.senior.token)).status === 201);
check('blocking the rider', (await call('POST', `/dm/connections/${links['rider-senior']}/block`, fresh.senior.token)).status === 200);
await call('GET', '/dm/threads', fresh.senior.token);
check('takes the rider off the care team and keeps them off', !ridersOf(fresh.senior.seniorId).includes(fresh.rider.riderId));
check('blocking the caregiver', (await call('POST', `/dm/connections/${links['senior-caregiver']}/block`, fresh.senior.token)).status === 200);
check('removes their access', (await seniorIdsSeen(fresh.caregiver.token)).length === 0);

console.log('a rider connected first still reaches the senior the caregiver joins later');
const later = { senior: await signUp('parent', 'Later Elder'), caregiver: await signUp('caregiver', 'Later Helper'), rider: await signUp('rider', 'Later Wheels', { phone: '+92 300 1112223' }) };
const accept = async (from: { token: string }, to: { token: string; id: string }) => {
  const sent = await call('POST', '/dm/requests', from.token, { receiverId: to.id });
  await call('POST', `/dm/connections/${sent.body.connectionId}/accept`, to.token);
};
await accept(later.caregiver, later.rider);
check('nothing to link yet', ridersOf(later.senior.seniorId).length === 0);
await accept(later.caregiver, later.senior);
check('now the rider is on that senior too', ridersOf(later.senior.seniorId).includes(later.rider.riderId));

console.log('bookings connect people by themselves');
const second = { senior: await signUp('parent', 'Sana Elder'), caregiver: await signUp('caregiver', 'Imran Helper'), rider: await signUp('rider', 'Kamran Wheels', { phone: '+92 300 7654321' }) };
const chatIds = async (token: string) => ((await call('GET', '/dm/threads', token)).body.chats as Json[]).map((item) => item.other.id as string);
const hello = await call('POST', '/dm/requests', second.senior.token, { receiverId: second.caregiver.id });
await call('POST', `/dm/connections/${hello.body.connectionId}/accept`, second.caregiver.token);
const admin = await login('admin@eldercare.test', 'Admin-2026!');
await call('POST', `/admin/riders/${second.rider.riderId}/clearance`, admin.token, { status: 'cleared', limit: 100 });
await call('POST', `/dispatch/riders/${second.rider.riderId}/status`, second.rider.token, { status: 'online' });
// Only the new rider is online, so the order can only go to them.
for (const rider of store.state.riders) if (rider.id !== second.rider.riderId) rider.status = 'offline';
const order = await call('POST', '/concierge/requests', second.senior.token, { seniorId: second.senior.seniorId, type: 'grocery', title: 'Milk', sentTo: { role: 'rider' } });
check('the order is created', order.status === 201, JSON.stringify(order.body));
check('not connected before the rider accepts', !(await chatIds(second.rider.token)).includes(second.senior.id));
const taken = await call('POST', `/concierge/requests/${order.body.id}/rider-accept`, second.rider.token);
check('the rider accepts the trip', taken.status === 200, JSON.stringify(taken.body));
const riderChats = await chatIds(second.rider.token);
check('rider and senior are connected', riderChats.includes(second.senior.id));
check('rider and caregiver are connected', riderChats.includes(second.caregiver.id));
const asked = await call('POST', '/concierge/requests', second.senior.token, { seniorId: second.senior.seniorId, type: 'grocery', title: 'Bread', sentTo: { role: 'caregiver', accountId: second.caregiver.id } });
check('senior can book the caregiver', asked.status === 201, JSON.stringify(asked.body));

console.log('a declined or blocked person stays out');
const third = await signUp('caregiver', 'Zed Stranger');
const poke = await call('POST', '/dm/requests', third.token, { receiverId: fresh.senior.id });
await call('POST', `/dm/connections/${poke.body.connectionId}/decline`, fresh.senior.token);
check('declined sender cannot message', (await call('POST', `/dm/connections/${poke.body.connectionId}/messages`, third.token, { text: 'please' })).status === 409);
check('declined request leaves the receiver inbox', !(await threadsOf('senior')).requests.some((item: Json) => item.connectionId === poke.body.connectionId));
await call('POST', `/dm/connections/${poke.body.connectionId}/block`, fresh.senior.token);
check('blocked sender cannot ask again', (await call('POST', '/dm/requests', third.token, { receiverId: fresh.senior.id })).status === 403);
check('blocked sender no longer finds them', !((await call('GET', '/dm/directory?q=nadia', third.token)).body.people as Json[]).some((item) => item.id === fresh.senior.id));

Object.values(live).forEach((socket) => socket.disconnect());
server.close();
await closeDatabase();
console.log(`\n${passed} checks passed, ${failures.length} failed.`);
if (failures.length) { console.log(failures.map((item) => `  - ${item}`).join('\n')); process.exit(1); }
process.exit(0);
