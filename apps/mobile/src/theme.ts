import { Appearance } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ThemeMode = 'system' | 'light' | 'dark';
const KEY = 'eldercare.theme';

const light = {
  navy: '#102a43',
  /** Primary brand: deep teal. */
  blue: '#0F766E',
  blueSoft: '#E6F4F1',
  blueLine: '#BFE0DA',
  teal: '#2c7a7b',
  purple: '#7a5af8',
  red: '#b0222f',
  redSoft: '#fdecec',
  redLine: '#f6c9cc',
  redInk: '#8f1d28',
  amber: '#7c5200',
  amberSoft: '#fdf2dc',
  amberLine: '#fcd34d',
  amberInk: '#78350f',
  green: '#17704f',
  greenSoft: '#e5f6ef',
  greenLine: '#b9dfca',
  greenInk: '#0f5039',
  purpleSoft: '#efeaff',
  purpleInk: '#4b2a8a',
  blueInk: '#0b514b',
  neutralSoft: '#eef2f6',
  bg: '#F8FAFC',
  card: '#ffffff',
  /** Titles. */
  text: '#111827',
  /** Subtitles and body. */
  body: '#374151',
  /** Dates, distances and other metadata. */
  muted: '#6b7280',
  /** Inactive tab icons and labels. */
  inactive: '#8e8e93',
  border: '#E2E8F0',
  /** Input fill. */
  field: '#f9fafb',
  /** Role accents: who is involved on a card or chat header. */
  caregiver: '#4F46E5',
  caregiverSoft: '#EEF2FF',
  rider: '#059669',
  riderSoft: '#ECFDF5',
  senior: '#B45309',
  seniorSoft: '#FFFBEB',
  /** Dim layer behind sheets. */
  scrim: 'rgba(16,42,67,0.45)',
  shadow: '#102a43',
};

export type Palette = typeof light;

const dark: Palette = {
  navy: '#0B1220',
  blue: '#0D9488',
  blueSoft: '#0F2E2B',
  blueLine: '#1F4D47',
  teal: '#0D9488',
  purple: '#A78BFA',
  red: '#EF4444',
  redSoft: '#3A1519',
  redLine: '#5C2227',
  redInk: '#FCA5A5',
  amber: '#FBBF24',
  amberSoft: '#3A2A0B',
  amberLine: '#6B4E12',
  amberInk: '#FDE68A',
  green: '#10B981',
  greenSoft: '#0F2F24',
  greenLine: '#1E5C45',
  greenInk: '#86EFAC',
  purpleSoft: '#251B45',
  purpleInk: '#DDD6FE',
  blueInk: '#99F6E4',
  neutralSoft: '#1B2638',
  bg: '#0B1220',
  card: '#111A2B',
  text: '#F1F5F9',
  body: '#CBD5E1',
  muted: '#94A3B8',
  inactive: '#64748B',
  border: '#243044',
  field: '#0F172A',
  caregiver: '#6366F1',
  caregiverSoft: '#1E1B4B',
  rider: '#059669',
  riderSoft: '#06281F',
  senior: '#D97706',
  seniorSoft: '#33220A',
  scrim: 'rgba(0,0,0,0.65)',
  shadow: '#000000',
};

let mode: ThemeMode = 'system';
let version = 0;
const listeners = new Set<() => void>();

export const themeMode = () => mode;
export const isDark = () => (mode === 'system' ? Appearance.getColorScheme() === 'dark' : mode === 'dark');
export const activePalette = (): Palette => (isDark() ? dark : light);

/** The live palette. Its values are swapped in place when the theme changes, so screens read the current colours. */
export const colors: Palette = { ...activePalette() };

/**
 * Styles that follow the theme. Wrap a StyleSheet.create call: the object is rebuilt the first time it is read
 * after the theme changes, so nothing has to be re-written in the screens that use it.
 */
export function themed<T extends object>(factory: () => T): T {
  let cache: T | null = null;
  let built = -1;
  return new Proxy({} as T, {
    get(_target, key) {
      if (cache === null || built !== version) {
        cache = factory();
        built = version;
      }
      return (cache as Record<string | symbol, unknown>)[key];
    },
  });
}

export const themeVersion = () => version;
export function subscribeTheme(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function refresh() {
  Object.assign(colors, activePalette());
  version += 1;
  listeners.forEach((listener) => listener());
}

/** Read before any screen loads, so the first paint already has the right colours. */
export async function loadThemeMode(): Promise<ThemeMode> {
  try {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') mode = saved;
  } catch {
    /* keep the system default */
  }
  Object.assign(colors, activePalette());
  return mode;
}

/** Switches at once: colours swap in place and the screens redraw. No reload. */
export async function setThemeMode(next: ThemeMode): Promise<void> {
  mode = next;
  refresh();
  try {
    await AsyncStorage.setItem(KEY, next);
  } catch {
    /* the choice still applies for this session */
  }
}

// Follow the phone's own setting while the choice is Auto.
Appearance.addChangeListener(() => {
  if (mode === 'system') refresh();
});
