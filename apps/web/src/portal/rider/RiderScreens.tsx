import { useState } from 'react';
import { BadgeCheck, LocateFixed } from 'lucide-react';
import type { ConciergeRequest, Rider } from '@eldercare/shared';
import { useMobile, useRiderId } from '../../state/useMobile';
import { Avatar, Badge, Button, Card, Field, Screen, SectionTitle, Sheet, StatRow, colors } from '../../components/mui';
import { alertUser } from '../../lib/dialogs';
import { distanceKm, openDirections, useLatestFix } from '../../state/location';
import { Reach } from './Reach';
import { MessageButton } from '../../components/MessageButton';

const hint = { fontSize: 13, color: colors.muted, marginTop: 4, marginBottom: 0 } as const;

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
  errand: { place: 'the store', receipt: 'Receipt total (USD)', save: 'Save receipt', how: 'Buy the items, then photograph the itemized receipt.' },
  grocery: { place: 'the store', receipt: 'Receipt total (USD)', save: 'Save receipt', how: 'Buy the groceries or pharmacy items, then photograph the itemized receipt.' },
  bill: { place: 'the payment counter', receipt: 'Amount paid, from the stamped PAID receipt (USD)', save: 'Save paid receipt', how: 'Pay the bill at the bank or municipal counter from your cash float, then photograph the stamped PAID receipt.' },
  ride: { place: 'the pickup point', receipt: 'Trip cost, if any (USD)', save: 'Save trip cost', how: 'Escort the senior to the appointment and back, or drop off what was asked.' },
} as const;

const JOB_STATUS: Record<string, string> = {
  RIDER_ASSIGNED: 'On the way',
  FULFILLMENT_IN_PROGRESS: 'Shopping',
  RECEIPT_PENDING_VERIFY: 'At the door',
  PAYMENT_CAPTURING: 'Finishing up',
  CLOSED_COMPLETED: 'Done',
};

