// Live smoke test: node apps/server/scripts/live-check.mjs https://YOUR-API.onrender.com
// Creates three throwaway accounts (caregiver, senior, rider) on the server you point it at and checks sign-up, the emailed
// code, login and role permissions. If the server emails the code (no devCode), set TEST_EMAIL=you@gmail.com: the
// script uses you+caregiver...@gmail.com style addresses and asks you to type each code from your inbox.
import readline from 'node:readline/promises';
const B = (process.argv[2] ?? 'http://localhost:4000').replace(/\/+$/, '');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
let failures = 0;
const health = await fetch(B + '/health', { signal: AbortSignal.timeout(90000) }).then((r) => r.json()).catch((e) => ({ error: String(e) }));
console.log('health:', JSON.stringify(health));
if (!health.ok) { console.log('FAIL server not reachable (a sleeping free server can take ~60s: run again)'); process.exit(1); }
const j = async (m, p, body, tok) => {
  const r = await fetch(B + '/api/v1' + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let d; try { d = JSON.parse(t) } catch { d = t } return { s: r.status, d };
};
const log = (ok, n, extra = '') => { if (!ok) failures += 1; console.log(ok ? 'PASS' : 'FAIL', n, extra); };
const stamp = Date.now();
const people = [
  ['caregiver', 'Cara Giver'], ['parent', 'Sam Senior'], ['rider', 'Rob Rider'],
];
const tokens = {};
for (const [type, name] of people) {
  const [user, domain] = process.env.TEST_EMAIL ? process.env.TEST_EMAIL.split('@') : [null, null];
  const email = user ? `${user}+${type}${stamp}@${domain}` : `${type}${stamp}@example.com`;
  const body = { accountType: type, fullName: name, email: email.toUpperCase(), password: 'Passw0rd!x', phone: '+15551234567', acceptTerms: true };
  const a = await j('POST', '/auth/signup', body);
  log(a.s === 201, `${type} signup accepted`, a.s + ' ' + (a.d.error?.message ?? ''));
  if (a.s !== 201) continue;
  const code = a.d.devCode ?? (await rl.question(`  Check the inbox of ${email} and type the code: `)).trim();
  log(Boolean(code), `${type} code ${a.d.devCode ? '(test-mode, shown by server)' : 'delivered by email'}`);
  const bad = await j('POST', '/auth/signup/verify', { signupToken: a.d.signupToken, code: 'AAAA-AAAA' });
  log(bad.s === 400, `${type} wrong code rejected`, bad.d.error?.message);
  const v = await j('POST', '/auth/signup/verify', { signupToken: a.d.signupToken, code });
  log(v.s === 201 && v.d.token, `${type} verify -> session`, `role=${v.d.user?.role}`);
  const l = await j('POST', '/auth/login', { email: ` ${email} `, password: 'Passw0rd!x' });
  log(l.s === 200 && l.d.user.role === v.d.user.role, `${type} login (mixed case/space email)`, l.s);
  const wrong = await j('POST', '/auth/login', { email, password: 'nope-nope' });
  log(wrong.s === 401, `${type} wrong password 401`, wrong.d.error?.message);
  const me = await j('GET', '/auth/me', null, l.d.token);
  log(me.s === 200, `${type} /auth/me`, me.d.user?.role);
  tokens[type] = l.d.token;
  const boot = await j('GET', '/bootstrap', null, l.d.token);
  log(boot.s === 200, `${type} /bootstrap`);
}
const dup = await j('POST', '/auth/signup', { accountType: 'rider', fullName: 'X', email: `rider${stamp}@example.com`, password: 'Passw0rd!x', phone: '+15551234567', acceptTerms: true });
log(dup.s === 409, 'duplicate email 409', dup.d.error?.message);
const noauth = await j('GET', '/bootstrap');
log(noauth.s === 401, 'no token -> 401');
const forged = await j('GET', '/bootstrap', null, 'abc.def');
log(forged.s === 401, 'bad token -> 401');
const badjson = await fetch(B + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
log(badjson.status === 400, 'malformed JSON -> 400 (not 500)', badjson.status);
const adm = await j('GET', '/admin/email-status', null, tokens.caregiver);
log(adm.s === 403, 'caregiver blocked from admin 403', adm.s);
const disp = await j('GET', '/dispatch/riders', null, tokens.caregiver);
console.log('INFO caregiver -> dispatch', disp.s);
const rb = await j('GET', '/bootstrap', null, tokens.rider);
console.log('INFO rider bootstrap keys', Object.keys(rb.d).length);

const sen = await j('GET', '/bootstrap', null, tokens.parent);
log(sen.d.seniors?.length >= 1, 'senior sees own profile', sen.d.seniors?.length);
const pre = await fetch(B + '/api/v1/auth/login', { method: 'OPTIONS', headers: { Origin: 'http://x', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
log(pre.status === 204 && pre.headers.get('access-control-allow-headers')?.toLowerCase().includes('authorization'), 'CORS preflight ok', pre.status);

rl.close();
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
