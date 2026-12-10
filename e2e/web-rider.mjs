import path from 'node:path';
import { launch, newPage, step, webLogin, summary, OUT, api } from './lib.mjs';

// The rider on the web: a caregiver sends an errand and an emergency check, the rider works through them.
const browser = await launch();
const stamp = Date.now().toString().slice(-6);
const SENIOR_ID = 'senior-margaret';
const TITLE = `E2E rider job ${stamp}`;
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
const nav = (page, text) => page.locator('.nav a', { hasText: text }).first().click().then(() => page.waitForTimeout(500));
const requestOf = async (title) => (await api('primary', 'GET', '/concierge/requests')).requests.find((item) => item.title === title);

// Quiet start, and a rider who is free.
for (const incident of (await api('primary', 'GET', '/sos/incidents')).incidents ?? []) {
  if (!incident.resolvedAt && incident.seniorId === SENIOR_ID) await api('primary', 'POST', `/sos/${incident.id}/resolve`, {});
}
const riderId = (await api('rider', 'GET', '/auth/me')).user.riderId;
await api('rider', 'POST', `/dispatch/riders/${riderId}/status`, { status: 'online' });

// ---------- Caregiver sends an errand to a rider ----------
{
  const L = 'web:caregiver→rider';
  const page = await newPage(browser, L);
  await webLogin(page, 'primary');
  const created = await api('senior', 'POST', '/concierge/requests', { seniorId: SENIOR_ID, title: TITLE, type: 'errand' });
  await api('primary', 'POST', `/concierge/requests/${created.id}/approve`, { amount: 10 });
  await step(L, 'send an approved errand to a rider from the picker', async () => {
    await nav(page, 'Errands');
    await page.reload();
    await page.waitForSelector(`li:has-text("${TITLE}") button:has-text("Send a rider")`, { timeout: 8000 });
    await page.click(`li:has-text("${TITLE}") button:has-text("Send a rider")`);
    await page.waitForSelector('.modal li button:has-text("Send")', { timeout: 8000 });
    await shot(page, 'web-caregiver-rider-picker');
    await page.click('.modal li button:has-text("Send")');
    await page.waitForSelector(`li:has-text("${TITLE}"):has-text("Rider on the way")`, { timeout: 8000 });
    if ((await requestOf(TITLE)).status !== 'RIDER_ASSIGNED') throw new Error('not assigned on the server');
  }, page);
  await page.context().close();
}

