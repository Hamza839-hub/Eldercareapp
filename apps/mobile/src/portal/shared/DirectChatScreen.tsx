import { themed } from '../../theme';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { DirectMessage, DmRole } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/AppProvider';
import { useDm } from '../../state/dm';
import { useCall } from '../../state/calls';
import { linkNote } from '../../lib/linkNote';
import { Button, Loading, StickyActionBar } from '../../components/ui';
import { ConnectionBanner, OnlineDot, RoleTag } from '../../components/DmBits';
import { colors, spacing, rd } from '../../styles';

interface Conversation {
  messages: DirectMessage[];
  status: 'pending' | 'accepted' | 'declined' | 'blocked';
  direction: 'incoming' | 'outgoing';
  other: { id: string; name: string; role: DmRole; online: boolean };
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** One direct conversation: bubbles with receipts, typing indicator, and the request controls when it is pending. */
export function DirectChatScreen({ connectionId, onBack }: { connectionId: string; onBack: () => void }) {
  const { user } = useMobile();
  const { subscribe, refreshThreads, problem: linkProblem } = useDm();
  const { startCall, phase: callPhase } = useCall();
  const [convo, setConvo] = useState<Conversation | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const logRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastTypingSent = useRef(0);
  const path = `/dm/connections/${encodeURIComponent(connectionId)}`;

  const markRead = useCallback(async () => {
    await apiCall('POST', `${path}/read`);
    void refreshThreads();
  }, [path, refreshThreads]);

  const load = useCallback(async () => {
    const result = await apiCall<Conversation>('GET', `${path}/messages`);
    if (result.error || !result.data) return setFailed(true);
    setFailed(false);
    setConvo(result.data);
    if (result.data.status === 'accepted' && result.data.messages.some((item) => item.senderId !== user?.id && !item.readAt)) void markRead();
  }, [path, user?.id, markRead]);

  useEffect(() => {
    setConvo(null);
    void load();
    return subscribe((event, payload) => {
      // The live connection came back (or the app was reopened): reload what was missed.
      if (event === 'socket:connected') return void load();
      if (event === 'dm:presence') {
        setConvo((current) => (current && current.other.id === payload?.userId ? { ...current, other: { ...current.other, online: Boolean(payload.online) } } : current));
        return;
      }
      if (payload?.connectionId !== connectionId) return;
      if (event === 'dm:typing') {
        if (payload.userId === user?.id) return;
        setTyping(Boolean(payload.typing));
        clearTimeout(typingTimer.current);
        if (payload.typing) typingTimer.current = setTimeout(() => setTyping(false), 3000);
      } else {
        if (event === 'dm:message') setTyping(false);
        void load();
      }
    });
  }, [connectionId, load, subscribe, user?.id]);

  useEffect(() => () => {
    clearTimeout(typingTimer.current);
    clearTimeout(stopTimer.current);
  }, []);

  const changeText = (value: string) => {
    setText(value);
    const now = Date.now();
    if (value && now - lastTypingSent.current > 2000) {
      lastTypingSent.current = now;
      void apiCall('POST', `${path}/typing`, { typing: true });
    }
    clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(() => {
      lastTypingSent.current = 0;
      void apiCall('POST', `${path}/typing`, { typing: false });
    }, 2500);
  };

  const send = async () => {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setProblem('');
    const result = await apiCall('POST', `${path}/messages`, { text: value });
    setSending(false);
    if (result.error) return setProblem(result.error);
    setText('');
    clearTimeout(stopTimer.current);
    lastTypingSent.current = 0;
    await load();
    void refreshThreads();
  };

  const respond = async (action: 'accept' | 'decline' | 'block') => {
    setBusy(true);
    const result = await apiCall('POST', `${path}/${action}`);
    setBusy(false);
    if (result.error) return setProblem(result.error);
    await refreshThreads();
    if (action === 'accept') await load();
    else onBack();
  };

  if (!convo) {
    return (
      <View style={styles.fill}>
        <TouchableOpacity style={styles.back} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back to chats">
          <MaterialIcons name="arrow-back" size={22} color={colors.blue} />
          <Text style={styles.backText}>Chats</Text>
        </TouchableOpacity>
        {failed ? (
          <View style={styles.pad}>
            <Text style={styles.hint}>This conversation could not be opened.</Text>
            <Button title="Try again" variant="secondary" onPress={() => void load()} />
          </View>
        ) : <Loading />}
      </View>
    );
  }

  const { other, messages, status, direction } = convo;
  const lastMine = [...messages].reverse().find((item) => item.senderId === user?.id);
  const incomingPending = status === 'pending' && direction === 'incoming';
  const outgoingPending = status === 'pending' && direction === 'outgoing';
  const open = status === 'accepted';

  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backIcon} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back to chats">
          <MaterialIcons name="arrow-back" size={24} color={colors.blue} />
        </TouchableOpacity>
        <View style={styles.grow}>
          <View style={styles.nameLine}>
            <Text style={styles.name} numberOfLines={1}>{other.name}</Text>
            <RoleTag role={other.role} />
          </View>
          <View style={styles.nameLine}>
            <OnlineDot online={other.online} />
            <Text style={styles.hint}>{other.online ? 'Online' : 'Offline'}</Text>
          </View>
        </View>
        {open ? (
          <>
            <TouchableOpacity style={[styles.backIcon, callPhase !== 'idle' && styles.sendOff]} disabled={callPhase !== 'idle'} onPress={() => void startCall({ id: other.id, name: other.name, role: other.role }, false)} accessibilityRole="button" accessibilityLabel={`Voice call ${other.name}`}>
              <MaterialIcons name="call" size={24} color={colors.blue} />
            </TouchableOpacity>
            <TouchableOpacity style={[styles.backIcon, callPhase !== 'idle' && styles.sendOff]} disabled={callPhase !== 'idle'} onPress={() => void startCall({ id: other.id, name: other.name, role: other.role }, true)} accessibilityRole="button" accessibilityLabel={`Video call ${other.name}`}>
              <MaterialIcons name="videocam" size={26} color={colors.blue} />
            </TouchableOpacity>
          </>
        ) : null}
      </View>

