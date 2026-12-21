import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, rd } from '../styles';
import { themed } from '../theme';
import { openDesignPicker } from '../lib/designPicker';

/** Opens the "Choose your look" sheet. Sits beside the Light/Dark control. */
export function StyleButton() {
  return (
    <TouchableOpacity onPress={openDesignPicker} style={styles.btn} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Choose your look">
      <MaterialIcons name="palette" size={20} color={colors.blue} />
      <Text style={styles.text}>Look</Text>
    </TouchableOpacity>
  );
}

const styles = themed(() => StyleSheet.create({
  btn: { height: 44, minWidth: 44, paddingHorizontal: 12, borderRadius: rd(999), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', gap: 6 },
  text: { fontSize: 13, fontWeight: '700', color: colors.body },
}));
