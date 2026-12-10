import { api, step, summary } from './lib.mjs';

// Live location over the API: sharing windows, trips with ETA, arrival, privacy, chat pin.
const SENIOR = 'senior-margaret';
const stamp = Date.now().toString(36);
const riderId = (await api('rider', 'GET', '/auth/me')).user.riderId;
const made = await api('primary', 'POST', '/family-circles/rider-invite', { seniorId: SENIOR });
await api('rider', 'POST', '/family-circles/rider-join', { code: made.code });
const HOME = { lat: 40.7128, lng: -74.006 };
let request;

await step('live:api', 'senior shares position, a rider job shows an ETA that shrinks as the rider nears', async () => {
  await api('senior', 'POST', '/location/senior', HOME);
  request = await api('senior', 'POST', '/concierge/requests', { seniorId: SENIOR, title: `Live errand ${stamp}`, type: 'errand' });
  await api('primary', 'POST', `/concierge/requests/${request.id}/approve`, { amount: 10 });
  await api('primary', 'POST', `/concierge/requests/${request.id}/send-rider`, { riderId });
  await api('rider', 'POST', `/concierge/requests/${request.id}/rider-accept`, {});
  await api('rider', 'POST', '/location/rider', { lat: 40.7308, lng: -74.006 }); // ~2 km north
  const far = (await api('primary', 'GET', `/live/${SENIOR}`)).trips.find((t) => t.requestId === request.id);
  if (!far || far.arrived || !(far.distanceMeters > 1500) || !(far.etaMinutes >= 3)) throw new Error(`far trip wrong: ${JSON.stringify(far)}`);
  await api('rider', 'POST', '/location/rider', { lat: 40.7168, lng: -74.006 }); // ~450 m
  const near = (await api('primary', 'GET', `/live/${SENIOR}`)).trips.find((t) => t.requestId === request.id);
  if (!(near.etaMinutes < far.etaMinutes)) throw new Error('ETA did not shrink');
});

await step('live:api', 'arriving within 150 m marks the rider arrived and tells the family once', async () => {
  await api('rider', 'POST', '/location/rider', { lat: 40.7131, lng: -74.006 });
  await api('rider', 'POST', '/location/rider', { lat: 40.7130, lng: -74.006 });
  const snap = await api('primary', 'GET', `/live/${SENIOR}`);
  const trip = snap.trips.find((t) => t.requestId === request.id);
  if (!trip.arrived || trip.etaMinutes !== 0) throw new Error(`not arrived: ${JSON.stringify(trip)}`);
  const feed = (await api('primary', 'GET', '/bootstrap')).feed ?? [];
  const arrivals = feed.filter((f) => /has arrived/.test(f.title) && f.description.includes(`Live errand ${stamp}`));
  if (arrivals.length !== 1) throw new Error(`expected one arrival note, got ${arrivals.length}`);
});

await step('live:api', 'caregiver shares for a set time; others on the circle see it; stopping hides it', async () => {
  await api('primary', 'POST', '/live/share', { on: false });
  const off = await api('primary', 'POST', '/live/position', { lat: 40.72, lng: -74.0 });
  if (off.sharing !== false) throw new Error('position accepted while not sharing');
  const on = await api('primary', 'POST', '/live/share', { on: true, minutes: 15 });
  if (!on.sharing || !on.until) throw new Error('share did not start');
  await api('primary', 'POST', '/live/position', { lat: 40.72, lng: -74.0 });
  const seen = await api('senior', 'GET', `/live/${SENIOR}`);
  if (!seen.people.some((p) => p.role === 'caregiver')) throw new Error('senior cannot see the sharing caregiver');
  await api('primary', 'POST', '/live/share', { on: false });
  const gone = await api('senior', 'GET', `/live/${SENIOR}`);
  if (gone.people.some((p) => p.role === 'caregiver')) throw new Error('caregiver still visible after stopping');
});

await step('live:api', 'a rider never sees caregivers, only their own job; bad input is refused', async () => {
  await api('primary', 'POST', '/live/share', { on: true, minutes: 15 });
  await api('primary', 'POST', '/live/position', { lat: 40.72, lng: -74.0 });
  const asRider = await api('rider', 'GET', `/live/${SENIOR}`);
  if (asRider.people.some((p) => p.role === 'caregiver')) throw new Error('rider can see a caregiver');
  await api('primary', 'POST', '/live/share', { on: false });
  const other = await api('rider2', 'GET', `/live/${SENIOR}`);
  if (other.http !== 403) throw new Error(`rider2 not on this team should be 403, got ${other.http}`);
  const bad = await api('primary', 'POST', `/chat/${SENIOR}/share-location`, { lat: 999, lng: 0 });
  if (bad.http !== 400) throw new Error(`bad location should be 400, got ${bad.http}`);
  const seniorShare = await api('senior', 'POST', '/live/share', { on: true });
  if (seniorShare.http !== 400) throw new Error('senior should not use timed sharing');
});

await step('live:api', 'a location pin in the chat reaches the rider', async () => {
  const posted = await api('primary', 'POST', `/chat/${SENIOR}/share-location`, { lat: 40.7128, lng: -74.006 });
  if (posted.message?.kind !== 'location') throw new Error('not a location message');
  const seen = (await api('rider', 'GET', `/chat/${SENIOR}/messages`)).messages.find((m) => m.id === posted.message.id);
  if (!seen?.location) throw new Error('rider did not get the pin');
});

await api('primary', 'POST', `/concierge/requests/${request.id}/cancel`, {});
process.exit(summary() ? 1 : 0);
