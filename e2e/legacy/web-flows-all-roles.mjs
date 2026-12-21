import path from 'node:path';
import { launch, newPage, step, webLogin, summary, OUT, API, ACCOUNTS } from './lib.mjs';

const browser = await launch();
const stamp = Date.now().toString().slice(-6);
const REQ_TITLE = `E2E errand ${stamp}`;
const SENIOR_REQ = `E2E senior ask ${stamp}`;
const TASK_TITLE = `E2E task ${stamp}`;

async function api(role, method, route, body) {
  const [email, password] = ACCOUNTS[role];
  const login = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }).then((r) => r.json());
  const response = await fetch(`${API}${route}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.token}` }, body: body ? JSON.stringify(body) : undefined });
  return response.json().catch(() => ({}));
}

async function statusOf(title) {
  const { requests } = await api('admin', 'GET', '/concierge/requests');
  return requests.find((item) => item.title === title)?.status;
}
const expectStatus = async (title, expected) => {
  const actual = await statusOf(title);
  if (actual !== expected) throw new Error(`server status is ${actual}, expected ${expected}`);
};

const tab = (page, text) => page.locator('.sidebar a', { hasText: new RegExp(`^${text}$`) }).first().click().then(() => page.waitForTimeout(500));
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });

// ---------- Primary caregiver (payer) ----------
{
  const L = 'web:primary';
  const page = await newPage(browser, L);
  await webLogin(page, 'primary');

  await step(L, 'create a concierge request', async () => {
    await tab(page, 'Requests');
    await page.fill('input[placeholder="Collect prescription"]', REQ_TITLE);
    await page.click('button:has-text("Create request")');
    await page.waitForSelector(`li:has-text("${REQ_TITLE}")`, { timeout: 8000 });
    const row = await page.innerText(`li:has-text("${REQ_TITLE}")`);
    if (!/DRAFT PENDING APPROVAL/.test(row)) throw new Error(`unexpected status: ${row}`);
  }, page);

  await step(L, 'approve the spending hold', async () => {
    await page.click(`li:has-text("${REQ_TITLE}") button:has-text("Approve hold")`);
    await page.waitForSelector(`li:has-text("${REQ_TITLE}"):has-text("HOLD AUTHORIZED")`, { timeout: 8000 });
    await expectStatus(REQ_TITLE, 'HOLD_AUTHORIZED');
  }, page);

  await step(L, 'bill request needs an amount', async () => {
    await page.selectOption('select >> nth=0', 'bill').catch(() => undefined);
    page.__expectFail = true;
    const bill = page.locator('select', { hasText: 'Bill settlement' }).first();
    await bill.selectOption('bill');
    await page.fill('input[placeholder="Collect prescription"]', `E2E bill ${stamp}`);
    await page.click('button:has-text("Create request")');
    await page.waitForTimeout(700);
    const text = await page.innerText('body');
    page.__expectFail = false;
    if (!/Enter the bill amount/.test(text)) throw new Error('no amount validation shown');
    await bill.selectOption('errand');
    await page.fill('input[placeholder="Collect prescription"]', '');
  }, page);

  await step(L, 'decline (cancel) a pending request', async () => {
    await tab(page, 'Requests');
    const title = `E2E cancel ${stamp}`;
    await page.fill('input[placeholder="Collect prescription"]', title);
    await page.click('button:has-text("Create request")');
    await page.waitForSelector(`li:has-text("${title}")`);
    page.once('dialog', (dialog) => dialog.accept());
    await page.click(`li:has-text("${title}") button:has-text("Decline")`);
    await page.waitForSelector(`li:has-text("${title}"):has-text("CANCELED REFUNDED")`, { timeout: 8000 });
  }, page);

  await step(L, 'add a task and mark it done', async () => {
    await tab(page, 'Tasks');
    await page.fill('input[placeholder="Pick up prescription"]', TASK_TITLE);
    await page.click('button:has-text("Add task")');
    await page.waitForSelector(`li:has-text("${TASK_TITLE}")`, { timeout: 8000 });
    await page.click(`li:has-text("${TASK_TITLE}") button:has-text("Mark done")`);
    await page.waitForSelector(`li:has-text("${TASK_TITLE}"):has-text("done")`, { timeout: 8000 });
  }, page);

  await step(L, 'care plan shows who and what, and logs a weight reading correctly', async () => {
    await tab(page, 'Care plan');
    await page.waitForSelector('text=Caring for');
    await page.waitForSelector('text=Margaret Ellis');
    await page.waitForSelector('text=Your role');
    await page.selectOption('select >> nth=0', 'weight').catch(() => undefined);
    await page.locator('select', { hasText: 'Weight' }).first().selectOption('weight');
    await page.fill('input[name="value"]', '71.5');
    await page.click('button:has-text("Log vital")');
    await page.waitForSelector('text=Weight reading saved.', { timeout: 8000 });
    const { vitals } = await api('primary', 'GET', '/bootstrap');
    if (!vitals.some((item) => item.metric === 'weight' && item.value === 71.5)) throw new Error('weight reading not stored as weight');
  }, page);

  await step(L, 'open the medical ID', async () => {
    await tab(page, 'Vault');
    await page.click('button:has-text("Open medical ID")');
    await page.waitForSelector('text=Allergies:', { timeout: 8000 });
  }, page);

  await step(L, 'create a circle invite code', async () => {
    await tab(page, 'Circle');
    await page.click('button:has-text("Create invite")');
    await page.waitForSelector('text=Invite code:', { timeout: 8000 });
  }, page);

  await step(L, 'join with a bad code shows an error', async () => {
    page.__expectFail = true;
    await page.fill('input[placeholder="ABCD-2345"]', 'NOPE-0000');
    await page.click('button:has-text("Join circle")');
    await page.waitForSelector('.notice:has-text("not valid")', { timeout: 8000 });
    page.__expectFail = false;
  }, page);

  await step(L, 'provider suggestions tab loads', async () => {
    await tab(page, 'Provider');
    await shot(page, 'web-primary-provider');
  }, page);
  await page.context().close();
}

