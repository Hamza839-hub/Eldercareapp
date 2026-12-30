import { themed } from '../theme';
import { useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { DmPerson, DmRole } from '@eldercare/shared';
import { apiCall } from '../api/client';
import { useDm } from '../state/dm';
import { findPerson } from '../lib/findPerson';
import { linkNote } from '../lib/linkNote';
import { useMobile } from '../state/AppProvider';
import { DM_ROLE_LABEL } from './DmBits';
import { colors, rd } from '../styles';

/** What the button says for someone already looked up. */
export function connectLabel(person: Pick<DmPerson, 'status' | 'direction'>): string {
  if (person.status === 'accepted') return 'Message';
  if (person.status === 'pending') return person.direction === 'incoming' ? 'Accept' : 'Requested';
  return 'Connect';
}

/**
 * One tap: opens the chat, accepts their request, or sends ours. No code and no form.
 * Returns an error to show, or '' when the tap did its job.
 */
export function useConnect() {
  const { openChat, refreshThreads } = useDm();
  const { role } = useMobile();
  return async (person: DmPerson): Promise<string> => {
    // Already open, or waiting on them: show the conversation.
    if (person.connectionId && (person.status === 'accepted' || person.direction === 'outgoing')) {
      openChat(person.connectionId);
      return '';
    }
    // Accepting shares more than a chat, so it is confirmed first.
    if (person.status === 'pending' && person.direction === 'incoming') {
      const agreed = await new Promise<boolean>((done) =>
        Alert.alert(`Accept ${person.name}?`, linkNote(role, person.role), [
          { text: 'Not now', style: 'cancel', onPress: () => done(false) },
          { text: 'Accept', onPress: () => done(true) },
        ], { cancelable: true, onDismiss: () => done(false) }),
      );
      if (!agreed) return '';
    }
    const result = await apiCall<{ connectionId: string; status: string }>('POST', '/dm/requests', { receiverId: person.id });
    if (result.error || !result.data) return result.error ?? 'Could not connect. Try again.';
    await refreshThreads();
    if (result.data.status === 'accepted') openChat(result.data.connectionId);
    return '';
  };
}

/**
 * The Connect / Message button on booking, ride and alert cards. Give the most exact id the card has:
 * personId (account), riderId, or seniorId.
 */
export function MessageButton({ personId, riderId, seniorId, role, name, onOpened }: { personId?: string; riderId?: string; seniorId?: string; role: DmRole; name?: string; onOpened?: () => void }) {
  const connect = useConnect();
  const { data, user } = useMobile();
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const press = async () => {
    setBusy(true);
    setProblem('');
    const result = await apiCall<{ people: DmPerson[] }>('GET', '/dm/people');
    const seniorName = seniorId ? data.seniors.find((item) => item.id === seniorId)?.name : undefined;
    const found = findPerson(result.data?.people ?? [], { personId, riderId, seniorId, role, name, seniorName }, user?.id);
    if (!found) {
      setBusy(false);
      return setProblem(result.error ?? `Use Find & Connect in Chat to reach this ${DM_ROLE_LABEL[role].toLowerCase()}.`);
    }
    const error = await connect(found);
    setBusy(false);
    if (error) return setProblem(error);
    if (found.status === 'accepted' || found.direction === 'incoming') onOpened?.();
    else setSent(true);
  };

  const who = name ? name.split(' ')[0] : DM_ROLE_LABEL[role].toLowerCase();
  return (
    <View>
      <TouchableOpacity style={styles.button} onPress={() => void press()} disabled={busy} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Message ${who}`}>
        <Text style={styles.buttonText}>{busy ? 'Opening…' : sent ? 'Request sent' : `Message ${who}`}</Text>
      </TouchableOpacity>
      {problem ? <Text style={styles.error} accessibilityLiveRegion="polite">{problem}</Text> : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  button: { minHeight: 48, paddingHorizontal: 16, borderRadius: rd(12), borderWidth: 1, borderColor: colors.blueLine, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  buttonText: { fontSize: 15, fontWeight: '700', color: colors.blue },
  error: { color: colors.red, fontSize: 14, marginTop: 4 },
}));
