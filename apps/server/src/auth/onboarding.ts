import { createHash, randomBytes } from 'node:crypto';

/** Letters and digits without look-alikes (no 0, O, 1, I, L). */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** How long a sign-up code stays valid after it is emailed. */
export const SIGNUP_CODE_MINUTES = 15;
/** Wrong guesses allowed before a sign-up is locked and must start again. */
export const MAX_FAILED_ATTEMPTS = 5;

/** Strips spaces and dashes and upper-cases, so "abcd-2345" and "ABCD2345" match. */
export function normaliseCode(input: string): string {
  return input.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export function hashCode(code: string): string {
  return createHash('sha256').update(normaliseCode(code)).digest('hex');
}

/** Eight characters, emailed as XXXX-XXXX. */
export function generateCode(): string {
  const bytes = randomBytes(8);
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('');
}

export function formatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function isExpired(record: { expiresAt: string }): boolean {
  return new Date(record.expiresAt).getTime() <= Date.now();
}
