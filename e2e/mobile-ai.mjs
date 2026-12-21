import { chromium } from 'playwright-core';
import { newPage, step, summary, api } from './lib.mjs';
import { mobileLogin } from './mobile-smoke.mjs';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
await api('senior', 'DELETE', '/ai/messages');
const page = await newPage(browser, 'ai', { width: 390, height: 844 });
await step('ai', 'senior sees Gemini in the chat list', async () => {
  await mobileLogin(page, 'senior');
  await page.getByText('Chats', { exact: true }).last().click();
  await page.getByText('Ask me anything · private to you').waitFor({ timeout: 10000 });
  await page.screenshot({ path: 'shots/ai-list.png' });
}, page);
await step('ai', 'tapping it opens the Gemini chat with suggestions', async () => {
  await page.getByLabel(/^Open chat with Gemini/).click();
  await page.getByText('Hi, I am Gemini').waitFor({ timeout: 8000 });
  await page.screenshot({ path: 'shots/ai-welcome.png' });
}, page);
await step('ai', 'a suggestion gets a real answer and it is remembered after reopening', async () => {
  await page.getByText('Who is coming and when?').click();
  await page.getByText('Gemini is typing…').waitFor({ timeout: 4000 }).catch(() => undefined);
  await page.waitForFunction(() => document.querySelectorAll('[dir="auto"]').length > 0 && !document.body.innerText.includes('Gemini is typing'), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'shots/ai-answer.png' });
  await page.getByLabel('Back to chats').click();
  await page.getByLabel(/^Open chat with Gemini/).click();
  await page.getByText('Who is coming and when?').first().waitFor({ timeout: 8000 });
}, page);
await browser.close(); summary(); process.exit(0);
