/** Design tokens shared by every screen. Spacing follows an 8px grid. */
export const colors = {
  navy: '#102a43',
  /** Primary brand: deep teal. Kept under the old `blue` key so every screen picks it up. */
  blue: '#0F766E',
  blueSoft: '#E6F4F1',
  blueLine: '#BFE0DA',
  teal: '#2c7a7b',
  purple: '#7a5af8',
  red: '#b0222f',
  redSoft: '#fdecec',
  redLine: '#f6c9cc',
  amber: '#7c5200',
  green: '#17704f',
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
  /** Role accents: who is involved on a card or chat header. */
  caregiver: '#4F46E5',
  caregiverSoft: '#EEF2FF',
  rider: '#059669',
  riderSoft: '#ECFDF5',
  senior: '#B45309',
  seniorSoft: '#FFFBEB',
  /** Input fill. */
  field: '#f9fafb',
} as const;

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

/** Type scale: bold dark titles, medium subtitles, lighter metadata. */
export const type = {
  title: { fontSize: 26, fontWeight: '800', color: colors.text },
  heading: { fontSize: 18, fontWeight: '800', color: colors.text },
  body: { fontSize: 16, color: colors.body },
  meta: { fontSize: 13, color: colors.muted },
} as const;

/** Touch targets for buttons and fields: 48 to 52px. */
export const target = { field: 48, button: 52 } as const;
