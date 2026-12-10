import './env.js';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppState, CircleRole, Role, Shift } from '@eldercare/shared';
import { closeDatabase, db, openDatabase } from './db.js';
import { createAccount, findAccountByEmail } from './auth/accounts.js';
import { setMembership } from './auth/circle.js';

/**
 * Loads seed/seed.json into the database. Run with `npm run db:seed`.
 * Records are added by id and accounts by email, so running it twice changes nothing that already exists.
 */
interface SeedAccount {
  name: string;
  email: string;
  password: string;
  role: Role;
  seniorIds?: string[];
  riderId?: string;
  memberships?: Array<{ seniorId: string; circleRole: CircleRole; isBackupSos?: boolean }>;
}

interface SeedShift {
  id: string;
  seniorId: string;
  caregiverEmail: string;
  startsInMinutes: number;
  durationMinutes: number;
}

interface SeedFile {
  servicePrices?: Record<string, number>;
  accounts?: SeedAccount[];
  state?: Partial<Pick<AppState, 'seniors' | 'riders' | 'medications' | 'doctors' | 'vitals' | 'documents' | 'tasks'>>;
  shifts?: SeedShift[];
}

const here = dirname(fileURLToPath(import.meta.url));
const seed = JSON.parse(readFileSync(resolve(here, '../seed/seed.json'), 'utf8')) as SeedFile;

await openDatabase();

if (seed.servicePrices) {
  db.servicePrices = { ...db.servicePrices, ...seed.servicePrices };
}

const STATE_KEYS = ['seniors', 'riders', 'medications', 'doctors', 'vitals', 'documents', 'tasks'] as const;
for (const key of STATE_KEYS) {
  const list = db.state[key] as Array<{ id: string }>;
  for (const item of (seed.state?.[key] ?? []) as Array<{ id: string }>) {
    const index = list.findIndex((existing) => existing.id === item.id);
    if (index >= 0) list[index] = item;
    else list.push(item);
  }
}

let createdAccounts = 0;
for (const entry of seed.accounts ?? []) {
  let account = findAccountByEmail(entry.email);
  if (!account) {
    account = createAccount({
      name: entry.name,
      email: entry.email,
      password: entry.password,
      role: entry.role,
      seniorIds: entry.seniorIds,
      riderId: entry.riderId,
    });
    createdAccounts += 1;
  }
  for (const membership of entry.memberships ?? []) {
    setMembership({
      seniorId: membership.seniorId,
      userId: account.id,
      circleRole: membership.circleRole,
      isBackupSos: membership.isBackupSos,
    });
  }
}

let createdShifts = 0;
for (const entry of seed.shifts ?? []) {
  const caregiver = findAccountByEmail(entry.caregiverEmail);
  if (!caregiver) continue;
  if (db.shifts.some((item) => item.id === entry.id)) continue;
  const start = new Date(Date.now() + entry.startsInMinutes * 60_000);
  const shift: Shift = {
    id: entry.id,
    seniorId: entry.seniorId,
    caregiverUserId: caregiver.id,
    scheduledStart: start.toISOString(),
    scheduledEnd: new Date(start.getTime() + entry.durationMinutes * 60_000).toISOString(),
    status: 'scheduled',
  };
  db.shifts.push(shift);
  createdShifts += 1;
}

await closeDatabase();
console.log(`Seed complete: ${createdAccounts} new accounts, ${createdShifts} new shifts, ${seed.accounts?.length ?? 0} accounts defined.`);
