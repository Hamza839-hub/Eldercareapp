import { themed } from '../../theme';
import { useEffect, useState } from 'react';
import { Alert, Linking, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { apiCall } from '../../api/client';
import { EmergencyCardModal } from '../shared/EmergencyCardModal';
import type { DmPerson } from '@eldercare/shared';
import { useMobile } from '../../state/AppProvider';
import { useCall } from '../../state/calls';
import { OnlineDot } from '../../components/DmBits';
import { MessageButton } from '../../components/MessageButton';
import { useDm } from '../../state/dm';
import { VoiceOrderModal } from '../../components/VoiceOrderModal';
import { Badge, Button, Card, EmptyState, Field, MenuRow, Screen, SectionTitle } from '../../components/ui';
import { colors, rd, inkOn } from '../../styles';
import { RiderUpdate, SosRiderLine } from '../shared/RiderUpdate';
import { LiveCard } from '../shared/LiveScreen';
import { SendToPicker, type SendTo } from '../../components/SendToPicker';
import { PaymentChoice, type Payment } from '../../components/PaymentChoice';
import { stageOf } from '../../components/BillCard';

type Tile = 'errand' | 'bill' | 'call' | 'sos' | null;

/** What the senior is told after pressing SOS. The caregiver answers it, so nothing more is promised. */
function riderLine(name?: string, eta?: number): string {
  if (!name) return 'Your caregiver has been alerted and will answer. If you need help right now, call someone below or call 911.';
  return `${name} is on the way · ETA ${eta ?? '?'} min.`;
}

/** Opens the phone's dialler with the number. Only the senior taps this, so nothing is dialled in the background. */
function dial(phone: string): void {
  const number = phone.replace(/[^+0-9]/g, '');
  if (!number) {
    Alert.alert('No number', 'This contact has no phone number on file.');
    return;
  }
  void Linking.openURL(`tel:${number}`).catch(() => Alert.alert('Cannot place the call', `Dial ${phone} from your phone.`));
}

/** One call button per family member or caregiver, or a note when none are on file. */
function CallButtons({ contacts }: { contacts: { id: string; name: string; phone: string; primary?: boolean }[] }) {
  if (contacts.length === 0) {
    return <Text style={styles.hint}>No family or caregiver contacts are on file yet. Ask your caregiver to add them.</Text>;
  }
  return (
    <>
      {contacts.map((contact) => (
        <Button
          key={contact.id}
          title={`Call ${contact.name}${contact.primary ? ' (primary)' : ''}`}
          variant="secondary"
          onPress={() => dial(contact.phone)}
        />
      ))}
    </>
  );
}

/** People on the care team who can be called inside the app, with a voice and a video button each. */
function CareTeamCalls({ onStarted }: { onStarted: () => void }) {
  const { startCall, phase } = useCall();
  const [people, setPeople] = useState<DmPerson[] | null>(null);
  useEffect(() => {
    let live = true;
    void apiCall<{ people: DmPerson[] }>('GET', '/dm/people').then((result) => { if (live) setPeople((result.data?.people ?? []).filter((item) => item.canCall)); });
    return () => { live = false; };
  }, []);
  if (!people || people.length === 0) return null;
  const begin = (person: DmPerson, video: boolean) => {
    onStarted();
    void startCall({ id: person.id, name: person.name, role: person.role }, video);
  };
  return (
    <>
      <Text style={styles.strong}>Call in the app</Text>
      {people.map((person) => (
        <Card key={person.id}>
          <View style={styles.rowBetween}>
            <View style={{ flexShrink: 1 }}>
              <Text style={styles.strong}>{person.name}</Text>
              {person.context ? <Text style={styles.hint}>{person.context}</Text> : null}
            </View>
            <OnlineDot online={person.online} />
          </View>
          <Button title={`Call ${person.name.split(' ')[0]}`} disabled={phase !== 'idle'} onPress={() => begin(person, false)} />
          <Button title="Video call" variant="secondary" disabled={phase !== 'idle'} onPress={() => begin(person, true)} />
        </Card>
      ))}
    </>
  );
}

export function SeniorHomeScreen({ onNavigate, onSignOut }: { onNavigate?: (screen: string) => void; onSignOut?: () => void }) {
  const { data, call, refresh, activeSeniorId } = useMobile();
  const { openFind } = useDm();
  const [tile, setTile] = useState<Tile>(null);
  const [voiceOrder, setVoiceOrder] = useState(false);
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [sos, setSos] = useState<{ id: string; riderName?: string; etaMinutes?: number; reason?: string } | null>(null);
  const [idOpen, setIdOpen] = useState(false);
  const [sendTo, setSendTo] = useState<SendTo | null>(null);
  const [payment, setPayment] = useState<Payment>('cod');
  const [checkedIn, setCheckedIn] = useState(false);
  const senior = data.seniors.find((item) => item.id === activeSeniorId);

  // Tells the family the senior is up and about. The server records it as a sensor reading from this phone.
  const checkIn = async () => {
    if (!senior) return;
    const result = await apiCall('POST', '/monitoring/sensors', { seniorId: senior.id, kind: 'wake-up', detail: 'Checked in from the phone' });
    if (result.error) return Alert.alert('Check-in not sent', result.error);
    setCheckedIn(true);
    await refresh();
  };
  const sosIncident = data.incidents.find((item) => item.id === sos?.id);
  if (!senior) {
    return (
      <Screen title="Hello" subtitle="Your profile">
        <Card>
          <Text style={styles.hint}>Your profile is being set up. Pull to refresh, or sign in again if this persists.</Text>
        </Card>
      </Screen>
    );
  }

  // Grocery estimates come from the server's price list. A bill's amount is the one the senior enters.
  const createRequest = async (type: 'grocery' | 'bill', title: string, billAmount?: number) => {
    const result = await apiCall('POST', '/concierge/requests', {
      title, payment, description: note, seniorId: senior.id, type,
      ...(billAmount !== undefined ? { estimatedAmount: billAmount } : {}),
      ...(sendTo ? { sentTo: sendTo } : {}),
    });
    if (result.error) return Alert.alert('Request not sent', result.error);
    await refresh();
    setNote('');
    setAmount('');
    setSendTo(null);
    setTile(null);
    setPayment('cod');
  };

  /** The phone places the call itself, and only after the senior confirms. */
  const call911 = () =>
    Alert.alert('Call 911 now?', 'Your phone will dial emergency services.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Call 911', style: 'destructive', onPress: () => void Linking.openURL('tel:911') },
    ]);

  const triggerSos = async (reason = 'Emergency SOS') => {
    const result = await call<{ id: string; riderName?: string; etaMinutes?: number; reason?: string }>(
      'POST',
      '/sos/trigger',
      { seniorId: senior.id, type: 'active', reason, autoRider: false },
    );
    if (!result) {
      Alert.alert('SOS not sent', 'Check your connection and try again, or call 911 now.');
      return;
    }
    setSos(result);
    setTile(null);
  };

  const resolveSos = () => {
    if (!sos) return;
    void call('POST', `/sos/${sos.id}/resolve`, undefined, (draft) => {
      const incident = draft.incidents.find((item) => item.id === sos.id);
      if (incident) { incident.status = 'RESOLVED_SAFE'; incident.resolvedAt = 'Just now'; }
    });
    setSos(null);
  };

  return (
    <Screen title={`Hello, ${senior.name.split(' ')[0]}`} subtitle="What can we help you with today?">
      <Text style={styles.greeting}>Tap a big button to get started.</Text>
      <View style={styles.tileGrid}>
        <Tile color={colors.blue} icon="shopping-cart" title="Errand or food" hint="Speak or photograph a list" onPress={() => setVoiceOrder(true)} />
        <Tile color={colors.caregiver} icon="receipt" title="Pay a bill" hint="Photograph your bill" onPress={() => setTile('bill')} />
        <Tile color={colors.senior} icon="call" title="Call my people" hint="Family and caregivers" onPress={() => setTile('call')} />
        <Tile color={colors.red} icon="warning" title="Emergency SOS" hint="Alerts your caregiver" onPress={() => void triggerSos('Emergency SOS')} />
      </View>

      <MenuRow icon="person-search" label="Find & Connect" hint="Caregivers and riders you can message" onPress={openFind} />

      <LiveCard seniorId={senior.id} />

      <Card>
        <Text style={styles.strong}>{checkedIn ? 'Thank you, your family knows you are up.' : 'Good morning?'}</Text>
        <Text style={styles.hint}>Let your family know you are up and well. It shows in their activity feed.</Text>
        <View style={styles.row}>
          <Button title={checkedIn ? 'Checked in' : 'I am up'} variant={checkedIn ? 'secondary' : 'success'} disabled={checkedIn} onPress={() => void checkIn()} />
          <Button title="My medical ID" variant="secondary" onPress={() => setIdOpen(true)} />
        </View>
      </Card>
      <EmergencyCardModal visible={idOpen} seniorId={senior.id} onClose={() => setIdOpen(false)} />

      {sos ? (
        <Card>
          <Badge label="Your caregiver has been alerted" tone="red" />
          <Text style={styles.strong}>{sos.id} · {sos.reason}</Text>
          <Text style={styles.hint}>
            {riderLine(sosIncident?.riderName ?? sos.riderName, sosIncident?.etaMinutes ?? sos.etaMinutes)}
            Your caregiver has your location.
          </Text>
          <Text style={styles.hint}>Call someone you trust now, while help is on the way:</Text>
          <CallButtons contacts={senior.emergencyContacts} />
          <Button title="I'm safe" variant="success" onPress={resolveSos} />
          <Button title="Call 911 now" variant="emergency" onPress={call911} />
        </Card>
      ) : null}

      {onNavigate ? <MenuRow icon="monitor" label="My wellbeing" hint="Sensors, check-ins and alerts" onPress={() => onNavigate('wellbeing')} /> : null}
      {onSignOut ? <MenuRow icon="logout" label="Sign out" hint="Return to the sign-in screen" tone="red" onPress={onSignOut} /> : null}

      <VoiceOrderModal visible={voiceOrder} seniorId={senior.id} onClose={() => setVoiceOrder(false)} onClassic={() => { setVoiceOrder(false); setTile('errand'); }} />

      <Modal visible={tile !== null} animationType="fade" transparent onRequestClose={() => setTile(null)}>
        <View style={styles.backdrop}>
          <View style={styles.modal}>
            <TouchableOpacity style={styles.close} onPress={() => setTile(null)}>
              <MaterialIcons name="close" size={20} color={colors.muted} />
            </TouchableOpacity>

            {tile === 'errand' && (
              <>
                <Text style={styles.modalTitle}>Request errand or food</Text>
                <Text style={styles.hint}>Voice and photo requests are not connected yet. Type what you need.</Text>
                <Field label="Or type what you need" value={note} onChange={setNote} multiline placeholder="Milk, eggs, bread and medicine" />
                <SendToPicker seniorId={senior.id} value={sendTo} onChange={setSendTo} direct />
                <PaymentChoice value={payment} onChange={setPayment} />
                <Button title="Send request" onPress={() => void createRequest('grocery', 'Grocery & pharmacy errand')} />
              </>
            )}

            {tile === 'bill' && (
              <>
                <Text style={styles.modalTitle}>Utility bill payment</Text>
                <Field label="What is the bill for?" value={note} onChange={setNote} placeholder="Electricity, water, phone…" />
                <Field label="Amount due" value={amount} onChange={setAmount} numeric placeholder="0.00" />
                <SendToPicker seniorId={senior.id} value={sendTo} onChange={setSendTo} />
                <PaymentChoice value={payment} onChange={setPayment} />
                <Button title="Send request" onPress={() => amount && void createRequest('bill', note.trim() || 'Bill payment', Number(amount))} />
              </>
            )}

            {tile === 'call' && (
              <>
                <Text style={styles.modalTitle}>Call family & caregivers</Text>
                <CareTeamCalls onStarted={() => setTile(null)} />
                {senior.emergencyContacts.length > 0 ? <Text style={styles.strong}>Call by phone</Text> : null}
                {senior.emergencyContacts.map((contact) => (
                  <Card key={contact.id}>
                    <View style={styles.rowBetween}>
                      <View>
                        <Text style={styles.strong}>{contact.name}</Text>
                        <Text style={styles.hint}>{contact.relation} · {contact.phone}</Text>
                      </View>
                      {contact.primary ? <Badge label="primary" tone="blue" /> : null}
                    </View>
                    <Button title={`Call ${contact.name}`} onPress={() => dial(contact.phone)} />
                  </Card>
                ))}
                {senior.emergencyContacts.length === 0 ? (
                  <Text style={styles.hint}>No family or caregiver contacts are on file yet. Ask your caregiver to add them.</Text>
                ) : null}
                <Button title="Close" variant="secondary" onPress={() => setTile(null)} />
              </>
            )}
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function Tile({ color, icon, title, hint, onPress }: {
  color: string;
  icon: 'shopping-cart' | 'receipt' | 'call' | 'warning';
  title: string;
  hint: string;
  onPress: () => void;
}) {
  // The SOS tile always uses the deep emergency red, so white text stays readable in every look.
  const fill = color === colors.red ? colors.sos : color;
  const ink = color === colors.red ? '#FFFFFF' : inkOn(fill);
  return (
    <TouchableOpacity style={[styles.tile, { backgroundColor: fill }]} onPress={onPress}>
      <MaterialIcons name={icon} size={30} color={ink} />
      <View>
        <Text style={[styles.tileTitle, { color: ink }]} numberOfLines={1}>{title}</Text>
        <Text style={[styles.tileHint, { color: ink }]} numberOfLines={1}>{hint}</Text>
      </View>
    </TouchableOpacity>
  );
}

export function SeniorActivityScreen() {
  const { data, refresh } = useMobile();
  const requests = data.requests.slice(0, 6);

  const withdraw = (id: string, title: string) =>
    Alert.alert('Cancel this request?', `“${title}” will be withdrawn before anyone pays for it.`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel request',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            const result = await apiCall('POST', `/concierge/requests/${id}/cancel`, {});
            if (result.error) return Alert.alert('Not canceled', result.error);
            await refresh();
          })(),
      },
    ]);
  return (
    <Screen title="My requests" subtitle="Errands, bills and rides in progress">
      {requests.map((request) => (
        <Card key={request.id}>
          <View style={styles.rowBetween}>
            <Text style={styles.strong}>{request.title}</Text>
            <Badge label={stageOf(request)} tone={request.status === 'CLOSED_COMPLETED' ? 'green' : 'blue'} />
          </View>
          <Text style={styles.hint}>{request.id} · {request.createdAt}{request.estimatedAmount > 0 ? ` · $${request.estimatedAmount.toFixed(2)}` : ''}</Text>
          <RiderUpdate request={request} canDecide={false} />
          {request.sentTo?.role === 'caregiver' ? <MessageButton role="caregiver" personId={request.sentTo.accountId} name={request.sentTo.name} /> : null}
          {request.riderId ? <MessageButton role="rider" riderId={request.riderId} /> : null}
          {request.status === 'DRAFT_PENDING_APPROVAL' ? (
            <>
              <Text style={styles.hint}>Waiting for your caregiver to approve.</Text>
              <Button title="Cancel request" variant="danger" onPress={() => withdraw(request.id, request.title)} />
            </>
          ) : null}
        </Card>
      ))}
      {requests.length === 0 ? <Card><EmptyState icon="receipt-long" title="No requests yet" hint="Use Home to ask for an errand, food or a bill payment." /></Card> : null}
    </Screen>
  );
}

