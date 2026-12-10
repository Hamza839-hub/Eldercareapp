import { api, step, summary } from './lib.mjs';

// Chat between caregiver, senior and rider, the assistant, and sharing the safe-entry PIN.
const SENIOR = 'senior-margaret';
const stamp = Date.now().toString(36);
const L = 'chat:api';
const must = (cond, text) => { if (!cond) throw new Error(text); };

await api('primary', 'POST', '/family-circles/rider-invite', { seniorId: SENIOR }).then(async (made) => {
  await api('rider', 'POST', '/family-circles/rider-join', { code: made.code });
});
const riderId = (await api('rider', 'GET', '/auth/me')).user.riderId;
await api('rider', 'POST', `/dispatch/riders/${riderId}/status`, { status: 'online' });

await step(L, 'caregiver, senior and rider all read and write the same chat', async () => {
  for (const [role, who] of [['primary', 'caregiver'], ['senior', 'senior'], ['rider', 'rider']]) {
    const sent = await api(role, 'POST', `/chat/${SENIOR}/messages`, { text: `hello from ${who} ${stamp}` });
    must(sent.http === 201, `${who} post ${sent.http}`);
  }
  for (const role of ['primary', 'senior', 'rider']) {
    const list = await api(role, 'GET', `/chat/${SENIOR}/messages`);
    must(list.http === 200, `${role} read ${list.http}`);
    must(['caregiver', 'senior', 'rider'].every((who) => list.messages.some((m) => m.text === `hello from ${who} ${stamp}`)), `${role} is missing messages`);
    must(list.people.length >= 3, `${role} sees ${list.people.length} people`);
  }
}, null);

await step(L, 'an empty or oversized message is refused', async () => {
  must((await api('senior', 'POST', `/chat/${SENIOR}/messages`, { text: '   ' })).http === 400, 'empty accepted');
  must((await api('senior', 'POST', `/chat/${SENIOR}/messages`, { text: 'x'.repeat(501) })).http === 400, 'long accepted');
}, null);

await step(L, 'someone outside the circle cannot read the chat', async () => {
  const other = await api('primary', 'GET', '/chat/senior-nobody/messages');
  must(other.http === 403 || other.http === 404, `unknown senior gave ${other.http}`);
}, null);

let request;
await step(L, 'the assistant answers status, cost and PIN questions', async () => {
  const made = await api('senior', 'POST', '/concierge/requests', { seniorId: SENIOR, title: `Chat errand ${stamp}`, type: 'errand' });
  await api('primary', 'POST', `/concierge/requests/${made.id}/approve`, { amount: 10 });
  await api('primary', 'POST', `/concierge/requests/${made.id}/send-rider`, { riderId });
  await api('rider', 'POST', `/concierge/requests/${made.id}/rider-accept`, {});
  request = made;
  const status = await api('senior', 'POST', `/chat/${SENIOR}/messages`, { text: '@assistant where is my rider?' });
  must(status.reply?.senderRole === 'assistant' && status.reply.text.includes(`Chat errand ${stamp}`), `status reply: ${status.reply?.text}`);
  const cost = await api('primary', 'POST', `/chat/${SENIOR}/messages`, { text: '@assistant how much is the budget' });
  must(cost.reply?.text.includes('$'), `cost reply: ${cost.reply?.text}`);
  const pin = await api('senior', 'POST', `/chat/${SENIOR}/messages`, { text: '@assistant what is the pin' });
  const actual = (await api('senior', 'GET', '/concierge/requests')).requests.find((r) => r.id === made.id).safeEntryPin;
  must(pin.reply && !pin.reply.text.includes(actual), 'the assistant revealed the PIN');
  const plain = await api('senior', 'POST', `/chat/${SENIOR}/messages`, { text: 'no bot here' });
  must(plain.reply === null, 'bot answered an unaddressed message');
}, null);

await step(L, 'the PIN cannot be shared until the rider is at the door, and never by the rider', async () => {
  const early = await api('senior', 'POST', `/chat/${SENIOR}/share-pin`, { requestId: request.id });
  must(early.http === 409, `early share gave ${early.http}`);
  await api('rider', 'PATCH', `/concierge/requests/${request.id}`, { status: 'FULFILLMENT_IN_PROGRESS' });
  await api('rider', 'POST', `/concierge/requests/${request.id}/ocr`, { amount: 7.5, vendor: 'Store' });
  const byRider = await api('rider', 'POST', `/chat/${SENIOR}/share-pin`, { requestId: request.id });
  must(byRider.http === 403, `rider share gave ${byRider.http}`);
}, null);

await step(L, 'at the door the senior shares the PIN and the rider can finish with it', async () => {
  const pin = (await api('senior', 'GET', '/concierge/requests')).requests.find((r) => r.id === request.id).safeEntryPin;
  const shared = await api('senior', 'POST', `/chat/${SENIOR}/share-pin`, { requestId: request.id });
  must(shared.http === 201 && shared.message.kind === 'pin', `share gave ${shared.http}`);
  const riderView = await api('rider', 'GET', `/chat/${SENIOR}/messages`);
  const seen = riderView.messages.find((m) => m.kind === 'pin' && m.requestId === request.id);
  must(seen && seen.text.includes(pin), 'rider cannot see the shared PIN');
  const verified = await api('rider', 'POST', '/dispatch/verify-pin', { requestId: request.id, pin });
  must(verified.http === 200, `verify gave ${verified.http}`);
  const done = await api('rider', 'POST', `/concierge/requests/${request.id}/complete`, {});
  must(done.http === 200, `complete gave ${done.http}`);
}, null);

process.exit(summary() ? 1 : 0);
