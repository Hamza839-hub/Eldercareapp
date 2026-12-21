import { api } from './lib.mjs';
await api('senior', 'DELETE', '/ai/messages');
const get = await api('senior', 'GET', '/ai/messages'); console.log('GET', get.http, get.enabled, get.messages?.length);
for (const q of ['Hi! Who is coming to my house today?', 'Can you remind me what I just asked you?', 'Write a short kind message I can send to my daughter to say thanks.']) {
  const t = Date.now(); const r = await api('senior', 'POST', '/ai/messages', { text: q });
  console.log(`\nQ: ${q}\nA (${Date.now() - t} ms, ${r.http}): ${r.reply?.text ?? JSON.stringify(r)}`);
}
const other = await api('primary', 'GET', '/ai/messages'); console.log('\ncaregiver sees senior chat?', other.messages?.length, 'messages (should be 0)');
const after = await api('senior', 'GET', '/ai/messages'); console.log('senior history', after.messages.length);
