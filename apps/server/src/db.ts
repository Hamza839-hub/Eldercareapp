import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import {
  emptyState,
  type AppState,
  type AuditEntry,
  type ChatMessage,
  type DirectMessage,
  type DmConnection,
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
  /** City or area, shown in Find & Connect. */
  city?: string;
  /** Live location sharing for caregivers (seniors and riders share through their own endpoints). */
  share?: { until: string | null; position?: { lat: number; lng: number; accuracy?: number; at: string } };
  createdAt: string;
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
  city?: string;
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

/** The two storage engines share this tiny surface: embedded PGlite (local) or a hosted Postgres such as Neon (DATABASE_URL). */
interface Sql {
  exec(sql: string): Promise<unknown>;
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}

/** True when a hosted Postgres is configured. Free hosts wipe local disks, so hosted deployments must use it. */
export const USING_HOSTED_DB = Boolean(process.env.DATABASE_URL);

function openHosted(url: string): Sql {
  const pool = new pg.Pool({
    connectionString: url,
    max: 3,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 30_000,
    // Neon and most hosted Postgres require TLS. Local URLs (localhost) do not.
    ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: false },
  });
  pool.on('error', (error) => console.error('[db] idle connection error:', error.message));
  return {
    exec: (sql) => pool.query(sql),
    query: (sql, params) => pool.query(sql, params as unknown[]) as unknown as Promise<{ rows: never[] }>,
    close: () => pool.end(),
  };
}

let pg_: Sql | undefined;
const lastWritten = new Map<Key, string>();
let writing: Promise<void> = Promise.resolve();

function valueOf(key: Key): unknown {
  return db[key];
}

/** Opens (or creates) the PGlite database and loads the working set. Call once, before the server listens. */
export async function openDatabase(): Promise<void> {
  if (pg_) return;
  if (process.env.DATABASE_URL) {
    pg_ = openHosted(process.env.DATABASE_URL);
    console.log('[db] using hosted Postgres (DATABASE_URL)');
  } else {
    mkdirSync(PGDATA_DIR, { recursive: true });
    pg_ = new PGlite(PGDATA_DIR) as unknown as Sql;
    console.log(`[db] using local PGlite at ${PGDATA_DIR}`);
  }
  const pg = pg_;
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
    const pg = pg_;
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
  }).catch((error) => {
    // A failed write (a dropped connection, say) must not break the queue: the next flush retries the same changes.
    console.error('[db] write failed, will retry:', error instanceof Error ? error.message : error);
  });
  return writing;
}

/** Flushes pending changes and closes PGlite. Called on shutdown. */
export async function closeDatabase(): Promise<void> {
  if (!pg_) return;
  await flushDatabase();
  await pg_.close();
  pg_ = undefined;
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