// ---------- Rider works the errand ----------
{
  const L = 'web:rider';
  const page = await newPage(browser, L);
  await webLogin(page, 'rider');
  await step(L, 'rider sees the job and the three pages', async () => {
    await nav(page, 'Errand jobs');
    await page.waitForSelector(`text=${TITLE}`, { timeout: 8000 });
    await page.waitForSelector('a:has-text("Directions")', { timeout: 8000 });
    await page.waitForSelector('a[href^="tel:"]:has-text("Call")', { timeout: 8000 });
    await shot(page, 'web-rider-jobs');
  }, page);
  {
    const watcher = await newPage(browser, 'web:senior-watch');
    await webLogin(watcher, 'senior');
    await step('web:senior-watch', 'senior sees the rider, a way to call them, and the PIN', async () => {
      await watcher.waitForSelector(`li:has-text("${TITLE}") .rider-note`, { timeout: 10000 });
      await watcher.waitForSelector(`li:has-text("${TITLE}") .pin-digits`, { timeout: 8000 });
      await watcher.waitForSelector(`li:has-text("${TITLE}") .rider-note a[href^="tel:"]`, { timeout: 8000 });
    }, watcher);
    await watcher.context().close();
  }
  await step(L, 'accept the job, ask for a new total, caregiver approves it', async () => {
    await page.click('button:has-text("Accept job")');
    await page.waitForSelector('button:has-text("The price is different")', { timeout: 8000 });
    await page.click('button:has-text("The price is different")');
    await page.fill('input[type=number]', '12.50');
    await page.fill('input[placeholder="Out of stock, the bill is higher"]', 'Brand is out of stock, the other one costs more');
    await page.click('button:has-text("Ask the caregiver")');
    await page.waitForSelector('text=Waiting for the caregiver', { timeout: 8000 });
    const waiting = await requestOf(TITLE);
    if (waiting.priceChange?.status !== 'pending' || !waiting.riderAccepted) throw new Error('price change not pending');
    await api('primary', 'POST', `/concierge/requests/${waiting.id}/price-change/respond`, { approve: true });
    await page.reload();
    await page.locator('.nav a', { hasText: 'Errand jobs' }).first().click();
    await page.waitForSelector('button:has-text("I have arrived at")', { timeout: 8000 });
    if ((await requestOf(TITLE)).estimatedAmount !== 12.5) throw new Error('total not updated');
  }, page);
  await step(L, 'arrive at the store, save the receipt total', async () => {
    await page.click('button:has-text("I have arrived at")');
    await page.waitForSelector('input[type=number]', { timeout: 8000 });
    await page.fill('input[type=number]', '6.40');
    await page.click('button:has-text("Save receipt")');
    await page.waitForSelector('input[inputmode=numeric]', { timeout: 8000 });
  }, page);
  await step(L, 'a wrong PIN is refused, the right PIN finishes the job', async () => {
    page.__expectFail = true;
    await page.fill('input[inputmode=numeric]', '0000');
    await page.click('button:has-text("Verify PIN and finish")');
    await page.waitForSelector('.error-banner:has-text("PIN does not match")', { timeout: 8000 });
    page.__expectFail = false;
    const pin = (await api('senior', 'GET', '/concierge/requests')).requests.find((item) => item.title === TITLE).safeEntryPin;
    await page.fill('input[inputmode=numeric]', pin);
    await page.click('button:has-text("Verify PIN and finish")');
    await page.waitForFunction((t) => !document.body.innerText.includes('Verify PIN and finish') || document.body.innerText.includes('Finished jobs'), TITLE, { timeout: 8000 });
    await page.waitForTimeout(1500);
    const item = await requestOf(TITLE);
    if (item.status !== 'CLOSED_COMPLETED' || item.capturedAmount !== 6.4) throw new Error(`${item.status} / ${item.capturedAmount}`);
  }, page);
  await step(L, 'finishing the job frees the rider', async () => {
    const list = await api('primary', 'GET', '/seniors/' + SENIOR_ID + '/riders');
    const mine = list.riders.find((item) => item.id === riderId);
    if (!mine || mine.status !== 'online') throw new Error(`rider status ${mine?.status}`);
  }, page);
  await page.context().close();

  const caregiver = await newPage(browser, 'web:caregiver-rate');
  await webLogin(caregiver, 'primary');
  await step('web:caregiver-rate', 'caregiver rates the rider from the history', async () => {
    await nav(caregiver, 'Errands');
    await caregiver.waitForSelector(`li:has-text("${TITLE}") button[aria-label="5 stars"]`, { timeout: 8000 });
    await caregiver.click(`li:has-text("${TITLE}") button[aria-label="5 stars"]`);
    await caregiver.waitForSelector(`li:has-text("${TITLE}"):has-text("You rated")`, { timeout: 8000 });
    if ((await requestOf(TITLE)).riderRating !== 5) throw new Error('rating not saved');
    const again = await api('primary', 'POST', `/concierge/requests/${(await requestOf(TITLE)).id}/rate`, { stars: 4 });
    if (again.http !== 409) throw new Error(`second rating gave ${again.http}`);
  }, caregiver);
  await caregiver.context().close();
}

