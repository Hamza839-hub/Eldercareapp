import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Activity, AlertTriangle, BadgeCheck, Banknote, ClipboardCheck, FileCheck2, LayoutDashboard,
  MapPinned, MessagesSquare, Radio, ShieldAlert, Siren, Truck, Users, UsersRound,
} from 'lucide-react';
import {
  CONCIERGE_TRANSITIONS, PERMISSIONS, SOS_TRANSITIONS,
  type ConciergeRequest, type Rider, type SosIncident, type SosState,
} from '@eldercare/shared';
import { apiCall, apiRequest } from '../api/client';
import { AppShell, type NavItem } from '../components/AppShell';
import { Avatar, Badge, Button, Card, Empty, Field, Modal, SectionTitle, Stat, Timeline } from '../components/ui';
import { useApp } from '../state/AppProvider';
import { People } from './People';
import { ChatMonitor } from './ChatMonitor';
import { FamilyMap } from './FamilyMap';
import { RiderRadar } from './RiderRadar';
// The console's own styles. Loaded only when an administrator opens it, so the other portals are not touched.
import '../styles.legacy.css';

const nav: NavItem[] = [
  { to: '/admin/overview', label: 'Overview', icon: <LayoutDashboard size={18} /> },
  { to: '/admin/people', label: 'People', icon: <Users size={18} /> },
  { to: '/admin/chats', label: 'Chat Monitor', icon: <MessagesSquare size={18} /> },
  { to: '/admin/monitor', label: 'Family Monitor', icon: <Activity size={18} /> },
  { to: '/admin/dispatch', label: 'Live Dispatch', icon: <MapPinned size={18} /> },
  { to: '/admin/sos', label: 'SOS War Room', icon: <Siren size={18} /> },
  { to: '/admin/fleet', label: 'Fleet Clearance', icon: <Truck size={18} /> },
  { to: '/admin/finance', label: 'Stripe Ledger', icon: <Banknote size={18} /> },
  { to: '/admin/team', label: 'Team & RBAC', icon: <UsersRound size={18} /> },
];

const titles: Record<string, string> = {
  overview: 'Operations Overview',
  people: 'Caregivers, Seniors & Riders',
  chats: 'Chat Monitor: all conversations',
  monitor: 'Family Safety Monitor',
  dispatch: 'Live Map & Dispatch Queue',
  sos: 'Emergency SOS War Room',
  fleet: 'Fleet Clearance & Cash Ledger',
  finance: 'Stripe Ledger & Vault Audit',
  team: 'Team Roles & Permissions',
};

function toneForStatus(status: string): 'green' | 'amber' | 'red' | 'blue' | 'neutral' {
  if (status.includes('COMPLETED') || status === 'cleared' || status === 'RESOLVED_SAFE') return 'green';
  if (status.includes('PENDING') || status.includes('CAPTUR') || status.includes('WARNING')) return 'amber';
  if (status.includes('SOS') || status.includes('ESCALATED') || status.includes('CANCELED') || status === 'revoked') return 'red';
  if (status.includes('IN_PROGRESS') || status.includes('ASSIGNED') || status === 'online') return 'blue';
  return 'neutral';
}

export function AdminPortal() {
  const { pathname } = useLocation();
  const section = pathname.split('/')[2] ?? 'overview';
  const { data } = useApp();
  const activeSos = data.incidents.filter((item) => !item.resolvedAt && !item.status.includes('ARCHIVED'));

  return (
    <AppShell
      brand="Operations Console"
      title={titles[section] ?? 'Operations Overview'}
      subtitle="Live coordination for concierge, safety and fleet teams"
      nav={nav}
      actions={
        activeSos.length > 0 ? (
          <Link to="/admin/sos" className="btn btn-danger btn-sm"><Siren size={14} /> {activeSos.length} active SOS</Link>
        ) : undefined
      }
    >
      <div className="stack">
        {section === 'overview' && <Overview />}
        {section === 'people' && <People />}
        {section === 'chats' && <ChatMonitor />}
        {section === 'monitor' && <FamilyMonitor />}
        {section === 'dispatch' && <Dispatch />}
        {section === 'sos' && <WarRoom />}
        {section === 'fleet' && <Fleet />}
        {section === 'finance' && <Finance />}
        {section === 'team' && <Team />}
        {!titles[section] && <Empty title="Module not found" hint="Choose a module from the sidebar." />}
      </div>
    </AppShell>
  );
}

type Metrics = { activeJobs: number; pendingApprovals: number; onlineRiders: number; activeSos: number; monitoredSeniors: number };

