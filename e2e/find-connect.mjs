import path from 'node:path';
import { launch, newPage, step, summary, OUT, MOBILE } from './lib.mjs';

// Three brand-new accounts, no invite codes: each finds the other two, asks, is accepted and chats live.
// Needs the API with OTP_DEV_FALLBACK=true (sign-up codes shown on screen) and the app's web build.
const browser = await launch();
const PHONE = { width: 390, height: 844 };
const stamp = Date.now().toString(36).slice(-4);
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `connect-${name}.png`) });
const tap = (page, text) => page.getByText(text, { exact: true }).last().click();

const WHO = {
  senior: { type: 'Senior (being cared for)', name: `Nadia${stamp} Senior`, city: 'Lahore' },
  caregiver: { type: 'Caregiver', name: `Omar${stamp} Care`, city: 'Lahore' },
  rider: { type: 'Rider', name: `Bilal${stamp} Rider`, city: 'Karachi', phone: '+92 300 1234567' },
};
const pages = {};

for (const [key, who] of Object.entries(WHO)) {
  const page = await newPage(browser, `app:${key}`, PHONE);
  pages[key] = page;
  // Test sign-ups must never reach a hosted server, whatever address the build was given.
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (route) => route.abort());
  page.on('dialog', (dialog) => void dialog.accept());
  await step(`app:${key}`, 'creates an account without any invite code', async () => {
    await page.goto(MOBILE);
    await page.getByText('Not now', { exact: true }).click({ timeout: 120000 });
    await page.getByText('New here? Create an account').click({ timeout: 120000 });
    await tap(page, who.type);
    await page.fill('input[placeholder="Your name"]', who.name);
    await page.fill('input[placeholder="you@example.com"]', `${key}.${stamp}@example.test`);
    if (who.phone) await page.fill('input[placeholder="+1 415 555 0100"]', who.phone);
    await page.fill('input[placeholder="Gulberg, Lahore"]', who.city);
    if (await page.getByText('invite code', { exact: false }).count()) throw new Error('an invite code is still mentioned');
    for (const field of await page.locator('input[type=password]').all()) await field.fill('Password-2026!');
    await page.getByRole('switch').click();
    await tap(page, 'Send me a code');
    const note = await page.getByText('your code is', { exact: false }).textContent();
    await page.fill('input[placeholder="ABCD-2345"]', note.match(/code is ([A-Z0-9-]+)\./)[1]);
    await tap(page, 'Create account');
    await page.getByText('Chat', { exact: false }).last().waitFor({ timeout: 20000 });
    await page.getByText('Not now', { exact: true }).click({ timeout: 3000 }).catch(() => undefined);
  }, page);
}

const chatTab = async (page) => {
  await page.getByText(/^Chats?$/).last().click();
};
const backToList = async (page) => {
  const back = page.locator('[aria-label="Back to chats"]');
  if (await back.count()) await back.first().click();
};
const openFind = async (page) => {
  await backToList(page);
  await chatTab(page);
  if (!(await page.getByPlaceholder('Search by name').count())) await tap(page, 'Find & Connect');
  await page.getByPlaceholder('Search by name').waitFor();
};

for (const [from, to] of [['senior', 'caregiver'], ['caregiver', 'rider'], ['rider', 'senior']]) {
  const a = pages[from];
  const b = pages[to];
  const L = `${from}->${to}`;
  await step(L, 'finds them by name and taps Connect', async () => {
    await openFind(a);
    await a.getByPlaceholder('Search by name').fill(WHO[to].name);
    await a.locator(`[aria-label="Connect ${WHO[to].name}"]`).click();
    await a.locator(`[aria-label="Requested ${WHO[to].name}"]`).waitFor();
    await shot(a, `${from}-find`);
  }, a);
  await step(L, 'it shows under Requests and is accepted there', async () => {
    await backToList(b);
    const back = b.getByText('Back', { exact: true });
    if (await back.count()) await back.last().click();
    await chatTab(b);
    await b.getByText(/^Requests \(1\)$/).click({ timeout: 25000 });
    await b.getByText(WHO[from].name).first().waitFor();
    await shot(b, `${to}-requests`);
    await tap(b, 'Accept');
    await b.getByText('Connected · say hello').first().waitFor({ timeout: 10000 });
  }, b);
  await step(L, 'both chat live', async () => {
    await b.locator(`[aria-label="Chat with ${WHO[from].name}"]`).last().click();
    await a.locator(`[aria-label="Message ${WHO[to].name}"]`).click({ timeout: 20000 });
    await a.fill('input[aria-label="Message"]', `hello ${to} ${stamp}`);
    await a.locator('[aria-label="Send"]').click();
    await b.getByText(`hello ${to} ${stamp}`).first().waitFor({ timeout: 10000 });
    await b.fill('input[aria-label="Message"]', `hello back ${from} ${stamp}`);
    await b.locator('[aria-label="Send"]').click();
    await a.getByText(`hello back ${from} ${stamp}`).first().waitFor({ timeout: 10000 });
    await shot(a, `${from}-chat`);
    await backToList(a);
    await backToList(b);
  }, a);
}

await step('senior', 'has the accepted caregiver on the care team, who sees the senior', async () => {
  const senior = pages.senior;
  await openFind(senior);
  await senior.getByPlaceholder('Search by name').fill(WHO.caregiver.name);
  await senior.getByText('On your care team · Remove').waitFor({ timeout: 10000 });
  await shot(senior, 'senior-care-team');
  const caregiver = pages.caregiver;
  const back = caregiver.getByText('Back', { exact: true });
  if (await back.count()) await back.last().click();
  await tap(caregiver, 'Hub');
  await caregiver.getByText(WHO.senior.name).first().waitFor({ timeout: 15000 });
  await shot(caregiver, 'caregiver-hub');
}, pages.senior);

await browser.close();
process.exit(summary() ? 1 : 0);