// ---------- Emergency check: caregiver sends, rider answers ----------
{
  const L = 'web:sos-rider';
  const reason = `E2E rider check ${stamp}`;
  const trigger = await api('senior', 'POST', '/sos/trigger', { seniorId: SENIOR_ID, type: 'active', reason, autoRider: false });
  const caregiver = await newPage(browser, `${L}:caregiver`);
  await webLogin(caregiver, 'primary');
  await step(L, 'caregiver sends a rider from the alert', async () => {
    await caregiver.waitForSelector('.alert-strip button:has-text("Send a rider")', { timeout: 8000 });
    await caregiver.click('.alert-strip button:has-text("Send a rider")');
    await caregiver.waitForSelector('.modal li button:has-text("Send")', { timeout: 8000 });
    await caregiver.click('.modal li button:has-text("Send")');
    await caregiver.waitForFunction(() => !document.querySelector('.alert-strip button')?.innerText?.includes('Send a rider') || true, null, { timeout: 4000 });
    await caregiver.waitForTimeout(800);
    const incident = (await api('primary', 'GET', '/sos/incidents')).incidents.find((item) => item.id === trigger.id);
    if (!incident?.riderId) throw new Error('no rider on the incident');
    await caregiver.waitForSelector('.alert-strip .sos-rider', { timeout: 8000 });
    await caregiver.waitForSelector('.alert-strip .sos-rider a[href^="tel:"]', { timeout: 8000 });
  }, caregiver);
  await caregiver.context().close();

  const page = await newPage(browser, `${L}:rider`);
  await webLogin(page, 'rider');
  await step(L, 'rider accepts, arrives and confirms safe', async () => {
    await page.waitForSelector(`text=${reason}`, { timeout: 8000 });
    await shot(page, 'web-rider-alert');
    await page.click('button:has-text("Accept, I am on my way")');
    await page.click('button:has-text("I have arrived")');
    await page.click('button:has-text("Confirm they are safe")');
    await page.waitForFunction((r) => !document.body.innerText.includes('Confirm they are safe'), null, { timeout: 8000 });
    const incident = (await api('primary', 'GET', '/sos/incidents')).incidents.find((item) => item.id === trigger.id);
    if (!incident.resolvedAt) throw new Error('incident not resolved');
  }, page);
  await step(L, 'rider can go offline and online', async () => {
    await nav(page, 'My status');
    await page.click('button:has-text("Go offline")');
    await page.waitForSelector('button:has-text("Go online")', { timeout: 8000 });
    await page.click('button:has-text("Go online")');
    await page.waitForSelector('button:has-text("Go offline")', { timeout: 8000 });
    await shot(page, 'web-rider-status');
  }, page);
  await page.context().close();
}

// ---------- Connecting a rider to a caregiver and senior ----------
{
  const L = 'web:connect';
  let code = '';
  const caregiver = await newPage(browser, `${L}:caregiver`);
  await webLogin(caregiver, 'primary');
  await step(L, 'caregiver sees the team riders and makes a rider code', async () => {
    await nav(caregiver, 'Care circle');
    await caregiver.waitForSelector('text=Riders on', { timeout: 8000 }).catch(() => {});
    await caregiver.waitForSelector('.card:has-text("Riders") li', { timeout: 8000 });
    await caregiver.click('button:has-text("Make a rider code")');
    await caregiver.waitForSelector('.notice:has-text("Rider code")', { timeout: 8000 });
    code = (await caregiver.locator('.notice strong').first().innerText()).trim();
    if (!/^[A-Z0-9-]{6,}$/.test(code)) throw new Error(`odd code ${code}`);
  }, caregiver);
  await caregiver.context().close();

  const rider = await newPage(browser, `${L}:rider`);
  await webLogin(rider, 'rider');
  await step(L, 'rider joins the care team with the code, a used code is refused', async () => {
    await nav(rider, 'My status');
    await rider.waitForSelector('text=Care teams', { timeout: 8000 });
    await rider.fill('input[placeholder="Code from your caregiver"]', code);
    await rider.click('button:has-text("Join care team")');
    await rider.waitForTimeout(1200);
    const again = await api('rider', 'POST', '/family-circles/rider-join', { code });
    if (again.http !== 400) throw new Error(`reused code gave ${again.http}`);
    const caregiverCode = await api('primary', 'POST', '/family-circles/join', { code: 'NOPE-0000' });
    if (caregiverCode.http !== 400) throw new Error('bad caregiver code accepted');
  }, rider);
  await rider.context().close();
}

await browser.close();
process.exit(summary() ? 1 : 0);
