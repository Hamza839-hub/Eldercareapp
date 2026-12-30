import { themed } from '../theme';
import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { DmPerson, DmRole } from '@eldercare/shared';
import { apiCall } from '../api/client';
import { useMobile } from '../state/AppProvider';
import { useCall } from '../state/calls';
import { findPerson } from '../lib/findPerson';
import { colors, rd } from '../styles';

/**
 * Voice and video call buttons for someone on the care team. Same lookup as MessageButton:
 * give personId when known, otherwise the person is found by role, name and senior.
 */
export function CallButton({ personId, riderId, seniorId, role, name, compact }: { personId?: string; riderId?: string; seniorId?: string; role: DmRole; name?: string; compact?: boolean }) {
  const { startCall, phase } = useCall();
  const { data, user } = useMobile();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const press = async (video: boolean) => {
    setBusy(true);
    setProblem('');
    const result = await apiCall<{ people: DmPerson[] }>('GET', '/dm/people');
    setBusy(false);
    const seniorName = seniorId ? data.seniors.find((item) => item.id === seniorId)?.name : undefined;
    const found = findPerson(result.data?.people ?? [], { personId, riderId, seniorId, role, name, seniorName }, user?.id);
    if (!found?.canCall) return setProblem(result.error ?? 'Calls open once you are connected.');
    void startCall({ id: found.id, name: found.name, role: found.role }, video);
  };

  const disabled = busy || phase !== 'idle';
  return (
    <View>
      <View style={styles.row}>
        <TouchableOpacity style={[styles.button, disabled && styles.off]} onPress={() => void press(false)} disabled={disabled} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Voice call${name ? ` ${name}` : ''}`}>
          <MaterialIcons name="call" size={20} color={colors.blue} />
          {compact ? null : <Text style={styles.text}>Call</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={[styles.button, disabled && styles.off]} onPress={() => void press(true)} disabled={disabled} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Video call${name ? ` ${name}` : ''}`}>
          <MaterialIcons name="videocam" size={22} color={colors.blue} />
          {compact ? null : <Text style={styles.text}>Video</Text>}
        </TouchableOpacity>
      </View>
      {problem ? <Text style={styles.error}>{problem}</Text> : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  button: { flex: 1, minHeight: 48, flexDirection: 'row', gap: 6, paddingHorizontal: 10, borderRadius: rd(12), borderWidth: 1, borderColor: colors.blueLine, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.5 },
  text: { fontSize: 15, fontWeight: '700', color: colors.blue },
  error: { color: colors.red, fontSize: 14, marginTop: 4 },
}));
