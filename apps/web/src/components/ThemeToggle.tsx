import { Moon, Sun, SunMoon } from 'lucide-react';
import { useDesign } from '../lib/design';
import { getThemeMode, setThemeMode, type ThemeMode } from '../lib/theme';
import { useState } from 'react';

const NEXT: Record<ThemeMode, ThemeMode> = { auto: 'light', light: 'dark', dark: 'auto' };
const LABEL: Record<ThemeMode, string> = { auto: 'Auto', light: 'Light', dark: 'Dark' };

/** One click cycles Auto (follows the device), Light, Dark. */
export function ThemeToggle() {
  useDesign(); // the default mode follows the look, so redraw when it changes
  const [, redraw] = useState(0);
  const mode = getThemeMode();
  const Icon = mode === 'dark' ? Moon : mode === 'light' ? Sun : SunMoon;
  return (
    <button
      type="button"
      className="m-signout theme-toggle"
      onClick={() => { setThemeMode(NEXT[mode]); redraw((n) => n + 1); }}
      aria-label={`Theme: ${LABEL[mode]}. Click to change.`}
      title={`Theme: ${LABEL[mode]}`}
    >
      <Icon size={16} /> {LABEL[mode]}
    </button>
  );
}
