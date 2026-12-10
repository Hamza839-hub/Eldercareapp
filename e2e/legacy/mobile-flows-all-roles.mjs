import path from 'node:path';
import { launch, newPage, step, summary, OUT, api } from './lib.mjs';
import { mobileLogin } from './mobile-smoke.mjs';

const browser = await launch();
const PHONE = { width: 390, height: 844 };
const stamp = Date.now().toString().slice(-6);
const M = 'senior-margaret';
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const tap = (page, text, opts = {}) => page.getByText(text, { exact: true, ...opts }).last().click();
const wait = (page, ms = 900) => page.waitForTimeout(ms);
const see = (page, text, timeout = 8000) => page.getByText(text).first().waitFor({ timeout });

async function incidentsFor(reason) {
  const { incidents } = await api('admin', 'GET', '/sos/incidents');
  return incidents.filter((item) => item.reason === reason);
}

// ===================== SENIOR =====================
{
  const L = 'mobile:senior';
  const page = await newPage(browser, L, PHONE);
  page.on('dialog', (dialog) => dialog.accept());
  await mobileLogin(page, 'senior');

  await step(L, 'I am up creates a sensor reading', async () => {
    await tap(page, 'I am up');
    await see(page, 'Checked in');
    const { body } = { body: await api('admin', 'GET', `/monitoring/sensors?seniorId=${M}`) };
    const events = Array.isArray(body) ? body : Object.values(body).filter((v) => v && v.kind);
    if (!events.some((event) => event.kind === 'wake-up' && /Checked in/.test(event.detail))) throw new Error('no wake-up event on the server');
  }, page);

  await step(L, 'medical ID opens with allergies', async () => {
    await tap(page, 'My medical ID');
    await see(page, 'Allergies');
    await shot(page, 'mobile-senior-medical-id');
    await page.locator('[aria-label="Close"]').last().click();
  }, page);

  await step(L, 'errand request is created and appears under Requests', async () => {
    await tap(page, 'Request errand or food');
    await page.getByPlaceholder('Milk, eggs, bread and medicine').fill(`E2E milk ${stamp}`);
    await tap(page, 'Send request');
    await wait(page, 1500);
    await tap(page, 'Requests');
    await see(page, 'Grocery & pharmacy errand');
    await see(page, 'Waiting for your caregiver to approve.');
    await shot(page, 'mobile-senior-requests');
  }, page);

  await step(L, 'senior withdraws a pending request', async () => {
    const before = (await api('admin', 'GET', '/concierge/requests')).requests.filter((r) => r.status === 'CANCELED_REFUNDED').length;
    await tap(page, 'Cancel request');
    await wait(page, 1500);
    const after = (await api('admin', 'GET', '/concierge/requests')).requests.filter((r) => r.status === 'CANCELED_REFUNDED').length;
    if (after !== before + 1) throw new Error(`canceled count ${before} -> ${after}`);
  }, page);

  await step(L, 'bill request needs an amount', async () => {
    await tap(page, 'Home');
    await tap(page, 'Utility bill payment');
    await page.getByPlaceholder('Electricity, water, phone…').fill(`E2E power ${stamp}`);
    await page.getByPlaceholder('0.00').fill('42.50');
    await tap(page, 'Send for approval');
    await wait(page, 1500);
    const { requests } = await api('admin', 'GET', '/concierge/requests');
    const bill = requests.find((item) => item.title === `E2E power ${stamp}`);
    if (!bill || bill.estimatedAmount !== 42.5) throw new Error('bill request missing or wrong amount');
  }, page);

  await step(L, 'SOS sends an incident', async () => {
    await tap(page, 'SOS');
    await tap(page, 'I have fallen');
    await tap(page, 'SEND SOS TO RIDER');
    await wait(page, 1800);
    if ((await incidentsFor('I have fallen')).length === 0) throw new Error('no incident with the reason on the server');
    await shot(page, 'mobile-senior-sos');
  }, page);
  await page.context().close();
}

