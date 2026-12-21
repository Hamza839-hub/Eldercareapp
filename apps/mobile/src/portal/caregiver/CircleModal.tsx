import { themed } from '../../theme';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/AppProvider';
import { Badge, Button, Card, Field } from '../../components/ui';
import { colors, rd } from '../../styles';

interface Member {
  id: string;
  name: string;
  email: string;
  circleRole: string | null;
  isBackupSos: boolean;
}

interface TeamRider {
  id: string;
  name: string;
  phone: string;
  status: string;
  rating: number;
  jobsCompleted: number;
}

interface CirclesResponse {
  circles: Array<{ seniorId: string; seniorName: string; myRole: string | null; members: Member[] }>;
}

const ROLE_LABEL: Record<string, string> = {
  primary: 'Primary caregiver',
  approver: 'Approver',
  active_caregiver: 'Active caregiver',
  family: 'Family observer',
  provider: 'Provider',
  senior: 'Senior',
};

/** Who is in a senior's care circle: backup SOS contacts, removal, and joining another circle with an invite code. */
export function CircleModal({
  visible,
  seniorId,
  seniorName,
  onClose,
}: {
  visible: boolean;
  seniorId: string;
  seniorName: string;
  onClose: () => void;
}) {
  const { refresh } = useMobile();
  const [members, setMembers] = useState<Member[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [teamRiders, setTeamRiders] = useState<TeamRider[]>([]);
  const [riderCode, setRiderCode] = useState('');

  const loadRiders = useCallback(async () => {
    const result = await apiCall<{ riders: TeamRider[] }>('GET', `/family-circles/riders?seniorId=${encodeURIComponent(seniorId)}`);
    if (!result.error) setTeamRiders(result.data?.riders ?? []);
  }, [seniorId]);

  const makeRiderCode = async () => {
    const result = await apiCall<{ code: string }>('POST', '/family-circles/rider-invite', { seniorId });
    if (result.error) return Alert.alert('No code made', result.error);
    setRiderCode(result.data?.code ?? '');
  };

  const removeRider = (rider: TeamRider) =>
    Alert.alert('Take off the team?', `${rider.name} will stop getting ${seniorName}’s errands and alerts.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            const result = await apiCall('DELETE', `/family-circles/riders/${rider.id}?seniorId=${encodeURIComponent(seniorId)}`);
            if (result.error) return Alert.alert('Not removed', result.error);
            await loadRiders();
          })(),
      },
    ]);

  const load = useCallback(async () => {
    const result = await apiCall<CirclesResponse>('GET', '/family-circles/circles');
    const circle = result.data?.circles.find((item) => item.seniorId === seniorId);
    setMembers(circle?.members ?? []);
    setCanManage(Boolean(circle && circle.members.length > 0));
  }, [seniorId]);

  useEffect(() => {
    if (visible) {
      void load();
      void loadRiders();
      setRiderCode('');
      // Someone can join while this is open, so the lists refresh on their own.
      const timer = setInterval(() => { void load(); void loadRiders(); }, 8000);
      return () => clearInterval(timer);
    }
  }, [visible, load, loadRiders]);

  const toggleBackup = async (member: Member) => {
    const result = await apiCall('POST', `/family-circles/members/${member.id}/backup`, { seniorId, isBackupSos: !member.isBackupSos });
    if (result.error) return Alert.alert('Not changed', result.error);
    await load();
  };

  const remove = (member: Member) =>
    Alert.alert('Remove from circle?', `${member.name} will lose access to ${seniorName}’s care.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            const result = await apiCall('DELETE', `/family-circles/members/${member.id}?seniorId=${encodeURIComponent(seniorId)}`);
            if (result.error) return Alert.alert('Not removed', result.error);
            await load();
          })(),
      },
    ]);

  const join = async () => {
    if (!code.trim()) return setProblem('Enter the invite code.');
    setBusy(true);
    setProblem('');
    setNotice('');
    const result = await apiCall('POST', '/family-circles/join', { code: code.trim() });
    setBusy(false);
    if (result.error) return setProblem(result.error);
    setCode('');
    setNotice('You joined the circle. Its senior now appears in your profiles.');
    await refresh();
    await load();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Care circle</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel="Close">
              <MaterialIcons name="close" size={22} color={colors.muted} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>Members for {seniorName}</Text>
            {!canManage ? <Text style={styles.hint}>Only the primary caregiver can see and manage the member list.</Text> : null}
            {members.map((member) => (
              <Card key={member.id}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.strong}>{member.name}</Text>
                    <Text style={styles.hint}>{member.email}</Text>
                  </View>
                  <Badge label={ROLE_LABEL[member.circleRole ?? ''] ?? 'Member'} tone="blue" />
                </View>
                {member.circleRole && member.circleRole !== 'primary' && member.circleRole !== 'senior' ? (
                  <View style={styles.row}>
                    <Button title={member.isBackupSos ? 'Remove as SOS backup' : 'Make SOS backup'} variant="secondary" onPress={() => void toggleBackup(member)} />
                    <Button title="Remove" variant="danger" onPress={() => remove(member)} />
                  </View>
                ) : null}
              </Card>
            ))}

            <Text style={styles.label}>Riders on the team</Text>
            {teamRiders.length === 0 ? <Text style={styles.hint}>No riders yet. Make a rider code and give it to a rider you trust.</Text> : null}
            {teamRiders.map((rider) => (
              <Card key={rider.id}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.strong}>{rider.name}</Text>
                    <Text style={styles.hint}>{rider.jobsCompleted} jobs{rider.rating ? ` · rated ${rider.rating.toFixed(1)}` : ''}</Text>
                  </View>
                  <Badge label={rider.status === 'on_job' ? 'On a job' : rider.status === 'online' ? 'Online' : 'Offline'} tone={rider.status === 'offline' ? 'neutral' : 'green'} />
                </View>
                <View style={styles.row}>
                  {rider.phone ? <Button title="Call" variant="secondary" onPress={() => void Linking.openURL(`tel:${rider.phone.replace(/[^+0-9]/g, '')}`)} /> : null}
                  <Button title="Remove" variant="danger" onPress={() => removeRider(rider)} />
                </View>
              </Card>
            ))}
            <Button title="Make a rider code" variant="secondary" onPress={() => void makeRiderCode()} />
            {riderCode ? <Text style={styles.strong}>Rider code: {riderCode} (valid for 7 days). The rider enters it in their app.</Text> : null}

            <Text style={styles.label}>Join another circle</Text>
            <Text style={styles.hint}>Got an invite code from a family member? Enter it to join their senior’s care circle.</Text>
            <Field label="Invite code" value={code} onChange={(value) => setCode(value.toUpperCase())} placeholder="ABCD-2345" />
            {problem ? <Text style={styles.error}>{problem}</Text> : null}
            {notice ? <Text style={styles.hint}>{notice}</Text> : null}
            <Button title={busy ? 'Joining…' : 'Join circle'} onPress={() => void join()} disabled={busy} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: rd(22), borderTopRightRadius: rd(22), maxHeight: '92%', padding: 20, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '800', color: colors.text, flex: 1 },
  body: { gap: 12, paddingBottom: 24 },
  label: { fontSize: 13, fontWeight: '700', color: colors.text, marginTop: 4 },
  strong: { fontSize: 15, fontWeight: '700', color: colors.text },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  error: { color: colors.red, fontSize: 13, lineHeight: 19 },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
}));