export function SeniorSosScreen() {
  const { data, call, activeSeniorId } = useMobile();
  const [reason, setReason] = useState('I feel unwell');
  const [sos, setSos] = useState<{ id: string; riderName?: string; etaMinutes?: number } | null>(null);
  const reasons = ['I feel unwell', 'I have fallen', 'Medicine problem', 'Cannot breathe'];
  const incident = data.incidents.find((item) => item.id === sos?.id);

  const senior = data.seniors.find((item) => item.id === activeSeniorId);

  const trigger = async () => {
    if (!senior) return;
    const result = await call<{ id: string; riderName?: string; etaMinutes?: number }>(
      'POST',
      '/sos/trigger',
      { seniorId: senior.id, type: 'active', reason, autoRider: false },
    );
    if (!result) {
      Alert.alert('SOS not sent', 'Check your connection and try again, or call 911 now.');
      return;
    }
    setSos(result);
  };

  return (
    <Screen title="Emergency SOS" subtitle="One tap alerts your caregiver">
      <Card>
        <MaterialIcons name="warning" size={52} color={colors.red} />
        <Text style={styles.strong}>Tell us what is wrong</Text>
        <Text style={styles.hint}>In any health problem or emergency, tap a reason then send. Your caregiver is alerted instantly.</Text>
        <View style={styles.row}>
          {reasons.map((item) => (
            <TouchableOpacity
              key={item}
              onPress={() => setReason(item)}
              style={[styles.reasonChip, reason === item && styles.reasonChipActive]}
            >
              <Text style={[styles.hint, reason === item && styles.reasonChipText]}>{item}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Button title="SEND SOS" variant="emergency" onPress={() => void trigger()} />
      </Card>

      {sos ? (
        <Card>
          <Badge label="Caregiver alerted" tone="green" />
          <Text style={styles.strong}>{sos.id} · {reason}</Text>
          <Text style={styles.hint}>
            {riderLine(incident?.riderName ?? sos.riderName, incident?.etaMinutes ?? sos.etaMinutes)}
          </Text>
          {incident ? <SosRiderLine incident={incident} /> : null}
          <Text style={styles.hint}>Call someone you trust now, while help is on the way:</Text>
          <CallButtons contacts={senior?.emergencyContacts ?? []} />
        </Card>
      ) : null}

      <SectionTitle title="What happens next" />
      <Card>
        <Text style={styles.hint}>1. Your caregiver gets an alert on their phone straight away</Text>
        <Text style={styles.hint}>2. They tell you they are on their way, and check on you</Text>
        <Text style={styles.hint}>3. If nobody answers, your emergency contacts are called in turn</Text>
        <Text style={styles.hint}>4. In a real emergency, always call 911 first</Text>
      </Card>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  greeting: { fontSize: 18, color: colors.body, marginBottom: 16 },
  tileGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { width: '48%', height: 110, borderRadius: rd(16), paddingHorizontal: 14, paddingVertical: 12, justifyContent: 'space-between' },
  tileTitle: { color: '#fff', fontSize: 17, fontWeight: '800', lineHeight: 21 },
  tileHint: { color: '#ffffff', fontSize: 13, marginTop: 1 },
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'center', padding: 18 },
  modal: { backgroundColor: colors.card, borderRadius: rd(16), padding: 18, maxHeight: '85%' },
  close: { alignSelf: 'flex-end' },
  modalTitle: { fontSize: 22, fontWeight: '800', color: colors.text, marginBottom: 12 },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 12 },
  reasonChip: { paddingVertical: 11, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: rd(999), backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  reasonChipActive: { borderColor: colors.red, backgroundColor: colors.redSoft },
  reasonChipText: { color: colors.red, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  strong: { fontSize: 19, fontWeight: '800', color: colors.text },
  hint: { fontSize: 16, lineHeight: 23, color: colors.body, marginTop: 4 },
}));
