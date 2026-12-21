/**
 * The three looks of the app, as plain data (no React Native imports, so a script can check every colour pair).
 *
 *  - premium:   Modern Dark Premium. Ink-navy surfaces, one champagne accent, layered elevation. Native dark; has a light variant.
 *  - playful:   Playful Friendly. Bright and round, a confident blue with violet, orange and green for roles and categories.
 *  - editorial: Minimal Editorial. Paper and ink, hairlines instead of shadows, serif headings, sharp corners.
 *
 * `blue` is the brand colour. It is used both as a button fill and as link-text colour, so a design may not use a mid
 * tone for it: it is a light tone in dark themes (with dark `onBlue` text on it) and a deep tone in light themes.
 */
export type DesignId = 'premium' | 'playful' | 'editorial';
export const DESIGN_IDS: readonly DesignId[] = ['premium', 'playful', 'editorial'];

export interface Palette {
  navy: string;
  /** Brand colour: button fill, links, active tab. */
  blue: string;
  /** Text and icons on a `blue` fill. */
  onBlue: string;
  blueSoft: string;
  blueLine: string;
  blueInk: string;
  teal: string;
  purple: string;
  purpleSoft: string;
  purpleInk: string;
  /** Solid fill for SOS and 911: always deep enough for white text, in every theme. */
  sos: string;
  red: string;
  redSoft: string;
  redLine: string;
  redInk: string;
  amber: string;
  amberSoft: string;
  amberLine: string;
  amberInk: string;
  green: string;
  greenSoft: string;
  greenLine: string;
  greenInk: string;
  neutralSoft: string;
  bg: string;
  card: string;
  text: string;
  body: string;
  muted: string;
  inactive: string;
  border: string;
  field: string;
  caregiver: string;
  caregiverSoft: string;
  rider: string;
  riderSoft: string;
  senior: string;
  seniorSoft: string;
  scrim: string;
  shadow: string;
}

export type FontKit = 'manrope' | 'nunito' | 'editorial';
export type TabStyle = 'floating' | 'chunky' | 'flat';

/** Everything about a look that is not a colour. */
export interface DesignTokens {
  label: string;
  /** One plain line for the picker. */
  tagline: string;
  /** Multiplies every literal corner radius in the app. */
  radiusScale: number;
  /** Replaces a pill (999) so a design can stay sharp. */
  pill: number;
  /** Border width on cards and fields. */
  line: number;
  /** Depth: a soft offset shadow, or none (editorial uses a hairline instead). */
  shadow: { opacity: number; y: number; blur: number; elevation: number };
  font: FontKit;
  tab: TabStyle;
  /** Mode used until the person picks Light or Dark themselves. */
  defaultMode: 'light' | 'dark';
  /** Button height and label style. */
  button: { height: number; text: number; weight: '700' | '800'; tracking: number };
}

export const TOKENS: Record<DesignId, DesignTokens> = {
  premium: {
    label: 'Modern Dark',
    tagline: 'Deep navy and champagne. Calm and refined.',
    radiusScale: 1.15,
    pill: 999,
    line: 1,
    shadow: { opacity: 0.4, y: 8, blur: 18, elevation: 8 },
    font: 'manrope',
    tab: 'floating',
    defaultMode: 'dark',
    button: { height: 52, text: 15, weight: '700', tracking: 0.1 },
  },
  playful: {
    label: 'Playful',
    tagline: 'Bright, round and friendly.',
    radiusScale: 1.7,
    pill: 999,
    line: 0,
    shadow: { opacity: 0.16, y: 6, blur: 14, elevation: 5 },
    font: 'nunito',
    tab: 'chunky',
    defaultMode: 'light',
    button: { height: 58, text: 17, weight: '800', tracking: 0 },
  },
  editorial: {
    label: 'Editorial',
    tagline: 'Paper and ink. Quiet, sharp, serious.',
    radiusScale: 0.3,
    pill: 3,
    line: 1,
    shadow: { opacity: 0, y: 0, blur: 0, elevation: 0 },
    font: 'editorial',
    tab: 'flat',
    defaultMode: 'light',
    button: { height: 52, text: 15, weight: '700', tracking: 0.4 },
  },
};

