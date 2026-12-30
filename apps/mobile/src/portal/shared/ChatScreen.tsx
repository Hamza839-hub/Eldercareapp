import { themed } from '../../theme';
import { showOnMap } from '../../components/PlaceMap';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { ChatMessage } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/AppProvider';
import { Button, Screen } from '../../components/ui';
import { currentFix } from '../../state/location';
import { colors, rd } from '../../styles';

const POLL_MS = 2500;
type Person = { name: string; role: ChatMessage['senderRole'] };
const ROLE_LABEL: Record<ChatMessage['senderRole'], string> = { caregiver: 'Caregiver', senior: 'Senior', rider: 'Rider', assistant: 'Assistant' };
const ROLE_TINT: Record<ChatMessage['senderRole'], { bg: string; fg: string }> = themed(() => ({
  caregiver: { bg: colors.blueSoft, fg: colors.blue },
  senior: { bg: colors.greenSoft, fg: colors.greenInk },
  rider: { bg: colors.purpleSoft, fg: colors.purpleInk },
  assistant: { bg: colors.neutralSoft, fg: colors.body },
}));
const ASK = [
  { label: 'Where is my rider?', text: '@assistant status' },
  { label: 'How much will it cost?', text: '@assistant cost' },
  { label: 'How does the PIN work?', text: '@assistant pin' },
];

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/**
 * The care chat for one senior: caregivers, the senior and their riders in one thread, plus an assistant that
 * answers from the real errand records when asked. Checks for new messages every few seconds while open.
 */
