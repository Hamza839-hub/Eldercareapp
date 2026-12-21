// Runs every end-to-end suite in order, then tidies the test data. Needs the API (4000), web (5173) and Expo web (8081) running.
import { spawnSync } from 'node:child_process';

const suites = ['web-smoke.mjs', 'web-flows.mjs', 'web-rider.mjs', 'web-chat.mjs', 'chat-api.mjs', 'live-api.mjs', 'web-live.mjs', 'admin-people.mjs', 'mobile-smoke.mjs', 'mobile-flows.mjs', 'mobile-chat.mjs', 'mobile-live.mjs'];
let failed = 0;
for (const suite of suites) {
  console.log(`\n=== ${suite} ===`);
  const result = spawnSync('node', [suite], { stdio: 'inherit' });
  if (result.status !== 0) failed += 1;
}
spawnSync('node', ['cleanup.mjs'], { stdio: 'inherit' });
console.log(failed ? `\n${failed} suite(s) failed` : '\nAll suites passed');
process.exit(failed ? 1 : 0);
