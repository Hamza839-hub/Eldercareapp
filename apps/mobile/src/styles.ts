import { colors, look } from './theme';

export { colors, look };

/** Design tokens shared by every screen. Spacing follows an 8px grid. */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

/**
 * A corner radius that follows the active look: round in Playful, sharp in Editorial. Pass the radius you would
 * draw on the default look; a pill (100 or more) becomes the look's own pill.
 */
export const rd = (n: number): number => (n >= 100 ? look.pill : Math.round(n * look.radiusScale));

/** Live radii. Read inside `themed()`, so they follow the look. */
export const radius = {
  get button() { return rd(12); },
  get card() { return rd(16); },
  get pill() { return look.pill; },
} as const;

/** Depth for raised surfaces: a soft offset shadow, or nothing in Editorial (which draws a hairline instead). */
export function shadowFor(level: 1 | 2 = 1, color?: string) {
  const { shadow } = look;
  const k = level === 2 ? 1.5 : 1;
  return {
    shadowColor: color ?? colors.shadow,
    shadowOffset: { width: 0, height: Math.round(shadow.y * k) },
    shadowOpacity: Math.min(0.6, shadow.opacity * k),
    shadowRadius: Math.round(shadow.blur * k),
    elevation: Math.round(shadow.elevation * k),
  };
}

const channel = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex: string) => {
  const h = hex.replace('#', '');
  return 0.2126 * channel(parseInt(h.slice(0, 2), 16)) + 0.7152 * channel(parseInt(h.slice(2, 4), 16)) + 0.0722 * channel(parseInt(h.slice(4, 6), 16));
};

/** White or near-black, whichever reads better on this fill. Use it for text and icons on any coloured fill. */
export function inkOn(bg: string): string {
  const l = luminance(bg.length === 4 ? '#' + bg.slice(1).split('').map((c) => c + c).join('') : bg.slice(0, 7));
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.0566 ? '#FFFFFF' : '#101014';
}

/** Border width for cards and fields: 0 in Playful (depth does the job), a hairline elsewhere. */
export const lineWidth = () => look.line;

/** Touch targets for buttons and fields: 48 to 52px. */
export const target = { field: 48, button: 52 } as const;
