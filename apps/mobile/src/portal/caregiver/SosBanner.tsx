import { themed } from '../../theme';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { useMobile } from '../../state/AppProvider';
import { RiderPickerModal } from './RiderPickerModal';
import { SosRiderLine } from '../shared/RiderUpdate';
import { colors, rd } from '../../styles';

const OPEN_STATES = ['ACTIVE_SOS_TRIGGERED', 'PASSIVE_DRIFT_WARNING', 'ESCALATED_SOS_ALARM', 'FIELD_CHECK_IN_PROGRESS'];

const LABEL: Record<string, string> = {
  ACTIVE_SOS_TRIGGERED: 'asked for help',
  PASSIVE_DRIFT_WARNING: 'missed their usual routine',
  ESCALATED_SOS_ALARM: 'has an escalated alert',
  FIELD_CHECK_IN_PROGRESS: 'is being checked on',
};

/** Shown above every caregiver screen while someone they care for has an open emergency. */
export function SosBanner() {
  const { data, call } = useMobile();
  const [sending, setSending] = useState<{ id: string; seniorId: string } | null>(null);
  const open = data.incidents.filter((item) => !item.resolvedAt && OPEN_STATES.includes(item.status));
  if (open.length === 0) return null;

  return (
    <View style={styles.wrap} accessibilityRole="alert">
      {open.map((incident) => {
        const senior = data.seniors.find((item) => item.id === incident.seniorId);
        const first = senior?.name.split(' ')[0] ?? 'Your senior';
        const responding = incident.status === 'FIELD_CHECK_IN_PROGRESS';
        return (
          <View key={incident.id} style={styles.item}>
            <View style={styles.head}>
              <MaterialIcons name="warning" size={22} color="#fff" />
              <Text style={styles.title}>{first} {LABEL[incident.status] ?? 'needs you'}</Text>
            </View>
            <Text style={styles.detail}>
              {[incident.reason, incident.location, incident.triggeredAt].filter(Boolean).join(' · ')}
            </Text>
            <SosRiderLine incident={incident} />
            <View style={styles.actions}>
              <TouchableOpacity style={styles.btn} onPress={() => void Linking.openURL('tel:911')} accessibilityRole="button">
                <Text style={styles.btnText}>Call 911</Text>
              </TouchableOpacity>
              {!responding ? (
                <TouchableOpacity style={styles.btn} onPress={() => void call('POST', `/sos/${incident.id}/acknowledge`, {})} accessibilityRole="button">
                  <Text style={styles.btnText}>I am responding</Text>
                </TouchableOpacity>
              ) : null}
              {!incident.riderId ? (
                <TouchableOpacity style={styles.btn} onPress={() => setSending({ id: incident.id, seniorId: incident.seniorId })} accessibilityRole="button">
                  <Text style={styles.btnText}>Send a rider</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={[styles.btn, styles.safe]} onPress={() => void call('POST', `/sos/${incident.id}/resolve`, {})} accessibilityRole="button">
                <Text style={[styles.btnText, { color: '#fff' }]}>They are safe</Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
      <RiderPickerModal
        visible={sending !== null}
        seniorId={sending?.seniorId ?? ''}
        title="Send a rider to check"
        onPick={async (riderId) => { if (sending) await call('POST', `/sos/${sending.id}/send-rider`, { riderId }); }}
        onClose={() => setSending(null)}
      />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { backgroundColor: colors.sos },
  item: { paddingHorizontal: 16, paddingVertical: 12, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: '#fff', fontSize: 17, fontWeight: '800', flex: 1 },
  detail: { color: '#fff', fontSize: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  btn: { minHeight: 44, paddingHorizontal: 14, borderRadius: rd(10), backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: colors.red, fontWeight: '800', fontSize: 14 },
  safe: { backgroundColor: '#0f5a3f' },
}));
