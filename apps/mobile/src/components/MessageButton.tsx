import { themed } from '../theme';
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import type { DmPerson, DmRole } from '@eldercare/shared';
import { apiCall } from '../api/client';
import { useDm } from '../state/dm';
import { useMobile } from '../state/AppProvider';
import { Button } from './ui';
import { RoleTag } from './DmBits';
import { colors } from '../styles';

/** Asks for the first message and sends a chat request. Used by the Message button and the new-message picker. */
export function RequestModal({ person, onClose }: { person: DmPerson | null; onClose: () => void }) {
  const { openChat, refreshThreads } = useDm();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const close = () => {
    setText('');
    setError('');
    setSent(false);
    onClose();
  };

  const send = async () => {
    if (!person || !text.trim() || busy) return;
    setBusy(true);
    setError('');
    const result = await apiCall<{ connectionId: string; status: string }>('POST', '/dm/requests', { receiverId: person.id, text: text.trim() });
    setBusy(false);
    if (result.error || !result.data) return setError(result.error ?? 'Could not send. Try again.');
    await refreshThreads();
    if (result.data.status === 'accepted') {
      close();
      openChat(result.data.connectionId);
    } else {
      setSent(true);
    }
  };

  return (
    <Modal visible={person !== null} animationType="slide" transparent onRequestClose={close}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.sheet}>
          {person ? (
            <>
              <View style={styles.head}>
                <Text style={styles.title}>Message {person.name.split(' ')[0]}</Text>
                <RoleTag role={person.role} />
              </View>
              {sent ? (
                <>
                  <Text style={styles.hint}>Request Sent – Waiting for approval. {person.name.split(' ')[0]} will see your message and can accept to start chatting.</Text>
                  <Button title="Done" onPress={close} />
                </>
              ) : (
                <>
                  <Text style={styles.hint}>Your first message is sent with the request.</Text>
                  <TextInput style={styles.input} value={text} onChangeText={setText} placeholder="Write your first message" placeholderTextColor={colors.muted} multiline maxLength={500} accessibilityLabel="First message" />
                  {error ? <Text style={styles.error}>{error}</Text> : null}
                  <Button title={busy ? 'Sending…' : 'Send request'} disabled={busy || !text.trim()} onPress={() => void send()} />
                  <TouchableOpacity style={styles.cancel} onPress={close} accessibilityRole="button"><Text style={styles.cancelText}>Cancel</Text></TouchableOpacity>
                </>
              )}
            </>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * A small secondary button that starts or opens a direct chat with someone on the care team.
 * Give personId when the account id is known; otherwise the person is found by role (and name, and senior) in the care team list.
 */
export function MessageButton({ personId, seniorId, role, name, onOpened }: { personId?: string; seniorId?: string; role: DmRole; name?: string; onOpened?: () => void }) {
  const { openChat } = useDm();
  const { data, user } = useMobile();
  const [target, setTarget] = useState<DmPerson | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const press = async () => {
    setBusy(true);
    setProblem('');
    const result = await apiCall<{ people: DmPerson[] }>('GET', '/dm/people');
    setBusy(false);
    const people = result.data?.people ?? [];
    const seniorName = seniorId ? data.seniors.find((item) => item.id === seniorId)?.name : undefined;
    const first = (value: string) => value.trim().toLowerCase().split(' ')[0];
    let found = personId ? people.find((item) => item.id === personId) : undefined;
    if (!found && name) found = people.find((item) => item.role === role && first(item.name) === first(name));
    if (!found) {
      const ofRole = people.filter((item) => item.role === role && item.id !== user?.id);
      found = (seniorName ? ofRole.find((item) => item.context?.includes(seniorName)) : undefined) ?? ofRole[0];
    }
    if (!found) return setProblem(result.error ?? 'This person is not on your care team yet.');
    if (found.connectionId && found.status === 'accepted') {
      onOpened?.();
      return openChat(found.connectionId);
    }
    if (found.connectionId) return setProblem('Request Sent – Waiting for approval');
    setTarget(found);
  };

  return (
    <View>
      <TouchableOpacity style={styles.button} onPress={() => void press()} disabled={busy} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Message">
        <Text style={styles.buttonText}>{busy ? 'Opening…' : 'Message'}</Text>
      </TouchableOpacity>
      {problem ? <Text style={styles.error}>{problem}</Text> : null}
      <RequestModal person={target} onClose={() => { setTarget(null); onOpened?.(); }} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  button: { minHeight: 44, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.blueLine, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 15, fontWeight: '700', color: colors.blue },
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 19, fontWeight: '800', color: colors.text },
  hint: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  input: { minHeight: 90, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, fontSize: 16, color: colors.text, backgroundColor: colors.field, textAlignVertical: 'top' },
  error: { color: colors.red, fontSize: 14, marginTop: 4 },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  cancelText: { color: colors.blue, fontWeight: '700', fontSize: 15 },
}));
