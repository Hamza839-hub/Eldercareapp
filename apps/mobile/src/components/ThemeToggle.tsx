import { themed } from '../theme';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { setThemeMode, themeMode, type ThemeMode } from '../theme';
import { colors, radius } from '../styles';

const NEXT: Record<ThemeMode, ThemeMode> = { system: 'light', light: 'dark', dark: 'system' };
const ICON: Record<ThemeMode, keyof typeof MaterialIcons.glyphMap> = { system: 'brightness-auto', light: 'light-mode', dark: 'dark-mode' };
const LABEL: Record<ThemeMode, string> = { system: 'Auto', light: 'Light', dark: 'Dark' };

/** One tap cycles Auto (follows the phone), Light, Dark. The change shows straight away. */
export function ThemeToggle() {
  const mode = themeMode();
  const change = () => void setThemeMode(NEXT[mode]);
  return (
    <TouchableOpacity onPress={change} style={styles.btn} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Theme: ${LABEL[mode]}. Tap to change.`}>
      <MaterialIcons name={ICON[mode]} size={20} color={colors.blue} />
      <Text style={styles.text}>{LABEL[mode]}</Text>
    </TouchableOpacity>
  );
}

const styles = themed(() => StyleSheet.create({
  btn: { height: 44, minWidth: 44, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', gap: 6 },
  text: { fontSize: 13, fontWeight: '700', color: colors.body },
}));
