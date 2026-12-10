// Cancels leftover E2E requests and closes E2E SOS incidents so the apps stay tidy after a test run.
import { api } from './lib.mjs';

const { requests = [] } = await api('admin', 'GET', '/concierge/requests');
let canceled = 0;
for (const request of requests) {
  if (!/^(E2E|Live |Phone |Chat )/.test(request.title) || ['CLOSED_COMPLETED', 'CANCELED_REFUNDED'].includes(request.status)) continue;
  const result = await api('admin', 'POST', `/concierge/requests/${request.id}/cancel`, {});
  if (result.http === 200) canceled += 1;
}
const { incidents = [] } = await api('admin', 'GET', '/sos/incidents');
let closed = 0;
for (const incident of incidents) {
  if (!/E2E|I have fallen/.test(incident.reason ?? '') || incident.resolvedAt) continue;
  for (const action of ['resolve', 'close']) {
    const result = await api('admin', 'POST', `/sos/${incident.id}/${action}`, {});
    if (result.http === 200) closed += 1;
  }
}
console.log(`cleanup: ${canceled} requests canceled, ${closed} SOS steps applied`);
