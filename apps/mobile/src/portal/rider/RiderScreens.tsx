import { themed } from '../../theme';
import { useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { apiCall } from '../../api/client';
import { Alert, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { ConciergeRequest } from '@eldercare/shared';
import type { Rider } from '@eldercare/shared';
import { TileMap } from '../../components/TileMap';
import { SlideToConfirm } from '../../components/SlideToConfirm';
import { useMobile, useRiderId } from '../../state/AppProvider';
import { Avatar, Badge, Button, Card, EmptyState, Field, Screen, SectionTitle, StatRow, StickyActionBar } from '../../components/ui';
import { colors, rd } from '../../styles';
import { distanceKm, openDirections, useLatestFix } from '../../state/location';
import { Reach } from './Reach';
import { MessageButton } from '../../components/MessageButton';
import { BillCard, stageOf } from '../../components/BillCard';
import { useDm } from '../../state/dm';
import { CallButton } from '../../components/CallButton';



/** Shown until an administrator has created this rider's profile. Keeps screens simple. */
const NO_RIDER: Rider = {
  id: '',
  name: 'Rider',
  initials: 'R',
  phone: '',
  status: 'offline',
  clearanceLimit: 0,
  clearanceStatus: 'pending',
  rating: 0,
  jobsCompleted: 0,
  lat: 0,
  lng: 0,
};


/** What each kind of job asks of the rider, in plain words. */
const KIND = {
  errand: { place: 'the store', receipt: 'Receipt total (USD)', save: 'Save receipt', how: 'Buy the items, then send the price with a photo of the receipt.' },
  grocery: { place: 'the store', receipt: 'Receipt total (USD)', save: 'Save receipt', how: 'Buy the groceries or medicines, then send the price with a photo of the receipt.' },
  bill: { place: 'the payment counter', receipt: 'Amount paid, from the stamped PAID receipt (USD)', save: 'Save paid receipt', how: 'Pay the bill at the bank or municipal counter from your cash float, then photograph the stamped PAID receipt.' },
  ride: { place: 'the pickup point', receipt: 'Trip cost, if any (USD)', save: 'Save trip cost', how: 'Escort the senior to the appointment and back, or drop off what was asked.' },
} as const;

const JOB_STATUS: Record<string, string> = {
  RIDER_ASSIGNED: 'On the way',
  FULFILLMENT_IN_PROGRESS: 'Shopping',
  RECEIPT_PENDING_VERIFY: 'At the door',
  PAYMENT_CAPTURING: 'Finishing up',
  CLOSED_COMPLETED: 'Done',
  CANCELED_REFUNDED: 'Canceled',
  DRAFT_PENDING_APPROVAL: 'Waiting for approval',
  HOLD_AUTHORIZED: 'Approved',
};

export function RiderJobsScreen() {
  const RIDER_ID = useRiderId();
  const { data, call } = useMobile();
  const [selected, setSelected] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [receipt, setReceipt] = useState('');
  const [vendor, setVendor] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState('');
  const [changing, setChanging] = useState(false);
  const [newTotal, setNewTotal] = useState('');
  const [why, setWhy] = useState('');
  const request = data.requests.find((item) => item.id === selected);
  const myJobs = data.requests.filter((item) => item.riderId === RIDER_ID);
  const rider = data.riders.find((item) => item.id === RIDER_ID) ?? NO_RIDER;

  const setStatus = (item: ConciergeRequest, status: ConciergeRequest['status']) =>
    void call('PATCH', `/concierge/requests/${item.id}`, { status }, (draft) => {
      const found = draft.requests.find((entry) => entry.id === item.id);
      if (found) found.status = status;
    });

  const uploadReceipt = (item: ConciergeRequest) => {
    const amount = Number(receipt);
    if (!Number.isFinite(amount) || amount <= 0) return;
    void call('POST', `/concierge/requests/${item.id}/ocr`, { amount, vendor: vendor || 'Store receipt' }, (draft) => {
      const found = draft.requests.find((entry) => entry.id === item.id);
      if (found) { found.receiptTotal = amount; found.status = 'RECEIPT_PENDING_VERIFY'; }
    });
    setReceipt('');
    setVendor('');
    setScanNote('');
  };

  /** Photographs the receipt, reads the total and store, and fills the form. The rider still checks it and taps save. */
  const scanReceipt = async (item: ConciergeRequest, source: 'camera' | 'library') => {
    const permission = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { setScanNote('Allow camera or photo access to read a receipt, or enter the total by hand.'); return; }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], base64: true, quality: 0.6 };
    const picked = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    const asset = picked.canceled ? null : picked.assets[0];
    if (!asset?.base64) return;
    setScanning(true);
    setScanNote('Reading the receipt…');
    const result = await apiCall<{ reading: { vendor: string | null; total: number | null } }>(
      'POST', `/concierge/requests/${item.id}/receipt-scan`, { imageBase64: asset.base64, mediaType: asset.mimeType ?? 'image/jpeg' },
    );
    const reading = result.data?.reading;
    if (result.error || !reading) setScanNote(result.error ?? 'Could not read that photo. Enter the total by hand.');
    else if (reading.total === null) setScanNote('The total was not clear in that photo. Retake it, or enter the total by hand.');
    else {
      setReceipt(reading.total.toFixed(2));
      setVendor(reading.vendor ?? '');
      setScanNote(`Read $${reading.total.toFixed(2)}${reading.vendor ? ` from ${reading.vendor}` : ''}. Check it against the receipt, then save.`);
    }
    setScanning(false);
  };

  const sendChange = (item: ConciergeRequest) => {
    const amount = Number(newTotal);
    if (!Number.isFinite(amount) || amount <= 0 || !why.trim()) return;
    void (async () => {
      const ok = await call('POST', `/concierge/requests/${item.id}/price-change`, { amount, note: why.trim() }, (draft) => {
        const found = draft.requests.find((entry) => entry.id === item.id);
        if (found) found.priceChange = { amount, note: why.trim(), status: 'pending' };
      });
      if (ok) { setChanging(false); setNewTotal(''); setWhy(''); }
    })();
  };

  const verifyPin = (item: ConciergeRequest) => {
    if (!/^\d{4}$/.test(pin)) return;
    // A correct PIN moves the job to payment capture; completing it then closes the job and captures the exact amount.
    void (async () => {
      const verified = await call('POST', '/dispatch/verify-pin', { requestId: item.id, pin });
      if (!verified) return;
      const done = await call('POST', `/concierge/requests/${item.id}/complete`, {});
      if (done) {
        setSelected(null);
        Alert.alert('Job complete', 'The exact receipt amount was charged and any extra hold was released.');
      }
    })();
    setPin('');
  };

  // The next thing to do sits in a bar at the bottom of the screen, in thumb reach.
  const nextJob = myJobs.find((item) => item.status === 'RIDER_ASSIGNED');
  const nextKind = nextJob ? KIND[nextJob.type] ?? KIND.errand : KIND.errand;
  const footer = nextJob ? (
    <StickyActionBar>
      {!nextJob.riderAccepted ? (
        <Button
          title={`Accept job: ${nextJob.title}`}
          onPress={() => void call('POST', `/concierge/requests/${nextJob.id}/rider-accept`, {}, (draft) => {
            const found = draft.requests.find((entry) => entry.id === nextJob.id);
            if (found) found.riderAccepted = true;
          })}
        />
      ) : (
        <Button title={`Arrived at ${nextKind.place}`} onPress={() => setStatus(nextJob, 'FULFILLMENT_IN_PROGRESS')} />
      )}
    </StickyActionBar>
  ) : undefined;

  return (
    <Screen title="Live Job Queue" subtitle={`${rider.name} · field rider`} footer={footer}>
      {rider.clearanceStatus !== 'cleared' && (
        <Card>
          <Text style={styles.strong}>Waiting for clearance</Text>
          <Text style={styles.hint}>An administrator checks your details before you receive jobs. You can still see the app.</Text>
        </Card>
      )}
      <SectionTitle title="My jobs" hint={`${myJobs.length} assigned`} />
      {myJobs.length === 0 ? <Card><EmptyState icon="work-outline" title="No jobs right now" hint="New errands show up here as soon as they are sent to you." /></Card> : null}
      {myJobs.map((item) => (
        <Card key={item.id}>
          <View style={styles.jobHead}>
            <Text style={[styles.strong, styles.jobTitle]}>{item.title}</Text>
            <Badge label={item.status === 'RIDER_ASSIGNED' && !item.riderAccepted ? 'New job' : item.riderBills ? stageOf(item) : JOB_STATUS[item.status] ?? item.status} tone={item.status === 'CLOSED_COMPLETED' ? 'green' : item.status === 'CANCELED_REFUNDED' ? 'neutral' : 'blue'} />
          </View>
          <Text style={styles.hint}>{(KIND[item.type] ?? KIND.errand).how}</Text>
          <Text style={styles.hint}>{item.riderBills ? item.description : `Budget $${item.estimatedAmount.toFixed(2)}`} · {item.createdAt}</Text>
          <BillCard request={item} />
          {item.priceChange?.status === 'pending' ? <Text style={styles.hint}>Waiting for the caregiver to answer your new total of ${item.priceChange.amount.toFixed(2)}.</Text> : null}
          {item.priceChange?.status === 'declined' ? <Text style={styles.hint}>The caregiver declined the new total. Keep to the budget.</Text> : null}
          <View style={styles.jobActions}>
            {item.status !== 'CLOSED_COMPLETED' && item.status !== 'CANCELED_REFUNDED' ? (
              <>
                <MessageButton role="senior" seniorId={item.seniorId} />
                <MessageButton role="caregiver" seniorId={item.seniorId} />
              </>
            ) : null}
            {item.status === 'RIDER_ASSIGNED' && !item.riderAccepted ? (
              <>
                <SlideToConfirm title="Slide to accept job" tone="success" onConfirm={() => void call('POST', `/concierge/requests/${item.id}/rider-accept`, {}, (draft) => {
                  const found = draft.requests.find((entry) => entry.id === item.id);
                  if (found) found.riderAccepted = true;
                })} />
                <Button title="Hand it back" variant="secondary" onPress={() => void call('POST', `/concierge/requests/${item.id}/rider-decline`, {})} />
              </>
            ) : (
              <Button title="Open job" variant="secondary" onPress={() => setSelected(item.id)} />
            )}
            {item.status === 'RIDER_ASSIGNED' && item.riderAccepted ? <Button title={`Arrived at ${(KIND[item.type] ?? KIND.errand).place}`} onPress={() => setStatus(item, 'FULFILLMENT_IN_PROGRESS')} /> : null}
            {item.status === 'RIDER_ASSIGNED' && item.riderAccepted ? <Button title="Hand it back" variant="secondary" onPress={() => void call('POST', `/concierge/requests/${item.id}/rider-decline`, {})} /> : null}
          </View>
        </Card>
      ))}

      <Modal visible={selected !== null} animationType="fade" transparent onRequestClose={() => setSelected(null)}>
        <View style={styles.backdrop}>
          <View style={styles.modal}>
            <TouchableOpacity style={styles.close} onPress={() => setSelected(null)}>
              <MaterialIcons name="close" size={20} color={colors.muted} />
            </TouchableOpacity>
            {request ? (
              <ScrollView contentContainerStyle={styles.modalBody} showsVerticalScrollIndicator={false}>
                <Text style={styles.modalTitle}>{request.title}</Text>
                <Badge label={JOB_STATUS[request.status] ?? request.status} tone="blue" />
                <Text style={[styles.hint, styles.modalGap]}>{request.description}</Text>
                <View style={styles.modalGap}>
                  <Reach senior={data.seniors.find((entry) => entry.id === request.seniorId)} />
                </View>
                <View style={[styles.row, styles.modalGap]}>
                  <MessageButton role="caregiver" seniorId={request.seniorId} onOpened={() => setSelected(null)} />
                  <CallButton role="caregiver" seniorId={request.seniorId} />
                </View>
                <MessageButton role="senior" seniorId={request.seniorId} onOpened={() => setSelected(null)} />
                <BillCard request={request} />
                {!request.riderBills && request.status === 'FULFILLMENT_IN_PROGRESS' && request.priceChange?.status !== 'pending' ? (
                  <>
                    <Button title={scanning ? 'Reading…' : 'Photograph receipt'} variant="secondary" disabled={scanning} onPress={() => void scanReceipt(request, 'camera')} />
                    <Button title="Choose a photo" variant="secondary" disabled={scanning} onPress={() => void scanReceipt(request, 'library')} />
                    {scanNote ? <Text style={{ fontSize: 14, color: colors.muted }} accessibilityLiveRegion="polite">{scanNote}</Text> : null}
                    <Field label={(KIND[request.type] ?? KIND.errand).receipt} value={receipt} onChange={setReceipt} numeric placeholder="0.00" />
                    <Button title={(KIND[request.type] ?? KIND.errand).save} onPress={() => uploadReceipt(request)} />
                  </>
                ) : null}
                {!request.riderBills && request.riderAccepted && (request.status === 'RIDER_ASSIGNED' || request.status === 'FULFILLMENT_IN_PROGRESS') && request.priceChange?.status !== 'pending' ? (
                  changing ? (
                    <>
                      <Field label="New total (USD)" value={newTotal} onChange={setNewTotal} numeric placeholder="0.00" />
                      <Field label="What is different?" value={why} onChange={setWhy} placeholder="Out of stock, the bill is higher" />
                      <Button title="Ask the caregiver" onPress={() => sendChange(request)} />
                      <Button title="Never mind" variant="secondary" onPress={() => setChanging(false)} />
                    </>
                  ) : (
                    <Button title="The price is different" variant="secondary" onPress={() => setChanging(true)} />
                  )
                ) : null}
                {!request.riderBills && request.status === 'RECEIPT_PENDING_VERIFY' ? (
                  <>
                    <Text style={styles.hint}>Ask the senior for the 4-digit Safe-Entry PIN.</Text>
                    <Field label="Safe-Entry PIN" value={pin} onChange={(value) => setPin(value.replace(/\D/g, '').slice(0, 4))} numeric placeholder="0000" />
                    <Button title="Verify PIN & complete" onPress={() => verifyPin(request)} />
                  </>
                ) : null}
                <View style={{ marginTop: 16 }}><SectionTitle title="Timeline" /></View>
                {request.timeline.map((entry, index) => (
                  <View key={`${entry.state}-${index}`} style={styles.timelineRow}>
                    <Text style={styles.strong}>{entry.state.replaceAll('_', ' ')}</Text>
                    <Text style={styles.hint}>{entry.note} · {entry.at}</Text>
                  </View>
                ))}
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

export function RiderMapScreen() {
  const RIDER_ID = useRiderId();
  const { data } = useMobile();
  const fix = useLatestFix();
  const rider = data.riders.find((item) => item.id === RIDER_ID) ?? NO_RIDER;
  const active = data.requests.find((item) => item.riderId === RIDER_ID && item.status !== 'CLOSED_COMPLETED' && item.status !== 'CANCELED_REFUNDED');
  const incident = data.incidents.find((item) => item.riderId === RIDER_ID && !item.resolvedAt);
  const jobSeniorId = incident?.seniorId ?? active?.seniorId;
  const senior = data.seniors.find((item) => item.id === jobSeniorId);
  const destination = senior?.position ? { lat: senior.position.lat, lng: senior.position.lng } : null;

  const km = fix && destination ? distanceKm(fix, destination) : null;
  const minutes = km === null ? null : Math.max(2, Math.round((km / 25) * 60));
  const updated = fix ? new Date(fix.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null;

  return (
    <Screen title="Live Navigation" subtitle={fix ? 'Your GPS is on' : 'Waiting for GPS'}>
      <TileMap
        height={320}
        routeBetween={fix && destination ? ['me', 'dest'] : undefined}
        style={{ marginBottom: 12 }}
        pins={[
          ...(fix ? [{ id: 'me', lat: fix.lat, lng: fix.lng, label: 'YOU', color: colors.blue }] : []),
          ...(destination ? [{ id: 'dest', lat: destination.lat, lng: destination.lng, label: 'DEST', color: colors.red }] : []),
        ]}
        empty={
          <>
            <MaterialIcons name="location-searching" size={30} color={colors.muted} />
            <Text style={styles.hint}>Allow location to see your position on the map.</Text>
          </>
        }
      />
      <Text style={styles.hint}>
        {fix ? `GPS ±${Math.round(fix.accuracy ?? 0)} m · updated ${updated}` : 'GPS not available yet'}
        {destination && senior ? ` · Destination: ${senior.name}` : ' · No destination until a job or SOS is assigned'}
      </Text>
      <Card>
        <View style={styles.jobHead}>
          <Text style={[styles.strong, styles.jobTitle]}>{active?.title ?? incident?.reason ?? 'No active assignment'}</Text>
          {active ? <Badge label={JOB_STATUS[active.status] ?? active.status} tone="blue" /> : null}
        </View>
        <Text style={styles.hint}>
          {km !== null && minutes !== null
            ? `${km.toFixed(1)} km away · about ${minutes} min by car`
            : destination
              ? 'Turn on GPS to see the distance.'
              : active?.description ?? 'Accept a job to see the route.'}
        </Text>
        {rider.status === 'offline' ? <Text style={styles.hint}>You are offline. Go online in Jobs to receive work.</Text> : null}
        <Button
          title="Show on map"
          onPress={() => destination && openDirections(destination)}
          disabled={!destination}
        />
      </Card>
    </Screen>
  );
}

export function RiderEarningsScreen() {
  const RIDER_ID = useRiderId();
  const { data } = useMobile();
  const rider = data.riders.find((item) => item.id === RIDER_ID) ?? NO_RIDER;
  const completed = data.requests.filter((item) => item.riderId === RIDER_ID && item.status === 'CLOSED_COMPLETED');
  // On a billed order the rider's earning is the delivery fee; the item cost is money paid back to them.
  const earned = (item: ConciergeRequest) => item.bill?.deliveryFee ?? item.capturedAmount ?? 0;
  const earnings = completed.reduce((sum, item) => sum + earned(item), 0);

  return (
    <Screen title="Earnings & Float" subtitle="Stripe Connect payout summary">
      <Card>
        <StatRow label="Completed jobs" value={completed.length} />
        <StatRow label="Delivery earnings" value={`$${earnings.toFixed(2)}`} />
        <StatRow label="Cash float cleared" value={`$${rider.clearanceLimit}`} hint="Fleet manager limit" />
      </Card>
      <SectionTitle title="Job history" />
      {completed.map((item) => (
        <Card key={item.id}>
          <View style={styles.rowBetween}>
            <Text style={styles.strong}>{item.title}</Text>
            <Text style={styles.strong}>${earned(item).toFixed(2)}</Text>
          </View>
          <Text style={styles.hint}>{item.id} · {item.createdAt}</Text>
          <BillCard request={item} />
        </Card>
      ))}
    </Screen>
  );
}

export function RiderProfileScreen() {
  const RIDER_ID = useRiderId();
  const { openFind } = useDm();
  const { data, call } = useMobile();
  const rider = data.riders.find((item) => item.id === RIDER_ID) ?? NO_RIDER;
  const toggle = () => {
    const status = rider.status === 'offline' ? 'online' : 'offline';
    void call('POST', `/dispatch/riders/${RIDER_ID}/status`, { status }, (draft) => {
      const found = draft.riders.find((item) => item.id === RIDER_ID);
      if (found) found.status = status;
    });
  };

  return (
    <Screen title="Rider Profile" subtitle="Clearance and availability">
      <Card>
        <View style={styles.row}>
          <Avatar initials={rider.initials} photo={rider.photo} color={colors.blue} size={54} />
          <View>
            <Text style={styles.strong}>{rider.name}</Text>
            <Text style={styles.hint}>★ {rider.rating} · {rider.jobsCompleted} jobs · {rider.phone}</Text>
          </View>
        </View>
        <View style={[styles.rowBetween, styles.rowBetweenSpaced]}>
          <Badge label={rider.status} tone={rider.status === 'offline' ? 'neutral' : 'green'} />
          <Button title={rider.status === 'offline' ? 'Go online' : 'Go offline'} variant="secondary" onPress={toggle} />
        </View>
      </Card>
      <Card>
        <Text style={styles.strong}>Care teams</Text>
        <Text style={styles.hint}>You get errands and emergency checks from the families whose team you join.</Text>
        {data.seniors.length === 0 ? <Text style={styles.hint}>You are not on a care team yet. You join one when a caregiver or senior sends you a job.</Text> : null}
        {data.seniors.map((senior) => (
          <View key={senior.id} style={styles.checkRow}>
            <MaterialIcons name="verified" size={17} color={colors.green} />
            <Text style={styles.hint}>{senior.name} · {senior.location}</Text>
          </View>
        ))}
        <Text style={styles.hint}>Clearance: {rider.clearanceStatus === 'cleared' ? `cleared, cash limit $${rider.clearanceLimit}` : 'waiting for an administrator to check your details.'}</Text>
        <Button title="Find & Connect" variant="secondary" onPress={openFind} />
      </Card>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  jobHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  jobTitle: { flex: 1, flexShrink: 1 },
  jobActions: { alignSelf: 'stretch', marginTop: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowBetweenSpaced: { marginTop: 12 },
  strong: { fontSize: 16, fontWeight: '800', color: colors.text },
  hint: { fontSize: 13, color: colors.muted, marginTop: 4 },
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'center', padding: 18 },
  modal: { backgroundColor: colors.card, borderRadius: rd(16), padding: 18, maxHeight: '85%' },
  close: { alignSelf: 'flex-end' },
  modalTitle: { fontSize: 18, fontWeight: '800', color: colors.text, marginBottom: 12 },
  modalBody: { paddingBottom: 12, gap: 4 },
  modalGap: { marginTop: 12, marginBottom: 4 },
  timelineRow: { borderLeftWidth: 2, borderLeftColor: colors.blue, paddingLeft: 10, marginBottom: 12 },
  mapEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  map: { height: 300, borderRadius: rd(14), backgroundColor: colors.neutralSoft, marginBottom: 12, position: 'relative', overflow: 'hidden' },
  pin: { width: 42, height: 42, borderRadius: 21, position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  myPin: { backgroundColor: colors.blue, left: '48%', top: '45%' },
  destPin: { backgroundColor: colors.red, left: '72%', top: '26%' },
  pinText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  pinLabel: { position: 'absolute', fontSize: 14, color: colors.text, backgroundColor: colors.card, paddingVertical: 3, paddingHorizontal: 6, borderRadius: rd(6) },
  myPinLabel: { left: '40%', top: '63%' },
  destPinLabel: { left: '64%', top: '44%' },
  mapLegend: { position: 'absolute', left: 12, bottom: 12, backgroundColor: colors.card, borderRadius: rd(8), padding: 8 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
}));
