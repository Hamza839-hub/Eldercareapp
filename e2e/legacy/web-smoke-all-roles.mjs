import path from 'node:path';
import { launch, newPage, step, webLogin, summary, OUT } from './lib.mjs';

const browser = await launch();

for (const role of ['admin', 'primary', 'approver', 'caregiver', 'family', 'provider', 'senior', 'rider']) {
  const page = await newPage(browser, `web:${role}`);
  await step(`web:${role}`, 'sign in', () => webLogin(page, role), page);
  await page.waitForTimeout(800);
  const links = await page.$$eval('.sidebar a.nav-link, .sidebar-nav a', (nodes) => nodes.map((node) => ({ href: node.getAttribute('href'), text: node.textContent.trim() })));
  console.log(`   ${role} nav: ${links.map((link) => link.text).join(', ') || '(none)'}`);
  for (const link of links) {
    await step(`web:${role}`, `open ${link.text}`, async () => {
      await page.click(`.sidebar a[href="${link.href}"]`);
      await page.waitForTimeout(700);
      const body = await page.innerText('body');
      if (/Something went wrong|Unexpected Application Error/i.test(body)) throw new Error('error boundary shown');
      await page.screenshot({ path: path.join(OUT, `web-${role}-${link.text.replace(/\W+/g, '_')}.png`) });
    }, page);
  }
  await page.context().close();
}

await browser.close();
process.exit(summary() ? 1 : 0);
