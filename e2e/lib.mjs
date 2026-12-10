import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

export const WEB = process.env.WEB_URL ?? 'http://localhost:5173';
export const MOBILE = process.env.MOBILE_URL ?? 'http://localhost:8081';
export const API = process.env.API_URL ?? 'http://localhost:4000/api/v1';
export const OUT = path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });

export const ACCOUNTS = {
  admin: ['admin@eldercare.test', 'Admin-2026!'],
  primary: ['primary@eldercare.test', 'Primary-2026!'],
  approver: ['approver@eldercare.test', 'Approver-2026!'],
  caregiver: ['caregiver@eldercare.test', 'Caregiver-2026!'],
  family: ['family@eldercare.test', 'Family-2026!'],
  provider: ['provider@eldercare.test', 'Provider-2026!'],
  senior: ['senior@eldercare.test', 'Senior-2026!'],
  rider: ['rider@eldercare.test', 'Rider-2026!'],
  rider2: ['rider2@eldercare.test', 'Rider2-2026!'],
};

export const results = [];
export const issues = [];

export async function launch() {
  return chromium.launch({ channel: 'chrome', headless: true });
}

/** A fresh browser context whose console errors, page errors and failed requests are collected as issues. */
export async function newPage(browser, label, viewport = { width: 1366, height: 850 }, extra = {}) {
  const context = await browser.newContext({ viewport, ...extra });
  const page = await context.newPage();
  page.__label = label;
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // Browser logs one console line per failed request; the response handler below records it with the URL.
    if (/Failed to load resource/.test(text)) return;
    issues.push({ label, kind: 'console', text: text.slice(0, 300) });
  });
  page.on('pageerror', (error) => issues.push({ label, kind: 'pageerror', text: String(error).slice(0, 300) }));
  page.on('response', (response) => {
    const url = response.url();
    if (!url.includes(':4000/')) return;
    if (response.status() >= 400 && !page.__expectFail) {
      issues.push({ label, kind: `http ${response.status()}`, text: `${response.request().method()} ${url.replace(/^.*\/api\/v1/, '')}` });
    }
  });
  return page;
}

export async function step(label, name, fn, page) {
  try {
    await fn();
    results.push({ label, name, ok: true });
    console.log(`  ok    [${label}] ${name}`);
  } catch (error) {
    const message = String(error?.message ?? error).split('\n')[0].slice(0, 220);
    results.push({ label, name, ok: false, message });
    console.log(`  FAIL  [${label}] ${name}: ${message}`);
    if (page) await page.screenshot({ path: path.join(OUT, `FAIL-${label.replace(/\W+/g, '_')}-${name.replace(/\W+/g, '_')}.png`) }).catch(() => undefined);
  }
}

export async function webLogin(page, role) {
  const [email, password] = ACCOUNTS[role];
  await page.goto(`${WEB}/login`);
  await page.waitForSelector('input[type=email]');
  await page.fill('input[type=email]', email);
  await page.fill('input[type=password]', password);
  await page.click('button[type=submit]');
  await page.waitForURL(/\/(admin|circle)/, { timeout: 15000 });
}

export function summary() {
  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} steps passed`);
  const unique = new Map();
  for (const issue of issues) unique.set(`${issue.label}|${issue.kind}|${issue.text}`, issue);
  if (unique.size) {
    console.log(`\n${unique.size} runtime issues:`);
    for (const issue of unique.values()) console.log(`  [${issue.label}] ${issue.kind}: ${issue.text}`);
  }
  return failed.length + unique.size;
}

export async function api(role, method, route, body) {
  const [email, password] = ACCOUNTS[role];
  const login = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }).then((r) => r.json());
  const response = await fetch(`${API}${route}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.token}` }, body: body ? JSON.stringify(body) : undefined });
  const json = await response.json().catch(() => ({}));
  return { ...json, http: response.status, user: login.user };
}