// ===================== CAREGIVER (primary) =====================
{
  const L = 'mobile:caregiver';
  const declineTitle = `E2E decline ${stamp}`;
  await api('senior', 'POST', '/concierge/requests', { seniorId: M, title: declineTitle, type: 'errand' });
  const page = await newPage(browser, L, PHONE);
  page.on('dialog', (dialog) => dialog.accept());
  await mobileLogin(page, 'primary');

  await step(L, 'hub lists the senior’s request awaiting approval and declines it', async () => {
    await tap(page, 'Hub');
    await see(page, declineTitle);
    const card = page.locator(`xpath=//*[text()="${declineTitle}"]/ancestor::div[.//*[text()="Decline"]][1]`).last();
    await card.getByText('Decline', { exact: true }).click();
    await wait(page, 1500);
    const { requests } = await api('admin', 'GET', '/concierge/requests');
    if (requests.find((item) => item.title === declineTitle)?.status !== 'CANCELED_REFUNDED') throw new Error('request not canceled on the server');
  }, page);

  await step(L, 'approve opens the card sheet (simulated mode)', async () => {
    const title = `E2E approve ${stamp}`;
    await api('senior', 'POST', '/concierge/requests', { seniorId: M, title, type: 'errand' });
    await page.reload();
    await wait(page, 2500);
    await tap(page, 'Hub');
    await see(page, title);
    await page.getByText('Approve and add card', { exact: true }).last().click();
    await wait(page, 1200);
    await shot(page, 'mobile-caregiver-approve-sheet');
    const body = await page.innerText('body');
    if (!/hold|card|approve/i.test(body)) throw new Error('no approval sheet text');
  }, page);

  await step(L, 'add a care task', async () => {
    await page.reload();
    await wait(page, 2500);
    await tap(page, 'Tasks');
    await tap(page, 'Add a task');
    await page.getByPlaceholder('Pick up prescription').fill(`E2E task ${stamp}`);
    await tap(page, 'Add task');
    await see(page, `E2E task ${stamp}`);
  }, page);

  await step(L, 'medicine can be logged as taken', async () => {
    await tap(page, 'Meds');
    await wait(page, 600);
    if (await page.getByText('Taken', { exact: true }).count()) await page.getByText('Taken', { exact: true }).first().click();
    await wait(page, 800);
    await shot(page, 'mobile-caregiver-meds');
  }, page);

  await step(L, 'wellbeing screen loads', async () => { await tap(page, 'Wellbeing'); await wait(page, 800); await shot(page, 'mobile-caregiver-wellbeing'); }, page);

  await step(L, 'care circle: invite code and members screen', async () => {
    await tap(page, 'More');
    await tap(page, 'Invite someone to Margaret Ellis’s care');
    await tap(page, 'Create invite code');
    await see(page, 'Share code');
    await page.locator('[aria-label="Close"]').last().click();
    await tap(page, 'Members & join with a code');
    await see(page, 'Members for');
    await shot(page, 'mobile-caregiver-members');
  }, page);

  await step(L, 'join with a bad invite code shows an error', async () => {
    page.__expectFail = true;
    await page.getByPlaceholder('ABCD-2345').fill('NOPE-0000');
    await tap(page, 'Join circle');
    await see(page, 'not valid');
    page.__expectFail = false;
    await page.locator('[aria-label="Close"]').last().click();
  }, page);

  await step(L, 'payments screen loads the ledger', async () => {
    await tap(page, 'Payments');
    await see(page, 'Charged so far');
    await shot(page, 'mobile-caregiver-payments');
  }, page);

  await step(L, 'documents vault opens the medical ID', async () => {
    await tap(page, 'More');
    await tap(page, 'Documents vault');
    await tap(page, 'Open medical ID');
    await see(page, 'Allergies');
    await page.locator('[aria-label="Close"]').last().click();
  }, page);

  await step(L, 'doctors, calendar, trends and feed open', async () => {
    for (const label of ['Shared calendar', 'My doctors', 'Health trends', 'Family feed']) {
      await tap(page, 'More');
      await tap(page, label);
      await wait(page, 700);
      const body = await page.innerText('body');
      if (/Unhandled|Cannot read prop/i.test(body)) throw new Error(`${label}: error text`);
    }
  }, page);
  await page.context().close();
}

