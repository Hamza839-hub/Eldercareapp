import { themed } from '../theme';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as Speech from 'expo-speech';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiCall } from '../api/client';
import { useMobile } from '../state/AppProvider';
import { useDm } from '../state/dm';
import { useVoiceInput } from '../lib/voice';
import { pickOrderPhoto } from '../lib/orderPhoto';
import { Button, Loading } from './ui';
import { colors, spacing, rd, inkOn } from '../styles';

interface Item { name: string; quantity: string; kind: 'grocery' | 'medicine' | 'task' }
interface Draft { heard: string; items: Item[]; notes: string; clarification: string; suggestPhoto: boolean; category: string; route: 'rider' | 'caregiver'; urgent: boolean }
type Step = 'start' | 'listening' | 'thinking' | 'review' | 'sending' | 'sent';

const MAX_RECORD_MS = 60_000;
const readBack = (items: Item[], route: 'rider' | 'caregiver') =>
  `Here is what I heard. ${items.map((item) => (item.kind === 'task' ? item.name : `${item.quantity} ${item.name}`)).join(', ')}. Should I send this to your ${route === 'rider' ? 'caregiver and a rider' : 'caregiver'}?`;

/**
 * Order by voice. The senior speaks or types, Gemini writes the list, the senior checks it and taps Yes,
 * and only then is a rider asked. Cash on delivery sends it straight away; the family-card choice waits for a caregiver.
 */
