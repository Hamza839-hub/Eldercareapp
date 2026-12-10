export type ThemeMode = 'auto' | 'light' | 'dark';
const KEY = 'eldercare.theme';

export function getThemeMode(): ThemeMode {
  const url = new URLSearchParams(window.location.search).get('theme');
  if (url === 'light' || url === 'dark' || url === 'auto') return url;
  const saved = localStorage.getItem(KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'auto';
}

const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;

/** Puts data-theme on <html>; the stylesheets switch every colour from it. */
export function applyTheme(mode: ThemeMode = getThemeMode()) {
  const dark = mode === 'dark' || (mode === 'auto' && systemDark());
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export function setThemeMode(mode: ThemeMode) {
  if (mode === 'auto') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, mode);
  applyTheme(mode);
}

/** Follow the system setting live while the choice is Auto. */
export function watchSystemTheme() {
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getThemeMode() === 'auto') applyTheme('auto');
  });
}
