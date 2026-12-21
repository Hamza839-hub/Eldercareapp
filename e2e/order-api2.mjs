import { api } from './lib.mjs';
const S = 'senior-margaret';
await api('admin', 'POST', '/dispatch/riders/rider-marcus/status', { status: 'online' });
await api('admin', 'POST', '/dispatch/riders/rider-ana/status', { status: 'online' });
const draft = await api('senior', 'POST', '/ai/order/draft', { seniorId: S, text: 'milk 2 liters and bread' });
const conf = await api('senior', 'POST', '/ai/order/confirm', { seniorId: S, items: draft.items, payment: 'cod' });
const get = async () => (await api('primary', 'GET', '/bootstrap')).requests.find((x) => x.id === conf.id);
let r = await get(); console.log('offered first to:', r.riderId, '| status', r.status);
const first = r.riderId;
await new Promise((x) => setTimeout(x, 15000));
r = await get(); console.log('after timeout, now offered to:', r.riderId, '| status', r.status, '| tried', JSON.stringify(r.offer?.tried));
const second = r.riderId;
const who = second === 'rider-ana' ? 'rider2' : 'rider';
const acc = await api(who, 'POST', `/concierge/requests/${conf.id}/rider-accept`, {});
console.log('accept:', acc.http, JSON.stringify({ status: acc.status, eta: acc.etaMinutes }));
r = await get(); console.log('final:', r.status, 'accepted', r.riderAccepted, 'offer', r.offer ?? 'cleared');
const feed = (await api('primary', 'GET', '/bootstrap')).feed.slice(0, 3).map((f) => `${f.title}: ${f.description}`);
console.log('family feed:\n - ' + feed.join('\n - '));
// restore
await api('admin', 'POST', '/dispatch/riders/rider-ana/status', { status: 'on_job' });
// decline path
const d2 = await api('senior', 'POST', '/ai/order/draft', { seniorId: S, text: 'a loaf of bread' });
await api('admin', 'POST', '/dispatch/riders/rider-ana/status', { status: 'online' });
const c2 = await api('senior', 'POST', '/ai/order/confirm', { seniorId: S, items: d2.items, payment: 'cod' });
let q = (await api('primary', 'GET', '/bootstrap')).requests.find((x) => x.id === c2.id);
const decliner = q.riderId === 'rider-ana' ? 'rider2' : 'rider';
const dec = await api(decliner, 'POST', `/concierge/requests/${c2.id}/rider-decline`, {});
q = (await api('primary', 'GET', '/bootstrap')).requests.find((x) => x.id === c2.id);
console.log('\ndecline by', decliner, '->', dec.http, 'now offered to', q.riderId, q.status);
await api('admin', 'POST', '/dispatch/riders/rider-ana/status', { status: 'on_job' });
// family card path
const c3 = await api('senior', 'POST', '/ai/order/confirm', { seniorId: S, items: d2.items, payment: 'family_card' });
const q3 = (await api('primary', 'GET', '/bootstrap')).requests.find((x) => x.id === c3.id);
console.log('family_card order:', q3.status, 'rider', q3.riderId ?? 'none (waits for caregiver approval)');
