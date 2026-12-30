import { useState } from 'react';
import { Image, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { ConciergeRequest } from '@eldercare/shared';
import { apiCall } from '../api/client';
import { useMobile } from '../state/AppProvider';
import { pickOrderPhoto } from '../lib/orderPhoto';
import { CardPaymentModal } from '../portal/caregiver/CardPaymentModal';
import { Button, Field } from './ui';
import { themed } from '../theme';
import { colors, rd } from '../styles';

const money = (value: number) => `$${value.toFixed(2)}`;
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

/** Where an order stands, in the words everyone sees. */
export function stageOf(request: ConciergeRequest): string {
  if (request.status === 'CANCELED_REFUNDED') return 'Canceled';
  if (request.status === 'CLOSED_COMPLETED') return 'Delivered';
  if (request.bill?.paidAt) return 'Paid';
  if (request.bill?.approvedAt) return 'Approved';
  if (request.bill) return 'Bill uploaded';
  if (request.status === 'FULFILLMENT_IN_PROGRESS') return 'Rider purchasing';
  if (request.status === 'RIDER_ASSIGNED') return request.riderAccepted ? 'Rider on the way' : 'Waiting for rider';
  if (request.status === 'DRAFT_PENDING_APPROVAL') return 'Waiting for approval';
  return 'Order placed';
}

/** The rider's bill and receipt, with whatever this person can do about it next. */
export function BillCard({ request }: { request: ConciergeRequest }) {
  const { role, refresh } = useMobile();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [zoom, setZoom] = useState(false);
  const [paying, setPaying] = useState(false);
  const [questioning, setQuestioning] = useState(false);
  const [issue, setIssue] = useState('');
  const [editing, setEditing] = useState(false);
  const [slip, setSlip] = useState('');
  const [cost, setCost] = useState('');
  const [fee, setFee] = useState('');
  const [pin, setPin] = useState('');

  const bill = request.bill;
  const isRider = role === 'rider';
  const open = request.status !== 'CLOSED_COMPLETED' && request.status !== 'CANCELED_REFUNDED';
  if (!request.riderBills || (!bill && !(isRider && request.status === 'FULFILLMENT_IN_PROGRESS'))) return null;

  const send = async (path: string, body: unknown): Promise<boolean> => {
    setBusy(true);
    setProblem('');
    const result = await apiCall('POST', `/concierge/requests/${request.id}/${path}`, body);
    if (result.error) setProblem(result.error);
    await refresh();
    setBusy(false);
    return !result.error;
  };

  const addSlip = async (source: 'camera' | 'library') => {
    const picked = await pickOrderPhoto(source);
    if (picked.error) return setProblem(picked.error);
    if (picked.dataUrl) { setProblem(''); setSlip(picked.dataUrl); }
  };

  const submit = async () => {
    if (!slip) return setProblem('Add a photo of the shop receipt first.');
    if (!(Number(cost) > 0)) return setProblem('Enter what the items cost.');
    if (await send('bill', { itemCost: Number(cost), deliveryFee: Number(fee || 0), slip })) { setEditing(false); setSlip(''); }
  };

  const approveByCard = async () => {
    setBusy(true);
    const config = await apiCall<{ mode: string }>('GET', '/payments/config');
    setBusy(false);
    if (config.error || !config.data) return setProblem(config.error ?? 'Could not reach the payment service.');
    setPaying(true);
  };

  const showForm = isRider && open && !bill?.approvedAt && (!bill || editing || Boolean(bill.issue));
  const waiting = request.status === 'RECEIPT_PENDING_VERIFY';
  const prefersCard = request.payment === 'card';

  return (
    <View style={styles.box}>
      {bill ? (
        <>
          <View style={styles.row}><Text style={styles.label}>Items</Text><Text style={styles.value}>{money(bill.itemCost)}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Delivery fee</Text><Text style={styles.value}>{money(bill.deliveryFee)}</Text></View>
          <View style={[styles.row, styles.totalRow]}><Text style={styles.total}>Total</Text><Text style={styles.total}>{money(bill.total)}</Text></View>
          <TouchableOpacity onPress={() => setZoom(true)} accessibilityRole="imagebutton" accessibilityLabel="Open the receipt photo">
            <Image source={{ uri: bill.slip }} style={styles.slip} resizeMode="cover" />
            <Text style={styles.link}>Tap to read the receipt</Text>
          </TouchableOpacity>
          <Text style={styles.meta}>Sent {when(bill.submittedAt)}</Text>
          {bill.approvedAt ? <Text style={styles.meta}>Approved by {bill.approvedBy} · {bill.method === 'card' ? 'Card' : 'Cash on delivery'} · {when(bill.approvedAt)}</Text> : null}
          {bill.paidAt ? <Text style={styles.meta}>Paid {when(bill.paidAt)}</Text> : null}
          {bill.deliveredAt ? <Text style={styles.meta}>Delivered {when(bill.deliveredAt)}</Text> : null}
          {bill.issue ? <Text style={styles.issue}>Questioned: {bill.issue}</Text> : null}
        </>
      ) : null}

      {!isRider && waiting && bill ? (
        <>
          <Button title={`Approve · cash on delivery`} variant={prefersCard ? 'secondary' : 'success'} disabled={busy} onPress={() => void send('bill/approve', { method: 'cod' })} />
          <Button title={`Approve · pay ${money(bill.total)} by card`} variant={prefersCard ? 'success' : 'secondary'} disabled={busy} onPress={() => void approveByCard()} />
          {questioning ? (
            <>
              <Field label="What is wrong?" value={issue} onChange={setIssue} placeholder="The total does not match the receipt" />
              <Button title="Send to the rider" disabled={busy || !issue.trim()} onPress={() => void send('bill/issue', { note: issue.trim() }).then((ok) => { if (ok) { setQuestioning(false); setIssue(''); } })} />
              <Button title="Never mind" variant="ghost" onPress={() => setQuestioning(false)} />
            </>
          ) : (
            <Button title="Something is wrong" variant="ghost" onPress={() => setQuestioning(true)} />
          )}
        </>
      ) : null}
      {!isRider && open && bill?.method === 'cod' ? <Text style={styles.note}>Pay {money(bill.total)} in cash to the rider at the door.</Text> : null}

      {showForm ? (
        <>
          <Text style={styles.heading}>{bill ? 'Send a corrected bill' : 'Send the bill'}</Text>
          {slip ? <Image source={{ uri: slip }} style={styles.slip} resizeMode="cover" accessibilityLabel="Receipt photo" /> : null}
          <Button title={slip ? 'Retake the receipt photo' : 'Photograph the receipt'} variant="secondary" onPress={() => void addSlip('camera')} />
          <Button title="Choose a photo" variant="ghost" onPress={() => void addSlip('library')} />
          <Field label="Item cost (USD)" value={cost} onChange={setCost} numeric placeholder="0.00" />
          <Field label="Delivery fee (USD)" value={fee} onChange={setFee} numeric placeholder="0.00" />
          <Text style={styles.total}>Total payable {money((Number(cost) || 0) + (Number(fee) || 0))}</Text>
          <Button title={busy ? 'Sending…' : 'Send bill for approval'} disabled={busy} onPress={() => void submit()} />
        </>
      ) : null}
      {isRider && waiting && bill && !showForm ? (
        <>
          <Text style={styles.note}>Waiting for the family to approve.</Text>
          <Button title="Correct the bill" variant="ghost" onPress={() => setEditing(true)} />
        </>
      ) : null}
      {isRider && open && bill?.method === 'cod' && request.status === 'PAYMENT_CAPTURING' ? (
        <Button title={`Cash received · ${money(bill.total)}`} variant="success" disabled={busy} onPress={() => void send('cash-received', {})} />
      ) : null}
      {isRider && open && bill?.method === 'card' && bill.paidAt ? (
        <>
          <Text style={styles.note}>Paid by card. Ask the senior for the 4-digit PIN.</Text>
          <Field label="Safe-entry PIN" value={pin} onChange={(value) => setPin(value.replace(/\D/g, '').slice(0, 4))} numeric placeholder="0000" />
          <Button title="Mark delivered" variant="success" disabled={busy || pin.length !== 4} onPress={() => void send('delivered', { pin })} />
        </>
      ) : null}
      {problem ? <Text style={styles.issue} accessibilityRole="alert">{problem}</Text> : null}

      {bill ? (
        <>
          <Modal visible={zoom} transparent animationType="fade" onRequestClose={() => setZoom(false)}>
            <TouchableOpacity style={styles.zoom} activeOpacity={1} onPress={() => setZoom(false)} accessibilityRole="button" accessibilityLabel="Close the receipt">
              <Image source={{ uri: bill.slip }} style={styles.zoomImage} resizeMode="contain" />
              <Text style={styles.zoomClose}>Tap to close</Text>
            </TouchableOpacity>
          </Modal>
          <CardPaymentModal
            request={paying ? { id: request.id, title: request.title, estimatedAmount: bill.total, bill: true } : null}
            onClose={() => setPaying(false)}
            onApproved={() => { setPaying(false); void refresh(); }}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  box: { marginTop: 10, gap: 8, padding: 12, borderRadius: rd(12), borderWidth: 1, borderColor: colors.blueLine, backgroundColor: colors.card },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  totalRow: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 },
  label: { fontSize: 15, color: colors.body },
  value: { fontSize: 15, color: colors.text, fontVariant: ['tabular-nums'] },
  total: { fontSize: 18, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] },
  heading: { fontSize: 16, fontWeight: '800', color: colors.text },
  slip: { width: '100%', height: 160, borderRadius: rd(8), backgroundColor: colors.neutralSoft },
  link: { fontSize: 14, fontWeight: '700', color: colors.blue, paddingVertical: 6 },
  meta: { fontSize: 13, color: colors.muted },
  note: { fontSize: 15, lineHeight: 21, color: colors.text },
  issue: { fontSize: 14, color: colors.red },
  zoom: { flex: 1, backgroundColor: '#000', justifyContent: 'center', padding: 8 },
  zoomImage: { width: '100%', flex: 1 },
  zoomClose: { color: '#fff', textAlign: 'center', fontSize: 16, paddingVertical: 16 },
}));
