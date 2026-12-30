/**
 * Payment choice and job alerts over real HTTP and sockets. Run with: npx tsx test/jobs.test.ts (from apps/server)
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';

const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.env.PGDATA = mkdtempSync(join(tmpdir(), 'jobs-test-'));
for (const key of ['SMTP_HOST', 'SMTP_FROM', 'BREVO_API_KEY', 'RESEND_API_KEY', 'STRIPE_SECRET_KEY']) delete process.env[key];
execFileSync(process.execPath, [join(serverDir, '../../node_modules/tsx/dist/cli.mjs'), 'src/seed.ts'], { cwd: serverDir, env: process.env, stdio: 'pipe' });

const { db, openDatabase, closeDatabase } = await import('../src/db.js');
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
const post = async (path: string, token: string, body?: unknown): Promise<{ status: number; body: Json }> => {
  const response = await fetch(`${base}/api/v1${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body ?? {}) });
  return { status: response.status, body: (await response.json().catch(() => ({}))) as Json };
};
const person = async (email: string, password: string) => {
  const { body } = await post('/auth/login', '', { email, password });
  const notices: Json[] = [];
  const socket = io(`${base}/dm`, { path: '/socket.io', auth: { token: body.token }, transports: ['websocket'], reconnection: false });
  socket.on('notify', (notice: Json) => notices.push(notice));
  await new Promise((done) => socket.on('connect', () => done(null)));
  return { token: body.token as string, notices, socket, seniorId: body.user.seniorIds?.[0] as string };
};

let passed = 0;
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (ok) passed += 1; else failed += 1;
  console.log(`  ${ok ? 'ok   ' : 'FAIL '} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
};
const settle = () => new Promise((done) => setTimeout(done, 200));

const senior = await person('senior@eldercare.test', 'Senior-2026!');
const caregiver = await person('primary@eldercare.test', 'Primary-2026!');
const rider = await person('rider@eldercare.test', 'Rider-2026!');
await post(`/dispatch/riders/${store.state.riders[0]!.id}/status`, rider.token, { status: 'online' });
const ask = (extra: Json) => post('/concierge/requests', senior.token, { seniorId: senior.seniorId, type: 'grocery', title: 'Shopping', description: 'Milk, bread', ...extra });

const find = (id: string) => store.state.requests.find((item) => item.id === id)!;
const admin = await person('admin@eldercare.test', 'Admin-2026!');
const slip = 'data:image/jpeg;base64,AAAA';
const accept = async (id: string) => {
  await post(`/concierge/requests/${id}/rider-accept`, rider.token);
  await fetch(`${base}/api/v1/concierge/requests/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${rider.token}` }, body: JSON.stringify({ status: 'FULFILLMENT_IN_PROGRESS' }) });
};

console.log('cash on delivery');
const cash = await ask({ payment: 'cod' });
await settle();
check('the order goes to a rider with no price and no approval', cash.status === 201 && cash.body.status === 'RIDER_ASSIGNED' && cash.body.estimatedAmount === 0, cash.body);
check('the caregiver is told what is needed', caregiver.notices.some((item) => item.type === 'job' && String(item.body).includes('Milk, bread')), caregiver.notices);
check('the rider gets a job alert', rider.notices.some((item) => String(item.body).includes('Milk')), rider.notices);
await accept(cash.body.id);
check('a bill needs a receipt photo', (await post(`/concierge/requests/${cash.body.id}/bill`, rider.token, { itemCost: 12, deliveryFee: 3 })).status === 400);
check('the old receipt shortcut is closed', (await post(`/concierge/requests/${cash.body.id}/ocr`, rider.token, { amount: 5 })).status === 409);
const billed = await post(`/concierge/requests/${cash.body.id}/bill`, rider.token, { itemCost: 12, deliveryFee: 3, slip });
await settle();
check('the rider sends items + delivery as the total', billed.status === 201 && billed.body.total === 15, billed.body);
check('the senior and caregiver are told', [senior, caregiver].every((who) => who.notices.some((item) => String(item.title).includes('$15.00'))));
check('the slip is in the care team chat', db.chat.some((item) => item.requestId === cash.body.id && item.photo === slip));
check('admin cannot approve', (await post(`/concierge/requests/${cash.body.id}/bill/approve`, admin.token, { method: 'cod' })).status === 403);
check('the rider cannot approve', (await post(`/concierge/requests/${cash.body.id}/bill/approve`, rider.token, { method: 'cod' })).status >= 403);
check('no cash before approval', (await post(`/concierge/requests/${cash.body.id}/cash-received`, rider.token)).status === 409);
check('the old PIN and complete shortcuts are closed', (await post('/dispatch/verify-pin', rider.token, { requestId: cash.body.id, pin: find(cash.body.id).safeEntryPin })).status === 409 && (await post(`/concierge/requests/${cash.body.id}/complete`, rider.token)).status === 409);
check('the senior can question it', (await post(`/concierge/requests/${cash.body.id}/bill/issue`, senior.token, { note: 'Too high' })).status === 200);
check('the rider corrects it', (await post(`/concierge/requests/${cash.body.id}/bill`, rider.token, { itemCost: 10, deliveryFee: 3, slip })).status === 201 && !find(cash.body.id).bill!.issue);
check('the senior approves for cash', (await post(`/concierge/requests/${cash.body.id}/bill/approve`, senior.token, { method: 'cod' })).status === 200);
check('cash received closes it', (await post(`/concierge/requests/${cash.body.id}/cash-received`, rider.token)).status === 200 && find(cash.body.id).status === 'CLOSED_COMPLETED' && Boolean(find(cash.body.id).bill!.paidAt));

console.log('card');
await post(`/dispatch/riders/${store.state.riders[0]!.id}/status`, rider.token, { status: 'online' });
const card = await ask({ payment: 'card' });
await accept(card.body.id);
await post(`/concierge/requests/${card.body.id}/bill`, rider.token, { itemCost: 20, deliveryFee: 5, slip });
check('the caregiver approves by card (simulated here)', (await post(`/concierge/requests/${card.body.id}/bill/approve`, caregiver.token, { method: 'card' })).status === 200 && Boolean(find(card.body.id).bill!.paidAt), find(card.body.id).bill);
check('delivery needs the PIN', (await post(`/concierge/requests/${card.body.id}/delivered`, rider.token, { pin: 'x' })).status === 400);
check('the PIN closes it', (await post(`/concierge/requests/${card.body.id}/delivered`, rider.token, { pin: find(card.body.id).safeEntryPin })).status === 200 && find(card.body.id).status === 'CLOSED_COMPLETED');
check('a senior cannot use the capture tool', (await post('/payments/capture', senior.token, { requestId: card.body.id })).status === 403);

for (const who of [senior, caregiver, rider, admin]) who.socket.close();
server.close();
await closeDatabase();
console.log(`${passed} checks passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
