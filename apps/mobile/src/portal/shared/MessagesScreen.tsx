import { themed } from '../../theme';
import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { DmPerson, DmThread } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useDm } from '../../state/dm';
import { Avatar, Button, Card, EmptyState, Screen } from '../../components/ui';
import { OnlineDot, RoleTag, shortTime } from '../../components/DmBits';
import { RequestModal } from '../../components/MessageButton';
import { colors, radius, spacing, rd } from '../../styles';
import { ChatScreen } from './ChatScreen';
import { DirectChatScreen } from './DirectChatScreen';
import { AI_NAME, AiBadge, AiChatScreen } from './AiChatScreen';

const initials = (name: string) => name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();

function ThreadRow({ thread, onPress, note }: { thread: DmThread; onPress: () => void; note?: string }) {
  const preview = note ?? (thread.lastMessage ? `${thread.lastMessage.fromMe ? 'You: ' : ''}${thread.lastMessage.text}` : 'No messages yet');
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

/** The Chat tab: pinned care team chat, direct chats and the requests inbox. */
export function MessagesScreen() {
  const { chats, requests, sent, pendingRequestCount, activeConnectionId, openChat, closeChat } = useDm();
  const [tab, setTab] = useState<'chats' | 'unread' | 'requests'>('chats');
  const [team, setTeam] = useState(false);
  const [ai, setAi] = useState(false);
  const [picker, setPicker] = useState(false);
  const [people, setPeople] = useState<DmPerson[] | null>(null);
  const [target, setTarget] = useState<DmPerson | null>(null);
  const [error, setError] = useState('');

  if (activeConnectionId) return <DirectChatScreen connectionId={activeConnectionId} onBack={closeChat} />;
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

  const openPicker = async () => {
    setPicker(true);
    setPeople(null);
    setError('');
    const result = await apiCall<{ people: DmPerson[] }>('GET', '/dm/people');
    if (result.error) setError(result.error);
    setPeople(result.data?.people ?? []);
  };

  const choose = (person: DmPerson) => {
    setPicker(false);
    if (person.connectionId) {
      if (person.status === 'accepted') openChat(person.connectionId);
      else setTab('requests');
    } else {
      setTarget(person);
    }
  };

  return (
    <Screen title="Chat" subtitle="Your care team and direct messages" headerRight={<Button title="New message" variant="secondary" onPress={() => void openPicker()} />}>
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
            <Card><EmptyState icon="chat-bubble-outline" title="No direct chats yet" hint="Tap New message to write to someone on your care team." /></Card>
          ) : (
            <Card style={styles.card}>
              {(tab === 'unread' ? chats.filter((thread) => thread.unread > 0) : chats).map((thread) => <ThreadRow key={thread.connectionId} thread={thread} onPress={() => openChat(thread.connectionId)} />)}
            </Card>
          )}
        </>
      ) : (
        <>
          {requests.length === 0 && sent.length === 0 ? <Card><EmptyState icon="mark-email-unread" title="No requests" hint="When someone on your team wants to chat, it shows here." /></Card> : null}
          {requests.length > 0 ? (
            <>
              <Text style={styles.section}>Wants to chat with you</Text>
              <Card style={styles.card}>
                {requests.map((thread) => <ThreadRow key={thread.connectionId} thread={thread} onPress={() => openChat(thread.connectionId)} />)}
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

      <Modal visible={picker} animationType="slide" transparent onRequestClose={() => setPicker(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>New message</Text>
            <ScrollView style={styles.sheetList}>
              {people === null ? <Text style={styles.preview}>Loading your care team…</Text> : null}
              {error ? <Text style={styles.errorText}>{error}</Text> : null}
              {people && people.length === 0 && !error ? <Text style={styles.preview}>No one on your care team can be messaged yet.</Text> : null}
              {people?.map((person) => (
                <TouchableOpacity key={person.id} style={styles.row} onPress={() => choose(person)} activeOpacity={0.7} accessibilityRole="button">
                  <View>
                    <Avatar initials={initials(person.name)} photo={person.photo} size={42} />
                    <View style={styles.dotPos}><OnlineDot online={person.online} /></View>
                  </View>
                  <View style={styles.grow}>
                    <View style={styles.nameLine}>
                      <Text style={styles.name} numberOfLines={1}>{person.name}</Text>
                      <RoleTag role={person.role} />
                    </View>
                    <Text style={styles.preview} numberOfLines={1}>
                      {person.status === 'pending' ? 'Request pending' : person.status === 'accepted' ? 'Open chat' : person.context ?? ''}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <Button title="Close" variant="ghost" onPress={() => setPicker(false)} />
          </View>
        </View>
      </Modal>
      <RequestModal person={target} onClose={() => setTarget(null)} />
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
  backdrop: { flex: 1, backgroundColor: 'rgba(16,42,67,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: rd(20), borderTopRightRadius: rd(20), padding: 20, gap: 8 },
  sheetList: { maxHeight: 380 },
  sheetTitle: { fontSize: 19, fontWeight: '800', color: colors.text },
  errorText: { color: colors.red, fontSize: 14 },
}));