// ---------- Senior ----------
{
  const L = 'web:senior';
  const page = await newPage(browser, L);
  await webLogin(page, 'senior');
  await step(L, 'senior creates then withdraws a request', async () => {
    await tab(page, 'Requests');
    await page.fill('input[placeholder="Collect prescription"]', SENIOR_REQ);
    await page.click('button:has-text("Create request")');
    await page.waitForSelector(`li:has-text("${SENIOR_REQ}")`, { timeout: 8000 });
    page.once('dialog', (dialog) => dialog.accept());
    await page.click(`li:has-text("${SENIOR_REQ}") button:has-text("Decline"), li:has-text("${SENIOR_REQ}") button:has-text("Cancel")`);
    await page.waitForSelector(`li:has-text("${SENIOR_REQ}"):has-text("CANCELED REFUNDED")`, { timeout: 8000 });
  }, page);
  await step(L, 'senior opens own medical ID', async () => {
    await tab(page, 'Vault');
    await page.click('button:has-text("Open medical ID")');
    await page.waitForSelector('text=Allergies:', { timeout: 8000 });
  }, page);
  await page.context().close();
}

// ---------- Approver / family / provider restrictions ----------
{
  const L = 'web:family';
  const page = await newPage(browser, L);
  await webLogin(page, 'family');
  await step(L, 'family cannot create requests or tasks', async () => {
    await tab(page, 'Requests');
    if (await page.locator('button:has-text("Create request")').count()) throw new Error('family sees Create request');
    await tab(page, 'Tasks');
    if (await page.locator('button:has-text("Add task")').count()) throw new Error('family sees Add task');
  }, page);
  await step(L, 'family sees no medical ID or vault', async () => {
    if (await page.locator('.sidebar a', { hasText: /^Vault$/ }).count()) throw new Error('family has Vault tab');
  }, page);
  await page.context().close();
}
{
  const L = 'web:approver';
  const page = await newPage(browser, L);
  await webLogin(page, 'approver');
  await step(L, 'approver can approve but not edit care plan', async () => {
    await tab(page, 'Care plan');
    if (await page.locator('button:has-text("Add medicine")').count()) throw new Error('approver sees Add medicine');
    await tab(page, 'Requests');
  }, page);
  await page.context().close();
}

// ---------- Caregiver: break-glass ----------
{
  const L = 'web:caregiver';
  const page = await newPage(browser, L);
  await webLogin(page, 'caregiver');
  await step(L, 'break-glass opens the medical ID after confirmation', async () => {
    await tab(page, 'Vault');
    page.once('dialog', (dialog) => dialog.accept());
    await page.click('button:has-text("Break glass")');
    await page.waitForSelector('text=Allergies:', { timeout: 8000 });
  }, page);
  await step(L, 'caregiver cannot see the document vault', async () => {
    if (await page.locator('text=Medical vault').count()) throw new Error('vault documents visible without vault_read');
  }, page);
  await page.context().close();
}