export function RiderJobsScreen() {
  const RIDER_ID = useRiderId();
  const { data, call } = useMobile();
  const [selected, setSelected] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [receipt, setReceipt] = useState('');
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
    void call('POST', `/concierge/requests/${item.id}/ocr`, { amount, vendor: 'Store receipt' }, (draft) => {
      const found = draft.requests.find((entry) => entry.id === item.id);
      if (found) { found.receiptTotal = amount; found.status = 'RECEIPT_PENDING_VERIFY'; }
    });
    setReceipt('');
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
        alertUser('Job complete', 'The exact receipt amount was charged and any extra hold was released.');
      }
    })();
    setPin('');
  };

  return (
    <Screen title="Live Job Queue" subtitle={`${rider.name} · field rider`}>
      {rider.clearanceStatus !== 'cleared' && (
        <Card>
          <p className="m-strong">Waiting for clearance</p>
          <p style={hint}>An administrator checks your details before you receive jobs. You can still see the app.</p>
        </Card>
      )}
      <SectionTitle title="My jobs" hint={`${myJobs.length} assigned`} />
      <div className="m-grid">
        {myJobs.map((item) => (
          <Card key={item.id}>
            <div className="m-row-between">
              <p className="m-strong">{item.title}</p>
              <Badge label={item.status === 'RIDER_ASSIGNED' && !item.riderAccepted ? 'New job' : JOB_STATUS[item.status] ?? item.status} tone={item.status === 'CLOSED_COMPLETED' ? 'green' : 'blue'} />
            </div>
            <p style={hint}>{(KIND[item.type] ?? KIND.errand).how}</p>
            <p style={hint}>Budget ${item.estimatedAmount.toFixed(2)} · {item.createdAt}</p>
            {item.priceChange?.status === 'pending' ? <p style={hint}>Waiting for the caregiver to answer your new total of ${item.priceChange.amount.toFixed(2)}.</p> : null}
            {item.priceChange?.status === 'declined' ? <p style={hint}>The caregiver declined the new total. Keep to the budget.</p> : null}
            <div className="m-row">
              {item.status === 'RIDER_ASSIGNED' && !item.riderAccepted ? (
                <>
                  <Button title="Accept job" onPress={() => void call('POST', `/concierge/requests/${item.id}/rider-accept`, {}, (draft) => {
                    const found = draft.requests.find((entry) => entry.id === item.id);
                    if (found) found.riderAccepted = true;
                  })} />
                  <Button title="Hand it back" variant="secondary" onPress={() => void call('POST', `/concierge/requests/${item.id}/rider-decline`, {})} />
                </>
              ) : (
                <Button title="Open job" variant="secondary" onPress={() => setSelected(item.id)} />
              )}
              {data.seniors.find((entry) => entry.id === item.seniorId) ? <MessageButton role="senior" name={data.seniors.find((entry) => entry.id === item.seniorId)?.name} /> : null}
              {item.status === 'RIDER_ASSIGNED' && item.riderAccepted ? <Button title={`Arrived at ${(KIND[item.type] ?? KIND.errand).place}`} onPress={() => setStatus(item, 'FULFILLMENT_IN_PROGRESS')} /> : null}
              {item.status === 'RIDER_ASSIGNED' && item.riderAccepted ? <Button title="Hand it back" variant="secondary" onPress={() => void call('POST', `/concierge/requests/${item.id}/rider-decline`, {})} /> : null}
            </div>
          </Card>
        ))}
      </div>

      {selected !== null && request ? (
        <Sheet title={request.title} onClose={() => setSelected(null)}>
          <Badge label={JOB_STATUS[request.status] ?? request.status} tone="blue" />
          <p style={hint}>{request.description}</p>
          <Reach senior={data.seniors.find((entry) => entry.id === request.seniorId)} />
          {request.status === 'FULFILLMENT_IN_PROGRESS' && request.priceChange?.status !== 'pending' ? (
            <>
              <Field label={(KIND[request.type] ?? KIND.errand).receipt} value={receipt} onChange={setReceipt} numeric placeholder="0.00" />
              <Button title={(KIND[request.type] ?? KIND.errand).save} onPress={() => uploadReceipt(request)} />
            </>
          ) : null}
          {request.riderAccepted && (request.status === 'RIDER_ASSIGNED' || request.status === 'FULFILLMENT_IN_PROGRESS') && request.priceChange?.status !== 'pending' ? (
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
          {request.status === 'RECEIPT_PENDING_VERIFY' ? (
            <>
              <p style={hint}>Ask the senior for the 4-digit Safe-Entry PIN.</p>
              <Field label="Safe-Entry PIN" value={pin} onChange={(value) => setPin(value.replace(/\D/g, '').slice(0, 4))} numeric placeholder="0000" />
              <Button title="Verify PIN & complete" onPress={() => verifyPin(request)} />
            </>
          ) : null}
          <div style={{ marginTop: 14 }}><SectionTitle title="Timeline" /></div>
          {request.timeline.map((entry, index) => (
            <div key={`${entry.state}-${index}`} className="m-timeline">
              <p className="m-strong">{entry.state.replaceAll('_', ' ')}</p>
              <p style={hint}>{entry.note} · {entry.at}</p>
            </div>
          ))}
        </Sheet>
      ) : null}
    </Screen>
  );
}

export function RiderMapScreen() {
  const RIDER_ID = useRiderId();
  const { data } = useMobile();
  const fix = useLatestFix();
  const rider = data.riders.find((item) => item.id === RIDER_ID) ?? NO_RIDER;
  const active = data.requests.find((item) => item.riderId === RIDER_ID && item.status !== 'CLOSED_COMPLETED');
  const incident = data.incidents.find((item) => item.riderId === RIDER_ID && !item.resolvedAt);
  const jobSeniorId = incident?.seniorId ?? active?.seniorId;
  const senior = data.seniors.find((item) => item.id === jobSeniorId);
  const destination = senior?.position ? { lat: senior.position.lat, lng: senior.position.lng } : null;

  const points = [fix, destination].filter((point): point is { lat: number; lng: number } => Boolean(point));
  const lats = points.map((point) => point.lat);
  const lngs = points.map((point) => point.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const place = (point: { lat: number; lng: number }) => ({
    left: `${10 + ((point.lng - minLng) / (maxLng - minLng || 1)) * 80}%`,
    top: `${10 + ((maxLat - point.lat) / (maxLat - minLat || 1)) * 80}%`,
  });

  const km = fix && destination ? distanceKm(fix, destination) : null;
  const minutes = km === null ? null : Math.max(2, Math.round((km / 25) * 60));
  const updated = fix ? new Date(fix.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null;

  return (
    <Screen title="Live Navigation" subtitle={fix ? 'Your GPS is on' : 'Waiting for GPS'}>
      <div className="m-rider-map">
        {fix ? <div className="m-rider-pin" style={{ background: colors.blue, ...place(fix) }}>YOU</div> : null}
        {destination ? <div className="m-rider-pin" style={{ background: colors.red, ...place(destination) }}>DEST</div> : null}
        {!fix && !destination ? (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 }}>
            <LocateFixed size={30} color={colors.muted} />
            <p style={hint}>Allow location to see your position on the map.</p>
          </div>
        ) : null}
        <div style={{ position: 'absolute', left: 12, bottom: 12, background: 'rgba(255,255,255,0.92)', borderRadius: 8, padding: 8 }}>
          <p style={hint}>
            {fix ? `GPS ±${Math.round(fix.accuracy ?? 0)} m · updated ${updated}` : 'GPS not available yet'}
          </p>
          <p style={hint}>
            {destination && senior ? `Destination: ${senior.name}` : 'No destination until a job or SOS is assigned'}
          </p>
        </div>
      </div>
      <Card>
        <div className="m-row-between">
          <p className="m-strong">{active?.title ?? incident?.reason ?? 'No active assignment'}</p>
          {active ? <Badge label={active.status} tone="blue" /> : null}
        </div>
        <p style={hint}>
          {km !== null && minutes !== null
            ? `${km.toFixed(1)} km away · about ${minutes} min by car`
            : destination
              ? 'Turn on GPS to see the distance.'
              : active?.description ?? 'Accept a job to see the route.'}
        </p>
        {rider.status === 'offline' ? <p style={hint}>You are offline. Go online in Jobs to receive work.</p> : null}
        <Button
          title="Open directions"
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
  const earnings = completed.reduce((sum, item) => sum + (item.capturedAmount ?? 0), 0);

  return (
    <Screen title="Earnings & Float" subtitle="Stripe Connect payout summary">
      <Card>
        <StatRow label="Completed jobs" value={completed.length} />
        <StatRow label="Captured earnings" value={`$${earnings.toFixed(2)}`} />
        <StatRow label="Cash float cleared" value={`$${rider.clearanceLimit}`} hint="Fleet manager limit" />
      </Card>
      <SectionTitle title="Job history" />
      <div className="m-grid">
        {completed.map((item) => (
          <Card key={item.id}>
            <div className="m-row-between">
              <p className="m-strong">{item.title}</p>
              <p className="m-strong">${(item.capturedAmount ?? 0).toFixed(2)}</p>
            </div>
            <p style={hint}>{item.id} · {item.createdAt}</p>
          </Card>
        ))}
      </div>
    </Screen>
  );
}

export function RiderProfileScreen() {
  const RIDER_ID = useRiderId();
  const { data, call } = useMobile();
  const rider = data.riders.find((item) => item.id === RIDER_ID) ?? NO_RIDER;
  const [teamCode, setTeamCode] = useState('');
  const [joining, setJoining] = useState(false);
  const joinTeam = async () => {
    if (!teamCode.trim()) return;
    setJoining(true);
    const result = await call<{ seniorName: string }>('POST', '/family-circles/rider-join', { code: teamCode.trim() });
    setJoining(false);
    if (result) {
      setTeamCode('');
      alertUser('You joined the team', `You will now get errands and emergency checks for ${result.seniorName}.`);
    }
  };

  const toggle = () => {
    const status = rider.status === 'offline' ? 'online' : 'offline';
    void call('POST', `/dispatch/riders/${RIDER_ID}/status`, { status }, (draft) => {
      const found = draft.riders.find((item) => item.id === RIDER_ID);
      if (found) found.status = status;
    });
  };

  return (
    <Screen title="Rider Profile" subtitle="Clearance and availability">
      <div className="m-grid">
        <Card>
          <div className="m-row" style={{ gap: 12 }}>
            <Avatar initials={rider.initials} photo={rider.photo} color={colors.blue} size={54} />
            <div>
              <p className="m-strong">{rider.name}</p>
              <p style={hint}>★ {rider.rating} · {rider.jobsCompleted} jobs · {rider.phone}</p>
            </div>
          </div>
          <div className="m-row-between" style={{ marginTop: 12 }}>
            <Badge label={rider.status} tone={rider.status === 'offline' ? 'neutral' : 'green'} />
            <Button title={rider.status === 'offline' ? 'Go online' : 'Go offline'} variant="secondary" onPress={toggle} />
          </div>
        </Card>
        <Card>
          <p className="m-strong">Care teams</p>
          <p style={hint}>You get errands and emergency checks from the families whose team you join.</p>
          {data.seniors.length === 0 ? <p style={hint}>You are not on a care team yet. Ask a caregiver for a rider code.</p> : null}
          {data.seniors.map((senior) => (
            <div key={senior.id} className="m-row" style={{ gap: 8, marginTop: 10 }}>
              <BadgeCheck size={17} color={colors.green} />
              <span style={{ fontSize: 13, color: colors.muted }}>{senior.name} · {senior.location}</span>
            </div>
          ))}
          <Field label="Rider code from a caregiver" value={teamCode} onChange={(value) => setTeamCode(value.toUpperCase())} placeholder="Code from your caregiver" />
          <Button title={joining ? 'Joining…' : 'Join care team'} onPress={() => void joinTeam()} disabled={joining || !teamCode.trim()} />
          <p style={hint}>Clearance: {rider.clearanceStatus === 'cleared' ? `cleared, cash limit $${rider.clearanceLimit}` : 'waiting. Joining a caregiver’s team clears you for it.'}</p>
        </Card>
      </div>
    </Screen>
  );
}
