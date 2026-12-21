import { StyleSheet, Text } from 'react-native';
import * as Font from 'expo-font';
import { Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold } from '@expo-google-fonts/manrope';
import { Nunito_400Regular, Nunito_600SemiBold, Nunito_700Bold, Nunito_800ExtraBold } from '@expo-google-fonts/nunito';
import { SourceSerif4_600SemiBold, SourceSerif4_700Bold } from '@expo-google-fonts/source-serif-4';
import { HankenGrotesk_400Regular, HankenGrotesk_500Medium, HankenGrotesk_600SemiBold, HankenGrotesk_700Bold } from '@expo-google-fonts/hanken-grotesk';
import { look } from '../theme';

/**
 * One typeface per look: Manrope (Modern Dark), Nunito (Playful), and Source Serif 4 headings over Hanken Grotesk
 * (Editorial). React Native needs one font file per weight, so a style's fontWeight is turned into the matching
 * file. Patched once at the single place all text is rendered, the same way the text-size control does it.
 */
type Weight = 400 | 500 | 600 | 700 | 800;
type Family = Partial<Record<Weight, string>>;

const FAMILIES: Record<string, { body: Family; display?: Family }> = {
  manrope: { body: { 400: 'Manrope_400Regular', 500: 'Manrope_500Medium', 600: 'Manrope_600SemiBold', 700: 'Manrope_700Bold', 800: 'Manrope_800ExtraBold' } },
  nunito: { body: { 400: 'Nunito_400Regular', 500: 'Nunito_400Regular', 600: 'Nunito_600SemiBold', 700: 'Nunito_700Bold', 800: 'Nunito_800ExtraBold' } },
  editorial: {
    body: { 400: 'HankenGrotesk_400Regular', 500: 'HankenGrotesk_500Medium', 600: 'HankenGrotesk_600SemiBold', 700: 'HankenGrotesk_700Bold', 800: 'HankenGrotesk_700Bold' },
    display: { 400: 'SourceSerif4_600SemiBold', 500: 'SourceSerif4_600SemiBold', 600: 'SourceSerif4_600SemiBold', 700: 'SourceSerif4_700Bold', 800: 'SourceSerif4_700Bold' },
  },
};

const WEIGHTS: Weight[] = [400, 500, 600, 700, 800];
function weightOf(value: unknown): Weight {
  if (value === 'bold') return 700;
  const n = Number(value);
  if (!Number.isFinite(n)) return 400;
  return WEIGHTS.reduce((best, w) => (Math.abs(w - n) < Math.abs(best - n) ? w : best), 400 as Weight);
}

let ready = false;

/** The font file for a look, for the few places that set a family by hand (the picker's "Aa" samples). */
export function fontFor(kit: string, weight: Weight, heading = false): string {
  const family = FAMILIES[kit] ?? FAMILIES.manrope;
  return ((heading ? family.display : undefined) ?? family.body)[weight] ?? family.body[400] ?? 'System';
}

/** Loads every file. Resolves either way, so a failed download means the phone's own font, never a blank app. */
export async function loadFonts(): Promise<void> {
  try {
    await Promise.race([
      Font.loadAsync({
        Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold,
        Nunito_400Regular, Nunito_600SemiBold, Nunito_700Bold, Nunito_800ExtraBold,
        SourceSerif4_600SemiBold, SourceSerif4_700Bold,
        HankenGrotesk_400Regular, HankenGrotesk_500Medium, HankenGrotesk_600SemiBold, HankenGrotesk_700Bold,
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('fonts timed out')), 8000)),
    ]);
    ready = true;
  } catch {
    ready = false;
  }
}

const textType = Text as unknown as { render?: (props: { style?: unknown }, ref: unknown) => unknown; __typed?: boolean };
if (textType.render && !textType.__typed) {
  const original = textType.render;
  textType.__typed = true;
  textType.render = function typedRender(props, ref) {
    if (!ready) return original.call(this, props, ref);
    const flat = StyleSheet.flatten(props.style as never) as { fontFamily?: string; fontWeight?: unknown; fontSize?: number } | undefined;
    // An explicit family (icon glyphs, monospaced figures) is left alone.
    if (flat?.fontFamily) return original.call(this, props, ref);
    const kit = FAMILIES[look.font] ?? FAMILIES.manrope;
    const weight = weightOf(flat?.fontWeight);
    const heading = kit.display && (flat?.fontSize ?? 14) >= 20 && weight >= 600;
    const family = (heading ? kit.display : kit.body)?.[weight] ?? kit.body[400];
    return original.call(this, { ...props, style: [props.style, { fontFamily: family, fontWeight: 'normal' }] }, ref);
  };
}
