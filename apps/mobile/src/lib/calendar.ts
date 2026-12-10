/** Calendar helpers with no React dependency. Dates are built from y/m/d parts and formatted with local getters. */

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_24H = /^([01]\d|2[0-3]):[0-5]\d$/;
const pad = (n: number) => String(n).padStart(2, '0');

export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;
const MONTH_SHORT = MONTH_NAMES.map((name) => name.slice(0, 3));

export function toIso(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Parses a real YYYY-MM-DD date into a local Date at midnight, or null when it is not a real date. */
export function parseIso(value: string): Date | null {
  if (!ISO_DATE.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

export const todayIso = () => toIso(new Date());

export function addDays(iso: string, days: number): string {
  const date = parseIso(iso) ?? new Date();
  return toIso(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days));
}

export function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const date = new Date(year, month + delta, 1);
  return { year: date.getFullYear(), month: date.getMonth() };
}

export interface MonthCell {
  iso: string;
  day: number;
  inMonth: boolean;
}

/** Sunday-first grid of whole weeks (35 or 42 cells) covering the month. month is 0-based. */
export function buildMonthGrid(year: number, month: number): MonthCell[] {
  const lead = new Date(year, month, 1).getDay();
  const total = Math.ceil((lead + new Date(year, month + 1, 0).getDate()) / 7) * 7;
  const cells: MonthCell[] = [];
  for (let i = 0; i < total; i += 1) {
    const date = new Date(year, month, 1 - lead + i);
    cells.push({ iso: toIso(date), day: date.getDate(), inMonth: date.getMonth() === month });
  }
  return cells;
}

/** The seven ISO dates of the Sunday-first week containing iso. */
export function weekRange(iso: string): string[] {
  const date = parseIso(iso) ?? new Date();
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay());
  return Array.from({ length: 7 }, (_, i) => toIso(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
}

export function monthTitle(year: number, month: number): string {
  return `${MONTH_NAMES[month]} ${year}`;
}

/** 'Mon 18 Dec'. */
export function shortDate(iso: string): string {
  const date = parseIso(iso);
  if (!date) return iso;
  return `${WEEKDAYS_SHORT[date.getDay()]} ${date.getDate()} ${MONTH_SHORT[date.getMonth()]}`;
}

/** 'Today', 'Tomorrow' or 'Mon 18 Dec'. */
export function dateHeading(iso: string, today = todayIso()): string {
  if (iso === today) return 'Today';
  if (iso === addDays(today, 1)) return 'Tomorrow';
  return shortDate(iso);
}

export interface Dated {
  date: string;
  time: string;
  status: string;
}

export const isIsoDate = (value: string) => parseIso(value) !== null;

export function compareDateTime(a: Dated, b: Dated): number {
  return a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date);
}

/** Groups items by ISO date, each group sorted by time. Items without a real ISO date are not included. */
export function groupByDate<T extends Dated>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of [...items].sort(compareDateTime)) {
    if (!isIsoDate(item.date)) continue;
    const list = map.get(item.date) ?? [];
    list.push(item);
    map.set(item.date, list);
  }
  return map;
}

export interface ListSections<T> {
  upcoming: { date: string; items: T[] }[];
  past: T[];
  undated: T[];
}

/** Upcoming (not completed, today or later) grouped by date; past/completed newest first; undated last. */
export function buildListSections<T extends Dated>(items: T[], today = todayIso()): ListSections<T> {
  const undated = items.filter((item) => !isIsoDate(item.date));
  const dated = items.filter((item) => isIsoDate(item.date));
  const isUpcoming = (item: T) => item.status !== 'completed' && item.date >= today;
  const upcoming = [...groupByDate(dated.filter(isUpcoming)).entries()].map(([date, list]) => ({ date, items: list }));
  const past = dated.filter((item) => !isUpcoming(item)).sort((a, b) => compareDateTime(b, a));
  return { upcoming, past, undated };
}
