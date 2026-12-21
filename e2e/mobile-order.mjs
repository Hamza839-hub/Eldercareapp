import path from 'node:path';
import { chromium } from 'playwright-core';
import { newPage, step, summary, OUT, api } from './lib.mjs';
import { mobileLogin } from './mobile-smoke.mjs';

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const PHONE = { width: 390, height: 844 };
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
await api('admin', 'POST', '/dispatch/riders/rider-marcus/status', { status: 'online' });
await api('admin', 'POST', '/dispatch/riders/rider-ana/status', { status: 'offline' });

const senior = await newPage(browser, 'order:senior', PHONE);
const rider = await newPage(browser, 'order:rider', PHONE);
await step('order', 'senior and rider sign in', async () => { await mobileLogin(senior, 'senior'); await mobileLogin(rider, 'rider'); }, senior);
await step('order', 'Errand tile opens the voice screen with a big mic', async () => {
  await senior.getByText('Errand or food').first().click();
  await senior.getByText('Tap and say what you need').waitFor({ timeout: 8000 });
  await shot(senior, 'order-1-start');
}, senior);
await step('order', 'typed order becomes a list and is read back for confirmation', async () => {
  await senior.getByLabel('Type your order').fill('I need 2 liters of milk, 1 loaf of bread, and 2 strips of Panadol');
  await senior.getByText('Make my list', { exact: true }).click();
  await senior.getByText('Is this right?').waitFor({ timeout: 30000 });
  for (const t of ['Milk', 'Bread', 'Panadol']) await senior.getByText(t, { exact: true }).first().waitFor({ timeout: 4000 });
  await senior.getByText('Should I send this list to a rider?').waitFor();
  await senior.getByText('Medicine photo').waitFor();
  await shot(senior, 'order-2-review');
}, senior);
await step('order', 'Yes, send it: the rider gets a full-screen alert with the list', async () => {
  await senior.getByText('Yes, send it').click();
  await rider.getByText('New order for you').waitFor({ timeout: 25000 });
  await rider.getByText(/Panadol – 2 strips/).waitFor({ timeout: 4000 });
  await shot(rider, 'order-3-rider-alert');
  await senior.getByText(/Asking Marcus/).waitFor({ timeout: 15000 });
  await shot(senior, 'order-4-asking');
}, rider);
await step('order', 'rider taps Accept: senior sees the rider is on the way', async () => {
  await rider.getByText('Accept order').click();
  await senior.getByText(/Marcus is on the way/).waitFor({ timeout: 20000 });
  await shot(senior, 'order-5-on-the-way');
}, senior);
await browser.close();
await api('admin', 'POST', '/dispatch/riders/rider-ana/status', { status: 'on_job' });
summary(); process.exit(0);
