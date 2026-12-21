import { DESIGN_INFO, getDesign, subscribeDesign } from './design';

export type ThemeMode = 'auto' | 'light' | 'dark';
const KEY = 'eldercare.theme';

/**
 * The mode in force: the person's own choice, or (until they make one) the current look's natural mode.
 * Auto is a real choice (follow the device) and is stored as such.
 */
export function getThemeMode(): ThemeMode {
  const url = new URLSearchParams(window.location.search).get('theme');
  if (url === 'light' || url === 'dark' || url === 'auto') return url;
  const saved = localStorage.getItem(KEY);
  if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
  return DESIGN_INFO[getDesign()].defaultMode;
}

const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;

/** Puts data-theme on <html>; the stylesheets switch every colour from it. */
export function applyTheme(mode: ThemeMode = getThemeMode()) {
  const dark = mode === 'dark' || (mode === 'auto' && systemDark());
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export function setThemeMode(mode: ThemeMode) {
  localStorage.setItem(KEY, mode);
  applyTheme(mode);
}

/** Follow the system setting live while the choice is Auto. */
export function watchSystemTheme() {
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getThemeMode() === 'auto') applyTheme('auto');
  });
}

/** True once the person has picked Light, Dark or Auto themselves. */
export const hasChosenMode = () => localStorage.getItem(KEY) !== null;

// Until a mode is chosen it follows the look, so previewing a look in the picker shows that look as designed.
subscribeDesign(() => {
  if (!hasChosenMode()) applyTheme();
});
