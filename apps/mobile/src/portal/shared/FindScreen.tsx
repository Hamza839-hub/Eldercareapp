import { themed } from '../../theme';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { DmPerson, DmRole } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/AppProvider';
import { useDm } from '../../state/dm';
import { Avatar, Button, Card, EmptyState, Field, Loading, Screen } from '../../components/ui';
import { ConnectionBanner, DM_ROLE_LABEL, OnlineDot, RoleTag } from '../../components/DmBits';
import { connectLabel, useConnect } from '../../components/MessageButton';
import { colors, radius, spacing } from '../../styles';

const ROLES: DmRole[] = ['senior', 'caregiver', 'rider'];
const initials = (name: string) => name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();

/** Your own city or area, so people can find you. Shown to the other roles; nothing more exact is. */
function MyArea() {
  const { user } = useMobile();
  const [saved, setSaved] = useState(user?.city ?? '');
  const [city, setCity] = useState(saved);
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState('');

  const save = async () => {
    const result = await apiCall<{ user: { city?: string } }>('PUT', '/auth/me/city', { city });
    if (result.error) return setProblem(result.error);
    if (user) user.city = result.data?.user.city;
    setSaved(result.data?.user.city ?? '');
    setProblem('');
    setEditing(false);
  };

  if (!editing) {
    return (
      <TouchableOpacity style={styles.area} onPress={() => { setCity(saved); setEditing(true); }} accessibilityRole="button">
        <MaterialIcons name="place" size={20} color={colors.blue} />
        <Text style={styles.areaText}>{saved ? `Your area: ${saved}` : 'Add your city so people can find you'}</Text>
        <Text style={styles.link}>{saved ? 'Change' : 'Add'}</Text>
      </TouchableOpacity>
    );
  }
  return (
    <Card>
      <Field label="Your city or area" value={city} onChange={setCity} placeholder="For example, Gulberg, Lahore" />
      {problem ? <Text style={styles.error}>{problem}</Text> : null}
      <Button title="Save area" onPress={() => void save()} />
      <Button title="Cancel" variant="ghost" onPress={() => setEditing(false)} />
    </Card>
  );
}

function PersonRow({ person, first: top, onChanged }: { person: DmPerson; first: boolean; onChanged: () => Promise<void> }) {
  const { user, role, refresh } = useMobile();
  const connect = useConnect();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const first = person.name.split(' ')[0];

  const press = async () => {
    setBusy(true);
    setProblem(await connect(person));
    await onChanged();
    setBusy(false);
  };

  const careTeam = async (add: boolean) => {
    setBusy(true);
    const result = await apiCall(add ? 'POST' : 'DELETE', `/dm/connections/${person.connectionId}/care-team`);
    setProblem(result.error ?? '');
    await refresh();
    await onChanged();
    setBusy(false);
  };

  const askCareTeam = () =>
    person.onMyCareTeam
      ? Alert.alert('Take off your care team?', `${person.name} will no longer see your health records or approve your requests. You can still chat.`, [
          { text: 'Keep', style: 'cancel' },
          { text: 'Remove', style: 'destructive', onPress: () => void careTeam(false) },
        ])
      : Alert.alert('Add to your care team?', `${person.name} will see your health records and location, and can approve and pay for your requests. Only add someone you know and trust.`, [
          { text: 'Not now', style: 'cancel' },
          { text: 'Add', onPress: () => void careTeam(true) },
        ]);

  const label = connectLabel(person);
  const where = [person.context ?? person.city ?? 'Area not given', person.riderCleared === false ? 'Not yet cleared' : ''].filter(Boolean).join(' · ');
  return (
    <View style={[styles.person, !top && styles.personRule]}>
      <View style={styles.row}>
        <View>
          <Avatar initials={initials(person.name)} photo={person.photo} size={46} />
          <View style={styles.dotPos}><OnlineDot online={person.online} /></View>
        </View>
        <View style={styles.grow}>
          <Text style={styles.name} numberOfLines={1}>{person.name}</Text>
          <View style={styles.meta}>
            <RoleTag role={person.role} />
            <Text style={styles.where} numberOfLines={2}>{where}</Text>
          </View>
        </View>
        <TouchableOpacity
          style={[styles.action, (label === 'Connect' || label === 'Accept') && styles.actionSolid, busy && styles.off]}
          onPress={() => void press()}
          disabled={busy || !user}
          accessibilityRole="button"
          accessibilityLabel={`${label} ${person.name}`}
        >
          <Text style={[styles.actionText, (label === 'Connect' || label === 'Accept') && styles.actionTextSolid]}>{label}</Text>
        </TouchableOpacity>
      </View>
      {role === 'senior' && person.role === 'caregiver' && person.status === 'accepted' ? (
        <TouchableOpacity style={styles.team} onPress={askCareTeam} disabled={busy} accessibilityRole="button">
          <MaterialIcons name={person.onMyCareTeam ? 'verified-user' : 'person-add'} size={18} color={colors.blue} />
          <Text style={styles.link}>{person.onMyCareTeam ? 'On your care team · Remove' : `Add ${first} to my care team`}</Text>
        </TouchableOpacity>
      ) : null}
      {problem ? <Text style={styles.error} accessibilityLiveRegion="polite">{problem}</Text> : null}
    </View>
  );
}

