import { Appearance } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DESIGN_IDS, PALETTES, TOKENS, type DesignId, type DesignTokens, type Palette } from './designs';

export type { DesignId, DesignTokens, Palette } from './designs';
export { DESIGN_IDS, TOKENS } from './designs';
export type ThemeMode = 'system' | 'light' | 'dark';

const MODE_KEY = 'eldercare.theme';
const DESIGN_KEY = 'eldercare.design';
/** The look people start with. */
export const DEFAULT_DESIGN: DesignId = 'premium';

let design: DesignId = DEFAULT_DESIGN;
/** null until the person picks Light, Dark or Auto themselves: then the design's own mode applies. */
let chosenMode: ThemeMode | null = null;
let version = 0;
const listeners = new Set<() => void>();

export const activeDesign = (): DesignId => design;
export const themeMode = (): ThemeMode => chosenMode ?? TOKENS[design].defaultMode;
export const isDark = () => {
  const mode = themeMode();
  return mode === 'system' ? Appearance.getColorScheme() === 'dark' : mode === 'dark';
};
export const activePalette = (): Palette => PALETTES[design][isDark() ? 'dark' : 'light'];

/** The live palette. Its values are swapped in place when the look changes, so screens read the current colours. */
export const colors: Palette = { ...activePalette() };

/** The live non-colour tokens of the active design (radius scale, depth, fonts, nav style). Swapped in place too. */
export const look: DesignTokens = { ...TOKENS[design] };

/**
 * Styles that follow the theme. Wrap a StyleSheet.create call: the object is rebuilt the first time it is read
 * after the look changes, so nothing has to be re-written in the screens that use it.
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
  Object.assign(look, TOKENS[design]);
  version += 1;
  listeners.forEach((listener) => listener());
}

/** Read before any screen loads, so the first paint already has the right look. */
export async function loadThemeMode(): Promise<ThemeMode> {
  try {
    const [savedMode, savedDesign] = await Promise.all([AsyncStorage.getItem(MODE_KEY), AsyncStorage.getItem(DESIGN_KEY)]);
    if (savedMode === 'light' || savedMode === 'dark' || savedMode === 'system') chosenMode = savedMode;
    if (savedDesign && (DESIGN_IDS as readonly string[]).includes(savedDesign)) design = savedDesign as DesignId;
  } catch {
    /* keep the defaults */
  }
  Object.assign(colors, activePalette());
  Object.assign(look, TOKENS[design]);
  return themeMode();
}

/** True once the person has chosen a look (so the first-run picker is not shown again). */
export async function hasChosenDesign(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(DESIGN_KEY)) !== null;
  } catch {
    return true;
  }
}

/** Switches at once: colours swap in place and the screens redraw. No reload. */
export async function setThemeMode(next: ThemeMode): Promise<void> {
  chosenMode = next;
  refresh();
  try {
    await AsyncStorage.setItem(MODE_KEY, next);
  } catch {
    /* the choice still applies for this session */
  }
}

/**
 * Applies a look. With `save` false it is only a preview (the picker uses this); the saved choice is untouched until
 * the person keeps it.
 */
export async function setDesign(next: DesignId, save = true): Promise<void> {
  design = next;
  refresh();
  if (!save) return;
  try {
    await AsyncStorage.setItem(DESIGN_KEY, next);
  } catch {
    /* the choice still applies for this session */
  }
}

// Follow the phone's own setting while the choice is Auto.
Appearance.addChangeListener(() => {
  if (themeMode() === 'system') refresh();
});
