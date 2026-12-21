import path from 'node:path';
import { chromium } from 'playwright-core';
import { newPage, step, summary, OUT, api } from './lib.mjs';
import { mobileLogin } from './mobile-smoke.mjs';

// In-app calls between caregiver and senior on the web build, using Chrome's fake camera and microphone.
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const PHONE = { width: 390, height: 844 };
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const perms = { permissions: ['camera', 'microphone'] };

// Make sure the two have an open chat to call from.
const first = await api('primary', 'POST', '/dm/requests', { receiverId: (await api('senior', 'GET', '/auth/me')).user.id, text: 'call test' });
if (first.connectionId && first.status === 'pending') await api('senior', 'POST', `/dm/connections/${first.connectionId}/accept`, {});

const caregiver = await newPage(browser, 'call:caregiver', PHONE, perms);
const senior = await newPage(browser, 'call:senior', PHONE, perms);
await step('call', 'both sign in', async () => {
  await mobileLogin(caregiver, 'primary');
  await mobileLogin(senior, 'senior');
}, caregiver);
const openChatWithOther = async (page, tab) => {
  await page.getByText(tab, { exact: true }).last().click();
  await page.waitForTimeout(1200);
  await page.locator('[aria-label="Message"], [role=button]').filter({ hasText: /call test|Margaret|Daniel/ }).first().click().catch(() => undefined);
  await page.waitForSelector('[aria-label^="Video call"]', { timeout: 8000 });
};
await step('call', 'caregiver opens the chat with call buttons', () => openChatWithOther(caregiver, 'Chat'), caregiver);
await step('call', 'senior sees an incoming video call and the caregiver sees Calling', async () => {
  await caregiver.locator('[aria-label^="Video call"]').first().click();
  await caregiver.getByText(/^Calling /).waitFor({ timeout: 8000 });
  await senior.getByText('Incoming video call').waitFor({ timeout: 8000 });
  await senior.waitForTimeout(800);
  await shot(senior, 'call-incoming');
  await shot(caregiver, 'call-calling');
}, senior);
await step('call', 'senior answers and both reach an active call with a timer', async () => {
  await senior.getByRole('button', { name: 'Answer' }).click();
  await caregiver.getByText(/^\d+:\d\d$/).waitFor({ timeout: 20000 });
  await senior.getByText(/^\d+:\d\d$/).waitFor({ timeout: 20000 });
  await caregiver.waitForTimeout(1500);
  await shot(caregiver, 'call-active-caregiver');
  await shot(senior, 'call-active-senior');
}, caregiver);
await step('call', 'remote video is actually playing on both sides', async () => {
  for (const page of [caregiver, senior]) {
    const ok = await page.evaluate(() => [...document.querySelectorAll('video')].some((v) => v.videoWidth > 0 && !v.paused && v.srcObject && v.srcObject.getVideoTracks().length));
    if (!ok) throw new Error('no playing video');
    const remoteAudio = await page.evaluate(() => [...document.querySelectorAll('video')].some((v) => v.srcObject && v.srcObject.getAudioTracks().length && v.videoWidth > 0));
    if (!remoteAudio) throw new Error('no audio track on remote stream');
  }
}, caregiver);
await step('call', 'mute and camera toggles change the buttons', async () => {
  await caregiver.getByRole('button', { name: 'Mute' }).click();
  await caregiver.getByRole('button', { name: 'Unmute' }).waitFor({ timeout: 3000 });
  await caregiver.getByRole('button', { name: 'Camera off' }).click();
  await caregiver.getByRole('button', { name: 'Camera on' }).waitFor({ timeout: 3000 });
}, caregiver);
await step('call', 'ending from one side closes both and shows a notice', async () => {
  await caregiver.getByRole('button', { name: 'End call' }).click();
  await senior.getByText(/ended the call/).waitFor({ timeout: 8000 });
  await shot(senior, 'call-ended-notice');
}, senior);
await step('call', 'decline: caregiver is told', async () => {
  await senior.getByText('Dismiss').first().click().catch(() => undefined);
  await caregiver.locator('[aria-label^="Voice call"]').first().click();
  await senior.getByText('Incoming voice call').waitFor({ timeout: 8000 });
  await senior.getByRole('button', { name: 'Decline' }).click();
  await caregiver.getByText(/declined the call/).waitFor({ timeout: 8000 });
}, caregiver);

await step('call', 'senior home: Call my people lists the team and calls in the app', async () => {
  await senior.getByText('Home', { exact: true }).last().click();
  await senior.getByText('Call my people').first().click();
  await senior.getByText('Call in the app').waitFor({ timeout: 8000 });
  await shot(senior, 'call-senior-tile');
  await senior.getByRole('button', { name: /^Call Daniel/ }).first().click();
  await caregiver.getByText('Incoming voice call').waitFor({ timeout: 8000 });
  await senior.getByText(/^Calling /).waitFor({ timeout: 8000 });
  await caregiver.getByRole('button', { name: 'Answer' }).click();
  await senior.getByText(/^\d+:\d\d$/).waitFor({ timeout: 20000 });
  await senior.getByRole('button', { name: 'End call' }).click();
}, senior);

await browser.close();
summary();
process.exit(0);
