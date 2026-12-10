import { useState } from 'react';
import { AlertTriangle, Phone, Receipt, ShoppingCart } from 'lucide-react';
import { apiCall } from '../../api/client';
import { EmergencyCardModal } from '../shared/EmergencyCardModal';
import { useMobile } from '../../state/useMobile';
import { Badge, Button, Card, Field, Screen, SectionTitle, Sheet, colors } from '../../components/mui';
import { alertUser, askConfirm } from '../../lib/dialogs';
import { RiderUpdate, SosRiderLine } from '../shared/RiderUpdate';
import { LiveCard } from '../shared/LiveScreen';
import { SendToPicker, type SendTo } from '../../components/SendToPicker';

type Tile = 'errand' | 'bill' | 'call' | 'sos' | null;

/** What the senior is told after pressing SOS. The caregiver answers it, so nothing more is promised. */
function riderLine(name?: string, eta?: number): string {
  if (!name) return 'Your caregiver has been alerted and will answer. If you need help right now, call someone below or call 911.';
  return `${name} is on the way · ETA ${eta ?? '?'} min.`;
}

/** Opens the dialler with the number. Only the senior taps this, so nothing is dialled in the background. */
function dial(phone: string): void {
  const number = phone.replace(/[^+0-9]/g, '');
  if (!number) {
    alertUser('No number', 'This contact has no phone number on file.');
    return;
  }
  window.location.href = `tel:${number}`;
}

/** One call button per family member or caregiver, or a note when none are on file. */
function CallButtons({ contacts }: { contacts: { id: string; name: string; phone: string; primary?: boolean }[] }) {
  if (contacts.length === 0) {
    return <p className="m-hint-lg">No family or caregiver contacts are on file yet. Ask your caregiver to add them.</p>;
  }
  return (
    <>
      {contacts.map((contact) => (
        <Button
          key={contact.id}
          title={`Call ${contact.name}${contact.primary ? ' (primary)' : ''}`}
          variant="secondary"
          style={{ width: '100%' }}
          onPress={() => dial(contact.phone)}
        />
      ))}
    </>
  );
}