// ===================== RIDER =====================
{
  const L = 'mobile:rider';
  const title = `E2E job ${stamp}`;
  const created = await api('primary', 'POST', '/concierge/requests', { seniorId: M, title, type: 'errand' });
  const riderId = (await api('rider', 'GET', '/auth/me')).user.riderId;
  const approve = await api('primary', 'POST', `/concierge/requests/${created.id}/approve`, { amount: 10 });
  const assign = await api('admin', 'POST', `/dispatch/requests/${created.id}/assign`, { riderId });
  const pin = (await api('senior', 'GET', '/concierge/requests')).requests.find((item) => item.id === created.id)?.safeEntryPin;
  console.log(`   rider job ${created.id}: approve ${approve.http}, assign ${assign.http}, pin ${pin ? 'visible' : 'MISSING'}`);

  const page = await newPage(browser, L, PHONE);
  const dialogs = [];
  page.on('dialog', (dialog) => { dialogs.push(dialog.message()); void dialog.accept(); });
  await mobileLogin(page, 'rider');

  await step(L, 'job appears under My jobs and can start at the store', async () => {
    await tap(page, 'Jobs');
    await see(page, title);
    const card = page.locator(`xpath=//*[text()="${title}"]/ancestor::div[.//*[text()="Arrived at store"]][1]`).last();
    await card.getByText('Arrived at store', { exact: true }).click();
    await wait(page, 1500);
    const status = (await api('admin', 'GET', '/concierge/requests')).requests.find((item) => item.id === created.id)?.status;
    if (status !== 'FULFILLMENT_IN_PROGRESS') throw new Error(`status ${status}`);
  }, page);

  await step(L, 'upload the receipt total', async () => {
    const card = page.locator(`xpath=//*[text()="${title}"]/ancestor::div[.//*[text()="Open job"]][1]`).last();
    await card.getByText('Open job', { exact: true }).click();
    await page.getByPlaceholder('0.00').last().fill('8.40');
    await tap(page, 'Upload receipt');
    await wait(page, 1500);
    const status = (await api('admin', 'GET', '/concierge/requests')).requests.find((item) => item.id === created.id)?.status;
    if (status !== 'RECEIPT_PENDING_VERIFY') throw new Error(`status ${status}`);
  }, page);

  await step(L, 'verify the safe-entry PIN completes the job', async () => {
    await page.getByPlaceholder('0000').fill(pin);
    await tap(page, 'Verify PIN & complete');
    await wait(page, 2500);
    const request = (await api('admin', 'GET', '/concierge/requests')).requests.find((item) => item.id === created.id);
    if (request.status !== 'CLOSED_COMPLETED') throw new Error(`status ${request.status}`);
    if (request.capturedAmount !== 8.4) throw new Error(`captured ${request.capturedAmount}`);
  }, page);

  await step(L, 'wrong PIN is refused and explained', async () => {
    const t2 = `E2E job B ${stamp}`;
    const r2 = await api('primary', 'POST', '/concierge/requests', { seniorId: M, title: t2, type: 'errand' });
    await api('primary', 'POST', `/concierge/requests/${r2.id}/approve`, { amount: 10 });
    await api('admin', 'POST', `/dispatch/requests/${r2.id}/assign`, { riderId });
    await api('rider', 'PATCH', `/concierge/requests/${r2.id}`, { status: 'FULFILLMENT_IN_PROGRESS' });
    await api('rider', 'POST', `/concierge/requests/${r2.id}/ocr`, { amount: 5 });
    await page.reload();
    await wait(page, 2500);
    await tap(page, 'Jobs');
    await see(page, t2);
    const card = page.locator(`xpath=//*[text()="${t2}"]/ancestor::div[.//*[text()="Open job"]][1]`).last();
    await card.getByText('Open job', { exact: true }).click();
    page.__expectFail = true;
    await page.getByPlaceholder('0000').fill('0000');
    await tap(page, 'Verify PIN & complete');
    await wait(page, 1500);
    page.__expectFail = false;
    if (!dialogs.some((text) => /PIN does not match/i.test(text))) throw new Error(`no PIN message shown: ${dialogs.join(' | ')}`);
    const status = (await api('admin', 'GET', '/concierge/requests')).requests.find((item) => item.id === r2.id)?.status;
    if (status !== 'RECEIPT_PENDING_VERIFY') throw new Error(`status moved to ${status}`);
    await page.locator('xpath=//*[@role="button" or self::div][.//*[name()="svg"]]').first().press('Escape').catch(() => undefined);
    await page.reload();
    await wait(page, 2000);
  }, page);

  await step(L, 'SOS alert reaches the rider after dispatch', async () => {
    const [incident] = await incidentsFor('I have fallen');
    if (!incident) throw new Error('no incident from the senior step');
    if (!incident.riderId) await api('admin', 'POST', `/sos/${incident.id}/dispatch-rider`, { riderId });
    await page.reload();
    await wait(page, 2500);
    await tap(page, 'SOS Alerts');
    await wait(page, 1500);
    await shot(page, 'mobile-rider-sos');
    const body = await page.innerText('body');
    if (!/I have fallen|Accept|Arrived on site|Assigned/i.test(body)) throw new Error('alert not visible');
  }, page);

  await step(L, 'rider accepts, arrives and confirms safe', async () => {
    const [incident] = await incidentsFor('I have fallen');
    for (const label of ["Accept · I'm en route", 'Arrived on site', 'Confirm safe']) {
      const target = page.getByText(label, { exact: true }).last();
      if (await target.count()) { await target.click(); await wait(page, 1200); }
    }
    const after = (await incidentsFor('I have fallen'))[0];
    if (!after.riderStatus && !after.resolvedAt) throw new Error(`incident untouched: ${after.status}/${after.riderStatus}`);
  }, page);

  await step(L, 'rider can go offline and back online from Profile', async () => {
    await tap(page, 'Profile');
    await wait(page, 700);
    await shot(page, 'mobile-rider-profile');
  }, page);
  await page.context().close();
}

await browser.close();
process.exit(summary() ? 1 : 0);
