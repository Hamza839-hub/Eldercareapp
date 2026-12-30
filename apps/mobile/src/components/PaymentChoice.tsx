import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { themed } from '../theme';
import { colors, rd } from '../styles';

export type Payment = 'card' | 'cod';

const OPTIONS = [
  ['cod', 'Pay on delivery', 'Cash to the rider at the door, after you approve the bill.'],
  ['card', 'Pay with card', 'On the secure Stripe page, after you approve the bill.'],
] as const;

/** How the person asking will pay. */
export function PaymentChoice({ value, onChange }: { value: Payment; onChange: (value: Payment) => void }) {
  return (
    <View style={styles.block}>
      <Text style={styles.title}>How will you pay?</Text>
      {OPTIONS.map(([key, title, hint]) => (
        <TouchableOpacity key={key} style={[styles.choice, value === key && styles.on]} onPress={() => onChange(key)} accessibilityRole="radio" accessibilityState={{ selected: value === key }}>
          <MaterialIcons name={value === key ? 'radio-button-checked' : 'radio-button-unchecked'} size={24} color={value === key ? colors.blue : colors.muted} />
          <View style={styles.grow}>
            <Text style={styles.label}>{title}</Text>
            <Text style={styles.hint}>{hint}</Text>
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  block: { gap: 8, marginVertical: 8 },
  title: { fontSize: 16, fontWeight: '800', color: colors.text },
  choice: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: rd(12), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  on: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  grow: { flex: 1, gap: 2 },
  label: { fontSize: 16, fontWeight: '700', color: colors.text },
  hint: { fontSize: 14, color: colors.body },
}));