export function VoiceOrderModal({ visible, seniorId, onClose, onClassic }: { visible: boolean; seniorId: string; onClose: () => void; onClassic: () => void }) {
  const insets = useSafeAreaInsets();
  const { data, refresh } = useMobile();
  const { subscribe } = useDm();
  const voice = useVoiceInput();
  const [step, setStep] = useState<Step>('start');
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [payment, setPayment] = useState<'cod' | 'family_card'>('cod');
  const [problem, setProblem] = useState('');
  const [route, setRoute] = useState<'rider' | 'caregiver'>('rider');
  const [requestId, setRequestId] = useState('');
  const limit = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const reset = useCallback(() => {
    Speech.stop();
    clearTimeout(limit.current);
    setStep('start'); setText(''); setDraft(null); setItems([]); setPhoto(null); setPayment('cod'); setProblem(''); setRoute('rider'); setRequestId('');
  }, []);
  const close = () => { reset(); onClose(); };

  // After sending, keep the status fresh: a push from the server, plus a slow refresh as a backup.
  useEffect(() => {
    if (step !== 'sent') return;
    const timer = setInterval(() => void refresh(), 4000);
    const off = subscribe((event) => { if (event === 'order:update') void refresh(); });
    return () => { clearInterval(timer); off(); };
  }, [step, refresh, subscribe]);

  const makeList = async (body: Record<string, unknown>) => {
    setStep('thinking');
    setProblem('');
    const result = await apiCall<Draft>('POST', '/ai/order/draft', { seniorId, ...body });
    if (result.error || !result.data) {
      setStep('start');
      return setProblem(result.error ?? 'Could not make the list. Try again, or type it.');
    }
    if (result.data.items.length === 0) {
      setStep('start');
      return setProblem(result.data.clarification || 'I did not catch that. Could you say it again?');
    }
    setDraft(result.data);
    setItems(result.data.items);
    setRoute(result.data.route);
    setStep('review');
    Speech.speak(readBack(result.data.items, result.data.route), { rate: 0.9 });
  };

  const startListening = async () => {
    setProblem('');
    const failed = await voice.start();
    if (failed) return setProblem(failed);
    setStep('listening');
    limit.current = setTimeout(() => void stopListening(), MAX_RECORD_MS);
  };
  const stopListening = async () => {
    clearTimeout(limit.current);
    const result = await voice.stop();
    if (result.error) { setStep('start'); return setProblem(result.error); }
    if (result.text !== undefined && !result.text.trim()) { setStep('start'); return setProblem('I did not hear anything. Tap the microphone and try again.'); }
    await makeList(result.audio ? { audio: result.audio } : { text: result.text });
  };

  const addPhoto = async (source: 'camera' | 'library') => {
    const picked = await pickOrderPhoto(source);
    if (picked.error) return setProblem(picked.error);
    if (picked.dataUrl) { setProblem(''); setPhoto(picked.dataUrl); }
  };

  const send = async () => {
    if (items.length === 0) return;
    setStep('sending');
    const result = await apiCall<{ id: string }>('POST', '/ai/order/confirm', { seniorId, items, notes: draft?.notes ?? '', payment, route, category: draft?.category, urgent: draft?.urgent === true, ...(photo ? { photo } : {}) });
    if (result.error || !result.data) {
      setStep('review');
      return setProblem(result.error ?? 'Could not send. Try again.');
    }
    Speech.stop();
    setRequestId(result.data.id);
    setStep('sent');
    void refresh();
  };

  const request = data.requests.find((item) => item.id === requestId);
  const rider = data.riders.find((item) => item.id === request?.riderId);
  const riderFirst = rider?.name.split(' ')[0] ?? 'A rider';
  const stage = (() => {
    if (!request) return { icon: 'hourglass-top' as const, title: 'Sending…', hint: '' };
    if (request.need?.route === 'caregiver') return { icon: 'family-restroom' as const, title: 'Your caregiver was told', hint: 'They will take it from here.' };
    switch (request.status) {
      case 'DRAFT_PENDING_APPROVAL': return { icon: 'family-restroom' as const, title: 'Waiting for your family', hint: 'A caregiver needs to approve and pay by card. They have been told.' };
      case 'HOLD_AUTHORIZED': return { icon: 'search' as const, title: 'Finding a rider…', hint: 'We are looking for the nearest rider.' };
      case 'RIDER_ASSIGNED': return request.riderAccepted
        ? { icon: 'two-wheeler' as const, title: `${riderFirst} is on the way`, hint: request.etaMinutes && request.etaMinutes <= 180 ? `About ${request.etaMinutes} minutes away.` : 'They accepted your order.' }
        : { icon: 'notifications-active' as const, title: `Asking ${riderFirst}…`, hint: 'If they do not answer, we ask the next nearest rider.' };
      case 'FULFILLMENT_IN_PROGRESS': return { icon: 'shopping-cart' as const, title: `${riderFirst} is shopping for you`, hint: '' };
      case 'RECEIPT_PENDING_VERIFY': return { icon: 'door-front' as const, title: `${riderFirst} is at your door`, hint: 'Share your safe-entry PIN with them.' };
      case 'CLOSED_COMPLETED': return { icon: 'check-circle' as const, title: 'Delivered', hint: 'Thank you.' };
      default: return { icon: 'hourglass-top' as const, title: 'Working on your order', hint: '' };
    }
  })();

  const mic = step === 'listening';
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <View style={[styles.fill, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
        <View style={styles.top}>
          <Text style={styles.title} accessibilityRole="header">{step === 'review' ? 'Is this right?' : step === 'sent' ? 'Sent' : 'What do you need?'}</Text>
          <TouchableOpacity style={styles.closeHit} onPress={close} accessibilityRole="button" accessibilityLabel="Close">
            <MaterialIcons name="close" size={28} color={colors.text} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {step === 'start' || step === 'listening' ? (
            <>
              {voice.supported ? (
                <View style={styles.micWrap}>
                  <TouchableOpacity
                    style={[styles.mic, mic && styles.micOn]}
                    onPress={() => void (mic ? stopListening() : startListening())}
                    accessibilityRole="button"
                    accessibilityLabel={mic ? 'Stop and make my list' : 'Speak your order'}
                    activeOpacity={0.8}
                  >
                    <MaterialIcons name={mic ? 'stop' : 'mic'} size={84} color={mic ? '#FFFFFF' : colors.onBlue} />
                  </TouchableOpacity>
                  <Text style={styles.micLabel}>{mic ? 'Listening… tap when you are done' : 'Tap and say what you need'}</Text>
                  {mic && voice.partial ? <Text style={styles.partial}>{voice.partial}</Text> : null}
                  {!mic ? <Text style={styles.example}>Say anything: “2 liters of milk and Panadol”, “take me to the clinic at 5”, or “my tap is leaking”.</Text> : null}
                </View>
              ) : (
                <Text style={styles.example}>Speaking is not available here. Type your list below.</Text>
              )}
              {problem ? <Text style={styles.problem} accessibilityRole="alert">{problem}</Text> : null}
              {!mic ? (
                <View style={styles.typeBox}>
                  <Text style={styles.orType}>Or type it</Text>
                  <TextInput style={styles.input} value={text} onChangeText={setText} multiline placeholder="Milk, a ride to the clinic, fix my tap…" placeholderTextColor={colors.muted} accessibilityLabel="Type your order" maxLength={600} />
                  <Button title="Send to the helper" disabled={!text.trim()} onPress={() => void makeList({ text })} />
                  <TouchableOpacity style={styles.link} onPress={() => { reset(); onClassic(); }} accessibilityRole="button">
                    <Text style={styles.linkText}>Ask a caregiver to arrange it instead</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </>
          ) : null}

          {step === 'thinking' ? <View style={styles.center}><Loading label="Understanding your request…" /></View> : null}

          {step === 'review' || step === 'sending' ? (
            <>
              {draft?.heard ? <Text style={styles.heard}>You said: “{draft.heard}”</Text> : null}
              <View style={styles.list}>
                {items.map((item, index) => (
                  <View key={`${item.name}-${index}`} style={styles.itemRow}>
                    <View style={styles.grow}>
                      <Text style={styles.itemName}>{item.name}</Text>
                      <Text style={styles.itemQty}>{item.kind === 'task' ? 'Request' : item.quantity}{item.kind === 'medicine' ? ' · medicine' : ''}</Text>
                    </View>
                    <TouchableOpacity style={styles.removeHit} onPress={() => setItems((current) => current.filter((_, i) => i !== index))} accessibilityRole="button" accessibilityLabel={`Remove ${item.name}`}>
                      <MaterialIcons name="close" size={24} color={colors.red} />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
              {draft?.urgent ? <Text style={styles.problem} accessibilityRole="alert">{draft.category === 'emergency' && draft.clarification ? draft.clarification : 'This looks urgent. Your caregiver will be told right away.'}</Text> : null}
              <View style={styles.block}>
                <Text style={styles.blockTitle}>Who should get this?</Text>
                {([['rider', 'A rider and my caregiver', 'A rider is asked to bring or do it. Your caregiver is told too.'], ['caregiver', 'My caregiver only', 'Your caregiver decides how to help.']] as const).map(([key, title, hint]) => (
                  <TouchableOpacity key={key} style={[styles.choice, route === key && styles.choiceOn]} onPress={() => setRoute(key)} accessibilityRole="radio" accessibilityState={{ selected: route === key }}>
                    <MaterialIcons name={route === key ? 'radio-button-checked' : 'radio-button-unchecked'} size={26} color={route === key ? colors.blue : colors.muted} />
                    <View style={styles.grow}>
                      <Text style={styles.choiceTitle}>{title}</Text>
                      <Text style={styles.blockHint}>{hint}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
              {draft?.notes ? <Text style={styles.heard}>Note for the rider: {draft.notes}</Text> : null}
              <TouchableOpacity style={styles.speakBtn} onPress={() => Speech.speak(readBack(items, route), { rate: 0.9 })} accessibilityRole="button" accessibilityLabel="Read the list to me">
                <MaterialIcons name="volume-up" size={26} color={colors.blue} />
                <Text style={styles.speakText}>Read it to me</Text>
              </TouchableOpacity>

              {draft?.suggestPhoto || photo ? (
                <View style={styles.block}>
                  <Text style={styles.blockTitle}>Medicine photo</Text>
                  <Text style={styles.blockHint}>A photo of the box or prescription helps the rider bring the exact one.</Text>
                  {photo ? <Image source={{ uri: photo }} style={styles.photo} accessibilityLabel="Your medicine photo" /> : null}
                  <View style={styles.rowGap}>
                    <View style={styles.grow}><Button title={photo ? 'Retake' : 'Take a photo'} variant="secondary" onPress={() => void addPhoto('camera')} /></View>
                    <View style={styles.grow}><Button title="Choose one" variant="secondary" onPress={() => void addPhoto('library')} /></View>
                  </View>
                  {photo ? <Button title="Remove photo" variant="ghost" onPress={() => setPhoto(null)} /> : null}
                </View>
              ) : null}

              {route === 'rider' ? <View style={styles.block}>
                <Text style={styles.blockTitle}>How will you pay?</Text>
                {([['cod', 'Cash on delivery', 'Pay the rider when they arrive. The order goes out now.'], ['family_card', 'Ask my family to pay by card', 'A caregiver approves first. Then a rider is asked.']] as const).map(([key, title, hint]) => (
                  <TouchableOpacity key={key} style={[styles.choice, payment === key && styles.choiceOn]} onPress={() => setPayment(key)} accessibilityRole="radio" accessibilityState={{ selected: payment === key }}>
                    <MaterialIcons name={payment === key ? 'radio-button-checked' : 'radio-button-unchecked'} size={26} color={payment === key ? colors.blue : colors.muted} />
                    <View style={styles.grow}>
                      <Text style={styles.choiceTitle}>{title}</Text>
                      <Text style={styles.blockHint}>{hint}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View> : null}

              {problem ? <Text style={styles.problem} accessibilityRole="alert">{problem}</Text> : null}
              <Text style={styles.question}>{route === 'rider' ? 'Send this to a rider and your caregiver?' : 'Send this to your caregiver?'}</Text>
              <Button title={step === 'sending' ? 'Sending…' : 'Yes, send it'} variant="success" disabled={step === 'sending' || items.length === 0} onPress={() => void send()} />
              <Button title="No, change it" variant="secondary" disabled={step === 'sending'} onPress={() => { Speech.stop(); setStep('start'); setText(draft?.heard ?? ''); }} />
            </>
          ) : null}

          {step === 'sent' ? (
            <View style={styles.sent}>
              <View style={styles.stageIcon}><MaterialIcons name={stage.icon} size={64} color={inkOn(colors.green)} /></View>
              <Text style={styles.stageTitle} accessibilityLiveRegion="polite">{stage.title}</Text>
              {stage.hint ? <Text style={styles.example}>{stage.hint}</Text> : null}
              <Text style={styles.heard}>{items.map((item) => `${item.name} – ${item.quantity}`).join(', ')}</Text>
              <Text style={styles.heard}>{route === 'rider' ? (payment === 'cod' ? 'Pay the rider in cash on delivery. ' : 'Your family will pay by card. ') : ''}Your caregiver was told about this.</Text>
              <Button title="Done" onPress={close} />
            </View>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md },
  title: { flex: 1, fontSize: 28, fontWeight: '800', color: colors.text },
  closeHit: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  body: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  grow: { flex: 1 },
  center: { paddingVertical: 80 },
  micWrap: { alignItems: 'center', gap: 14, paddingVertical: spacing.md },
  mic: { width: 176, height: 176, borderRadius: 88, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center', shadowColor: colors.shadow, shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  micOn: { backgroundColor: colors.sos },
  micLabel: { fontSize: 22, fontWeight: '800', color: colors.text, textAlign: 'center' },
  partial: { fontSize: 20, lineHeight: 28, color: colors.body, textAlign: 'center' },
  example: { fontSize: 17, lineHeight: 25, color: colors.muted, textAlign: 'center' },
  problem: { fontSize: 17, lineHeight: 24, color: colors.red, fontWeight: '700', textAlign: 'center' },
  typeBox: { gap: 10 },
  orType: { fontSize: 15, fontWeight: '800', color: colors.muted, textTransform: 'uppercase' },
  input: { minHeight: 96, borderWidth: 1, borderColor: colors.border, borderRadius: rd(14), padding: 14, fontSize: 19, color: colors.text, backgroundColor: colors.card, textAlignVertical: 'top' },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontSize: 16, fontWeight: '700', color: colors.blue },
  heard: { fontSize: 16, lineHeight: 23, color: colors.body },
  list: { gap: 8 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, borderRadius: rd(14), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, minHeight: 64 },
  itemName: { fontSize: 22, fontWeight: '800', color: colors.text },
  itemQty: { fontSize: 18, color: colors.body },
  removeHit: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  speakBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 56, borderRadius: rd(14), borderWidth: 1, borderColor: colors.blueLine, backgroundColor: colors.blueSoft },
  speakText: { fontSize: 18, fontWeight: '800', color: colors.blue },
  block: { gap: 10, padding: 14, borderRadius: rd(14), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  blockTitle: { fontSize: 19, fontWeight: '800', color: colors.text },
  blockHint: { fontSize: 15, lineHeight: 21, color: colors.muted },
  photo: { width: '100%', height: 180, borderRadius: rd(12), backgroundColor: colors.field },
  rowGap: { flexDirection: 'row', gap: 10 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, padding: 12, borderRadius: rd(12), borderWidth: 1, borderColor: colors.border },
  choiceOn: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  choiceTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  question: { fontSize: 22, fontWeight: '800', color: colors.text, textAlign: 'center', marginTop: spacing.sm },
  sent: { alignItems: 'center', gap: 14, paddingVertical: spacing.lg },
  stageIcon: { width: 120, height: 120, borderRadius: 60, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  stageTitle: { fontSize: 28, fontWeight: '800', color: colors.text, textAlign: 'center' },
}));
