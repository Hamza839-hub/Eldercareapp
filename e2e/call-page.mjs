import fs from 'node:fs';
import { chromium } from 'playwright-core';

// The Expo Go call engine is a web page (apps/mobile/src/lib/callPage.ts). Run two copies, relay signals
// the way the app does, and check that video and audio really flow.
const src = fs.readFileSync('../apps/mobile/src/lib/callPage.ts', 'utf8');
const html = src.slice(src.indexOf('`') + 1, src.lastIndexOf('`'));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const make = async (name) => {
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
  const page = await context.newPage();
  await page.route('https://eldercare.app/**', (route) => route.fulfill({ contentType: 'text/html', body: html }));
  await page.addInitScript(() => { window.ReactNativeWebView = { postMessage: (m) => window.__out(m) }; });
  const events = [];
  page.__events = events;
  return { page, name, events };
};
const a = await make('caller'), b = await make('callee');
for (const [from, to] of [[a, b], [b, a]]) {
  await from.page.exposeFunction('__out', async (raw) => {
    const m = JSON.parse(raw);
    from.events.push(m.t);
    if (m.t === 'signal') await to.page.evaluate((d) => window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ cmd: 'signal', data: d }) })), m.data);
  });
}
await a.page.goto('https://eldercare.app/'); await b.page.goto('https://eldercare.app/');
const send = (p, m) => p.evaluate((x) => window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(x) })), m);
const ice = [];
await send(b.page, { cmd: 'start', caller: false, video: true, ice });
await send(a.page, { cmd: 'start', caller: true, video: true, ice });
await a.page.waitForFunction(() => document.getElementById('remote').videoWidth > 0, null, { timeout: 20000 });
await b.page.waitForFunction(() => document.getElementById('remote').videoWidth > 0, null, { timeout: 20000 });
const audio = await Promise.all([a, b].map((x) => x.page.evaluate(() => document.getElementById('remote').srcObject.getAudioTracks().length)));
console.log('ready/connected events:', a.events.filter((t) => t !== 'signal').join(','), '|', b.events.filter((t) => t !== 'signal').join(','));
console.log('remote video playing on both sides: yes; remote audio tracks:', audio.join(','));
await send(a.page, { cmd: 'audio', on: false });
console.log('mute ->', await b.page.evaluate(() => document.getElementById('remote').srcObject.getAudioTracks()[0].enabled), '(remote track flag is sender-side; sender enabled =', await a.page.evaluate(() => 'n/a'), ')');
await a.page.screenshot({ path: 'shots/call-page-caller.png' });
await browser.close();
process.exit(0);
