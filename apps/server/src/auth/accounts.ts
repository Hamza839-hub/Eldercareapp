import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Role } from '@eldercare/shared';
import { db, type AccountRecord } from '../db.js';
import { HttpError } from '../http.js';

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, salt, expected.length);
  return timingSafeEqual(expected, actual);
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function findAccountByEmail(email: string): AccountRecord | undefined {
  const key = normaliseEmail(email);
  return db.accounts.find((account) => account.email === key);
}

export function findAccountById(id: string): AccountRecord | undefined {
  return db.accounts.find((account) => account.id === id);
}

export function validatePassword(password: string): void {
  if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
  if (password.length > 200) throw new HttpError(400, 'Password is too long');
}

export function validateEmail(email: string): string {
  const key = normaliseEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key)) throw new HttpError(400, 'Enter a valid email address');
  return key;
}

/** Creates an account from a plain-text password. Email addresses are unique across all account types. */
export function createAccount(input: {
  name: string;
  email: string;
  password: string;
  role: Role;
  seniorIds?: string[];
  riderId?: string;
}): AccountRecord {
  validateEmail(input.email);
  validatePassword(input.password);
  return insertAccount({ ...input, passwordHash: hashPassword(input.password) });
}

/** Stores an account whose password has already been hashed (used when a sign-up is confirmed). */
export function insertAccount(input: {
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  seniorIds?: string[];
  riderId?: string;
}): AccountRecord {
  const email = validateEmail(input.email);
  if (findAccountByEmail(email)) throw new HttpError(409, 'An account with this email already exists');
  const account: AccountRecord = {
    id: `acct-${randomBytes(6).toString('hex')}`,
    name: input.name,
    email,
    role: input.role,
    passwordHash: input.passwordHash,
    seniorIds: input.seniorIds ?? [],
    riderId: input.riderId,
    createdAt: new Date().toISOString(),
  };
  db.accounts.push(account);
  return account;
}

export function hasAdmin(): boolean {
  return db.accounts.some((account) => account.role === 'admin');
}
