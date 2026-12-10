import { useState } from 'react';
import { Moon, Sun, SunMoon } from 'lucide-react';
import { getThemeMode, setThemeMode, type ThemeMode } from '../lib/theme';

const NEXT: Record<ThemeMode, ThemeMode> = { auto: 'light', light: 'dark', dark: 'auto' };
const LABEL: Record<ThemeMode, string> = { auto: 'Auto', light: 'Light', dark: 'Dark' };

/** One click cycles Auto (follows the device), Light, Dark. */
export function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>(getThemeMode);
  const Icon = mode === 'dark' ? Moon : mode === 'light' ? Sun : SunMoon;
  return (
    <button
      type="button"
      className="m-signout theme-toggle"
      onClick={() => { const next = NEXT[mode]; setThemeMode(next); setMode(next); }}
      aria-label={`Theme: ${LABEL[mode]}. Click to change.`}
      title={`Theme: ${LABEL[mode]}`}
    >
      <Icon size={16} /> {LABEL[mode]}
    </button>
  );
}
