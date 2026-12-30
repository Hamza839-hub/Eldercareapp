import { themed } from '../../theme';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { DmThread } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useDm } from '../../state/dm';
import { useMobile } from '../../state/AppProvider';
import { linkNote } from '../../lib/linkNote';
import { Avatar, Button, Card, EmptyState, Screen } from '../../components/ui';
import { ConnectionBanner, OnlineDot, RoleTag, shortTime } from '../../components/DmBits';
import { FindScreen } from './FindScreen';
import { colors, radius, spacing, rd } from '../../styles';
import { ChatScreen } from './ChatScreen';
import { DirectChatScreen } from './DirectChatScreen';
import { AI_NAME, AiBadge, AiChatScreen } from './AiChatScreen';

const initials = (name: string) => name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();

function ThreadRow({ thread, onPress, note }: { thread: DmThread; onPress: () => void; note?: string }) {
  const preview = note ?? (thread.lastMessage ? `${thread.lastMessage.fromMe ? 'You: ' : ''}${thread.lastMessage.text}` : 'Connected · say hello');
  return (
    <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={onPress} accessibilityRole="button" accessibilityLabel={`Chat with ${thread.other.name}`}>
      <View>
        <Avatar initials={initials(thread.other.name)} photo={thread.other.photo} size={46} />
        <View style={styles.dotPos}><OnlineDot online={thread.other.online} /></View>
      </View>
      <View style={styles.grow}>
        <View style={styles.nameLine}>
          <Text style={styles.name} numberOfLines={1}>{thread.other.name}</Text>
          <RoleTag role={thread.other.role} />
        </View>
        <Text style={[styles.preview, thread.unread > 0 && styles.previewUnread]} numberOfLines={1}>{preview}</Text>
      </View>
      <View style={styles.side}>
        {thread.lastMessage ? <Text style={styles.time}>{shortTime(thread.lastMessage.at)}</Text> : null}
        {thread.unread > 0 ? <View style={styles.count}><Text style={styles.countText}>{thread.unread}</Text></View> : null}
      </View>
    </TouchableOpacity>
  );
}

/** A request waiting for an answer, with the answer right on the row. */
function RequestRow({ thread, onOpen, onAccepted }: { thread: DmThread; onOpen: () => void; onAccepted: () => void }) {
  const { refreshThreads } = useDm();
  const { role } = useMobile();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const respond = async (action: 'accept' | 'decline') => {
    setBusy(true);
    const result = await apiCall('POST', `/dm/connections/${thread.connectionId}/${action}`);
    setError(result.error ?? '');
    await refreshThreads();
    setBusy(false);
    if (!result.error && action === 'accept') onAccepted();
  };
  return (
    <View>
      <ThreadRow thread={thread} note={thread.lastMessage?.text ?? 'Wants to connect'} onPress={onOpen} />
      <Text style={[styles.preview, styles.answers]}>{linkNote(role, thread.other.role)}</Text>
      <View style={styles.answers}>
        <View style={styles.grow}><Button title="Accept" variant="success" disabled={busy} onPress={() => void respond('accept')} /></View>
        <View style={styles.grow}><Button title="Decline" variant="secondary" disabled={busy} onPress={() => void respond('decline')} /></View>
      </View>
      {error ? <Text style={[styles.errorText, styles.answers]}>{error}</Text> : null}
    </View>
  );
}