function Overview() {
  const { data } = useApp();
  const [metrics, setMetrics] = useState<Metrics | null>(null);

  // The server counts these, so the numbers match what dispatch and safety teams act on. Re-read when the live data changes.
  useEffect(() => {
    void apiRequest<Metrics>('GET', '/admin/metrics').then((result) => setMetrics(result));
  }, [data.requests, data.incidents, data.riders, data.seniors]);

  const activeJobs = data.requests.filter((item) => ['RIDER_ASSIGNED', 'FULFILLMENT_IN_PROGRESS', 'RECEIPT_PENDING_VERIFY'].includes(item.status));
  const openSos = data.incidents.filter((item) => !item.resolvedAt);

  return (
    <div className="stack">
      <div className="grid grid-4">
        <Stat label="Active jobs" value={metrics?.activeJobs ?? activeJobs.length} hint="Live concierge work" icon={<Truck size={20} />} />
        <Stat label="Pending approvals" value={metrics?.pendingApprovals ?? data.requests.filter((item) => item.status === 'DRAFT_PENDING_APPROVAL').length} tone="amber" hint="Payer holds waiting" icon={<ClipboardCheck size={20} />} />
        <Stat label="Online riders" value={metrics?.onlineRiders ?? data.riders.filter((item) => item.status !== 'offline').length} tone="green" hint="Cleared for dispatch" icon={<Radio size={20} />} />
        <Stat label="Open SOS incidents" value={metrics?.activeSos ?? openSos.length} tone="red" hint={`${metrics?.monitoredSeniors ?? data.seniors.length} seniors monitored`} icon={<Siren size={20} />} />
      </div>
      <div className="grid grid-2">
        <Card title="Live rider radar" subtitle="Riders and seniors sharing their location now" action={<Link className="link" to="/admin/dispatch">Open dispatch →</Link>} padded={false}>
          <RiderMap />
        </Card>
        <div className="stack">
          <Card title="Request pipeline" subtitle="All concierge work in the current shift">
            <div className="list">
              {data.requests.slice(0, 5).map((request) => (
                <div className="list-item" key={request.id}>
                  <div className="item-main"><strong>{request.title}</strong><small>{request.id} · {request.seniorId}</small></div>
                  <Badge tone={toneForStatus(request.status)}>{request.status.replaceAll('_', ' ')}</Badge>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Safety queue" subtitle="Active and recent emergency incidents">
            <div className="list">
              {data.incidents.slice(0, 3).map((incident) => (
                <div className="list-item" key={incident.id}>
                  <div className="item-main"><strong>{incident.id} · {incident.type} SOS</strong><small>{incident.location} · {incident.triggeredAt}</small></div>
                  <Badge tone={toneForStatus(incident.status)}>{incident.status.replaceAll('_', ' ')}</Badge>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** Read-only operations view of the come.pdf monitoring signals. */
function FamilyMonitor() {
  const { data } = useApp();
  const priorityEvents = data.sensorEvents.filter((item) => item.priority !== 'info');
  const pendingReminders = data.reminders.filter((item) => !item.confirmedAt);

  return (
    <div className="stack">
      <div className="grid grid-4">
        <Stat label="Sensor events today" value={data.sensorEvents.length} hint="Passive monitoring" icon={<Activity size={20} />} />
        <Stat label="Priority alerts" value={priorityEvents.length} tone="amber" hint="Late medicine, panic, hospital" icon={<AlertTriangle size={20} />} />
        <Stat label="Icon messages" value={data.careMessages.length} tone="purple" hint="Feelings and care needs" icon={<UsersRound size={20} />} />
        <Stat label="Unconfirmed reminders" value={pendingReminders.length} tone="blue" hint="Daily health routine" icon={<ClipboardCheck size={20} />} />
      </div>
      <div className="grid grid-2">
        <Card title="Automatic sensor timeline" subtitle="Passive activity signals from the home">
          <div className="list">
            {data.sensorEvents.map((event) => (
              <div className="list-item" key={event.id}>
                <div className="item-main">
                  <strong>{event.at} · {event.title}</strong>
                  <small>{event.detail} · {event.date} · {event.seniorId}</small>
                </div>
                <Badge tone={toneForStatus(event.priority)}>{event.priority}</Badge>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Private family map" subtitle="Only consenting members are shown">
          <FamilyMap height={340} />
        </Card>
      </div>
      <div className="grid grid-2">
        <Card title="Care-need icon messages" subtitle="Sent from the mobile feelings board">
          <div className="list">
            {data.careMessages.map((message) => (
              <div className="list-item" key={message.id}>
                <div className="item-main">
                  <strong>{message.emoji} {message.label}</strong>
                  <small>{message.category} · {message.sender} · {message.at}</small>
                </div>
                {message.sharedWithFamily && <Badge tone="blue">shared</Badge>}
              </div>
            ))}
          </div>
        </Card>
        <Card title="Daily health reminders" subtitle="Confirmation status from the mobile app">
          <div className="list">
            {data.reminders.map((reminder) => (
              <div className="list-item" key={reminder.id}>
                <div className="item-main">
                  <strong>{reminder.title} · {reminder.time}</strong>
                  <small>{reminder.detail} · {reminder.date}</small>
                </div>
                <Badge tone={reminder.confirmedAt ? 'green' : 'amber'}>
                  {reminder.confirmedAt ? 'confirmed' : 'pending'}
                </Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

function RiderMap() {
  return <RiderRadar />;
}

function Dispatch() {
  const { data, call } = useApp();
  const [selected, setSelected] = useState<string | null>(null);
  const [pickedRider, setRiderId] = useState('');
  // Default to the first cleared rider; a hard-coded id would not exist in a real fleet.
  const riderId = pickedRider || data.riders.find((item) => item.clearanceStatus === 'cleared')?.id || '';
  const [nearest, setNearest] = useState('');
  const request = data.requests.find((item) => item.id === selected);

  /** Asks the server for the closest cleared, online rider to the senior and selects them. */
  const findNearest = async (item: ConciergeRequest) => {
    setNearest('Searching…');
    const result = await apiCall<{ rider: Rider; distanceMeters: number }>('POST', '/dispatch/find-rider', { seniorId: item.seniorId });
    if (result.error || !result.data) {
      setNearest(
        /position|GPS/i.test(result.error ?? '')
          ? 'This senior’s phone has not shared a location yet, so distance cannot be worked out. Choose a rider below.'
          : (result.error ?? 'No rider found'),
      );
      return;
    }
    setRiderId(result.data.rider.id);
    setNearest(`${result.data.rider.name} is ${(result.data.distanceMeters / 1000).toFixed(1)} km away and selected below.`);
  };

  const advance = (item: ConciergeRequest, event: string) => {
    const target = CONCIERGE_TRANSITIONS[item.status].find((transition) => transition.event === event)?.next;
    if (!target) return;
    if (event === 'PAYER_APPROVE') {
      void call('POST', `/concierge/requests/${item.id}/approve`, { amount: item.estimatedAmount }, (draft) => {
        const found = draft.requests.find((entry) => entry.id === item.id);
        if (found) found.status = target;
      });
    } else if (event === 'DISPATCH_RIDER') {
      void call('POST', `/dispatch/requests/${item.id}/assign`, { riderId }, (draft) => {
        const found = draft.requests.find((entry) => entry.id === item.id);
        if (found) { found.status = target; found.riderId = riderId; }
      });
    } else if (event === 'RIDER_ARRIVE_STORE') {
      void call('PATCH', `/concierge/requests/${item.id}`, { event }, (draft) => {
        const found = draft.requests.find((entry) => entry.id === item.id);
        if (found) found.status = target;
      });
    }
  };

  const cancel = async (item: ConciergeRequest) => {
    if (!window.confirm(`Cancel ${item.id} · ${item.title}? Any card hold will be released.`)) return;
    void call('POST', `/concierge/requests/${item.id}/cancel`, {}, (draft) => {
      const found = draft.requests.find((entry) => entry.id === item.id);
      if (found) found.status = 'CANCELED_REFUNDED';
    });
  };
  const cancellable = (item: ConciergeRequest) => item.status !== 'CLOSED_COMPLETED' && item.status !== 'CANCELED_REFUNDED';

  return (
    <div className="grid grid-2" style={{ alignItems: 'start' }}>
      <Card title="Live rider radar" subtitle="Riders and seniors sharing their location now" padded={false}>
        <RiderMap />
      </Card>
      <div className="stack">
        <Card title="Dispatch queue" subtitle="Review, approve and assign concierge requests">
          <div className="list">
            {data.requests.map((item) => (
              <div className="list-item" key={item.id} style={{ alignItems: 'flex-start' }}>
                <div className="item-main">
                  <strong>{item.title}</strong>
                  <small>{item.id} · ${item.estimatedAmount.toFixed(2)} · {item.riderId ?? 'unassigned'}</small>
                  <Badge tone={toneForStatus(item.status)}>{item.status.replaceAll('_', ' ')}</Badge>
                </div>
                <div className="item-end">
                  <Button size="sm" variant="secondary" onClick={() => setSelected(item.id)}>Review</Button>
                  {item.status === 'DRAFT_PENDING_APPROVAL' && <Button size="sm" onClick={() => advance(item, 'PAYER_APPROVE')}>Approve hold</Button>}
                  {cancellable(item) && <Button size="sm" variant="danger" onClick={() => void cancel(item)}>Cancel</Button>}
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Available riders" subtitle="Cleared cash float and live status">
          <div className="list">
            {data.riders.map((rider) => (
              <div className="list-item" key={rider.id}>
                <Avatar initials={rider.initials} photo={rider.photo} color={rider.status === 'on_job' ? '#d1495b' : '#2b6cb0'} size={34} />
                <div className="item-main"><strong>{rider.name}</strong><small>Float ${rider.clearanceLimit} · {rider.jobsCompleted} jobs · ★ {rider.rating}</small></div>
                <Badge tone={toneForStatus(rider.status)}>{rider.status}</Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {request && (
        <Modal title={`${request.id} · ${request.title}`} onClose={() => setSelected(null)}>
          <div className="row-between">
            <Badge tone={toneForStatus(request.status)}>{request.status.replaceAll('_', ' ')}</Badge>
            <span className="hint">Estimated ${request.estimatedAmount.toFixed(2)}</span>
          </div>
          <p className="hint">{request.description}</p>
          <div className="row">
            {CONCIERGE_TRANSITIONS[request.status].map((transition) => (
              <Button key={transition.event} size="sm" onClick={() => advance(request, transition.event)}>
                {transition.event.replaceAll('_', ' ')}
              </Button>
            ))}
          </div>
          <div className="row">
            <Button size="sm" variant="secondary" onClick={() => void findNearest(request)}>Find nearest rider</Button>
            {nearest && <span className="hint">{nearest}</span>}
          </div>
          <Field label="Assign rider">
            <select value={riderId} onChange={(event) => setRiderId(event.target.value)}>
              {data.riders.filter((item) => item.clearanceStatus === 'cleared').map((item) => (
                <option key={item.id} value={item.id}>{item.name} · ${item.clearanceLimit} float</option>
              ))}
            </select>
          </Field>
          {cancellable(request) && <Button size="sm" variant="danger" onClick={() => { void cancel(request); setSelected(null); }}>Cancel this request</Button>}
          <SectionTitle title="Request timeline" />
          <Timeline entries={request.timeline} />
        </Modal>
      )}
    </div>
  );
}

function WarRoom() {
  const { data, call } = useApp();
  const [pickedId, setSelectedId] = useState('');
  // Data arrives after the first render, so fall back to the newest incident until one is picked.
  const selectedId = data.incidents.some((item) => item.id === pickedId) ? pickedId : (data.incidents[0]?.id ?? '');
  const incident = data.incidents.find((item) => item.id === selectedId);
  const senior = data.seniors.find((item) => item.id === incident?.seniorId);
  const active = data.incidents.filter((item) => !item.resolvedAt);
  const [erCard, setErCard] = useState<{
    name: string; bloodType?: string; allergies: string[]; conditions: string[]; physician?: string;
    emergencyContacts: Array<{ id: string; name: string; phone: string }>;
  } | null>(null);

  // The ER card comes from the audited endpoint, so opening it during an incident is recorded.
  useEffect(() => {
    setErCard(null);
    if (!incident?.seniorId) return;
    void apiRequest<{ payload: NonNullable<typeof erCard> }>('GET', `/vault/er-card?seniorId=${encodeURIComponent(incident.seniorId)}`).then(
      (result) => setErCard(result?.payload ?? null),
    );
  }, [incident?.seniorId]);

  const advance = (item: SosIncident, event: string) => {
    const href = `/sos/${item.id}/${event === 'ESCALATE' ? 'escalate' : event === 'WELFARE_RIDER_DISPATCHED' ? 'dispatch-welfare' : event === 'RIDER_CONFIRMS_SAFETY' ? 'resolve' : event === 'SUPERVISOR_CLOSE_INCIDENT' ? 'close' : '911'}`;
    void call('POST', href, {}, (draft) => {
      const found = draft.incidents.find((entry) => entry.id === item.id);
      const target = found ? SOS_TRANSITIONS[found.status as SosState].find((transition) => transition.event === event)?.next : undefined;
      if (found && target) {
        found.status = target as typeof found.status;
        found.timeline.push({ state: target, at: 'Just now', note: event.replaceAll('_', ' ') });
        if (target === 'RESOLVED_SAFE') found.resolvedAt = 'Just now';
      }
    });
  };

  return (
    <div className="stack">
      {active.length > 0 && (
        <div className="alert-banner">
          <Siren size={24} />
          <div className="grow">
            <strong>War room siren active · {active.length} incident(s)</strong>
            <span>Senior SOS alerts are routed directly to the nearest cleared rider · family notified automatically</span>
          </div>
          <Badge tone="red">LIVE</Badge>
        </div>
      )}
      <div className="grid grid-2">
        <Card title="Incident queue" subtitle="Acknowledge, escalate and resolve safety alerts">
          <div className="list">
            {data.incidents.map((item) => (
              <div className="list-item" key={item.id} style={{ alignItems: 'flex-start' }}>
                <div className="item-main">
                  <strong>{item.id} · {item.type.toUpperCase()} SOS</strong>
                  <small>{item.reason ?? 'Emergency SOS'} · {item.location} · {item.triggeredAt}</small>
                  <small>
                    {item.riderName
                      ? `Rider ${item.riderName} · ${item.riderStatus ?? 'alerted'} · ETA ${item.etaMinutes ?? '?'} min`
                      : 'Waiting for the nearest cleared rider'}
                  </small>
                  <Badge tone={toneForStatus(item.status)}>{item.status.replaceAll('_', ' ')}</Badge>
                </div>
                <div className="item-end">
                  <Button size="sm" variant="secondary" onClick={() => setSelectedId(item.id)}>Open</Button>
                  {!item.resolvedAt && <Button size="sm" variant="danger" onClick={() => advance(item, 'ESCALATE')}>Escalate</Button>}
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Offline ER card" subtitle="Encrypted payload available with zero connectivity">
          {senior ? (
            <div className="stack">
              <div className="row-between">
                <strong>{(erCard ?? senior).name} · {(erCard ?? senior).bloodType}</strong>
                <Badge tone="red">ER CARD</Badge>
              </div>
              <div><span className="stat-label">Allergies</span><p>{(erCard ?? senior).allergies.join(', ')}</p></div>
              <div><span className="stat-label">Conditions</span><p>{(erCard ?? senior).conditions.join(', ')}</p></div>
              <div><span className="stat-label">Physician</span><p>{(erCard ?? senior).physician}</p></div>
              <div>
                <span className="stat-label">Emergency contacts</span>
                {(erCard ?? senior).emergencyContacts.map((contact) => (
                  <p key={contact.id}>{contact.name} · {contact.phone}</p>
                ))}
              </div>
              <p className="hint">{erCard ? 'Opened from the audited ER card endpoint.' : 'Loading the audited ER card…'}</p>
            </div>
          ) : <Empty title="Select an incident" />}
        </Card>
      </div>

      {incident && (
        <Card title={`${incident.id} · Escalation controls`} subtitle="Each action follows the SOS incident state machine">
          <div className="stack">
            <div className="row">
              {SOS_TRANSITIONS[incident.status as SosState].map((transition) => (
                <Button key={transition.event} size="sm" variant={transition.event === 'ESCALATE_911' ? 'danger' : 'secondary'} onClick={() => advance(incident, transition.event)}>
                  {transition.event.replaceAll('_', ' ')}
                </Button>
              ))}
              {SOS_TRANSITIONS[incident.status as SosState].length === 0 && <span className="hint">This incident is closed and archived.</span>}
            </div>
            {incident.riderName && (
              <p className="hint">
                Direct rider link: {incident.riderName} · {incident.riderStatus ?? 'alerted'} · ETA {incident.etaMinutes ?? '?'} min · {incident.distanceKm ?? '?'} km away
              </p>
            )}
            <Timeline entries={incident.timeline} />
          </div>
        </Card>
      )}
    </div>
  );
}

/** Riders on a senior's care team see that profile and its live location. Administrators set it here. */
function CareTeams() {
  const { data, call } = useApp();
  const [editing, setEditing] = useState<(typeof data.seniors)[number] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  const open = (senior: (typeof data.seniors)[number]) => {
    setPicked(senior.riderIds ?? []);
    setEditing(senior);
  };

  const toggleRider = (riderId: string) =>
    setPicked((current) => (current.includes(riderId) ? current.filter((item) => item !== riderId) : [...current, riderId]));

  const save = () => {
    if (!editing) return;
    const seniorId = editing.id;
    const riderIds = picked;
    void call('PUT', `/admin/seniors/${seniorId}/riders`, { riderIds }, (draft) => {
      const senior = draft.seniors.find((item) => item.id === seniorId);
      if (senior) senior.riderIds = riderIds;
    });
    setEditing(null);
  };

  return (
    <Card title="Care teams" subtitle="Riders on a senior's care team see the profile and live location">
      {data.seniors.length === 0 ? <p className="hint">No senior profiles yet.</p> : null}
      {data.seniors.map((senior) => (
        <div key={senior.id} className="row-between">
          <strong>{senior.name}</strong>
          <span className="hint">{(senior.riderIds ?? []).length} on care team</span>
          <Button size="sm" variant="secondary" onClick={() => open(senior)}>Edit riders</Button>
        </div>
      ))}
      {editing && (
        <Modal title={`Care team · ${editing.name}`} onClose={() => setEditing(null)}>
          {data.riders.length === 0 ? <p className="hint">No riders have signed up yet.</p> : null}
          {data.riders.map((rider) => (
            <label key={rider.id} className="row">
              <input type="checkbox" checked={picked.includes(rider.id)} onChange={() => toggleRider(rider.id)} />
              <span>{rider.name}</span>
              <span className="hint">{rider.clearanceStatus}</span>
            </label>
          ))}
          <div className="row-between">
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={save}>Save care team</Button>
          </div>
        </Modal>
      )}
    </Card>
  );
}

function Fleet() {
  const { data, call } = useApp();
  const [editing, setEditing] = useState<Rider | null>(null);
  const [limit, setLimit] = useState('200');

  const save = () => {
    if (!editing) return;
    void call('PATCH', `/admin/riders/${editing.id}/clearance`, { limit: Number(limit), status: 'cleared' }, (draft) => {
      const rider = draft.riders.find((item) => item.id === editing.id);
      if (rider) { rider.clearanceLimit = Number(limit); rider.clearanceStatus = 'cleared'; }
    });
    setEditing(null);
  };

  const toggle = (rider: Rider) => {
    const status = rider.status === 'offline' ? 'online' : 'offline';
    void call('POST', `/dispatch/riders/${rider.id}/status`, { status }, (draft) => {
      const found = draft.riders.find((item) => item.id === rider.id);
      if (found) found.status = status;
    });
  };

  return (
    <div className="stack">
      <div className="grid grid-3">
        <Stat label="Cleared riders" value={data.riders.filter((item) => item.clearanceStatus === 'cleared').length} tone="green" icon={<BadgeCheck size={20} />} />
        <Stat label="Pending review" value={data.riders.filter((item) => item.clearanceStatus === 'pending').length} tone="amber" icon={<ClipboardCheck size={20} />} />
        <Stat label="Max floats in circulation" value={`$${data.riders.reduce((sum, item) => sum + item.clearanceLimit, 0)}`} tone="blue" icon={<Banknote size={20} />} />
      </div>
      <Card title="Fleet roster" subtitle="Verify IDs, background checks and cash-handling clearance">
        <div className="list">
          {data.riders.map((rider) => (
            <div className="list-item" key={rider.id}>
              <Avatar initials={rider.initials} photo={rider.photo} color={rider.clearanceStatus === 'cleared' ? '#2c7a7b' : '#c48114'} size={38} />
              <div className="item-main">
                <strong>{rider.name}</strong>
                <small>{rider.phone} · ★ {rider.rating || '—'} · {rider.jobsCompleted} jobs</small>
              </div>
              <Badge tone={toneForStatus(rider.clearanceStatus)}>{rider.clearanceStatus}</Badge>
              <Badge tone={toneForStatus(rider.status)}>{rider.status}</Badge>
              <span className="hint">Float ${rider.clearanceLimit}</span>
              <div className="row">
                <Button size="sm" variant="secondary" onClick={() => { setEditing(rider); setLimit(String(rider.clearanceLimit || 200)); }}>Edit clearance</Button>
                <Button size="sm" variant="ghost" onClick={() => toggle(rider)}>{rider.status === 'offline' ? 'Go online' : 'Go offline'}</Button>
              </div>
            </div>
          ))}
        </div>
      </Card>
      <CareTeams />
      {editing && (
        <Modal title={`Clearance · ${editing.name}`} onClose={() => setEditing(null)}>
          <Field label="Cash float limit (USD, max $200)"><input type="number" max={200} value={limit} onChange={(event) => setLimit(event.target.value)} /></Field>
          <p className="hint">Government ID, driving records and background checks are verified by the fleet manager before clearance.</p>
          <div className="row-between">
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={save}><FileCheck2 size={15} /> Approve clearance</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

type Ledger = { mode: string | null; totals: { captured: number; released: number } };

function Finance() {
  const { data, call } = useApp();
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const entries = data.requests.filter((item) => item.capturedAmount !== undefined);

  // Totals and the payment mode come from the server ledger, which is what was really captured.
  useEffect(() => {
    void apiRequest<Ledger>('GET', '/payments/ledger').then((result) => setLedger(result));
  }, [data.requests]);

  const captured = ledger?.totals.captured ?? entries.reduce((sum, item) => sum + (item.capturedAmount ?? 0), 0);
  const released = ledger?.totals.released ?? entries.reduce((sum, item) => sum + Math.max(0, item.estimatedAmount - (item.capturedAmount ?? 0)), 0);

  const capture = (request: ConciergeRequest) => {
    void call('POST', '/payments/capture', { requestId: request.id, amount: request.receiptTotal ?? request.estimatedAmount }, (draft) => {
      const found = draft.requests.find((item) => item.id === request.id);
      if (found) { found.capturedAmount = found.receiptTotal ?? found.estimatedAmount; found.status = 'CLOSED_COMPLETED'; }
    });
  };

  return (
    <div className="stack">
      <div className="grid grid-3">
        <Stat label="Captured total" value={`$${captured.toFixed(2)}`} tone="green" icon={<Banknote size={20} />} />
        <Stat label="Released holds" value={`$${released.toFixed(2)}`} tone="blue" icon={<Activity size={20} />} />
        <Stat label="Audit entries" value={entries.length} tone="purple" icon={<FileCheck2 size={20} />} />
      </div>
      <Card title="Stripe ledger" subtitle={`Manual-capture PaymentIntents reconciled with uploaded receipts · ${ledger?.mode === 'simulated' ? 'simulated (no real money)' : ledger?.mode ?? 'loading'}`}>
        <div className="list">
          {entries.map((item) => (
            <div className="list-item" key={item.id}>
              <div className="item-main">
                <strong>{item.title}</strong>
                <small>{item.id} · hold ${item.estimatedAmount.toFixed(2)} · captured ${(item.capturedAmount ?? 0).toFixed(2)} · released ${Math.max(0, item.estimatedAmount - (item.capturedAmount ?? 0)).toFixed(2)}</small>
              </div>
              <Badge tone="green">{item.status.replaceAll('_', ' ')}</Badge>
            </div>
          ))}
        </div>
      </Card>
      <AuditLog />
      <Card title="Awaiting finance audit" subtitle="Receipts pending verification and capture">
        <div className="list">
          {data.requests.filter((item) => item.capturedAmount === undefined).map((item) => (
            <div className="list-item" key={item.id}>
              <div className="item-main"><strong>{item.title}</strong><small>{item.id} · {item.status.replaceAll('_', ' ')}</small></div>
              <Button size="sm" onClick={() => capture(item)}><ShieldAlert size={14} /> Capture & archive</Button>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

type AuditEntry = { id?: string; at?: string; actorName?: string; actorRole?: string; action: string; resourceType?: string; resourceId?: string; seniorId?: string; detail?: string };

/** Read-only trail of sensitive actions (invites, vault access, task and care changes). */
function AuditLog() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);

  const load = () =>
    apiRequest<{ entries: AuditEntry[]; total: number }>('GET', '/audit').then((result) => {
      setEntries(result?.entries ?? []);
      setTotal(result?.total ?? 0);
      setLoaded(true);
    });

  useEffect(() => { void load(); }, []);

  return (
    <Card title="Audit log" subtitle={`Latest ${entries.length} of ${total} recorded actions · read-only`}>
      <div className="row" style={{ marginBottom: 8 }}>
        <Button size="sm" variant="secondary" onClick={() => void load()}>Refresh</Button>
      </div>
      <div className="list">
        {loaded && entries.length === 0 && <Empty title="No audit entries yet" hint="Actions such as invites and vault access appear here." />}
        {entries.slice(0, 50).map((entry, index) => (
          <div className="list-item" key={entry.id ?? index}>
            <div className="item-main">
              <strong>{entry.action}</strong>
              <small>{[entry.actorName && `${entry.actorName}${entry.actorRole ? ` (${entry.actorRole})` : ''}`, entry.resourceType && `${entry.resourceType} ${entry.resourceId ?? ''}`, entry.detail].filter(Boolean).join(' · ')}</small>
            </div>
            <small>{entry.at ? new Date(entry.at).toLocaleString() : ''}</small>
          </div>
        ))}
      </div>
    </Card>
  );
}

type OpenInvite = { code: string; role: string; circleRole: string | null; expiresAt: string };

/** Admins create senior profiles and the one-time code the senior uses to create their own login. */
function SeniorProfiles() {
  const { data, refresh } = useApp();
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [bloodType, setBloodType] = useState('');
  const [allergies, setAllergies] = useState('');
  const [conditions, setConditions] = useState('');
  const [message, setMessage] = useState('');
  const [invites, setInvites] = useState<Record<string, OpenInvite[]>>({});

  const loadInvites = (seniorId: string) =>
    apiRequest<{ invites: OpenInvite[] }>('GET', `/seniors/${seniorId}/invites`).then((result) =>
      setInvites((current) => ({ ...current, [seniorId]: result?.invites ?? [] })),
    );

  useEffect(() => {
    for (const senior of data.seniors) void loadInvites(senior.id);
  }, [data.seniors]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    const list = (value: string) => value.split(',').map((item) => item.trim()).filter(Boolean);
    const result = await apiCall('POST', '/seniors', {
      name: name.trim(), relation: relation.trim(), bloodType: bloodType.trim(), allergies: list(allergies), conditions: list(conditions),
    });
    if (result.error) return setMessage(result.error);
    setName(''); setRelation(''); setBloodType(''); setAllergies(''); setConditions('');
    setMessage('Senior profile created. Create a login code below so they can sign up.');
    await refresh();
  };

  const seniorLoginCode = async (seniorId: string) => {
    const result = await apiCall<OpenInvite>('POST', `/seniors/${seniorId}/invites`, { role: 'parent' });
    if (result.error) return setMessage(result.error);
    setMessage(`Senior login code: ${result.data?.code}. Share it with the senior; it works once.`);
    await loadInvites(seniorId);
  };

  return (
    <Card title="Senior profiles" subtitle="Create a profile, then give the senior a one-time code to create their own login.">
      <form className="stack" onSubmit={create}>
        <Field label="Full name"><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Arthur Morgan" /></Field>
        <Field label="Relation shown in the app"><input value={relation} onChange={(event) => setRelation(event.target.value)} placeholder="Dad" /></Field>
        <Field label="Blood type (optional)"><input value={bloodType} onChange={(event) => setBloodType(event.target.value)} placeholder="O+" /></Field>
        <Field label="Allergies (comma separated)"><input value={allergies} onChange={(event) => setAllergies(event.target.value)} /></Field>
        <Field label="Conditions (comma separated)"><input value={conditions} onChange={(event) => setConditions(event.target.value)} /></Field>
        <Button type="submit" disabled={!name.trim()}>Create senior profile</Button>
      </form>
      {message ? <p className="hint">{message}</p> : null}
      <div className="list">
        {data.seniors.map((senior) => (
          <div className="list-item" key={senior.id} style={{ alignItems: 'flex-start' }}>
            <div className="item-main">
              <strong>{senior.name}</strong>
              <small>{senior.id}</small>
              {(invites[senior.id] ?? []).map((invite) => (
                <small key={invite.code}>{invite.code} · {invite.role === 'parent' ? 'senior login' : invite.circleRole ?? 'member'} · expires {new Date(invite.expiresAt).toLocaleDateString()}</small>
              ))}
            </div>
            <Button size="sm" variant="secondary" onClick={() => void seniorLoginCode(senior.id)}>Senior login code</Button>
          </div>
        ))}
      </div>
    </Card>
  );
}

/** Estimated price per concierge service type. Requests cannot be created for a type without a price. */
function ServicePrices() {
  const TYPES = ['errand', 'grocery', 'bill', 'ride'] as const;
  const [values, setValues] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');

  useEffect(() => {
    void apiRequest<{ prices: Record<string, number> }>('GET', '/admin/service-prices').then((result) => {
      const next: Record<string, string> = {};
      for (const type of TYPES) next[type] = result?.prices?.[type] !== undefined ? String(result.prices[type]) : '';
      setValues(next);
    });
  }, []);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const prices: Record<string, number> = {};
    for (const type of TYPES) {
      if (values[type] === '' || values[type] === undefined) continue;
      const amount = Number(values[type]);
      if (!Number.isFinite(amount) || amount < 0) { setMessage(`Price for ${type} must be 0 or more.`); return; }
      prices[type] = amount;
    }
    const result = await apiCall('PUT', '/admin/service-prices', { prices });
    setMessage(result.error ?? 'Prices saved.');
  };

  return (
    <Card title="Service prices" subtitle="Estimate used for each concierge request type (USD). Bills use the amount entered by the payer.">
      <form className="stack" onSubmit={save}>
        {TYPES.map((type) => (
          <Field key={type} label={type[0].toUpperCase() + type.slice(1)}>
            <input type="number" min={0} step="0.01" value={values[type] ?? ''} onChange={(event) => setValues({ ...values, [type]: event.target.value })} disabled={type === 'bill'} placeholder={type === 'bill' ? 'Entered per request' : '0.00'} />
          </Field>
        ))}
        <Button type="submit">Save prices</Button>
      </form>
      {message ? <p className="hint">{message}</p> : null}
    </Card>
  );
}

type SmtpStatus = { configured: boolean; host: string | null; port: number; from: string | null; authenticated: boolean };

/** Team: roles, email (SMTP) settings, and accounts. People sign themselves up, so the console does not invite anyone. */
function Team() {
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string; email: string; role: string }>>([]);
  const [smtp, setSmtp] = useState<SmtpStatus | null>(null);
  const [testTo, setTestTo] = useState('');
  const [testMessage, setTestMessage] = useState('');

  const loadAccounts = () =>
    apiRequest<{ users: Array<{ id: string; name: string; email: string; role: string }> }>('GET', '/admin/users').then(
      (result) => setAccounts(result?.users ?? []),
    );
  const loadSmtp = () => apiRequest<SmtpStatus>('GET', '/admin/email-status').then((result) => setSmtp(result ?? null));

  useEffect(() => {
    void loadAccounts();
    void loadSmtp();
  }, []);

  const sendTest = async (event: FormEvent) => {
    event.preventDefault();
    setTestMessage('');
    const result = await apiCall<{ to: string }>('POST', '/admin/email-test', { to: testTo.trim() });
    setTestMessage(result.error ?? `Test email sent to ${result.data?.to ?? testTo}.`);
  };

  return (
    <div className="grid grid-2">
      <Card title="Care circle RBAC" subtitle="Permissions from the master blueprint">
        <div className="list">
          {PERMISSIONS.map((permission) => (
            <div className="list-item" key={permission.key}>
              <div className="item-main"><strong>{permission.label}</strong><small>{permission.key}</small></div>
              <div className="row">
                {(['payer', 'approver', 'viewer', 'caregiver'] as const).map((role) => (
                  <Badge key={role} tone={permission[role] ? 'green' : 'neutral'}>{role}</Badge>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>
      <Card title="Email (SMTP)" subtitle="Sign-up codes are emailed from this account. Settings live in apps/server/.env">
        {smtp ? (
          <div className="stack">
            <Badge tone={smtp.configured ? 'green' : 'amber'}>{smtp.configured ? 'Configured' : 'Not configured'}</Badge>
            <p className="hint">
              {smtp.configured
                ? `${smtp.host}:${smtp.port} · from ${smtp.from} · ${smtp.authenticated ? 'signed in' : 'no login'}`
                : 'Add SMTP_HOST and SMTP_FROM to apps/server/.env, then restart the server. Without email, people cannot finish signing up.'}
            </p>
          </div>
        ) : <p className="hint">Checking email settings…</p>}
        <form className="stack" onSubmit={sendTest}>
          <Field label="Send a test email to">
            <input type="email" value={testTo} onChange={(event) => setTestTo(event.target.value)} placeholder="you@example.com" />
          </Field>
          <Button type="submit" variant="secondary" disabled={!testTo.trim()}>Send test email</Button>
        </form>
        {testMessage ? <p className="hint">{testMessage}</p> : null}
      </Card>
      <div style={{ gridColumn: '1 / -1' }}><SeniorProfiles /></div>
      <ServicePrices />
      <Card title="Accounts" subtitle="Everyone who has an account. People create their own accounts in the mobile app.">
        <div className="list">
          {accounts.length === 0 && <Empty title="No accounts yet" hint="Accounts appear here as people sign up." />}
          {accounts.map((user) => (
            <div className="list-item" key={user.id}>
              <Avatar initials={user.name.split(' ').map((part) => part[0]).join('').slice(0, 2)} color="#7a5af8" size={36} />
              <div className="item-main"><strong>{user.name}</strong><small>{user.email}</small></div>
              <Badge tone="blue">{user.role}</Badge>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
