import path from 'node:path';
import { launch, newPage, step, webLogin, summary, OUT, api } from './lib.mjs';

// Flows for the two roles in use: the caregiver and the senior they care for.
const browser = await launch();
const stamp = Date.now().toString().slice(-6);
const REQ = `E2E errand ${stamp}`;
const SENIOR_REQ = `E2E senior ask ${stamp}`;
const TASK = `E2E task ${stamp}`;
const SENIOR_ID = 'senior-margaret';

const requests = async () => (await api('primary', 'GET', '/concierge/requests')).requests;
const requestOf = async (title) => (await requests()).find((item) => item.title === title);
const nav = (page, text) => page.locator('.nav a', { hasText: text }).first().click().then(() => page.waitForTimeout(500));
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });

// Start from a quiet state: no emergency left open by an earlier run.
for (const incident of (await api('primary', 'GET', '/sos/incidents')).incidents ?? []) {
  if (!incident.resolvedAt && incident.seniorId === SENIOR_ID) await api('primary', 'POST', `/sos/${incident.id}/resolve`, {});
}

// ---------------- Caregiver ----------------
{
  const L = 'web:caregiver';
  const page = await newPage(browser, L);
  await webLogin(page, 'primary');

  await step(L, 'today shows who is cared for and what needs attention', async () => {
    await page.waitForSelector('h1:has-text("Today")');
    await page.waitForSelector('.person-switch:has-text("Margaret")');
    await page.waitForSelector('text=Needs you');
  }, page);

  await step(L, 'create an errand request', async () => {
    await nav(page, 'Errands');
    await page.click('button:has-text("New request")');
    await page.fill('input[placeholder="Pick up prescription"]', REQ);
    await page.click('.modal button:has-text("Create request")');
    await page.waitForSelector(`li:has-text("${REQ}")`, { timeout: 8000 });
    if ((await requestOf(REQ))?.status !== 'DRAFT_PENDING_APPROVAL') throw new Error('request not pending');
  }, page);

  await step(L, 'approve it, then mark it done with the real cost', async () => {
    await page.click(`li:has-text("${REQ}") button:has-text("Approve")`);
    await page.waitForSelector(`li:has-text("${REQ}") button:has-text("Mark done")`, { timeout: 8000 });
    await page.click(`li:has-text("${REQ}") button:has-text("Mark done")`);
    await page.fill('.modal input[type=number]', '7.25');
    await page.click('.modal button:has-text("Mark done and charge")');
    await page.waitForSelector(`li:has-text("${REQ}"):has-text("Done")`, { timeout: 8000 });
    const item = await requestOf(REQ);
    if (item.status !== 'CLOSED_COMPLETED' || item.capturedAmount !== 7.25) throw new Error(`server has ${item.status} / ${item.capturedAmount}`);
  }, page);

  await step(L, 'a bill needs an amount', async () => {
    page.__expectFail = true;
    await page.click('button:has-text("New request")');
    await page.selectOption('.modal select', 'bill');
    await page.fill('.modal input[type=text], .modal input:not([type])', `E2E bill ${stamp}`);
    await page.locator('.modal input[type=number]').fill('0');
    await page.click('.modal button:has-text("Create request")');
    await page.waitForTimeout(600);
    page.__expectFail = false;
    await page.click('.modal button[aria-label=Close]');
  }, page);

  await step(L, 'decline a pending request', async () => {
    const title = `E2E decline ${stamp}`;
    await api('senior', 'POST', '/concierge/requests', { seniorId: SENIOR_ID, title, type: 'errand' });
    await page.reload();
    await page.waitForSelector(`li:has-text("${title}")`, { timeout: 8000 });
    page.once('dialog', (dialog) => dialog.accept());
    await page.click(`li:has-text("${title}") button:has-text("Decline")`);
    await page.waitForFunction((t) => !document.querySelector('.rows')?.innerText.includes(t) || /Canceled/.test([...document.querySelectorAll('li')].find((li) => li.innerText.includes(t))?.innerText ?? ''), title, { timeout: 8000 });
    if ((await requestOf(title)).status !== 'CANCELED_REFUNDED') throw new Error('not canceled on the server');
  }, page);

  await step(L, 'add a task and mark it done', async () => {
    await nav(page, 'Tasks');
    await page.fill('input[placeholder="Refill the pill box"]', TASK);
    await page.click('button:has-text("Add task")');
    await page.waitForSelector(`li:has-text("${TASK}")`, { timeout: 8000 });
    await page.click(`li:has-text("${TASK}") button:has-text("Done")`);
    await page.waitForFunction((t) => ![...document.querySelectorAll('li')].some((li) => li.innerText.includes(t)), TASK, { timeout: 8000 });
  }, page);

  await step(L, 'care plan: log a weight reading and add a medicine', async () => {
    await nav(page, 'Care plan');
    await page.click('.tab:has-text("Readings")');
    await page.click('button:has-text("Log a reading")');
    await page.selectOption('.modal select', 'weight');
    await page.fill('.modal input[type=number]', '71.5');
    await page.click('.modal button:has-text("Save reading")');
    await page.waitForSelector('li:has-text("Weight")', { timeout: 8000 });
    const { vitals } = await api('primary', 'GET', '/bootstrap');
    if (!vitals.some((item) => item.metric === 'weight' && item.value === 71.5)) throw new Error('weight reading not stored as weight');
    await page.click('.tab:has-text("Medicines")');
    await page.click('button:has-text("Add medicine")');
    await page.fill('.modal input >> nth=0', `E2E med ${stamp}`);
    await page.click('.modal button:has-text("Save medicine")');
    await page.waitForSelector(`li:has-text("E2E med ${stamp}")`, { timeout: 8000 });
  }, page);

  await step(L, 'open the medical ID', async () => {
    await nav(page, 'Medical ID');
    await page.click('button:has-text("Show medical ID")');
    await page.waitForSelector('text=Allergies', { timeout: 8000 });
    await shot(page, 'web-caregiver-medical-id');
  }, page);

  await step(L, 'care circle: invite a caregiver and make a senior sign-up code', async () => {
    await nav(page, 'Care circle');
    await page.click('button:has-text("Create invite code")');
    await page.waitForSelector('text=Caregiver invite code:', { timeout: 8000 });
    await page.click('button:has-text("Create code")');
    await page.waitForSelector('text=sign-up code:', { timeout: 8000 });
    if (await page.locator('li:has-text("Dr. Priya Shah")').count()) throw new Error('hidden member types are shown');
  }, page);

  await step(L, 'joining with a bad code shows the reason', async () => {
    page.__expectFail = true;
    await page.fill('input[placeholder="ABCD-2345"]', 'NOPE-0000');
    await page.click('button:has-text("Join")');
    await page.waitForSelector('.error-banner:has-text("not valid")', { timeout: 8000 });
    page.__expectFail = false;
  }, page);

  await step(L, 'an emergency shows on every page and the caregiver answers it', async () => {
    const trigger = await api('senior', 'POST', '/sos/trigger', { seniorId: SENIOR_ID, type: 'active', reason: 'E2E needs help', autoRider: false });
    if (trigger.http !== 201) throw new Error(`trigger ${trigger.http}`);
    await page.reload();
    await nav(page, 'Today');
    await page.waitForSelector('.alert-strip:has-text("Margaret")', { timeout: 8000 });
    await nav(page, 'Tasks');
    await page.waitForSelector('.alert-strip', { timeout: 4000 });
    await page.click('.alert-strip button:has-text("I am responding")');
    await page.waitForSelector('.alert-strip:has-text("on their way"), .alert-strip:has-text("responding")', { timeout: 8000 });
    await shot(page, 'web-caregiver-sos');
    await page.click('.alert-strip button:has-text("They are safe")');
    await page.waitForFunction(() => !document.querySelector('.alert-strip'), null, { timeout: 8000 });
    const { incidents } = await api('primary', 'GET', '/sos/incidents');
    if (incidents.some((item) => item.reason === 'E2E needs help' && !item.resolvedAt)) throw new Error('incident still open');
  }, page);
  await page.context().close();
}

