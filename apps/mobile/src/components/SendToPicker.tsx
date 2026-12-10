import { themed } from '../theme';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { apiCall } from '../api/client';
import { colors, radius, spacing } from '../styles';

export interface SendTo {
  role: 'caregiver' | 'rider';
  accountId?: string;
  riderId?: string;
}

interface Recipients {
  caregivers: Array<{ id: string; name: string }>;
  riders: Array<{ riderId: string; name: string; status: string }>;
}

/**
 * Lets a senior choose who a request goes to. A caregiver always approves and pays before anything is sent,
 * so choosing a rider only says who they would like to do it.
 */
export function SendToPicker({ seniorId, value, onChange }: { seniorId: string; value: SendTo | null; onChange: (next: SendTo | null) => void }) {
  const [options, setOptions] = useState<Recipients | null>(null);

  useEffect(() => {
    void apiCall<Recipients>('GET', `/concierge/recipients?seniorId=${encodeURIComponent(seniorId)}`).then((result) => setOptions(result.data ?? null));
  }, [seniorId]);

  if (!options || (options.caregivers.length === 0 && options.riders.length === 0)) return null;
  const isAll = value === null;
  const chip = (key: string, label: string, selected: boolean, onPress: () => void) => (
    <TouchableOpacity key={key} activeOpacity={0.7} style={[styles.chip, selected && styles.chipOn]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }}>
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>Send to</Text>
      <View style={styles.chips}>
        {chip('all', 'My caregivers', isAll, () => onChange(null))}
        {options.caregivers.map((item) => chip(`c-${item.id}`, `Caregiver: ${item.name}`, value?.accountId === item.id, () => onChange({ role: 'caregiver', accountId: item.id })))}
        {options.riders.map((item) => chip(`r-${item.riderId}`, `Rider: ${item.name}`, value?.riderId === item.riderId, () => onChange({ role: 'rider', riderId: item.riderId })))}
      </View>
      <Text style={styles.hint}>
        {value?.role === 'rider'
          ? 'Your caregiver still has to approve and pay first. They will see that you asked for this rider.'
          : 'Your caregiver approves and pays, then a rider is sent.'}
      </Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { marginBottom: spacing.md },
  label: { fontSize: 14, fontWeight: '700', color: colors.body, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingVertical: 10, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  chipOn: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  chipText: { fontSize: 15, fontWeight: '700', color: colors.muted },
  chipTextOn: { color: colors.blue },
  hint: { fontSize: 14, lineHeight: 20, color: colors.muted, marginTop: 6 },
}));