      <ScrollView ref={logRef} style={styles.log} contentContainerStyle={styles.logContent} onContentSizeChange={() => logRef.current?.scrollToEnd({ animated: false })}>
        {incomingPending ? <Text style={styles.hint}>{other.name.split(' ')[0]} wants to connect with you. {linkNote(user?.role, other.role)}</Text> : null}
        {messages.length === 0 && open ? <Text style={styles.hint}>You are connected. Say hello.</Text> : null}
        {messages.map((message) => {
          const mine = message.senderId === user?.id;
          const receipt = mine && message.id === lastMine?.id && open ? (message.readAt ? 'Seen' : 'Delivered') : '';
          return (
            <View key={message.id} style={[styles.row, mine && styles.rowMine]}>
              <View style={[styles.bubble, mine && styles.bubbleMine, incomingPending && styles.bubblePreview]}>
                <Text style={[styles.messageText, mine && styles.messageTextMine]}>{message.text}</Text>
                <Text style={[styles.meta, mine && styles.metaMine]}>{timeOf(message.at)}{receipt ? ` · ${receipt}` : ''}</Text>
              </View>
            </View>
          );
        })}
        {typing && open ? <Text style={styles.typing}>typing…</Text> : null}
      </ScrollView>

      {problem ? <Text style={styles.error}>{problem}</Text> : null}
      <ConnectionBanner problem={linkProblem} />

      {incomingPending ? (
        <StickyActionBar>
          <View style={styles.actions}>
            <Button title="Accept" variant="success" disabled={busy} onPress={() => void respond('accept')} />
            <Button title="Decline" variant="secondary" disabled={busy} onPress={() => void respond('decline')} />
            <Button title="Block" variant="danger" disabled={busy} onPress={() => void respond('block')} />
          </View>
        </StickyActionBar>
      ) : outgoingPending ? (
        <StickyActionBar>
          <View style={[styles.input, styles.locked]}>
            <MaterialIcons name="lock-outline" size={18} color={colors.muted} />
            <Text style={styles.hint}>Request Sent – Waiting for approval</Text>
          </View>
        </StickyActionBar>
      ) : open ? (
        <StickyActionBar>
          <View style={styles.form}>
            <TextInput
              style={[styles.input, styles.inputText]}
              value={text}
              onChangeText={changeText}
              placeholder="Write a message"
              placeholderTextColor={colors.muted}
              maxLength={500}
              accessibilityLabel="Message"
              onSubmitEditing={() => void send()}
              returnKeyType="send"
            />
            <TouchableOpacity style={[styles.send, (!text.trim() || sending) && styles.sendOff]} onPress={() => void send()} disabled={!text.trim() || sending} accessibilityRole="button" accessibilityLabel="Send">
              <MaterialIcons name="send" size={22} color={colors.onBlue} />
            </TouchableOpacity>
          </View>
        </StickyActionBar>
      ) : (
        <StickyActionBar><Text style={styles.hint}>This conversation is closed.</Text></StickyActionBar>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  grow: { flex: 1 },
  pad: { padding: spacing.md, gap: spacing.sm },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, paddingHorizontal: spacing.md },
  backText: { fontSize: 16, fontWeight: '700', color: colors.blue },
  backIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontSize: 18, fontWeight: '800', color: colors.text, flexShrink: 1 },
  hint: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  log: { flex: 1 },
  logContent: { padding: spacing.md, gap: 10 },
  row: { flexDirection: 'row' },
  rowMine: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '84%', padding: 10, borderRadius: rd(16), backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, gap: 2 },
  bubbleMine: { backgroundColor: colors.blue, borderColor: colors.blue },
  bubblePreview: { backgroundColor: colors.blueSoft, borderColor: colors.blueLine },
  messageText: { fontSize: 16, lineHeight: 22, color: colors.text },
  messageTextMine: { color: colors.onBlue },
  meta: { fontSize: 12, color: colors.muted },
  metaMine: { color: colors.onBlue + 'D9' },
  typing: { fontSize: 14, color: colors.muted, fontStyle: 'italic' },
  error: { color: colors.red, fontSize: 14, paddingHorizontal: spacing.md },
  actions: { gap: spacing.sm },
  form: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { flex: 1, minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: rd(24), paddingHorizontal: 16, backgroundColor: colors.card },
  inputText: { fontSize: 16, color: colors.text },
  locked: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.field },
  send: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.5 },
}));