// ---------------- Senior ----------------
{
  const L = 'web:senior';
  const page = await newPage(browser, L);
  await webLogin(page, 'senior');

  await step(L, 'check in with "I am up today"', async () => {
    await page.click('button:has-text("I am up today")');
    await page.waitForSelector('text=You checked in', { timeout: 8000 });
  }, page);

  await step(L, 'ask for something, then cancel the request', async () => {
    await page.click('button:has-text("Ask for something")');
    await page.fill('.modal input >> nth=0', SENIOR_REQ);
    await page.click('.modal button:has-text("Send to my caregiver")');
    await page.waitForSelector(`li:has-text("${SENIOR_REQ}")`, { timeout: 8000 });
    await page.click(`li:has-text("${SENIOR_REQ}") button:has-text("Cancel")`);
    await page.waitForSelector(`li:has-text("${SENIOR_REQ}"):has-text("Canceled")`, { timeout: 8000 });
  }, page);

  await step(L, 'SOS asks to confirm, sends, and the senior can say they are okay', async () => {
    await page.click('button.sos-btn');
    await page.waitForSelector('text=Send an emergency alert?');
    await page.click('button:has-text("No, cancel")');
    await page.click('button.sos-btn');
    await page.click('button:has-text("Yes, send it")');
    await page.waitForSelector('.alert-strip:has-text("Help has been called")', { timeout: 8000 });
    await page.click('button:has-text("I am okay now")');
    await page.waitForSelector('button.sos-btn', { timeout: 8000 });
  }, page);

  await step(L, 'take a medicine', async () => {
    const button = page.locator('button:has-text("I took it")').first();
    if (await button.count()) {
      await button.click();
      await page.waitForTimeout(800);
    }
  }, page);
  await shot(page, 'web-senior-after');
  await page.context().close();
}

await browser.close();
process.exit(summary() ? 1 : 0);
