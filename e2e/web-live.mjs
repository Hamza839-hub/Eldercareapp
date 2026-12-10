import path from 'node:path';
import { launch, newPage, step, webLogin, summary, OUT, api } from './lib.mjs';

// Live map on the web: caregiver shares for a set time, sees the rider and ETA; senior and rider share too.
const browser = await launch();
const SENIOR = 'senior-margaret';
const stamp = Date.now().toString(36);
const HOME = { lat: 40.7128, lng: -74.006 };
const geo = { permissions: ['geolocation'], geolocation: { latitude: 40.7135, longitude: -74.0052 } };
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });

await api('caregiver', 'POST', '/live/share', { on: false }).catch(() => undefined);
await api('primary', 'POST', '/live/share', { on: false });
const made = await api('primary', 'POST', '/family-circles/rider-invite', { seniorId: SENIOR });
await api('rider', 'POST', '/family-circles/rider-join', { code: made.code });
const riderId = (await api('rider', 'GET', '/auth/me')).user.riderId;
await api('senior', 'POST', '/location/senior', HOME);
const errand = await api('senior', 'POST', '/concierge/requests', { seniorId: SENIOR, title: `Live web errand ${stamp}`, type: 'errand' });
await api('primary', 'POST', `/concierge/requests/${errand.id}/approve`, { amount: 10 });
await api('primary', 'POST', `/concierge/requests/${errand.id}/send-rider`, { riderId });
await api('rider', 'POST', `/concierge/requests/${errand.id}/rider-accept`, {});
await api('rider', 'POST', '/location/rider', { lat: 40.7308, lng: -74.006 });

const caregiver = await newPage(browser, 'web:live:caregiver', undefined, geo);
await webLogin(caregiver, 'primary');
await step('web:live', 'caregiver opens Live map and sees the senior, the rider and the arrival time', async () => {
  await caregiver.locator('.nav a', { hasText: 'Live map' }).first().click();
  await caregiver.waitForSelector('.leaflet-container', { timeout: 8000 });
  await caregiver.waitForSelector('.live-pin.rider', { timeout: 10000 });
  await caregiver.waitForSelector('.live-pin.senior', { timeout: 5000 });
  await caregiver.waitForSelector(`.trip:has-text("Live web errand ${stamp}"):has-text("min away")`, { timeout: 8000 });
  await shot(caregiver, 'web-live-caregiver');
}, caregiver);

await step('web:live', 'caregiver starts sharing for 15 minutes and appears on the map; stopping removes them', async () => {
  await caregiver.click('.share-durations button:has-text("15 minutes")');
  await caregiver.click('button:has-text("Start sharing")');
  await caregiver.waitForSelector('text=You are sharing your live location', { timeout: 8000 });
  await caregiver.waitForSelector('.live-pin.caregiver', { timeout: 15000 });
  const seen = await api('senior', 'GET', `/live/${SENIOR}`);
  if (!seen.people.some((p) => p.role === 'caregiver')) throw new Error('senior API does not list the caregiver');
  await caregiver.click('button:has-text("Stop sharing")');
  await caregiver.waitForSelector('text=Share your live location', { timeout: 8000 });
  const gone = await api('senior', 'GET', `/live/${SENIOR}`);
  if (gone.people.some((p) => p.role === 'caregiver')) throw new Error('caregiver still shared after stop');
}, caregiver);

const rider = await newPage(browser, 'web:live:rider', undefined, geo);
await webLogin(rider, 'rider');
await step('web:live', 'rider shares from the browser and the family sees them move', async () => {
  await rider.locator('.nav a', { hasText: 'Errand jobs' }).first().click();
  await rider.waitForSelector('button:has-text("Start sharing")', { timeout: 8000 });
  await rider.click('button:has-text("Start sharing")');
  await rider.waitForSelector('text=You are sharing your live location', { timeout: 8000 });
  await rider.waitForSelector('.leaflet-container', { timeout: 8000 });
  await shot(rider, 'web-live-rider');
  const snap = await api('primary', 'GET', `/live/${SENIOR}`);
  const trip = snap.trips.find((t) => t.requestId === errand.id);
  if (!trip?.rider || Math.abs(trip.rider.lat - 40.7135) > 0.0005) throw new Error(`rider position not updated: ${JSON.stringify(trip?.rider)}`);
}, rider);

const senior = await newPage(browser, 'web:live:senior', undefined, geo);
await webLogin(senior, 'senior');
await step('web:live', 'senior sees the map and the rider coming', async () => {
  await senior.waitForSelector('.leaflet-container', { timeout: 10000 });
  await senior.waitForSelector('.trip', { timeout: 10000 });
  await shot(senior, 'web-live-senior');
}, senior);

await step('web:live', 'location pin from the chat button shows as a map link for the rider', async () => {
  await caregiver.locator('.nav a', { hasText: 'Chat' }).first().click();
  await caregiver.waitForSelector('.chat-form', { timeout: 8000 });
  await caregiver.click('button[aria-label="Share my location"]');
  await caregiver.waitForSelector('.bubble.place a[href*="google.com/maps"]', { timeout: 8000 });
  await rider.locator('.nav a', { hasText: 'Chat' }).first().click();
  await rider.waitForSelector('.bubble.place a[href*="google.com/maps"]', { timeout: 10000 });
  await shot(rider, 'web-live-chat');
}, caregiver);

await api('primary', 'POST', `/concierge/requests/${errand.id}/cancel`, {});
await browser.close();
process.exit(summary() ? 1 : 0);