/** The Chat tab: pinned care team chat, direct chats, the requests inbox and Find & Connect. */
export function MessagesScreen() {
  const { chats, requests, sent, pendingRequestCount, activeConnectionId, openChat, closeChat, finding, openFind, closeFind, problem, reconnect } = useDm();
  const [tab, setTab] = useState<'chats' | 'unread' | 'requests'>('chats');
  const [team, setTeam] = useState(false);
  const [ai, setAi] = useState(false);

  if (activeConnectionId) return <DirectChatScreen connectionId={activeConnectionId} onBack={closeChat} />;
  if (finding) return <FindScreen onBack={closeFind} />;
  if (ai) return <AiChatScreen onBack={() => setAi(false)} />;
  if (team) {
    return (
      <View style={styles.fill}>
        <TouchableOpacity style={styles.back} onPress={() => setTeam(false)} accessibilityRole="button" accessibilityLabel="Back to chats">
          <MaterialIcons name="arrow-back" size={22} color={colors.blue} />
          <Text style={styles.backText}>Chats</Text>
        </TouchableOpacity>
        <ChatScreen />
      </View>
    );
  }

  return (
    <Screen title="Chat" subtitle="Your care team and direct messages" onRefresh={reconnect} headerRight={<Button title="Find & Connect" variant="secondary" onPress={openFind} />}>
      <ConnectionBanner problem={problem} />
      <View style={styles.pills}>
        <TouchableOpacity style={[styles.pill, tab === 'chats' && styles.pillOn]} onPress={() => setTab('chats')} accessibilityRole="button" accessibilityState={{ selected: tab === 'chats' }}>
          <Text style={[styles.pillText, tab === 'chats' && styles.pillTextOn]}>Chats</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.pill, tab === 'unread' && styles.pillOn]} onPress={() => setTab('unread')} accessibilityRole="button" accessibilityState={{ selected: tab === 'unread' }}>
          <Text style={[styles.pillText, tab === 'unread' && styles.pillTextOn]}>Unread</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.pill, tab === 'requests' && styles.pillOn, pendingRequestCount > 0 && tab !== 'requests' && styles.pillAlert]}
          onPress={() => setTab('requests')}
          accessibilityRole="button"
          accessibilityState={{ selected: tab === 'requests' }}
        >
          <Text style={[styles.pillText, tab === 'requests' && styles.pillTextOn, pendingRequestCount > 0 && tab !== 'requests' && styles.pillTextAlert]}>
            Requests{pendingRequestCount > 0 ? ` (${pendingRequestCount})` : ''}
          </Text>
        </TouchableOpacity>
      </View>

      {tab === 'chats' || tab === 'unread' ? (
        <>
          {tab === 'chats' ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pinnedWrap} contentContainerStyle={styles.pinned}>
              <TouchableOpacity style={styles.pin} onPress={() => setTeam(true)} accessibilityRole="button" accessibilityLabel="Care team chat">
                <View style={styles.pinTeam}><MaterialIcons name="groups" size={26} color={colors.onBlue} /></View>
                <Text style={styles.pinName} numberOfLines={1}>Care team</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.pin} onPress={() => setAi(true)} accessibilityRole="button" accessibilityLabel={`Chat with ${AI_NAME}, the AI assistant`}>
                <AiBadge size={56} />
                <Text style={styles.pinName} numberOfLines={1}>{AI_NAME}</Text>
              </TouchableOpacity>
              {chats.slice(0, 8).map((thread) => (
                <TouchableOpacity key={thread.connectionId} style={styles.pin} onPress={() => openChat(thread.connectionId)} accessibilityRole="button" accessibilityLabel={`Chat with ${thread.other.name}`}>
                  <View>
                    <Avatar initials={initials(thread.other.name)} photo={thread.other.photo} size={56} />
                    <View style={styles.dotPos}><OnlineDot online={thread.other.online} /></View>
                  </View>
                  <Text style={styles.pinName} numberOfLines={1}>{thread.other.name.split(' ')[0]}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}
          <Card style={styles.card}>
            <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={() => setTeam(true)} accessibilityRole="button" accessibilityLabel="Open the care team chat">
              <View style={styles.teamIcon}><MaterialIcons name="groups" size={26} color={colors.blue} /></View>
              <View style={styles.grow}>
                <View style={styles.nameLine}>
                  <MaterialIcons name="push-pin" size={14} color={colors.muted} />
                  <Text style={styles.name}>Care team</Text>
                </View>
                <Text style={styles.preview}>Everyone together, plus the assistant</Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color={colors.muted} />
            </TouchableOpacity>
            <View style={styles.divider} />
            <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={() => setAi(true)} accessibilityRole="button" accessibilityLabel={`Open chat with ${AI_NAME}, the AI assistant`}>
              <AiBadge />
              <View style={styles.grow}>
                <View style={styles.nameLine}>
                  <Text style={styles.name}>{AI_NAME}</Text>
                  <View style={styles.aiTag}><Text style={styles.aiTagText}>AI</Text></View>
                </View>
                <Text style={styles.preview} numberOfLines={1}>Ask me anything · private to you</Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color={colors.muted} />
            </TouchableOpacity>
          </Card>
          {chats.length === 0 ? (
            <Card><EmptyState icon="chat-bubble-outline" title="No direct chats yet" hint="Find a person and connect. The chat opens when they accept." actionTitle="Find & Connect" onAction={openFind} /></Card>
          ) : (
            <Card style={styles.card}>
              {(tab === 'unread' ? chats.filter((thread) => thread.unread > 0) : chats).map((thread) => <ThreadRow key={thread.connectionId} thread={thread} onPress={() => openChat(thread.connectionId)} />)}
            </Card>
          )}
        </>
      ) : (
        <>
          {requests.length === 0 && sent.length === 0 ? <Card><EmptyState icon="mark-email-unread" title="No requests" hint="When someone wants to connect with you, it shows here." /></Card> : null}
          {requests.length > 0 ? (
            <>
              <Text style={styles.section}>Wants to connect with you</Text>
              <Card style={styles.card}>
                {requests.map((thread) => <RequestRow key={thread.connectionId} thread={thread} onOpen={() => openChat(thread.connectionId)} onAccepted={() => setTab('chats')} />)}
              </Card>
            </>
          ) : null}
          {sent.length > 0 ? (
            <>
              <Text style={styles.section}>Sent</Text>
              <Card style={styles.card}>
                {sent.map((thread) => <ThreadRow key={thread.connectionId} thread={thread} note="Request Sent – Waiting for approval" onPress={() => openChat(thread.connectionId)} />)}
              </Card>
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  pinnedWrap: { flexGrow: 0, marginBottom: spacing.md },
  pinned: { gap: 14, paddingVertical: spacing.xs, paddingRight: spacing.md },
  pin: { width: 64, alignItems: 'center', gap: 4 },
  pinTeam: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  pinName: { fontSize: 12, fontWeight: '700', color: colors.body },
  fill: { flex: 1, backgroundColor: colors.bg },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, paddingHorizontal: spacing.md },
  backText: { fontSize: 16, fontWeight: '700', color: colors.blue },
  grow: { flex: 1 },
  card: { padding: 0, marginBottom: spacing.md },
  pills: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs, marginBottom: spacing.md },
  pill: { minHeight: 44, paddingHorizontal: 18, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  pillOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  pillAlert: { backgroundColor: colors.redSoft, borderColor: colors.redLine },
  pillText: { fontSize: 15, fontWeight: '700', color: colors.blue },
  pillTextOn: { color: colors.onBlue },
  pillTextAlert: { color: colors.red },
  section: { fontSize: 13, fontWeight: '800', color: colors.muted, textTransform: 'uppercase', marginTop: spacing.sm, marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 64 },
  dotPos: { position: 'absolute', right: -1, bottom: -1 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontSize: 16, fontWeight: '800', color: colors.text, flexShrink: 1 },
  preview: { fontSize: 14, color: colors.muted, marginTop: 2 },
  previewUnread: { color: colors.text, fontWeight: '700' },
  side: { alignItems: 'flex-end', gap: 6 },
  time: { fontSize: 12, color: colors.muted },
  count: { minWidth: 22, height: 22, borderRadius: rd(11), paddingHorizontal: 6, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  countText: { color: colors.onBlue, fontSize: 12, fontWeight: '800' },
  divider: { height: 1, backgroundColor: colors.border, marginLeft: 72 },
  aiTag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: rd(999), backgroundColor: colors.purpleSoft },
  aiTagText: { fontSize: 12, fontWeight: '800', color: colors.purpleInk },
  teamIcon: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  answers: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: 14, paddingBottom: 12 },
  errorText: { color: colors.red, fontSize: 14 },
}));
