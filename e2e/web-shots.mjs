import path from 'node:path';
import { launch, newPage, step, webLogin, summary, OUT } from './lib.mjs';

// Captures every page of the two supported roles so the layout can be checked by eye.
const browser = await launch();

for (const role of ['primary', 'senior']) {
  const page = await newPage(browser, `shots:${role}`);
  await step(`shots:${role}`, 'sign in', () => webLogin(page, role), page);
  await page.waitForTimeout(900);
  if (role === 'senior') {
    await page.screenshot({ path: path.join(OUT, 'ui-senior-home.png'), fullPage: true });
  } else {
    const links = await page.$$eval('.nav a', (nodes) => nodes.map((node) => ({ href: node.getAttribute('href'), text: node.textContent.trim().replace(/\d+$/, '') })));
    for (const link of links) {
      await step(`shots:${role}`, `open ${link.text}`, async () => {
        await page.click(`.nav a[href="${link.href}"]`);
        await page.waitForTimeout(700);
        await page.screenshot({ path: path.join(OUT, `ui-cg-${link.text.replace(/\W+/g, '_')}.png`), fullPage: true });
      }, page);
    }
  }
  await page.context().close();
}
await browser.close();
process.exit(summary() ? 1 : 0);
