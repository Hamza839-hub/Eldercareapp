import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import {
  emptyState,
  type AppState,
  type AuditEntry,
  type ChatMessage,
  type DirectMessage,
  type DmConnection,
  type CircleRole,
  type Membership,
  type ProviderSuggestion,
  type Role,
  type Shift,
  type Trip,
} from '@eldercare/shared';

/** A sign-in account. Roles and links are stored here, so the server decides what a user can see. */
export interface AccountRecord {
  id: string;
  name: string;
  email: string;
  /** payer = caregiver, senior = parent, rider, admin. Family members invited as caregivers use 'caregiver'. */
  role: Role;
  passwordHash: string;
  /** Senior profiles this account may see and manage. */
  seniorIds: string[];
  /** Set for rider accounts: the fleet record this login acts as. */
  riderId?: string;
  /** An administrator suspended this account: it cannot sign in and open sessions end. */
  disabled?: boolean;
  /** Custom profile picture as a small image data URL. Absent until the person adds one. */
  photo?: string;
  /** Live location sharing for caregivers (seniors and riders share through their own endpoints). */
  share?: { until: string | null; position?: { lat: number; lng: number; accuracy?: number; at: string } };
  createdAt: string;
}

/** A one-time code a caregiver creates to link a parent or family member to a senior profile. */
export interface Invite {
  code: string;
  seniorId: string;
  role: 'parent' | 'caregiver' | 'rider';
  /** Circle role the invited person gets when they join: active caregiver, family observer or provider. */
  circleRole?: CircleRole;
  createdBy: string;
  expiresAt: string;
  usedBy?: string;
}

/**
 * A sign-up waiting for the one-time code emailed to the person. Only a hash of the code is kept.
 * The details are kept until the code is confirmed, then the account is created and this record is removed.
 */
export interface PendingSignup {
  id: string;
  codeHash: string;
  email: string;
  accountType: 'caregiver' | 'parent' | 'rider';
  name: string;
  passwordHash: string;
  phone: string;
  dateOfBirth?: string;
  inviteCode?: string;
  createdAt: string;
  expiresAt: string;
  failedAttempts: number;
  status: 'active' | 'locked';
}

export interface Database {
  /** Sign-ups waiting for the code emailed to the person. Removed once the account exists. */
  pendingSignups: PendingSignup[];
  /** Estimated price in dollars for each concierge service type. Set by administrators or the seed file. */
  servicePrices: Record<string, number>;
  /** Secret for signing sign-in tokens. Created on first start. */
  secret?: string;
  state: AppState;
  accounts: AccountRecord[];
  invites: Invite[];
  /** Who can act on which senior, and in what circle role. Source of truth for care-circle permissions. */
  memberships: Membership[];
  shifts: Shift[];
  trips: Trip[];
  /** Append-only. Entries are added and never edited or removed. */
  audit: AuditEntry[];
  suggestions: ProviderSuggestion[];
  /** Care chat messages, oldest first. */
  chat: ChatMessage[];
  /** Direct-chat connections between two people, one table for every role pair. */
  connections: DmConnection[];
  /** Direct messages, oldest first. */
  dms: DirectMessage[];
  /** Expo push tokens, so a phone can be notified when the app is closed. */
  pushTokens: Array<{ userId: string; token: string; platform: string; updatedAt: string }>;
  /** Private chats between one person and the AI assistant, oldest first. */
  aiChat: Array<{ id: string; userId: string; from: 'user' | 'ai'; text: string; at: string }>;
  /** Card holds placed with Stripe, one per request. Kept here so a restart never loses track of a hold. */
  holds: Array<{ requestId: string; paymentIntentId: string; amount: number; sessionId?: string; createdAt: string }>;
  /** Stripe Checkout sessions started for a request, so one that was paid but never confirmed is found again. */
  checkoutSessions: Array<{ requestId: string; sessionId: string; createdAt: string }>;
}

/**
 * The working set the routes read and write. It is loaded from PGlite by `openDatabase()` before the
 * server starts, and every change is written back to PGlite by `flushDatabase()`.
 */
export const db: Database = {
  pendingSignups: [],
  servicePrices: {},
  secret: undefined,
  state: emptyState(),
  accounts: [],
  invites: [],
  memberships: [],
  shifts: [],
  trips: [],
  audit: [],
  suggestions: [],
  chat: [],
  connections: [],
  dms: [],
  pushTokens: [],
  aiChat: [],
  holds: [],
  checkoutSessions: [],
};

const here = dirname(fileURLToPath(import.meta.url));
/** PGlite data directory (single process, embedded Postgres). Set PGDATA to keep it elsewhere. */
export const PGDATA_DIR = process.env.PGDATA ?? resolve(here, '../data/pgdata');

/** Each top-level part of the working set is stored as one JSON document, keyed by name. */
const KEYS = [
  'secret',
  'state',
  'accounts',
  'invites',
  'pendingSignups',
  'servicePrices',
  'memberships',
  'shifts',
  'trips',
  'audit',
  'suggestions',
  'chat',
  'connections',
  'dms',
  'pushTokens',
  'aiChat',
  'holds',
  'checkoutSessions',
] as const;
type Key = (typeof KEYS)[number];

let pg: PGlite | undefined;
const lastWritten = new Map<Key, string>();
let writing: Promise<void> = Promise.resolve();

function valueOf(key: Key): unknown {
  return db[key];
}

/** Opens (or creates) the PGlite database and loads the working set. Call once, before the server listens. */
export async function openDatabase(): Promise<void> {
  if (pg) return;
  mkdirSync(PGDATA_DIR, { recursive: true });
  pg = new PGlite(PGDATA_DIR);
  await pg.exec(`
    CREATE TABLE IF NOT EXISTS app_kv (
      key text PRIMARY KEY,
      value jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  const rows = await pg.query<{ key: string; value: unknown }>('SELECT key, value FROM app_kv');
  for (const row of rows.rows) {
    if (!(KEYS as readonly string[]).includes(row.key)) continue;
    const key = row.key as Key;
    (db as unknown as Record<string, unknown>)[key] = row.value;
    lastWritten.set(key, JSON.stringify(row.value));
  }

  if (!db.secret) {
    db.secret = randomBytes(32).toString('hex');
  }
  await flushDatabase();
}

/**
 * Writes every part of the working set that changed since the last write. Writes are queued so they never overlap.
 * Returns when the queued writes have finished.
 */
export function flushDatabase(): Promise<void> {
  writing = writing.then(async () => {
    if (!pg) return;
    for (const key of KEYS) {
      const json = JSON.stringify(valueOf(key) ?? null);
      if (lastWritten.get(key) === json) continue;
      await pg.query(
        `INSERT INTO app_kv (key, value, updated_at) VALUES ($1, $2::jsonb, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [key, json],
      );
      lastWritten.set(key, json);
    }
  });
  return writing;
}

/** Flushes pending changes and closes PGlite. Called on shutdown. */
export async function closeDatabase(): Promise<void> {
  if (!pg) return;
  await flushDatabase();
  await pg.close();
  pg = undefined;
}

// Save changes every second. Shutdown waits for the last write before exiting.
const timer = setInterval(() => {
  void flushDatabase().catch((error) => console.error('[db] write failed', error));
}, 1000);
timer.unref();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void closeDatabase().finally(() => process.exit(0));
  });
}