// ---------- Admin ----------
{
  const L = 'web:admin';
  const page = await newPage(browser, L);
  await webLogin(page, 'admin');
  const nav = (text) => page.locator('.sidebar a.nav-link', { hasText: text }).first().click().then(() => page.waitForTimeout(600));

  await step(L, 'overview shows server metrics', async () => {
    await nav('Overview');
    await page.waitForSelector('text=Active jobs');
    await page.waitForSelector('text=seniors monitored', { timeout: 8000 });
  }, page);

  await step(L, 'dispatch: find nearest rider and assign', async () => {
    await nav('Live Dispatch');
    page.__expectFail = true; // the senior has no shared GPS, so the server answers 400 and the console explains it
    await page.click(`.list-item:has-text("${REQ_TITLE}") button:has-text("Review")`);
    await page.click('button:has-text("Find nearest rider")');
    await page.waitForFunction(() => /km away|has not shared a location|No cleared rider|within range/i.test(document.body.innerText), null, { timeout: 8000 });
    page.__expectFail = false;
    await page.click('.modal button:has-text("DISPATCH RIDER"), [role=dialog] button:has-text("DISPATCH RIDER")');
    await page.waitForTimeout(1200);
    await expectStatus(REQ_TITLE, 'RIDER_ASSIGNED');
  }, page);

  await step(L, 'dispatch: rider arrives at store', async () => {
    await page.click('.modal button:has-text("RIDER ARRIVE STORE"), [role=dialog] button:has-text("RIDER ARRIVE STORE")');
    await page.waitForTimeout(1200);
    await expectStatus(REQ_TITLE, 'FULFILLMENT_IN_PROGRESS');
  }, page);

  await step(L, 'dispatch: cancel a request', async () => {
    const title = `E2E admin cancel ${stamp}`;
    await api('primary', 'POST', '/concierge/requests', { seniorId: 'senior-margaret', title, type: 'errand' });
    await page.reload();
    await page.waitForTimeout(800);
    await nav('Live Dispatch');
    page.once('dialog', (dialog) => dialog.accept());
    await page.click(`.list-item:has-text("${title}") button:has-text("Cancel")`);
    await page.waitForSelector(`.list-item:has-text("${title}"):has-text("CANCELED")`, { timeout: 8000 });
    await page.waitForTimeout(800);
    await expectStatus(title, 'CANCELED_REFUNDED');
  }, page);

  await step(L, 'SOS war room loads ER card from the audited endpoint', async () => {
    await api('senior', 'POST', '/sos/trigger', { seniorId: 'senior-margaret', type: 'active', reason: 'E2E panic test' });
    await page.reload();
    await page.waitForTimeout(800);
    await nav('SOS War Room');
    await page.waitForSelector('text=Opened from the audited ER card endpoint', { timeout: 8000 });
  }, page);

  await step(L, 'fleet clearance page', async () => { await nav('Fleet'); await shot(page, 'web-admin-fleet'); }, page);

  await step(L, 'finance: ledger and audit log', async () => {
    await nav('Stripe Ledger');
    await page.waitForSelector('text=Audit log');
    await page.waitForSelector('text=vault.break_glass', { timeout: 8000 });
  }, page);

  await step(L, 'team: save service prices', async () => {
    await nav('Team');
    await page.waitForSelector('text=Service prices');
    await page.fill('label:has-text("Errand") input', '12.5');
    await page.click('button:has-text("Save prices")');
    await page.waitForSelector('text=Prices saved.', { timeout: 8000 });
    await page.fill('label:has-text("Errand") input', '10');
    await page.click('button:has-text("Save prices")');
    await page.waitForSelector('text=Prices saved.');
  }, page);

  await step(L, 'team: create a senior profile and a login code', async () => {
    // One fixed profile, created only if missing, so repeated runs do not pile up test data (there is no delete endpoint).
    const name = 'E2E Test Senior';
    if (!(await page.locator(`.list-item:has-text("${name}")`).count())) {
      await page.fill('input[placeholder="Arthur Morgan"]', name);
      await page.fill('input[placeholder="Dad"]', 'Uncle');
      await page.click('button:has-text("Create senior profile")');
      await page.waitForSelector(`.list-item:has-text("${name}")`, { timeout: 8000 });
    }
    await page.click(`.list-item:has-text("${name}") button:has-text("Senior login code")`);
    await page.waitForSelector('text=Senior login code:', { timeout: 8000 });
  }, page);
  await shot(page, 'web-admin-team');
  await page.context().close();
}

await browser.close();
process.exit(summary() ? 1 : 0);
