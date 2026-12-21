import { themed } from '../../theme';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { apiCall } from '../../api/client';
import { Badge, Button, Card } from '../../components/ui';
import { colors } from '../../styles';

interface MedicalCard {
  name: string;
  bloodType?: string;
  allergies: string[];
  conditions: string[];
  medications: string[];
  physician?: string;
  emergencyContacts: { id: string; name: string; phone: string; primary?: boolean }[];
}

/**
 * The medical ID a first responder needs. The senior and primary caregiver open it directly.
 * An active caregiver uses break-glass instead, which asks first because every use is audited and alerts the family.
 */
export function EmergencyCardModal({
  visible,
  seniorId,
  onClose,
}: {
  visible: boolean;
  seniorId: string;
  onClose: () => void;
}) {
  const [card, setCard] = useState<MedicalCard | null>(null);
  const [critical, setCritical] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [needsBreakGlass, setNeedsBreakGlass] = useState(false);
  const [problem, setProblem] = useState('');

  const openCard = useCallback(async () => {
    setBusy(true);
    setProblem('');
    const result = await apiCall<{ payload: MedicalCard }>('GET', `/vault/er-card?seniorId=${encodeURIComponent(seniorId)}`);
    setBusy(false);
    if (result.data?.payload) {
      setCard(result.data.payload);
      setNeedsBreakGlass(false);
    } else {
      // No direct access: an active caregiver can still open it in an emergency through break-glass.
      setNeedsBreakGlass(true);
    }
  }, [seniorId]);

  useEffect(() => {
    if (visible && seniorId) void openCard();
    if (!visible) {
      setCard(null);
      setCritical([]);
      setNeedsBreakGlass(false);
      setProblem('');
    }
  }, [visible, seniorId, openCard]);

  const breakGlass = () =>
    Alert.alert(
      'Emergency access',
      'Use this only in an emergency. Your access is recorded in the audit log and the primary caregiver is alerted.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Open medical ID',
          style: 'destructive',
          onPress: () =>
            void (async () => {
              setBusy(true);
              const result = await apiCall<{ card: MedicalCard; criticalDocuments: { id: string; name: string }[] }>(
                'GET',
                `/vault/break-glass?seniorId=${encodeURIComponent(seniorId)}`,
              );
              setBusy(false);
              if (result.error || !result.data) return setProblem(result.error ?? 'Could not open the medical ID.');
              setCard(result.data.card);
              setCritical(result.data.criticalDocuments ?? []);
              setNeedsBreakGlass(false);
            })(),
        },
      ],
    );

  const dial = (phone: string) => {
    const number = phone.replace(/[^+0-9]/g, '');
    if (number) void Linking.openURL(`tel:${number}`).catch(() => Alert.alert('Cannot place the call', `Dial ${phone} from your phone.`));
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Medical ID</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel="Close">
              <MaterialIcons name="close" size={22} color={colors.muted} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.body}>
            {busy ? <ActivityIndicator color={colors.blue} /> : null}
            {needsBreakGlass && !card ? (
              <Card>
                <Text style={styles.strong}>Emergency access needed</Text>
                <Text style={styles.hint}>Your role cannot open the medical ID directly. In an emergency you can break the glass.</Text>
                <Button title="Break glass" variant="emergency" onPress={breakGlass} />
              </Card>
            ) : null}
            {problem ? <Text style={styles.error}>{problem}</Text> : null}
            {card ? (
              <>
                <Card>
                  <View style={styles.rowBetween}>
                    <Text style={styles.strong}>{card.name}</Text>
                    <Badge label={card.bloodType ? `Blood ${card.bloodType}` : 'Blood type unknown'} tone="red" />
                  </View>
                  <Text style={styles.label}>Allergies</Text>
                  <Text style={styles.hint}>{card.allergies.length ? card.allergies.join(', ') : 'None recorded'}</Text>
                  <Text style={styles.label}>Conditions</Text>
                  <Text style={styles.hint}>{card.conditions.length ? card.conditions.join(', ') : 'None recorded'}</Text>
                  <Text style={styles.label}>Medicines</Text>
                  <Text style={styles.hint}>{card.medications.length ? card.medications.join(', ') : 'None recorded'}</Text>
                  <Text style={styles.label}>Doctor</Text>
                  <Text style={styles.hint}>{card.physician || 'Not recorded'}</Text>
                </Card>
                <Text style={styles.label}>Emergency contacts</Text>
                {card.emergencyContacts.map((contact) => (
                  <Button key={contact.id} title={`Call ${contact.name}${contact.primary ? ' (primary)' : ''}`} variant="secondary" onPress={() => dial(contact.phone)} />
                ))}
                {card.emergencyContacts.length === 0 ? <Text style={styles.hint}>No contacts on file.</Text> : null}
                {critical.length > 0 ? (
                  <>
                    <Text style={styles.label}>Critical documents</Text>
                    {critical.map((item) => <Text key={item.id} style={styles.hint}>• {item.name}</Text>)}
                  </>
                ) : null}
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.bg },
  sheet: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 52, paddingBottom: 12, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '800', color: colors.text, flex: 1 },
  body: { gap: 10, paddingBottom: 24 },
  label: { fontSize: 13, fontWeight: '700', color: colors.text, marginTop: 8 },
  strong: { fontSize: 15, fontWeight: '700', color: colors.text },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  error: { color: colors.red, fontSize: 13, lineHeight: 19 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
}));
