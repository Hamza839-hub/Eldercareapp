import path from 'node:path';
import { launch, newPage, step, webLogin, summary, OUT } from './lib.mjs';

// Two roles are in use for now: the caregiver (account "primary") and the senior.
const browser = await launch();

{
  const L = 'web:caregiver';
  const page = await newPage(browser, L);
  await step(L, 'sign in', () => webLogin(page, 'primary'), page);
  await page.waitForTimeout(800);
  const links = await page.$$eval('.nav a', (nodes) => nodes.map((node) => ({ href: node.getAttribute('href'), text: node.textContent.trim().replace(/\d+$/, '') })));
  console.log(`   caregiver nav: ${links.map((link) => link.text).join(', ')}`);
  for (const link of links) {
    await step(L, `open ${link.text}`, async () => {
      await page.click(`.nav a[href="${link.href}"]`);
      await page.waitForTimeout(600);
      const body = await page.innerText('body');
      if (/Something went wrong|Unexpected Application Error/i.test(body)) throw new Error('error boundary shown');
      await page.screenshot({ path: path.join(OUT, `web-caregiver-${link.text.replace(/\W+/g, '_')}.png`) });
    }, page);
  }
  await page.context().close();
}

{
  const L = 'web:senior';
  const page = await newPage(browser, L);
  await step(L, 'sign in', () => webLogin(page, 'senior'), page);
  await step(L, 'senior home shows help, check-in, medicines', async () => {
    await page.waitForSelector('text=I need help', { timeout: 8000 });
    await page.waitForSelector('text=My medicines');
    await page.screenshot({ path: path.join(OUT, 'web-senior-home.png'), fullPage: true });
  }, page);
  await page.context().close();
}

// Hidden roles cannot sign in.
for (const role of ['approver', 'family', 'provider', 'caregiver']) {
  const L = `web:hidden:${role}`;
  const page = await newPage(browser, L);
  await step(L, 'is refused with a clear message', async () => {
    page.__expectFail = false;
    const { ACCOUNTS } = await import('./lib.mjs');
    const [email, password] = ACCOUNTS[role];
    await page.goto('http://localhost:5173/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', password);
    await page.click('button[type=submit]');
    await page.waitForSelector('[role=alert]:has-text("caregivers, seniors, riders and administrators")', { timeout: 8000 });
    if (!/\/login/.test(page.url())) throw new Error('left the sign-in page');
  }, page);
  await page.context().close();
}

{
  const L = 'web:rider';
  const page = await newPage(browser, L);
  await step(L, 'sign in', () => webLogin(page, 'rider'), page);
  for (const text of ['Emergency checks', 'Errand jobs', 'My status']) {
    await step(L, `open ${text}`, async () => {
      await page.locator('.nav a', { hasText: text }).click();
      await page.waitForTimeout(500);
      if (/Something went wrong/i.test(await page.innerText('body'))) throw new Error('error boundary shown');
    }, page);
  }
  await page.context().close();
}

await browser.close();
process.exit(summary() ? 1 : 0);