/** Find & Connect: browse the other roles by name, area and who is online, and connect in one tap. */
export function FindScreen({ onBack }: { onBack: () => void }) {
  const { role } = useMobile();
  const { chats, requests, sent, problem: linkProblem } = useDm();
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [only, setOnly] = useState<DmRole | ''>('');
  const [online, setOnline] = useState(false);
  const [people, setPeople] = useState<DmPerson[] | null>(null);
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState('');
  const latest = useRef(0);

  const load = useCallback(async () => {
    const mine = (latest.current += 1);
    const query = `q=${encodeURIComponent(name.trim())}&city=${encodeURIComponent(city.trim())}&role=${only}${online ? '&online=1' : ''}`;
    const result = await apiCall<{ people: DmPerson[]; more: boolean }>('GET', `/dm/directory?${query}`);
    // A slower, older search must not overwrite a newer one.
    if (mine !== latest.current) return;
    setProblem(result.error ?? '');
    setPeople(result.data?.people ?? []);
    setMore(Boolean(result.data?.more));
  }, [name, city, only, online]);

  // Waits for a pause in typing. Also reloads when a request is sent, answered or received.
  const connections = `${chats.length}:${requests.length}:${sent.length}`;
  useEffect(() => {
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load, connections]);

  const others = ROLES.filter((item) => item !== role);
  const chip = (label: string, selected: boolean, onPress: () => void) => (
    <TouchableOpacity key={label} style={[styles.chip, selected && styles.chipOn]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }}>
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Screen
      title="Find & Connect"
      subtitle={`${others.map((item) => `${DM_ROLE_LABEL[item]}s`).join(' and ')} you can reach`}
      onRefresh={load}
      headerRight={<Button title="Back" variant="ghost" onPress={onBack} />}
    >
      <ConnectionBanner problem={linkProblem} />
      <MyArea />
      <Field label="Name" value={name} onChange={setName} placeholder="Search by name" />
      <Field label="City or area" value={city} onChange={setCity} placeholder="Any area" />
      <View style={styles.chips}>
        {chip('Everyone', only === '', () => setOnly(''))}
        {others.map((item) => chip(`${DM_ROLE_LABEL[item]}s`, only === item, () => setOnly(item)))}
        {chip('Online now', online, () => setOnline((value) => !value))}
      </View>
      <Text style={styles.linkHint}>Once a request is accepted you share a care team: health details, errands and alerts. Only connect with people you trust.</Text>
      {problem ? (
        <Card>
          <Text style={styles.error}>{problem}</Text>
          <Button title="Try again" variant="secondary" onPress={() => void load()} />
        </Card>
      ) : people === null ? (
        <Loading label="Searching…" />
      ) : people.length === 0 ? (
        <Card><EmptyState icon="person-search" title="No one matches" hint="Try a shorter name, another area, or turn off Online now." /></Card>
      ) : (
        <Card style={styles.list}>
          {people.map((person, index) => <PersonRow key={person.id} person={person} first={index === 0} onChanged={load} />)}
        </Card>
      )}
      {more ? <Text style={styles.where}>Showing the first 50. Search by name or area to narrow it.</Text> : null}
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  linkHint: { fontSize: 13, lineHeight: 18, color: colors.muted },
  area: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, marginBottom: spacing.sm },
  areaText: { flex: 1, fontSize: 15, color: colors.body },
  link: { fontSize: 15, fontWeight: '700', color: colors.blue },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  chip: { minHeight: 48, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  chipText: { fontSize: 15, fontWeight: '700', color: colors.blue },
  chipTextOn: { color: colors.onBlue },
  list: { padding: 0 },
  person: { paddingHorizontal: 14, paddingVertical: 12 },
  personRule: { borderTopWidth: 1, borderTopColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1 },
  dotPos: { position: 'absolute', right: -1, bottom: -1 },
  name: { fontSize: 16, fontWeight: '800', color: colors.text },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  where: { flexShrink: 1, fontSize: 14, color: colors.muted },
  action: { minHeight: 48, minWidth: 92, paddingHorizontal: 14, borderRadius: radius.button, borderWidth: 1, borderColor: colors.blueLine, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  actionSolid: { backgroundColor: colors.blue, borderColor: colors.blue },
  actionText: { fontSize: 15, fontWeight: '700', color: colors.blue },
  actionTextSolid: { color: colors.onBlue },
  off: { opacity: 0.5 },
  team: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, marginLeft: 58 },
  error: { color: colors.red, fontSize: 14, marginTop: 4 },
}));