export function ChatScreen() {
  const { data, user, role, activeSeniorId, refresh } = useMobile();
  const [picked, setPicked] = useState('');
  const seniorId = role === 'rider' ? picked || data.seniors[0]?.id || '' : activeSeniorId;
  const senior = data.seniors.find((item) => item.id === seniorId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const logRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const lastId = useRef('');

  const load = useCallback(
    async (full: boolean) => {
      if (!seniorId) return;
      const after = full ? '' : lastId.current;
      const result = await apiCall<{ messages: ChatMessage[]; people: Person[] }>('GET', `/chat/${encodeURIComponent(seniorId)}/messages${after ? `?after=${encodeURIComponent(after)}` : ''}`);
      if (result.error || !result.data) return;
      setPeople(result.data.people);
      const incoming = result.data.messages;
      if (full) setMessages(incoming);
      else if (incoming.length > 0) setMessages((current) => [...current, ...incoming.filter((item) => !current.some((known) => known.id === item.id))]);
      if (incoming.length > 0) lastId.current = incoming[incoming.length - 1]!.id;
    },
    [seniorId],
  );

  useEffect(() => {
    lastId.current = '';
    setMessages([]);
    void load(true);
    let tick = 0;
    const timer = setInterval(() => {
      void load(false);
      tick += 1;
      if (tick % 2 === 0) void refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load, refresh]);

  const send = async (body: string) => {
    const value = body.trim();
    if (!value || sending || !seniorId) return;
    setSending(true);
    setProblem('');
    const result = await apiCall('POST', `/chat/${encodeURIComponent(seniorId)}/messages`, { text: value });
    setSending(false);
    if (result.error) return setProblem(result.error);
    setText('');
    await load(false);
  };

  const sharePin = async (requestId: string) => {
    const result = await apiCall('POST', `/chat/${encodeURIComponent(seniorId)}/share-pin`, { requestId });
    if (result.error) return setProblem(result.error);
    await load(false);
  };

  const shareHere = async () => {
    setProblem('');
    try {
      const point = await currentFix();
      const result = await apiCall('POST', `/chat/${encodeURIComponent(seniorId)}/share-location`, point);
      if (result.error) return setProblem(result.error);
      await load(false);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not share your location');
    }
  };

  const atDoor = role === 'rider' ? [] : data.requests.filter((item) => item.seniorId === seniorId && item.status === 'RECEIPT_PENDING_VERIFY' && item.riderId);
  const riderName = (id?: string) => data.riders.find((item) => item.id === id)?.name ?? 'The rider';

  if (!seniorId) {
    return (
      <Screen title="Chat" subtitle="Talk with your care team">
        <Text style={styles.hint}>{role === 'rider' ? 'The team chat opens once you are on a job. Use Find & Connect to message someone now.' : 'Chat opens once a senior is linked to your account.'}</Text>
      </Screen>
    );
  }

  return (
    <Screen title="Chat" subtitle={senior ? `Care team for ${senior.name}` : 'Care team'} scroll={false}>
      <KeyboardAvoidingView style={styles.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {role === 'rider' && data.seniors.length > 1 ? (
          <View style={styles.pickRow}>
            {data.seniors.map((item) => (
              <TouchableOpacity key={item.id} style={[styles.chip, item.id === seniorId && styles.chipOn]} onPress={() => setPicked(item.id)} accessibilityRole="button">
                <Text style={[styles.chipText, item.id === seniorId && styles.chipTextOn]}>{item.name.split(' ')[0]}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        <View style={styles.people} accessibilityLabel="Who is in this chat">
          {[...people, { name: 'ElderCare Assistant', role: 'assistant' as const }].map((person) => (
            <View key={`${person.role}:${person.name}`} style={[styles.personChip, { backgroundColor: ROLE_TINT[person.role].bg }]}>
              <Text style={[styles.personName, { color: ROLE_TINT[person.role].fg }]}>
                {person.name.split(' ')[0]}
                <Text style={styles.personRole}> {ROLE_LABEL[person.role]}{person.name === user?.name ? ' (you)' : ''}</Text>
              </Text>
            </View>
          ))}
        </View>

        {atDoor.map((request) => (
          <View key={request.id} style={styles.door}>
            <MaterialIcons name="vpn-key" size={18} color={colors.amberInk} />
            <Text style={styles.doorText}>
              <Text style={styles.strong}>{riderName(request.riderId)}</Text> is at the door for “{request.title}”.
            </Text>
            <Button title="Share PIN" onPress={() => void sharePin(request.id)} />
          </View>
        ))}

        <ScrollView ref={logRef} style={styles.log} contentContainerStyle={styles.logContent} onContentSizeChange={() => logRef.current?.scrollToEnd({ animated: false })}>
          {messages.length === 0 ? <Text style={styles.hint}>No messages yet. Say hello, or ask the assistant where a rider is.</Text> : null}
          {messages.map((message) => {
            const mine = message.senderId === user?.id;
            const assistant = message.senderRole === 'assistant';
            const pin = message.kind === 'pin';
            return (
              <View key={message.id} style={[styles.row, mine && styles.rowMine]}>
                <View style={[styles.bubble, { backgroundColor: ROLE_TINT[message.senderRole].bg }, mine && styles.bubbleMine, assistant && styles.bubbleAssistant, pin && styles.bubblePin]}>
                  <Text style={[styles.meta, mine && !pin && styles.metaMine]}>
                    <Text style={styles.strong}>{mine ? 'You' : message.senderName}</Text> · {ROLE_LABEL[message.senderRole]} · {timeOf(message.at)}
                  </Text>
                  {message.photo ? <Image source={{ uri: message.photo }} style={{ width: 220, height: 220, borderRadius: 8 }} resizeMode="contain" accessibilityLabel="Receipt photo" /> : null}
                  {message.kind === 'location' && message.location ? (
                    <TouchableOpacity
                      style={styles.place}
                      onPress={() => showOnMap({ lat: message.location!.lat, lng: message.location!.lng, label: 'Shared location' })}
                      accessibilityRole="link"
                      accessibilityLabel="Open the shared location in Maps"
                    >
                      <MaterialIcons name="place" size={20} color={mine ? colors.onBlue : colors.blue} />
                      <View>
                        <Text style={[styles.messageText, mine && styles.messageTextMine, styles.strong]}>Shared a location</Text>
                        <Text style={[styles.meta, mine && styles.metaMine]}>
                          {message.location.lat.toFixed(4)}, {message.location.lng.toFixed(4)} · Open in Maps
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ) : (
                    <Text style={[styles.messageText, mine && styles.messageTextMine, pin && styles.messageTextPin]}>{message.text}</Text>
                  )}
                </View>
              </View>
            );
          })}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.askRow} contentContainerStyle={styles.askContent}>
          {ASK.map((item) => (
            <TouchableOpacity key={item.text} style={styles.chip} onPress={() => void send(item.text)} accessibilityRole="button">
              <Text style={styles.chipText}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        {problem ? <Text style={styles.error}>{problem}</Text> : null}
        <View style={styles.form}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder="Write a message"
            placeholderTextColor={colors.muted}
            maxLength={500}
            accessibilityLabel="Message"
            onSubmitEditing={() => void send(text)}
            returnKeyType="send"
          />
          <TouchableOpacity style={styles.locate} onPress={() => void shareHere()} accessibilityRole="button" accessibilityLabel="Share my location">
            <MaterialIcons name="place" size={22} color={colors.blue} />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.send, (!text.trim() || sending) && styles.sendOff]} onPress={() => void send(text)} disabled={!text.trim() || sending} accessibilityRole="button" accessibilityLabel="Send">
            <MaterialIcons name="send" size={22} color={colors.onBlue} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  body: { flex: 1, gap: 8 },
  hint: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  strong: { fontWeight: '800' },
  pickRow: { flexDirection: 'row', gap: 8 },
  people: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  personChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: rd(999) },
  personName: { fontSize: 13, fontWeight: '800' },
  personRole: { fontSize: 12, fontWeight: '600' },
  log: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: rd(14), backgroundColor: colors.card },
  logContent: { padding: 12, gap: 10 },
  row: { flexDirection: 'row' },
  rowMine: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '84%', padding: 10, borderRadius: rd(16), backgroundColor: colors.blueSoft, gap: 2 },
  bubbleMine: { backgroundColor: colors.blue },
  bubbleAssistant: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  bubblePin: { backgroundColor: colors.amberSoft, borderWidth: 1, borderColor: colors.amberLine },
  meta: { fontSize: 12, color: colors.muted },
  metaMine: { color: colors.onBlue + 'D9' },
  messageText: { fontSize: 16, lineHeight: 22, color: colors.text },
  messageTextMine: { color: colors.onBlue },
  messageTextPin: { fontWeight: '800', color: colors.amberInk },
  askRow: { flexGrow: 0 },
  askContent: { gap: 8, paddingVertical: 2 },
  chip: { minHeight: 44, paddingHorizontal: 16, borderRadius: rd(22), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  chipText: { fontSize: 15, fontWeight: '700', color: colors.blue },
  chipTextOn: { color: colors.onBlue },
  form: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { flex: 1, minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: rd(24), paddingHorizontal: 16, fontSize: 16, backgroundColor: colors.card, color: colors.text },
  send: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.5 },
  locate: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  place: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  door: { gap: 8, padding: 12, borderRadius: rd(12), borderWidth: 1, borderColor: colors.amberLine, backgroundColor: colors.amberSoft },
  doorText: { fontSize: 15, lineHeight: 21, color: colors.amberInk },
  error: { color: colors.red, fontSize: 14 },
}));
