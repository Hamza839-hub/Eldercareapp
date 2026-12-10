import path from 'node:path';
import { launch, newPage, step, summary, OUT, api } from './lib.mjs';
import { mobileLogin } from './mobile-smoke.mjs';

// Live location on the phone: caregiver Live map with the rider's ETA, timed sharing, senior card, chat pin.
const browser = await launch();
const PHONE = { width: 390, height: 844 };
const geo = { permissions: ['geolocation'], geolocation: { latitude: 40.7135, longitude: -74.0052 } };
const stamp = Date.now().toString(36);
const SENIOR = 'senior-margaret';
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });

await api('primary', 'POST', '/live/share', { on: false });
const made = await api('primary', 'POST', '/family-circles/rider-invite', { seniorId: SENIOR });
await api('rider', 'POST', '/family-circles/rider-join', { code: made.code });
const riderId = (await api('rider', 'GET', '/auth/me')).user.riderId;
await api('senior', 'POST', '/location/senior', { lat: 40.7128, lng: -74.006 });
const errand = await api('senior', 'POST', '/concierge/requests', { seniorId: SENIOR, title: `Phone live errand ${stamp}`, type: 'errand' });
await api('primary', 'POST', `/concierge/requests/${errand.id}/approve`, { amount: 10 });
await api('primary', 'POST', `/concierge/requests/${errand.id}/send-rider`, { riderId });
await api('rider', 'POST', `/concierge/requests/${errand.id}/rider-accept`, {});
await api('rider', 'POST', '/location/rider', { lat: 40.7308, lng: -74.006 });

const caregiver = await newPage(browser, 'mobile:live:caregiver', PHONE, geo);
await step('mobile:live', 'caregiver opens More > Live map and sees the rider with an ETA', async () => {
  await mobileLogin(caregiver, 'primary');
  await caregiver.getByText('More', { exact: true }).last().click();
  await caregiver.getByText('Live map', { exact: true }).first().click();
  await caregiver.getByText(`Phone live errand ${stamp}`).first().waitFor({ timeout: 10000 });
  await caregiver.getByText(/\d+ min/).first().waitFor({ timeout: 8000 });
  await shot(caregiver, 'mobile-live-caregiver');
}, caregiver);

await step('mobile:live', 'caregiver shares for 15 minutes, shows on the senior side, and stops', async () => {
  await caregiver.getByText('15 min', { exact: true }).click();
  await caregiver.getByText('Start sharing', { exact: true }).click();
  await caregiver.getByText('You are sharing your live location').first().waitFor({ timeout: 8000 });
  await caregiver.getByText(/Sharing live location until/).first().waitFor({ timeout: 8000 });
  await caregiver.waitForTimeout(3500);
  const seen = await api('senior', 'GET', `/live/${SENIOR}`);
  if (!seen.people.some((p) => p.role === 'caregiver')) throw new Error('senior API does not list the caregiver');
  await shot(caregiver, 'mobile-live-sharing');
  await caregiver.getByText('Stop sharing', { exact: true }).click();
  await caregiver.getByText('Share your live location').first().waitFor({ timeout: 8000 });
  const gone = await api('senior', 'GET', `/live/${SENIOR}`);
  if (gone.people.some((p) => p.role === 'caregiver')) throw new Error('caregiver still visible after stopping');
}, caregiver);

const senior = await newPage(browser, 'mobile:live:senior', PHONE, geo);
await step('mobile:live', 'the senior sees the rider coming on the home screen', async () => {
  await mobileLogin(senior, 'senior');
  await senior.getByText('Where everyone is').first().waitFor({ timeout: 10000 });
  await senior.getByText(`Phone live errand ${stamp}`).first().waitFor({ timeout: 10000 });
  await shot(senior, 'mobile-live-senior');
}, senior);

await step('mobile:live', 'the chat location button drops a pin the senior can open', async () => {
  await caregiver.getByText('Chat', { exact: true }).last().click();
  await caregiver.waitForSelector('input[aria-label="Message"]', { timeout: 8000 });
  await caregiver.locator('[aria-label="Share my location"]').click();
  await caregiver.getByText('Shared a location').first().waitFor({ timeout: 8000 });
  await senior.getByText('Chat', { exact: true }).last().click();
  await senior.getByText('Shared a location').first().waitFor({ timeout: 10000 });
  await shot(senior, 'mobile-live-chat');
}, caregiver);

await api('primary', 'POST', `/concierge/requests/${errand.id}/cancel`, {});
await browser.close();
process.exit(summary() ? 1 : 0);
