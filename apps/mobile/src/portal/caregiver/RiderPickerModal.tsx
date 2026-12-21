import { themed } from '../../theme';
import { useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { apiCall } from '../../api/client';
import { Badge, Button } from '../../components/ui';
import { MessageButton } from '../../components/MessageButton';
import { CallButton } from '../../components/CallButton';


import { colors, rd } from '../../styles';

interface Choice {
  id: string;
  name: string;
  rating: number;
  jobsCompleted: number;
  status: string;
  distanceKm: number | null;
}

/** The caregiver chooses which cleared rider to send. Nearest first when locations are known. */
export function RiderPickerModal({
  visible,
  seniorId,
  preferredRiderId,
  title,
  onPick,
  onClose,
}: {
  visible: boolean;
  seniorId: string;
  /** The rider the senior asked for, shown first and marked. */
  preferredRiderId?: string;
  title: string;
  onPick: (riderId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [riders, setRiders] = useState<Choice[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    if (!visible) return;
    setRiders(null);
    setError('');
    void apiCall<{ riders: Choice[] }>('GET', `/seniors/${seniorId}/riders`).then((result) => {
      if (result.error) setError(result.error);
      else setRiders([...(result.data?.riders ?? [])].sort((a, b) => Number(b.id === preferredRiderId) - Number(a.id === preferredRiderId)));
    });
  }, [visible, seniorId, preferredRiderId]);

  const pick = async (id: string) => {
    setBusy(id);
    await onPick(id);
    setBusy('');
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>{title}</Text>
          <ScrollView style={{ maxHeight: 360 }}>
            {error ? <Text style={styles.hint}>{error}</Text> : null}
            {riders === null && !error ? <Text style={styles.hint}>Looking for riders…</Text> : null}
            {riders && riders.length === 0 ? <Text style={styles.hint}>No rider is available. Riders show here when they are cleared and online.</Text> : null}
            {riders?.map((rider) => (
              <View key={rider.id} style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{rider.name}</Text>
                  <Text style={styles.hint}>
                    {rider.rating.toFixed(1)} stars · {rider.jobsCompleted} jobs{rider.distanceKm !== null ? ` · ${rider.distanceKm} km away` : ''}
                  </Text>
                  {rider.id === preferredRiderId ? <Badge label="Asked for by the senior" tone="blue" /> : null}
                  {rider.status === 'on_job' ? <Badge label="On a job" tone="amber" /> : null}
                </View>
                <View style={{ width: 110, gap: 6 }}>
                  <MessageButton role="rider" name={rider.name} seniorId={seniorId} onOpened={onClose} />
                  <CallButton role="rider" name={rider.name} seniorId={seniorId} compact />
                  <Button title={busy === rider.id ? 'Sending…' : 'Send'} disabled={busy !== ''} onPress={() => void pick(rider.id)} />
                </View>
              </View>
            ))}
          </ScrollView>
          <TouchableOpacity style={styles.cancel} onPress={onClose} accessibilityRole="button"><Text style={styles.cancelText}>Close</Text></TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: rd(20), borderTopRightRadius: rd(20), padding: 20, gap: 8 },
  title: { fontSize: 19, fontWeight: '800', color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  name: { fontSize: 16, fontWeight: '800', color: colors.text },
  hint: { fontSize: 14, color: colors.muted, lineHeight: 20, marginTop: 2 },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  cancelText: { color: colors.blue, fontWeight: '700', fontSize: 15 },
}));
