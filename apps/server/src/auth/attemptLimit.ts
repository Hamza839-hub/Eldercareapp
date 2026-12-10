import { HttpError } from '../http.js';

/**
 * Limits wrong onboarding-code guesses per client address. A code can only be guessed
 * so many times in a row before the address must wait. Resets after the window passes.
 */
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const failures = new Map<string, { count: number; resetAt: number }>();

export function assertNotLimited(address: string): void {
  const entry = failures.get(address);
  if (entry && entry.resetAt > Date.now() && entry.count >= MAX_FAILURES) {
    throw new HttpError(429, 'Too many wrong codes from this device. Wait 15 minutes and try again.');
  }
}

export function noteFailure(address: string): void {
  const now = Date.now();
  const entry = failures.get(address);
  if (!entry || entry.resetAt <= now) {
    failures.set(address, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}
