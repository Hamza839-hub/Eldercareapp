export { colors } from './theme';

/** Design tokens shared by every screen. Spacing follows an 8px grid. */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const radius = {
  button: 12,
  card: 16,
  pill: 999,
} as const;

/** Touch targets for buttons and fields: 48 to 52px. */
export const target = { field: 48, button: 52 } as const;
