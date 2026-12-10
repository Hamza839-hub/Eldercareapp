import path from 'node:path';
import { launch, newPage, step, summary, OUT, api } from './lib.mjs';
import { mobileLogin } from './mobile-smoke.mjs';

// Live chat on the phone: caregiver, senior and rider talk, ask the assistant, and the PIN is shared at the door.
const browser = await launch();
const PHONE = { width: 390, height: 844 };
const stamp = Date.now().toString(36);
const SENIOR = 'senior-margaret';
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const openChat = async (page) => {
  await page.getByText('Chat', { exact: true }).last().click();
  await page.waitForSelector('input[aria-label="Message"]', { timeout: 8000 });
};
const send = async (page, text) => {
  await page.fill('input[aria-label="Message"]', text);
  await page.locator('[aria-label="Send"]').click();
};

const made = await api('primary', 'POST', '/family-circles/rider-invite', { seniorId: SENIOR });
await api('rider', 'POST', '/family-circles/rider-join', { code: made.code });
const riderId = (await api('rider', 'GET', '/auth/me')).user.riderId;

const caregiver = await newPage(browser, 'mobile:chat:caregiver', PHONE);
await step('mobile:chat', 'caregiver signs in, opens Chat and writes', async () => {
  await mobileLogin(caregiver, 'primary');
  await openChat(caregiver);
  await send(caregiver, `Hi from the phone ${stamp}`);
  await caregiver.getByText(`Hi from the phone ${stamp}`).first().waitFor({ timeout: 8000 });
}, caregiver);

const senior = await newPage(browser, 'mobile:chat:senior', PHONE);
await step('mobile:chat', 'the senior sees it on their Chat tab and answers', async () => {
  await mobileLogin(senior, 'senior');
  await openChat(senior);
  await senior.getByText(`Hi from the phone ${stamp}`).first().waitFor({ timeout: 10000 });
  await send(senior, `All good here ${stamp}`);
  await caregiver.getByText(`All good here ${stamp}`).first().waitFor({ timeout: 10000 });
}, senior);

const rider = await newPage(browser, 'mobile:chat:rider', PHONE);
await step('mobile:chat', 'the rider sees the thread and the assistant answers a quick question', async () => {
  const errand = await api('senior', 'POST', '/concierge/requests', { seniorId: SENIOR, title: `Phone chat errand ${stamp}`, type: 'errand' });
  await api('primary', 'POST', `/concierge/requests/${errand.id}/approve`, { amount: 10 });
  await api('primary', 'POST', `/concierge/requests/${errand.id}/send-rider`, { riderId });
  await api('rider', 'POST', `/concierge/requests/${errand.id}/rider-accept`, {});
  await mobileLogin(rider, 'rider');
  await openChat(rider);
  await rider.getByText(`All good here ${stamp}`).first().waitFor({ timeout: 10000 });
  await rider.getByText('Where is my rider?', { exact: true }).click();
  await rider.getByText(`Phone chat errand ${stamp}`).first().waitFor({ timeout: 8000 });
  await shot(rider, 'mobile-chat-rider');
}, rider);

await step('mobile:chat', 'at the door the caregiver taps Share PIN and the rider sees the PIN', async () => {
  const errand = (await api('primary', 'GET', '/concierge/requests')).requests.find((item) => item.title === `Phone chat errand ${stamp}`);
  await api('rider', 'PATCH', `/concierge/requests/${errand.id}`, { status: 'FULFILLMENT_IN_PROGRESS' });
  await api('rider', 'POST', `/concierge/requests/${errand.id}/ocr`, { amount: 5, vendor: 'Store' });
  await caregiver.getByText('Share PIN', { exact: true }).last().waitFor({ timeout: 15000 });
  await caregiver.getByText('Share PIN', { exact: true }).last().click();
  await rider.getByText(`PIN for "Phone chat errand ${stamp}": ${errand.safeEntryPin}`, { exact: false }).first().waitFor({ timeout: 10000 });
  await shot(caregiver, 'mobile-chat-caregiver');
  await api('rider', 'POST', '/dispatch/verify-pin', { requestId: errand.id, pin: errand.safeEntryPin });
  await api('rider', 'POST', `/concierge/requests/${errand.id}/complete`, {});
}, caregiver);

await browser.close();
process.exit(summary() ? 1 : 0);
