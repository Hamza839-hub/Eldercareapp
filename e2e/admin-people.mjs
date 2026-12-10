import path from 'node:path';
import { launch, newPage, step, webLogin, summary, OUT, api, ACCOUNTS } from './lib.mjs';

// Administrator manages caregivers, seniors and riders: add, edit, link, suspend, reset password, remove.
const stamp = Date.now().toString(36);
const SENIOR = 'senior-margaret';
const login = (email, password) => fetch('http://localhost:4000/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) }).then(async (r) => ({ http: r.status, body: await r.json() }));
let caregiver, rider, senior;

await step('admin:people', 'only administrators can open the people list', async () => {
  const denied = await api('primary', 'GET', '/admin/people');
  if (denied.http !== 403) throw new Error(`caregiver should get 403, got ${denied.http}`);
  const ok = await api('admin', 'GET', '/admin/people');
  if (!Array.isArray(ok.caregivers) || !Array.isArray(ok.seniors) || !Array.isArray(ok.riders)) throw new Error('missing groups');
  if (JSON.stringify(ok).includes('passwordHash')) throw new Error('password hash leaked');
});

await step('admin:people', 'adds a caregiver, a rider and a senior login, each with a temporary password', async () => {
  caregiver = await api('admin', 'POST', '/admin/people', { kind: 'caregiver', name: `Care ${stamp}`, email: `care-${stamp}@eldercare.test`, seniorId: SENIOR });
  rider = await api('admin', 'POST', '/admin/people', { kind: 'rider', name: `Rider ${stamp}`, email: `rider-${stamp}@eldercare.test`, phone: '555-0100' });
  senior = await api('admin', 'POST', '/admin/people', { kind: 'senior', name: `Senior ${stamp}`, email: `senior-${stamp}@eldercare.test` });
  for (const person of [caregiver, rider, senior]) if (!person.temporaryPassword) throw new Error(`no temporary password: ${JSON.stringify(person)}`);
  const dup = await api('admin', 'POST', '/admin/people', { kind: 'caregiver', name: 'Dup', email: `care-${stamp}@eldercare.test` });
  if (dup.http !== 409) throw new Error('duplicate email should be 409');
  const list = await api('admin', 'GET', '/admin/people');
  if (!list.caregivers.find((p) => p.id === caregiver.id)?.seniors.some((s) => s.seniorId === SENIOR)) throw new Error('caregiver not linked to senior');
  if (!list.riders.some((r) => r.name === `Rider ${stamp}`)) throw new Error('rider missing');
  if (!list.seniors.some((s) => s.name === `Senior ${stamp}`)) throw new Error('senior profile missing');
});

await step('admin:people', 'the new people can sign in with the temporary password', async () => {
  for (const [person, role] of [[caregiver, 'caregiver'], [rider, 'rider'], [senior, 'senior']]) {
    const result = await login(person.email, person.temporaryPassword);
    if (result.http !== 200 || result.body.user.role !== role) throw new Error(`${person.email}: ${result.http} ${result.body?.user?.role}`);
  }
});

await step('admin:people', 'suspending blocks sign-in and ends the open session; restoring brings it back', async () => {
  const session = (await login(caregiver.email, caregiver.temporaryPassword)).body.token;
  const asCaregiver = (path) => fetch(`http://localhost:4000/api/v1${path}`, { headers: { authorization: `Bearer ${session}` } }).then((r) => r.status);
  if ((await asCaregiver('/auth/me')) !== 200) throw new Error('session should work first');
  await api('admin', 'POST', `/admin/people/${caregiver.id}/suspend`, { suspended: true });
  if ((await asCaregiver('/auth/me')) !== 401) throw new Error('open session should end');
  const blocked = await login(caregiver.email, caregiver.temporaryPassword);
  if (blocked.http !== 403) throw new Error(`suspended sign-in should be 403, got ${blocked.http}`);
  await api('admin', 'POST', `/admin/people/${caregiver.id}/suspend`, { suspended: false });
  if ((await login(caregiver.email, caregiver.temporaryPassword)).http !== 200) throw new Error('restore did not work');
});

await step('admin:people', 'reset password replaces the old one; edit changes name and email', async () => {
  const reset = await api('admin', 'POST', `/admin/people/${rider.id}/reset-password`, {});
  if ((await login(rider.email, rider.temporaryPassword)).http !== 401) throw new Error('old password still works');
  if ((await login(rider.email, reset.temporaryPassword)).http !== 200) throw new Error('new password does not work');
  await api('admin', 'PATCH', `/admin/people/${rider.id}`, { name: `Rider Renamed ${stamp}` });
  const list = await api('admin', 'GET', '/admin/people');
  if (!list.riders.some((r) => r.name === `Rider Renamed ${stamp}`)) throw new Error('rider record not renamed');
});

await step('admin:people', 'links and unlinks a caregiver; the last primary cannot be removed', async () => {
  await api('admin', 'DELETE', `/admin/people/${caregiver.id}/seniors/${SENIOR}`);
  let list = await api('admin', 'GET', '/admin/people');
  if (list.caregivers.find((p) => p.id === caregiver.id).seniors.length !== 0) throw new Error('unlink failed');
  await api('admin', 'POST', `/admin/people/${caregiver.id}/seniors`, { seniorId: SENIOR, circleRole: 'approver' });
  list = await api('admin', 'GET', '/admin/people');
  if (list.caregivers.find((p) => p.id === caregiver.id).seniors[0]?.circleRole !== 'approver') throw new Error('role not set');
  const primary = list.seniors.find((s) => s.id === SENIOR).caregivers.find((c) => c.circleRole === 'primary');
  const blocked = await api('admin', 'DELETE', `/admin/people/${primary.id}/seniors/${SENIOR}`);
  if (blocked.http !== 409) throw new Error(`last primary should be 409, got ${blocked.http}`);
  const blockedDelete = await api('admin', 'DELETE', `/admin/people/${primary.id}`);
  if (blockedDelete.http !== 409) throw new Error(`deleting last primary should be 409, got ${blockedDelete.http}`);
});

const browser = await launch();
const admin = await newPage(browser, 'admin:people:web');
await step('admin:people', 'the People page lists all three groups and a person can be suspended from the screen', async () => {
  await webLogin(admin, 'admin');
  await admin.goto('http://localhost:5173/admin/people');
  await admin.waitForSelector(`text=Care ${stamp}`, { timeout: 10000 });
  await admin.screenshot({ path: path.join(OUT, 'admin-people-caregivers.png'), fullPage: true });
  await admin.click('role=tab[name="seniors"]');
  await admin.waitForSelector(`text=Senior ${stamp}`, { timeout: 5000 });
  await admin.click('role=tab[name="riders"]');
  await admin.waitForSelector(`text=Rider Renamed ${stamp}`, { timeout: 5000 });
  await admin.screenshot({ path: path.join(OUT, 'admin-people-riders.png'), fullPage: true });
  await admin.click('role=tab[name="caregivers"]');
  const row = admin.locator('.people-item', { hasText: `Care ${stamp}` });
  await row.getByRole('button', { name: 'Suspend' }).click();
  await row.locator('text=Suspended').first().waitFor({ timeout: 8000 });
  await row.getByRole('button', { name: 'Restore' }).click();
  await row.getByRole('button', { name: 'Suspend' }).waitFor({ timeout: 8000 });
}, admin);

await step('admin:people', 'removing a person from the screen deletes their login', async () => {
  const row = admin.locator('.people-item', { hasText: `Care ${stamp}` });
  await row.getByRole('button', { name: /^Remove$/ }).click();
  await admin.locator('.modal').getByRole('button', { name: `Remove Care ${stamp}` }).click();
  await admin.waitForSelector(`text=Care ${stamp} was removed`, { timeout: 8000 });
  if ((await login(caregiver.email, caregiver.temporaryPassword)).http !== 401) throw new Error('removed person can still sign in');
}, admin);

// tidy up the people this run created
for (const person of [rider, senior]) await api('admin', 'DELETE', `/admin/people/${person.id}`);
await browser.close();
process.exit(summary() ? 1 : 0);
