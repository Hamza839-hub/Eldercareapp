import path from 'node:path';
import { launch, newPage, step, summary, OUT, MOBILE, ACCOUNTS } from './lib.mjs';

const browser = await launch();
const PHONE = { width: 390, height: 844 };

export async function mobileLogin(page, role) {
  const [email, password] = ACCOUNTS[role];
  await page.goto(MOBILE);
  await page.waitForSelector('input[placeholder="you@example.com"]', { timeout: 90000 });
  await page.fill('input[placeholder="you@example.com"]', email);
  await page.locator('input[type=password]').fill(password);
  await page.getByText('Sign in', { exact: true }).last().click();
  await page.waitForFunction(() => !document.body.innerText.includes('Use the email and password for your own account'), null, { timeout: 20000 });
  await page.waitForTimeout(1500);
}

const TABS = {
  caregiver: ['Hub', 'Wellbeing', 'Meds', 'Tasks', 'Chat', 'More'],
  senior: ['Home', 'Wellbeing', 'Requests', 'Chat', 'SOS'],
  rider: ['Alerts', 'Jobs', 'Chat', 'Map', 'Earnings', 'Profile'],
};
const ACCOUNT_FOR = { caregiver: 'primary', senior: 'senior', rider: 'rider' };

if (process.argv[1].endsWith('mobile-smoke.mjs')) {
  for (const role of Object.keys(TABS)) {
    const L = `mobile:${role}`;
    const page = await newPage(browser, L, PHONE);
    await step(L, 'sign in', () => mobileLogin(page, ACCOUNT_FOR[role]), page);
    for (const tab of TABS[role]) {
      await step(L, `open ${tab}`, async () => {
        await page.getByText(tab, { exact: true }).last().click();
        await page.waitForTimeout(900);
        const body = await page.innerText('body');
        if (/Unhandled|Something went wrong|Cannot read prop/i.test(body)) throw new Error('error text on screen');
        await page.screenshot({ path: path.join(OUT, `mobile-${role}-${tab.replace(/\W+/g, '_')}.png`) });
      }, page);
    }
    await page.context().close();
  }
  // Hidden roles cannot sign in.
  for (const role of ['admin', 'approver', 'family', 'provider', 'caregiver']) {
    const L = `mobile:hidden:${role}`;
    const page = await newPage(browser, L, PHONE);
    await step(L, 'is refused with a clear message', async () => {
      const [email, password] = ACCOUNTS[role];
      await page.goto(MOBILE);
      await page.waitForSelector('input[placeholder="you@example.com"]', { timeout: 90000 });
      await page.fill('input[placeholder="you@example.com"]', email);
      await page.locator('input[type=password]').fill(password);
      await page.getByText('Sign in', { exact: true }).last().click();
      await page.getByText('caregivers, seniors and riders').first().waitFor({ timeout: 10000 });
    }, page);
    await page.context().close();
  }
  await browser.close();
  process.exit(summary() ? 1 : 0);
}
