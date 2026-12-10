/** Pure calendar helpers. No React, no toISOString (avoids timezone shifts). */

const pad = (n: number) => String(n).padStart(2, '0');

export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

/** Local date to YYYY-MM-DD. */
export function toISODate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses a strict ISO date into a local Date, or null if invalid / not ISO. */
export function parseISODate(value: string): Date | null {
  const match = ISO.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

export function isISODate(value: string): boolean {
  return parseISODate(value) !== null;
}

export function addDays(iso: string, days: number): string {
  const date = parseISODate(iso) ?? new Date();
  return toISODate(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days));
}

/** Moves to the first day of the month `delta` months away. */
export function addMonths(iso: string, delta: number): string {
  const date = parseISODate(iso) ?? new Date();
  return toISODate(new Date(date.getFullYear(), date.getMonth() + delta, 1));
}

export function monthTitle(iso: string): string {
  const date = parseISODate(iso) ?? new Date();
  return `${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;
}

export interface GridDay {
  iso: string;
  day: number;
  inMonth: boolean;
}

/** Month grid, Sunday first, padded to whole weeks (35 or 42 cells). */
export function monthGrid(iso: string): GridDay[] {
  const base = parseISODate(iso) ?? new Date();
  const y = base.getFullYear();
  const m = base.getMonth();
  const lead = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const total = Math.ceil((lead + daysInMonth) / 7) * 7;
  const cells: GridDay[] = [];
  for (let i = 0; i < total; i += 1) {
    const date = new Date(y, m, 1 - lead + i);
    cells.push({ iso: toISODate(date), day: date.getDate(), inMonth: date.getMonth() === m });
  }
  return cells;
}

/** Sunday-first week containing the date: seven ISO strings. */
export function weekRange(iso: string): string[] {
  const date = parseISODate(iso) ?? new Date();
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay());
  return Array.from({ length: 7 }, (_, i) => toISODate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
}

/** "Mon 18 Dec" */
export function shortDayLabel(iso: string): string {
  const date = parseISODate(iso);
  if (!date) return iso;
  return `${WEEKDAYS_SHORT[date.getDay()]} ${date.getDate()} ${MONTH_NAMES[date.getMonth()].slice(0, 3)}`;
}

/** "Today", "Tomorrow" or "Mon 18 Dec". */
export function dayHeading(iso: string, today: string = todayISO()): string {
  if (iso === today) return 'Today';
  if (iso === addDays(today, 1)) return 'Tomorrow';
  return shortDayLabel(iso);
}

export function weekTitle(days: string[]): string {
  return `${shortDayLabel(days[0])} - ${shortDayLabel(days[6])}`;
}

export interface Dated {
  date: string;
  time: string;
  status: string;
}

export function compareByDateTime<T extends Dated>(a: T, b: T): number {
  return a.date.localeCompare(b.date) || a.time.localeCompare(b.time);
}

/** Groups appointments by ISO date; non-ISO dates go under the 'Undated' key. */
export function groupByDate<T extends Dated>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of [...items].sort(compareByDateTime)) {
    const key = isISODate(item.date) ? item.date : 'Undated';
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return map;
}

export interface ListGroup<T> {
  heading: string;
  items: T[];
}

/** Upcoming (today onwards) by date, then 'Past and completed', then 'Undated'. */
export function groupForList<T extends Dated>(items: T[], today: string = todayISO()): ListGroup<T>[] {
  const byDate = groupByDate(items);
  const upcoming: ListGroup<T>[] = [];
  const past: T[] = [];
  let undated: T[] = [];
  for (const [key, list] of byDate) {
    if (key === 'Undated') {
      undated = list;
      continue;
    }
    const open = list.filter((item) => item.status !== 'completed' && key >= today);
    const rest = list.filter((item) => !(item.status !== 'completed' && key >= today));
    if (open.length) upcoming.push({ heading: dayHeading(key, today), items: open });
    past.push(...rest);
  }
  const groups = [...upcoming];
  if (past.length) groups.push({ heading: 'Past and completed', items: past.sort((a, b) => compareByDateTime(b, a)) });
  if (undated.length) groups.push({ heading: 'Undated', items: undated });
  return groups;
}

export function formatDateLong(iso: string): string {
  const date = parseISODate(iso);
  if (!date) return iso;
  return `${WEEKDAYS_SHORT[date.getDay()]} ${date.getDate()} ${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;
}