export function SeniorHomeScreen() {
  const { data, call, refresh, activeSeniorId } = useMobile();
  const [tile, setTile] = useState<Tile>(null);
  const [sendTo, setSendTo] = useState<SendTo | null>(null);
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [sos, setSos] = useState<{ id: string; riderName?: string; etaMinutes?: number; reason?: string } | null>(null);
  const [idOpen, setIdOpen] = useState(false);
  const [checkedIn, setCheckedIn] = useState(false);
  const senior = data.seniors.find((item) => item.id === activeSeniorId);

  // Tells the family the senior is up and about. The server records it as a sensor reading from this device.
  const checkIn = async () => {
    if (!senior) return;
    const result = await apiCall('POST', '/monitoring/sensors', { seniorId: senior.id, kind: 'wake-up', detail: 'Checked in from the phone' });
    if (result.error) return alertUser('Check-in not sent', result.error);
    setCheckedIn(true);
    await refresh();
  };
  const sosIncident = data.incidents.find((item) => item.id === sos?.id);
  if (!senior) {
    return (
      <Screen title="Hello" subtitle="Your profile">
        <Card>
          <p className="m-hint-lg">Your profile is being set up. Refresh the page, or sign in again if this persists.</p>
        </Card>
      </Screen>
    );
  }

  // Grocery estimates come from the server's price list. A bill's amount is the one the senior enters.
  const createRequest = async (type: 'grocery' | 'bill', title: string, billAmount?: number) => {
    const result = await apiCall('POST', '/concierge/requests', {
      title, description: note, seniorId: senior.id, type,
      ...(billAmount !== undefined ? { estimatedAmount: billAmount } : {}),
      ...(sendTo ? { sentTo: sendTo } : {}),
    });
    if (result.error) return alertUser('Request not sent', result.error);
    await refresh();
    setNote('');
    setAmount('');
    setSendTo(null);
    setTile(null);
  };

  /** The device places the call itself, and only after the senior confirms. */
  const call911 = () => {
    if (askConfirm('Call 911 now?', 'Your device will dial emergency services.')) window.location.href = 'tel:911';
  };

  const triggerSos = async (reason = 'Emergency SOS') => {
    const result = await call<{ id: string; riderName?: string; etaMinutes?: number; reason?: string }>(
      'POST',
      '/sos/trigger',
      { seniorId: senior.id, type: 'active', reason, autoRider: false },
    );
    if (!result) {
      alertUser('SOS not sent', 'Check your connection and try again, or call 911 now.');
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
      <p className="m-greeting">Tap a big button to get started.</p>
      <div className="m-tiles">
        <TileButton color={colors.blue} icon={<ShoppingCart size={40} />} title="Request errand or food" hint="Speak or photograph your list" onPress={() => setTile('errand')} />
        <TileButton color={colors.teal} icon={<Receipt size={40} />} title="Utility bill payment" hint="Take a photo of your bill" onPress={() => setTile('bill')} />
        <TileButton color={colors.purple} icon={<Phone size={40} />} title="Call family & caregivers" hint="One tap to reach your people" onPress={() => setTile('call')} />
        <TileButton color={colors.red} icon={<AlertTriangle size={40} />} title="Emergency SOS" hint="Press once — your caregiver is alerted" onPress={() => void triggerSos('Emergency SOS')} />
      </div>

      <LiveCard seniorId={senior.id} />

      <Card>
        <p className="m-strong">{checkedIn ? 'Thank you, your family knows you are up.' : 'Good morning?'}</p>
        <p className="m-hint-lg">Let your family know you are up and well. It shows in their activity feed.</p>
        <div className="m-row-wrap">
          <Button title={checkedIn ? 'Checked in' : 'I am up'} variant={checkedIn ? 'secondary' : 'success'} disabled={checkedIn} onPress={() => void checkIn()} />
          <Button title="My medical ID" variant="secondary" onPress={() => setIdOpen(true)} />
        </div>
      </Card>
      <EmergencyCardModal visible={idOpen} seniorId={senior.id} onClose={() => setIdOpen(false)} />

      {sos ? (
        <Card>
          <Badge label="Your caregiver has been alerted" tone="red" />
          <p className="m-strong" style={{ marginTop: 8 }}>{sos.id} · {sos.reason}</p>
          <p className="m-hint-lg">
            {riderLine(sosIncident?.riderName ?? sos.riderName, sosIncident?.etaMinutes ?? sos.etaMinutes)}{' '}
            Your caregiver has your location.
          </p>
          <p className="m-hint-lg">Call someone you trust now, while help is on the way:</p>
          <CallButtons contacts={senior.emergencyContacts} />
          <Button title="I'm safe" variant="success" onPress={resolveSos} style={{ width: '100%' }} />
          <Button title="Call 911 now" variant="danger" onPress={call911} style={{ width: '100%' }} />
        </Card>
      ) : null}

      {tile === 'errand' && (
        <Sheet title="Request errand or food" onClose={() => setTile(null)}>
          <p className="m-hint-lg">Voice and photo requests are not connected yet. Type what you need.</p>
          <Field label="Or type what you need" value={note} onChange={setNote} multiline placeholder="Milk, eggs, bread and medicine" />
          <SendToPicker seniorId={senior.id} value={sendTo} onChange={setSendTo} />
          <Button title="Send request" onPress={() => void createRequest('grocery', 'Grocery & pharmacy errand')} />
        </Sheet>
      )}

      {tile === 'bill' && (
        <Sheet title="Utility bill payment" onClose={() => setTile(null)}>
          <Field label="What is the bill for?" value={note} onChange={setNote} placeholder="Electricity, water, phone…" />
          <Field label="Amount due" value={amount} onChange={setAmount} numeric placeholder="0.00" />
          <SendToPicker seniorId={senior.id} value={sendTo} onChange={setSendTo} />
          <Button title="Send for approval" onPress={() => amount && void createRequest('bill', note.trim() || 'Bill payment', Number(amount))} />
        </Sheet>
      )}

      {tile === 'call' && (
        <Sheet title="Call family & caregivers" onClose={() => setTile(null)}>
          {senior.emergencyContacts.map((contact) => (
            <Card key={contact.id}>
              <div className="m-row-between">
                <div>
                  <p className="m-strong">{contact.name}</p>
                  <p className="m-hint-lg">{contact.relation} · {contact.phone}</p>
                </div>
                {contact.primary ? <Badge label="primary" tone="blue" /> : null}
              </div>
              <Button title={`Call ${contact.name}`} onPress={() => dial(contact.phone)} />
            </Card>
          ))}
          {senior.emergencyContacts.length === 0 ? (
            <p className="m-hint-lg">No family or caregiver contacts are on file yet. Ask your caregiver to add them.</p>
          ) : null}
          <Button title="Close" variant="secondary" onPress={() => setTile(null)} />
        </Sheet>
      )}
    </Screen>
  );
}

function TileButton({ color, icon, title, hint, onPress }: {
  color: string;
  icon: React.ReactNode;
  title: string;
  hint: string;
  onPress: () => void;
}) {
  return (
    <button type="button" className="m-tile" style={{ background: color }} onClick={onPress}>
      {icon}
      <span>
        <span className="m-tile-title" style={{ display: 'block' }}>{title}</span>
        <span className="m-tile-hint" style={{ display: 'block' }}>{hint}</span>
      </span>
    </button>
  );
}

export function SeniorActivityScreen() {
  const { data, refresh } = useMobile();
  const requests = data.requests.slice(0, 6);

  const withdraw = async (id: string, title: string) => {
    if (!askConfirm('Cancel this request?', `“${title}” will be withdrawn before anyone pays for it.`)) return;
    const result = await apiCall('POST', `/concierge/requests/${id}/cancel`, {});
    if (result.error) return alertUser('Not canceled', result.error);
    await refresh();
  };
  return (
    <Screen title="My requests" subtitle="Errands, bills and rides in progress">
      {requests.map((request) => (
        <Card key={request.id}>
          <div className="m-row-between">
            <p className="m-strong">{request.title}</p>
            <Badge label={request.status} tone={request.status === 'CLOSED_COMPLETED' ? 'green' : 'blue'} />
          </div>
          <p className="m-hint-lg">{request.id} · {request.createdAt} · ${request.estimatedAmount.toFixed(2)}</p>
          <RiderUpdate request={request} canDecide={false} />
          {request.status === 'DRAFT_PENDING_APPROVAL' ? (
            <>
              <p className="m-hint-lg">Waiting for your caregiver to approve.</p>
              <Button title="Cancel request" variant="secondary" onPress={() => void withdraw(request.id, request.title)} />
            </>
          ) : null}
        </Card>
      ))}
      {requests.length === 0 ? <Card><p className="m-hint-lg">No requests yet. Use Home to ask for an errand, food or a bill payment.</p></Card> : null}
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
      alertUser('SOS not sent', 'Check your connection and try again, or call 911 now.');
      return;
    }
    setSos(result);
  };

  return (
    <Screen title="Emergency SOS" subtitle="One tap alerts your caregiver">
      <Card>
        <AlertTriangle size={52} color={colors.red} />
        <p className="m-strong">Tell us what is wrong</p>
        <p className="m-hint-lg">In any health problem or emergency, tap a reason then send. Your caregiver is alerted instantly.</p>
        <div className="m-row-wrap">
          {reasons.map((item) => (
            <button key={item} type="button" onClick={() => setReason(item)} className={reason === item ? 'm-chip danger active' : 'm-chip danger'} style={{ fontSize: 16 }}>
              {item}
            </button>
          ))}
        </div>
        <Button title="SEND SOS" variant="danger" onPress={() => void trigger()} style={{ width: '100%', marginTop: 16 }} />
      </Card>

      {sos ? (
        <Card>
          <Badge label="Caregiver alerted" tone="green" />
          <p className="m-strong" style={{ marginTop: 8 }}>{sos.id} · {reason}</p>
          <p className="m-hint-lg">
            {riderLine(incident?.riderName ?? sos.riderName, incident?.etaMinutes ?? sos.etaMinutes)}
          </p>
          {incident ? <SosRiderLine incident={incident} /> : null}
          <p className="m-hint-lg">Call someone you trust now, while help is on the way:</p>
          <CallButtons contacts={senior?.emergencyContacts ?? []} />
        </Card>
      ) : null}

      <SectionTitle title="What happens next" />
      <Card>
        <p className="m-hint-lg">1. Your caregiver gets an alert on their phone straight away</p>
        <p className="m-hint-lg">2. They tell you they are on their way, and check on you</p>
        <p className="m-hint-lg">3. If nobody answers, your emergency contacts are called in turn</p>
        <p className="m-hint-lg">4. In a real emergency, always call 911 first</p>
      </Card>
    </Screen>
  );
}
