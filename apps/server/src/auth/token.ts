import { createHmac, timingSafeEqual } from 'node:crypto';
import { db } from '../db.js';

/**
 * Signed tokens (HMAC-SHA256): base64url(payload).base64url(signature).
 * The secret is generated once, when the database is first opened, and stored in PGlite,
 * so sign-ins survive restarts. Set AUTH_SECRET to use your own secret instead.
 */
function signingSecret(): string {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  if (!db.secret) throw new Error('Database is not open. Call openDatabase() before serving requests.');
  return db.secret;
}

/** Sign-ins last 30 days so a phone stays signed in. Set TOKEN_TTL_HOURS to change it. */
const TTL_SECONDS = Math.round(Number(process.env.TOKEN_TTL_HOURS ?? 24 * 30) * 3600);

export interface TokenPayload {
  /** Account id. Roles and links are read from the account on every request. */
  sub: string;
  exp: number;
}

function sign(body: string): string {
  return createHmac('sha256', signingSecret()).update(body).digest('base64url');
}

export function issueToken(accountId: string, ttlSeconds = TTL_SECONDS): string {
  const payload: TokenPayload = { sub: accountId, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

export function verifyToken(token: string): TokenPayload | null {
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null;
    if (payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch {
    return null;
  }
}
