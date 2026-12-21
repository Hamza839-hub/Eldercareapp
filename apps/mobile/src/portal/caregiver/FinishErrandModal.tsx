import { themed } from '../../theme';
import { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useMobile } from '../../state/AppProvider';
import { Button, Field } from '../../components/ui';
import { colors, rd } from '../../styles';

/** The caregiver did the errand. They enter what it cost; that exact amount is charged and the rest of the hold is released. */
export function FinishErrandModal({ request, onClose }: { request: { id: string; title: string; estimatedAmount: number } | null; onClose: () => void }) {
  const { call } = useMobile();
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (request) setAmount(request.estimatedAmount.toFixed(2));
  }, [request]);

  const submit = async () => {
    if (!request) return;
    setBusy(true);
    const result = await call('POST', `/concierge/requests/${request.id}/fulfil`, { amount: Number(amount) });
    setBusy(false);
    if (result) onClose();
  };

  return (
    <Modal visible={request !== null} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Finish: {request?.title}</Text>
          <Text style={styles.hint}>Enter what it actually cost. That exact amount is charged and the rest of the hold is released.</Text>
          <Field label="Total cost (USD)" value={amount} onChange={setAmount} numeric />
          <Button title={busy ? 'Saving…' : 'Mark done and charge'} variant="success" disabled={busy || !Number(amount)} onPress={() => void submit()} />
          <TouchableOpacity style={styles.cancel} onPress={onClose} accessibilityRole="button"><Text style={styles.cancelText}>Not yet</Text></TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: rd(20), borderTopRightRadius: rd(20), padding: 20, gap: 8 },
  title: { fontSize: 19, fontWeight: '800', color: colors.text },
  hint: { fontSize: 14, color: colors.muted, lineHeight: 20, marginBottom: 6 },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  cancelText: { color: colors.blue, fontWeight: '700', fontSize: 15 },
}));