export const PALETTES: Record<DesignId, { light: Palette; dark: Palette }> = {
  premium: {
    dark: {
      navy: '#070B16',
      blue: '#D9CBA6',
      onBlue: '#16120A',
      blueSoft: '#2A2519',
      blueLine: '#51472B',
      blueInk: '#EFE2BD',
      teal: '#5FD0C0',
      purple: '#B79CFF',
      purpleSoft: '#2A2150',
      purpleInk: '#DCCFFF',
      sos: '#D92D3A',
      red: '#F0525C',
      redSoft: '#3B1620',
      redLine: '#63232F',
      redInk: '#FFB3B8',
      amber: '#F6B94A',
      amberSoft: '#3A2B10',
      amberLine: '#6E5217',
      amberInk: '#FFDFA0',
      green: '#3DD6A0',
      greenSoft: '#0E2D25',
      greenLine: '#1B5846',
      greenInk: '#9BF0CF',
      neutralSoft: '#1A2238',
      bg: '#0A0F1D',
      card: '#121A2E',
      text: '#F4F5FA',
      body: '#C9D0E3',
      muted: '#9BA6C2',
      inactive: '#8793B2',
      border: '#25304B',
      field: '#0E1526',
      caregiver: '#8EA2FF',
      caregiverSoft: '#1B2250',
      rider: '#3DD6A0',
      riderSoft: '#0E2D25',
      senior: '#F6B94A',
      seniorSoft: '#3A2B10',
      scrim: 'rgba(3,6,14,0.72)',
      shadow: '#000000',
    },
    light: {
      navy: '#14213D',
      blue: '#1F2E5A',
      onBlue: '#FFFFFF',
      blueSoft: '#E9EDF7',
      blueLine: '#C5CEE6',
      blueInk: '#16224A',
      teal: '#1D7A72',
      purple: '#6D4AE0',
      purpleSoft: '#EFEAFE',
      purpleInk: '#43299A',
      sos: '#C42B38',
      red: '#C42B38',
      redSoft: '#FDECEE',
      redLine: '#F4C6CB',
      redInk: '#8F1D28',
      amber: '#8A5A00',
      amberSoft: '#FDF3DC',
      amberLine: '#F2CD6B',
      amberInk: '#6B4300',
      green: '#17704F',
      greenSoft: '#E4F5EC',
      greenLine: '#B5DDC6',
      greenInk: '#0F5039',
      neutralSoft: '#EDF0F6',
      bg: '#F3F5F9',
      card: '#FFFFFF',
      text: '#0E1630',
      body: '#2F3A59',
      muted: '#5B6684',
      inactive: '#66718F',
      border: '#DCE1EC',
      field: '#F6F8FC',
      caregiver: '#3F4FC4',
      caregiverSoft: '#ECEEFC',
      rider: '#17704F',
      riderSoft: '#E4F5EC',
      senior: '#9A5200',
      seniorSoft: '#FDF1DE',
      scrim: 'rgba(14,22,48,0.5)',
      shadow: '#14213D',
    },
  },
  playful: {
    light: {
      navy: '#241B5E',
      blue: '#2F55E6',
      onBlue: '#FFFFFF',
      blueSoft: '#E7ECFF',
      blueLine: '#BCC9FF',
      blueInk: '#1F3BB0',
      teal: '#0B8577',
      purple: '#8B3DFF',
      purpleSoft: '#F0E7FF',
      purpleInk: '#5A1FBF',
      sos: '#C8202E',
      red: '#C8202E',
      redSoft: '#FFE9EB',
      redLine: '#FFC2C8',
      redInk: '#A3141F',
      amber: '#B25E00',
      amberSoft: '#FFF1D6',
      amberLine: '#FFC857',
      amberInk: '#7A3F00',
      green: '#0B7F4D',
      greenSoft: '#DFF7EA',
      greenLine: '#A9E5C6',
      greenInk: '#06582F',
      neutralSoft: '#EEF0F8',
      bg: '#F5F6FF',
      card: '#FFFFFF',
      text: '#1D1A3F',
      body: '#3B3768',
      muted: '#625E8C',
      inactive: '#6D6A93',
      border: '#E3E2F4',
      field: '#F8F8FF',
      caregiver: '#7C3AED',
      caregiverSoft: '#F0E9FF',
      rider: '#0A7545',
      riderSoft: '#DFF7EA',
      senior: '#C2410C',
      seniorSoft: '#FFEDE0',
      scrim: 'rgba(29,26,63,0.5)',
      shadow: '#2F2A7A',
    },
    dark: {
      navy: '#120F2B',
      blue: '#8CA4FF',
      onBlue: '#0F0C26',
      blueSoft: '#262256',
      blueLine: '#3F3A85',
      blueInk: '#C9D4FF',
      teal: '#4FD6C5',
      purple: '#B794FF',
      purpleSoft: '#2C2260',
      purpleInk: '#E1D3FF',
      sos: '#D92D3A',
      red: '#FF6B76',
      redSoft: '#431826',
      redLine: '#6E2A3B',
      redInk: '#FFC2C7',
      amber: '#FFB547',
      amberSoft: '#3F2C0F',
      amberLine: '#765116',
      amberInk: '#FFE0A8',
      green: '#47E0A0',
      greenSoft: '#0F3327',
      greenLine: '#1E6A4F',
      greenInk: '#A6F5D2',
      neutralSoft: '#241F47',
      bg: '#15122E',
      card: '#1F1B42',
      text: '#F5F3FF',
      body: '#D0CCF0',
      muted: '#A29DD0',
      inactive: '#8D88BE',
      border: '#322D63',
      field: '#1A1738',
      caregiver: '#A78BFA',
      caregiverSoft: '#2C2260',
      rider: '#47E0A0',
      riderSoft: '#0F3327',
      senior: '#FFB547',
      seniorSoft: '#3F2C0F',
      scrim: 'rgba(8,6,24,0.7)',
      shadow: '#050314',
    },
  },
  editorial: {
    light: {
      navy: '#111111',
      blue: '#141414',
      onBlue: '#FFFFFF',
      blueSoft: '#F0F0EC',
      blueLine: '#D2D1CB',
      blueInk: '#141414',
      teal: '#2B6F69',
      purple: '#5B4B8A',
      purpleSoft: '#F0EEF6',
      purpleInk: '#3E3166',
      sos: '#B3202C',
      red: '#B3202C',
      redSoft: '#FBEDEE',
      redLine: '#EBC3C7',
      redInk: '#8A1620',
      amber: '#7A4A00',
      amberSoft: '#F8F0DF',
      amberLine: '#DDBB6A',
      amberInk: '#5E3900',
      green: '#1D6B4B',
      greenSoft: '#E8F2EC',
      greenLine: '#B9D6C6',
      greenInk: '#124A33',
      neutralSoft: '#EFEFEB',
      bg: '#FAFAF8',
      card: '#FFFFFF',
      text: '#111111',
      body: '#2B2B2B',
      muted: '#5C5C57',
      inactive: '#686863',
      border: '#D9D8D3',
      field: '#FAFAF8',
      caregiver: '#34408A',
      caregiverSoft: '#ECEEF8',
      rider: '#1D6B4B',
      riderSoft: '#E8F2EC',
      senior: '#7A4A00',
      seniorSoft: '#F8F0DF',
      scrim: 'rgba(17,17,17,0.5)',
      shadow: '#000000',
    },
    dark: {
      navy: '#0C0C0D',
      blue: '#F2F0EB',
      onBlue: '#0C0C0D',
      blueSoft: '#232324',
      blueLine: '#3B3B3D',
      blueInk: '#F2F0EB',
      teal: '#6CC4BB',
      purple: '#B6A8E8',
      purpleSoft: '#26223A',
      purpleInk: '#DAD3F5',
      sos: '#D92D3A',
      red: '#F2707A',
      redSoft: '#3A1519',
      redLine: '#5E2A30',
      redInk: '#FFC0C5',
      amber: '#E3B25C',
      amberSoft: '#33260E',
      amberLine: '#6A4E19',
      amberInk: '#F6DCA0',
      green: '#6BD3A2',
      greenSoft: '#0F2A20',
      greenLine: '#1E5640',
      greenInk: '#A8EBCB',
      neutralSoft: '#1C1C1D',
      bg: '#0C0C0D',
      card: '#151516',
      text: '#F2F0EB',
      body: '#CFCDC8',
      muted: '#A09E99',
      inactive: '#8A8883',
      border: '#2C2C2E',
      field: '#101011',
      caregiver: '#9EAAF0',
      caregiverSoft: '#1C2038',
      rider: '#6BD3A2',
      riderSoft: '#0F2A20',
      senior: '#E3B25C',
      seniorSoft: '#33260E',
      scrim: 'rgba(0,0,0,0.7)',
      shadow: '#000000',
    },
  },
};
