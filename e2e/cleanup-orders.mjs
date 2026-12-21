// Cancels the open voice orders (titles starting "Order:") that the order tests created.
import { api } from './lib.mjs';
const { requests = [] } = await api('admin', 'GET', '/concierge/requests');
let n = 0;
for (const r of requests) {
  if (!r.title.startsWith('Order:') || ['CLOSED_COMPLETED', 'CANCELED_REFUNDED'].includes(r.status)) continue;
  const res = await api('admin', 'POST', `/concierge/requests/${r.id}/cancel`, {});
  if (res.http === 200) n += 1; else console.log('could not cancel', r.id, r.status, res.http, res.error);
}
await api('admin', 'POST', '/dispatch/riders/rider-marcus/status', { status: 'online' });
console.log(`canceled ${n} test orders; Marcus set back online`);
