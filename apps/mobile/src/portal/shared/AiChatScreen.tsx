import { themed } from '../../theme';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { apiCall } from '../../api/client';
import { Loading, StickyActionBar } from '../../components/ui';
import { colors, spacing, rd, inkOn } from '../../styles';

interface AiMessage { id: string; from: 'user' | 'ai'; text: string; at: string }
interface PendingAction { id: string; summary: string }

export const AI_NAME = 'Gemini';
const SUGGESTIONS = ['What is happening with my errands?', 'I need milk and bread', 'Book a doctor visit for me', 'Tell my caregiver I am running late'];
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** The round Gemini badge used in the chat list and the chat header. */
export function AiBadge({ size = 46 }: { size?: number }) {
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size / 2 }]} accessibilityElementsHidden>
      <MaterialIcons name="auto-awesome" size={size * 0.5} color={inkOn(colors.purple)} />
    </View>
  );
}

/** A private one-to-one chat with the AI assistant. It knows the person's care records and remembers the conversation. */
export function AiChatScreen({ onBack }: { onBack: () => void }) {
  const [messages, setMessages] = useState<AiMessage[] | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [text, setText] = useState('');
  const [thinking, setThinking] = useState(false);
  const [problem, setProblem] = useState('');
  const [actions, setActions] = useState<PendingAction[]>([]);
  const logRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(async () => {
    const result = await apiCall<{ enabled: boolean; messages: AiMessage[] }>('GET', '/ai/messages');
    if (result.error || !result.data) {
      setMessages([]);
      return setProblem(result.error ?? 'Could not load the chat.');
    }
    setEnabled(result.data.enabled);
    setMessages(result.data.messages);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const send = async (value: string) => {
    const question = value.trim();
    if (!question || thinking) return;
    setProblem('');
    setText('');
    const draft: AiMessage = { id: `local-${Date.now()}`, from: 'user', text: question, at: new Date().toISOString() };
    setMessages((current) => [...(current ?? []), draft]);
    setThinking(true);
    setActions([]);
    const result = await apiCall<{ message: AiMessage; reply: AiMessage; pending?: PendingAction[] }>('POST', '/ai/messages', { text: question });
    setThinking(false);
    if (result.error || !result.data) {
      setMessages((current) => (current ?? []).filter((item) => item.id !== draft.id));
      setText(question);
      return setProblem(result.error ?? 'Could not send. Try again.');
    }
    const { message, reply } = result.data;
    setMessages((current) => [...(current ?? []).filter((item) => item.id !== draft.id), message, reply]);
    setActions(result.data.pending ?? []);
  };

  const decide = async (action: PendingAction, approve: boolean) => {
    setActions((current) => current.filter((item) => item.id !== action.id));
    setThinking(true);
    const result = await apiCall<{ ok: boolean; reply: AiMessage }>('POST', `/ai/actions/${encodeURIComponent(action.id)}`, { approve });
    setThinking(false);
    if (result.error || !result.data) return setProblem(result.error ?? 'Could not do that. Try again.');
    setMessages((current) => [...(current ?? []), result.data!.reply]);
  };

  const clear = () => {
    const wipe = async () => {
      await apiCall('DELETE', '/ai/messages');
      setMessages([]);
    };
    if (Platform.OS === 'web') void wipe();
    else Alert.alert('Clear this chat?', `${AI_NAME} will forget this conversation.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Clear', style: 'destructive', onPress: () => void wipe() }]);
  };

  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconHit} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back to chats">
          <MaterialIcons name="arrow-back" size={24} color={colors.blue} />
        </TouchableOpacity>
        <AiBadge size={42} />
        <View style={styles.grow}>
          <Text style={styles.name}>{AI_NAME}</Text>
          <Text style={styles.hint}>{thinking ? 'Thinking…' : 'AI assistant · private to you'}</Text>
        </View>
        {messages && messages.length > 0 ? (
          <TouchableOpacity style={styles.iconHit} onPress={clear} accessibilityRole="button" accessibilityLabel="Clear this chat">
            <MaterialIcons name="delete-outline" size={24} color={colors.muted} />
          </TouchableOpacity>
        ) : null}
      </View>

      {messages === null ? <Loading /> : (
        <ScrollView ref={logRef} style={styles.log} contentContainerStyle={styles.logContent} onContentSizeChange={() => logRef.current?.scrollToEnd({ animated: true })} keyboardShouldPersistTaps="handled">
          {messages.length === 0 ? (
            <View style={styles.welcome}>
              <AiBadge size={72} />
              <Text style={styles.welcomeTitle}>Hi, I am {AI_NAME}</Text>
              <Text style={styles.welcomeText}>Ask me about your errands, riders and budget, or anything else. This chat is only between you and me.</Text>
              {enabled ? (
                <View style={styles.chips}>
                  {SUGGESTIONS.map((item) => (
                    <TouchableOpacity key={item} style={styles.chip} onPress={() => void send(item)} accessibilityRole="button">
                      <Text style={styles.chipText}>{item}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : <Text style={styles.error}>The AI helper is not set up on this server yet.</Text>}
            </View>
          ) : null}
          {messages.map((message) => {
            const mine = message.from === 'user';
            return (
              <View key={message.id} style={[styles.row, mine && styles.rowMine]}>
                <View style={[styles.bubble, mine && styles.bubbleMine]}>
                  <Text style={[styles.messageText, mine && styles.messageTextMine]} selectable>{message.text}</Text>
                  <Text style={[styles.meta, mine && styles.metaMine]}>{timeOf(message.at)}</Text>
                </View>
              </View>
            );
          })}
          {actions.map((action) => (
            <View key={action.id} style={styles.action}>
              <Text style={styles.actionTitle}>Please confirm</Text>
              <Text style={styles.actionText}>{action.summary}</Text>
              <View style={styles.actionRow}>
                <TouchableOpacity style={[styles.actionBtn, styles.actionYes]} onPress={() => void decide(action, true)} accessibilityRole="button" accessibilityLabel={`Yes. ${action.summary}`}>
                  <Text style={styles.actionYesText}>Yes, do it</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.actionBtn} onPress={() => void decide(action, false)} accessibilityRole="button" accessibilityLabel="No">
                  <Text style={styles.actionNoText}>No</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
          {thinking ? <Text style={styles.typing} accessibilityLiveRegion="polite">{AI_NAME} is typing…</Text> : null}
        </ScrollView>
      )}

      {problem ? <Text style={[styles.error, styles.errorPad]}>{problem}</Text> : null}
      <StickyActionBar>
        <View style={styles.form}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder={`Ask ${AI_NAME}`}
            placeholderTextColor={colors.muted}
            maxLength={500}
            accessibilityLabel="Message to Gemini"
            onSubmitEditing={() => void send(text)}
            returnKeyType="send"
            editable={enabled}
          />
          <TouchableOpacity style={[styles.send, (!text.trim() || thinking || !enabled) && styles.sendOff]} onPress={() => void send(text)} disabled={!text.trim() || thinking || !enabled} accessibilityRole="button" accessibilityLabel="Send">
            <MaterialIcons name="send" size={22} color={colors.onBlue} />
          </TouchableOpacity>
        </View>
      </StickyActionBar>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  grow: { flex: 1 },
  badge: { backgroundColor: colors.purple, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border },
  iconHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 18, fontWeight: '800', color: colors.text },
  hint: { fontSize: 14, color: colors.muted },
  log: { flex: 1 },
  logContent: { padding: spacing.md, gap: 10, flexGrow: 1 },
  welcome: { alignItems: 'center', gap: 10, paddingVertical: spacing.lg },
  welcomeTitle: { fontSize: 22, fontWeight: '800', color: colors.text },
  welcomeText: { fontSize: 16, lineHeight: 23, color: colors.body, textAlign: 'center', maxWidth: 320 },
  chips: { gap: 8, alignSelf: 'stretch', marginTop: spacing.sm },
  chip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderRadius: rd(14), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  chipText: { fontSize: 16, fontWeight: '600', color: colors.blue },
  row: { flexDirection: 'row' },
  rowMine: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '86%', padding: 12, borderRadius: rd(16), backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, gap: 4 },
  bubbleMine: { backgroundColor: colors.blue, borderColor: colors.blue },
  messageText: { fontSize: 17, lineHeight: 24, color: colors.text },
  messageTextMine: { color: colors.onBlue },
  meta: { fontSize: 12, color: colors.muted },
  metaMine: { color: colors.onBlue + 'D9' },
  action: { gap: 8, padding: 14, borderRadius: rd(16), borderWidth: 2, borderColor: colors.blue, backgroundColor: colors.blueSoft },
  actionTitle: { fontSize: 14, fontWeight: '800', color: colors.blue, textTransform: 'uppercase' },
  actionText: { fontSize: 18, lineHeight: 25, fontWeight: '700', color: colors.text },
  actionRow: { flexDirection: 'row', gap: 10 },
  actionBtn: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: rd(14), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  actionYes: { backgroundColor: colors.green, borderColor: colors.green },
  actionYesText: { fontSize: 18, fontWeight: '800', color: inkOn(colors.green) },
  actionNoText: { fontSize: 18, fontWeight: '800', color: colors.text },
  typing: { fontSize: 15, color: colors.muted, fontStyle: 'italic' },
  error: { color: colors.red, fontSize: 15, textAlign: 'center' },
  errorPad: { paddingHorizontal: spacing.md },
  form: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { flex: 1, minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: rd(24), paddingHorizontal: 16, backgroundColor: colors.card, fontSize: 16, color: colors.text },
  send: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.5 },
}));
