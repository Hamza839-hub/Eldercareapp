import { themed } from '../theme';
import { useEffect, useState } from 'react';
import { Image, Modal, Platform, ScrollView, StyleSheet, Text, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiCall } from '../api/client';
import { useMobile } from '../state/AppProvider';
import { useDm } from '../state/dm';
import { Button } from './ui';
import { colors, spacing, rd } from '../styles';

/** A repeating alert tone in the browser. Phones vibrate and the push notification plays the system sound. */
function useAlert(active: boolean) {
  useEffect(() => {
    if (!active) return;
    if (Platform.OS !== 'web') {
      Vibration.vibrate([0, 600, 700], true);
      return () => Vibration.cancel();
    }
    const Context = (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
    if (!Context) return;
    let context: any;
    try { context = new Context(); } catch { return; }
    const beep = () => {
      for (const [at, frequency] of [[0, 880], [0.25, 1175]] as const) {
        const tone = context.createOscillator();
        const gain = context.createGain();
        tone.frequency.value = frequency;
        gain.gain.setValueAtTime(0.2, context.currentTime + at);
        gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + at + 0.2);
        tone.connect(gain); gain.connect(context.destination);
        tone.start(context.currentTime + at); tone.stop(context.currentTime + at + 0.22);
      }
    };
    void context.resume?.().catch?.(() => undefined);
    beep();
    const timer = setInterval(beep, 1500);
    return () => { clearInterval(timer); void context.close?.(); };
  }, [active]);
}

/**
 * For riders: a full-screen alert with sound when an order is offered to them, showing the item list, the address and any
 * notes. The rider taps Accept or Decline. If they do nothing the server moves the order to the next nearest rider.
 */
export function OrderOfferHost() {
  const { role, user, data, refresh } = useMobile();
  const { subscribe } = useDm();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [now, setNow] = useState(Date.now());

  const riderId = user?.riderId;
  const offer = role === 'rider' && riderId
    ? data.requests.find((item) => item.riderId === riderId && item.status === 'RIDER_ASSIGNED' && !item.riderAccepted && item.items && item.offer?.riderId === riderId)
    : undefined;

  useEffect(() => {
    if (role !== 'rider') return;
    return subscribe((event) => { if (event === 'order:offer' || event === 'order:offer-ended') void refresh(); });
  }, [role, subscribe, refresh]);

  useEffect(() => {
    if (!offer) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [offer?.id]);

  useAlert(Boolean(offer));
  if (!offer) return null;

  const seniorPlace = data.seniors.find((item) => item.id === offer.seniorId);
  const left = Math.max(0, Math.round((Date.parse(offer.offer!.expiresAt) - now) / 1000));
  const note = offer.description.includes('\nNote: ') ? offer.description.split('\nNote: ')[1] : '';

  const answer = async (action: 'rider-accept' | 'rider-decline') => {
    setBusy(true);
    setProblem('');
    const result = await apiCall('POST', `/concierge/requests/${encodeURIComponent(offer.id)}/${action}`, {});
    setBusy(false);
    if (result.error) setProblem(result.error);
    await refresh();
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => undefined}>
      <View style={[styles.fill, { paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
        <Text style={styles.kicker} accessibilityRole="header">New order for you</Text>
        <Text style={styles.timer} accessibilityLiveRegion="polite">{left > 0 ? `Answer in ${left}s` : 'Time is up'}</Text>
        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.card}>
            {offer.items!.map((item, index) => (
              <Text key={`${item.name}-${index}`} style={styles.item}>{item.name}{item.kind === 'task' ? '' : ` – ${item.quantity}`}{item.kind === 'medicine' ? ' (medicine)' : ''}</Text>
            ))}
          </View>
          <View style={styles.card}>
            <Text style={styles.label}>Deliver to</Text>
            <Text style={styles.value}>{seniorPlace?.name ?? 'The senior'}</Text>
            <Text style={styles.value}>{seniorPlace?.location ?? 'Address in the app'}</Text>
          </View>
          {note ? <View style={styles.card}><Text style={styles.label}>Notes</Text><Text style={styles.value}>{note}</Text></View> : null}
          <View style={styles.card}>
            <Text style={styles.label}>Payment</Text>
            <Text style={styles.value}>{offer.payment === 'cod' ? 'Cash on delivery: collect it from the senior' : 'Paid by the family card'}</Text>
          </View>
          {offer.prescriptionPhoto ? (
            <View style={styles.card}>
              <Text style={styles.label}>Medicine photo: bring this exact one</Text>
              <Image source={{ uri: offer.prescriptionPhoto }} style={styles.photo} resizeMode="contain" accessibilityLabel="Photo of the medicine box or prescription" />
            </View>
          ) : null}
        </ScrollView>
        {problem ? <Text style={styles.problem} accessibilityRole="alert">{problem}</Text> : null}
        <View style={styles.actions}>
          <Button title={busy ? 'Please wait…' : 'Accept order'} variant="success" disabled={busy} onPress={() => void answer('rider-accept')} />
          <Button title="Decline" variant="danger" disabled={busy} onPress={() => void answer('rider-decline')} />
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.md, gap: 10 },
  kicker: { fontSize: 30, fontWeight: '800', color: colors.text },
  timer: { fontSize: 20, fontWeight: '800', color: colors.red },
  body: { gap: 10, paddingBottom: spacing.md },
  card: { gap: 4, padding: 14, borderRadius: rd(14), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  item: { fontSize: 22, fontWeight: '800', color: colors.text },
  label: { fontSize: 14, fontWeight: '800', color: colors.muted, textTransform: 'uppercase' },
  value: { fontSize: 19, lineHeight: 26, color: colors.text },
  photo: { width: '100%', height: 220, borderRadius: rd(10), backgroundColor: colors.field },
  problem: { fontSize: 16, color: colors.red, fontWeight: '700', textAlign: 'center' },
  actions: { gap: 10 },
}));
