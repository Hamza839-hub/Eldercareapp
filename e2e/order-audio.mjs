import fs from 'node:fs';
import { api } from './lib.mjs';
const data = fs.readFileSync(process.argv[2]).toString('base64');
const r = await api('senior', 'POST', '/ai/order/draft', { seniorId: 'senior-margaret', audio: { mime: 'audio/wav', data } });
console.log(r.http, JSON.stringify({ heard: r.heard, items: r.items, notes: r.notes, suggestPhoto: r.suggestPhoto, clarification: r.clarification, error: r.error }));
