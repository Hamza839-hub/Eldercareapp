import path from 'node:path';
import { launch, newPage, step, webLogin, summary, OUT, api } from './lib.mjs';

// Live chat on the web: caregiver, senior and rider talk, ask the assistant, and share the PIN at the door.
const browser = await launch();
const SENIOR = 'senior-margaret';
const stamp = Date.now().toString(36);
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
const send = async (page, text) => {
  await page.fill('input[aria-label="Message"]', text);
  await page.click('.chat-form button[type=submit]');
};

const made = await api('primary', 'POST', '/family-circles/rider-invite', { seniorId: SENIOR });
await api('rider', 'POST', '/family-circles/rider-join', { code: made.code });

const caregiver = await newPage(browser, 'web:chat:caregiver');
await webLogin(caregiver, 'primary');
const senior = await newPage(browser, 'web:chat:senior');
await webLogin(senior, 'senior');
const rider = await newPage(browser, 'web:chat:rider');
await webLogin(rider, 'rider');

await step('web:chat', 'caregiver opens Chat and writes; the senior sees it without reloading', async () => {
  await caregiver.locator('.nav a', { hasText: 'Chat' }).first().click();
  await caregiver.waitForSelector('.chat-form', { timeout: 8000 });
  await send(caregiver, `Hello Margaret ${stamp}`);
  await caregiver.waitForSelector(`.bubble.mine:has-text("Hello Margaret ${stamp}")`, { timeout: 8000 });
  await senior.waitForSelector(`.bubble:has-text("Hello Margaret ${stamp}")`, { timeout: 10000 });
}, caregiver);

await step('web:chat', 'the senior answers and the rider sees both sides', async () => {
  await send(senior, `I am fine, thank you ${stamp}`);
  await rider.locator('.nav a', { hasText: 'Chat' }).first().click();
  await rider.waitForSelector(`.bubble:has-text("I am fine, thank you ${stamp}")`, { timeout: 10000 });
  await rider.waitForSelector(`.bubble:has-text("Hello Margaret ${stamp}")`, { timeout: 8000 });
  await shot(rider, 'web-chat-rider');
}, rider);

await step('web:chat', 'the assistant answers a quick question from a button', async () => {
  const errand = await api('senior', 'POST', '/concierge/requests', { seniorId: SENIOR, title: `Chat web errand ${stamp}`, type: 'errand' });
  await api('primary', 'POST', `/concierge/requests/${errand.id}/approve`, { amount: 10 });
  await api('primary', 'POST', `/concierge/requests/${errand.id}/send-rider`, { riderId: (await api('rider', 'GET', '/auth/me')).user.riderId });
  await api('rider', 'POST', `/concierge/requests/${errand.id}/rider-accept`, {});
  await caregiver.click('button.chip:has-text("Where is my rider?")');
  await caregiver.waitForSelector(`.bubble.role-assistant:has-text("Chat web errand ${stamp}")`, { timeout: 8000 });
  await shot(caregiver, 'web-chat-caregiver');
}, caregiver);

await step('web:chat', 'at the door the caregiver shares the PIN and only then does the rider see it', async () => {
  const errand = (await api('primary', 'GET', '/concierge/requests')).requests.find((item) => item.title === `Chat web errand ${stamp}`);
  await api('rider', 'PATCH', `/concierge/requests/${errand.id}`, { status: 'FULFILLMENT_IN_PROGRESS' });
  await api('rider', 'POST', `/concierge/requests/${errand.id}/ocr`, { amount: 6, vendor: 'Store' });
  if (await rider.locator('.bubble.pin:has-text("Chat web errand ' + stamp + '")').count() > 0) throw new Error('PIN visible before it was shared');
  await caregiver.waitForSelector(`.chat-door:has-text("Chat web errand ${stamp}") button:has-text("Share PIN")`, { timeout: 10000 });
  await caregiver.click(`.chat-door:has-text("Chat web errand ${stamp}") button:has-text("Share PIN")`);
  await rider.waitForSelector(`.bubble.pin:has-text("${errand.safeEntryPin}")`, { timeout: 10000 });
  await shot(rider, 'web-chat-pin');
  const verified = await api('rider', 'POST', '/dispatch/verify-pin', { requestId: errand.id, pin: errand.safeEntryPin });
  if (verified.http !== 200) throw new Error(`verify ${verified.http}`);
  await api('rider', 'POST', `/concierge/requests/${errand.id}/complete`, {});
}, caregiver);

await browser.close();
process.exit(summary() ? 1 : 0);
