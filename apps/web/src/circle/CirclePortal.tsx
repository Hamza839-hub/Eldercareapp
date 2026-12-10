import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import type { Shift, Trip, TripStatus, TripType } from '@eldercare/shared';
import { apiCall, apiRequest, type CircleSummary } from '../api/client';
import { useApp } from '../state/AppProvider';
import { Avatar, Badge, Button, Card, Empty, Field } from '../components/ui';

/**
 * The care-circle portal for everyone who is not an operations administrator: primary caregivers, approvers,
 * active caregivers, family observers, healthcare providers, seniors and medical riders. What appears is decided by
 * the capabilities the server returned for the signed-in person. The server enforces the same rules on every call.
 */

const TRIP_TYPES: TripType[] = ['ONE_WAY', 'ROUND_TRIP', 'WAIT_AND_RETURN'];

/** Next steps a rider can take from each trip state. Mirrors the server's transition table. */
const RIDER_STEPS: Partial<Record<TripStatus, Array<{ to: TripStatus; label: string; needs?: 'pin' | 'note' }>>> = {
  RIDER_ASSIGNED: [
    { to: 'ACCEPTED', label: 'Accept trip' },
    { to: 'BOOKED', label: 'Decline trip' },
  ],
  ACCEPTED: [{ to: 'EN_ROUTE', label: 'Start driving' }],
  EN_ROUTE: [{ to: 'ARRIVED_PICKUP', label: 'Arrived at pickup' }],
  ARRIVED_PICKUP: [{ to: 'SENIOR_ONBOARD', label: 'Senior boarded (enter PIN)', needs: 'pin' }],
  SENIOR_ONBOARD: [{ to: 'ARRIVED_FACILITY', label: 'Arrived at facility' }],
  ARRIVED_FACILITY: [
    { to: 'WAITING', label: 'Wait on site' },
    { to: 'RETURN_TRIP', label: 'Start return trip' },
    { to: 'COMPLETED', label: 'Complete (drop-off note)', needs: 'note' },
  ],
  WAITING: [{ to: 'RETURN_TRIP', label: 'Start return trip' }],
  RETURN_TRIP: [{ to: 'COMPLETED', label: 'Complete (drop-off note)', needs: 'note' }],
};

function circleRoleLabel(role: string | null): string {
  switch (role) {
    case 'primary':
      return 'Primary caregiver';
    case 'approver':
      return 'Approver';
    case 'active_caregiver':
      return 'Active caregiver';
    case 'family':
      return 'Family observer';
    case 'provider':
      return 'Healthcare provider';
    case 'senior':
      return 'Senior';
    case 'rider':
      return 'Medical rider';
    default:
      return 'Member';
  }
}

/** What each permission means in everyday words. */
const CAPABILITY_TEXT: Record<string, string> = {
  view_summary: 'See the activity feed, tasks and status cards',
  view_phi: 'See medicines, doctors and health readings',
  manage_circle: 'Invite and remove circle members',
  manage_care_plan: 'Add or change medicines and doctors',
  log_care: 'Log health readings and medicine doses',
  confirm_own_meds: 'Confirm your own medicine reminders',
  vault_read: 'Open documents in the vault',
  vault_write: 'Upload and revoke vault documents',
  break_glass: 'Emergency access to the medical ID (always recorded)',
  manage_shifts: 'Schedule caregiver shifts',
  shift_checkin: 'Clock in and out of your own shifts',
  manage_tasks: 'Create and complete care tasks',
  claim_task: 'Volunteer for open tasks',
  book_trip: 'Book medical rides',
  request_services: 'Request errands, groceries, bills and rides',
  suggest_care: 'Send care suggestions for the primary caregiver to review',
  review_suggestion: 'Approve or reject provider suggestions',
  spending: 'Approve spending on requests',
};

const ROLE_TEXT: Record<string, string> = {
  primary: 'You run this care circle. You manage the care plan, members, spending and documents.',
  approver: 'You approve spending and can log care. You cannot change the care plan or the members.',
  active_caregiver: 'You give hands-on care. Medical details open while you are clocked in to a shift.',
  family: 'You follow how your loved one is doing and can volunteer for tasks. You cannot change care records.',
  provider: 'You review the medical record and send suggestions for the primary caregiver to approve.',
  senior: 'This is your own care profile. You can confirm your medicines and ask for help.',
};

/** The things worth telling a person they cannot do here, so a missing button is never a mystery. */
const LIMIT_TEXT: Array<[string, string]> = [
  ['manage_care_plan', 'change medicines or doctors'],
  ['manage_circle', 'invite or remove members'],
  ['spending', 'approve spending'],
  ['request_services', 'create requests'],
  ['vault_read', 'open the document vault'],
  ['view_phi', 'see medical details'],
];

/** The senior's `relation` is written from the primary caregiver's side ("Relation to you"), so only they see it. */
function relationLine(relation: string | undefined, role: string | null): string {
  return role === 'primary' && relation ? `Your ${relation.toLowerCase()}` : '';
}

function tabInfo(key: string, name: string, can: (capability: string) => boolean): { title: string; text: string } {
  switch (key) {
    case 'overview':
      return { title: 'Overview', text: `A summary of ${name} and what your role lets you do.` };
    case 'trips':
      return {
        title: 'Medical rides',
        text: can('book_trip') ? `Book and follow rides to appointments for ${name}.` : `Rides booked for ${name}. You can follow them but not book.`,
      };
    case 'shifts':
      return {
        title: 'Shifts',
        text: can('manage_shifts') ? `Schedule caregiver shifts for ${name} and read handoff notes.` : `Clock in when you start caring for ${name}, and clock out with a handoff note. Medical details open only while you are clocked in.`,
      };
    case 'care':
      return {
        title: 'Care plan',
        text: `Medicines, doctors and health readings for ${name}.${can('log_care') ? ' You can log new readings.' : ' This page is view-only for your role.'}`,
      };
    case 'vault':
      return {
        title: 'Documents & medical ID',
        text: can('vault_read')
          ? `Private documents for ${name}. Every open and change is recorded.${can('vault_write') ? ' You can upload and revoke.' : ' View-only for your role.'}`
          : `Emergency medical ID for ${name}. Opening it is recorded and alerts the primary caregiver.`,
      };
    case 'circle':
      return {
        title: 'Care circle',
        text: can('manage_circle') ? `Who helps care for ${name}. Invite people, set SOS backup contacts, or remove members.` : 'Join another circle with an invite code. Only the primary caregiver manages members.',
      };
    case 'requests':
      return {
        title: 'Errands & payments',
        text: `Errands, groceries, bills and rides for ${name}.${can('spending') ? ' You approve the spending.' : can('request_services') ? ' A payer approves the spending after you create a request.' : ' You can follow progress here.'}`,
      };
    case 'tasks':
      return {
        title: 'Care tasks',
        text: `Shared to-dos for ${name}.${can('manage_tasks') ? ' Add tasks and mark them done.' : can('claim_task') ? ' Volunteer for a task you can help with.' : ''}`,
      };
    case 'suggestions':
      return {
        title: 'Provider suggestions',
        text: can('review_suggestion') ? `Suggestions from healthcare providers for ${name}. Approve or reject each one.` : `Send a suggestion to ${name}’s primary caregiver. They decide whether to apply it.`,
      };
    default:
      return { title: '', text: '' };
  }
}

export function CirclePortal() {
  const { session, data, logout, refresh, refreshSession } = useApp();
  const [seniorId, setSeniorId] = useState<string>('');
  const location = useLocation();

  if (!session) return null;
  // Administrators work in the operations console, not in a care circle.
  if (session.role === 'admin') return <Navigate to="/admin" replace />;

  // Riders are trip-scoped and have no circle. Everyone else picks a senior from their circles.
  const isRider = session.role === 'rider';
  const circles = session.circles;
  const active: CircleSummary | undefined = circles.find((item) => item.seniorId === seniorId) ?? circles[0];
  const can = (capability: string) => Boolean(active?.capabilities.includes(capability));

  const tabs = [
    { to: 'overview', label: 'Overview', show: !isRider },
    { to: 'trips', label: isRider ? 'My jobs' : 'Trips', show: isRider || can('book_trip') || can('view_summary') },
    { to: 'shifts', label: 'Shifts (EVV)', show: !isRider && (can('shift_checkin') || can('manage_shifts')) },
    { to: 'care', label: 'Care plan', show: !isRider && can('view_phi') },
    { to: 'vault', label: 'Vault', show: !isRider && (can('vault_read') || can('break_glass') || can('view_phi')) },
    { to: 'circle', label: 'Circle', show: !isRider && (can('manage_circle') || can('view_summary')) },
    { to: 'requests', label: 'Requests', show: !isRider && (can('request_services') || can('spending') || can('view_summary')) },
    { to: 'tasks', label: 'Tasks', show: !isRider && can('view_summary') },
    { to: 'suggestions', label: 'Provider', show: !isRider && (can('suggest_care') || can('review_suggestion')) },
  ].filter((tab) => tab.show);

  const firstTab = tabs[0]?.to ?? 'trips';
  const currentKey = location.pathname.split('/')[2] ?? firstTab;
  const activeSenior = data.seniors.find((item) => item.id === active?.seniorId);
  const seniorName = active?.seniorName ?? 'your senior';
  const info = isRider
    ? { title: 'My jobs', text: 'Medical rides assigned to you. Accept a trip, follow each step, and complete it with the pickup PIN and a drop-off note.' }
    : tabInfo(currentKey, seniorName, can);
  const roleKey = active?.circleRole ?? '';

  return (
    <div className="admin-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">EC</span><div><strong>ElderCare</strong><small>Care circle</small></div></div>
        <div className="sidebar-user">
          <strong>{session.name}</strong>
          <small>{isRider ? 'Medical rider' : circleRoleLabel(active?.circleRole ?? null)}</small>
        </div>
        <nav className="sidebar-nav">
          {tabs.map((tab) => (
            <NavLink key={tab.to} to={`/circle/${tab.to}`} className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
              {tab.label}
            </NavLink>
          ))}
        </nav>
        <Button variant="ghost" size="sm" onClick={logout}>Sign out</Button>
      </aside>

      <main className="content">
        {!isRider && circles.length > 0 && (
          <div className="context-bar">
            <Avatar initials={activeSenior?.initials ?? seniorName.slice(0, 2).toUpperCase()} color={activeSenior?.avatarColor} size={46} />
            <div className="context-who">
              <small>Caring for</small>
              {circles.length > 1 ? (
                <select aria-label="Choose the senior you are viewing" value={active?.seniorId ?? ''} onChange={(event) => setSeniorId(event.target.value)}>
                  {circles.map((item) => (
                    <option key={item.seniorId} value={item.seniorId}>{item.seniorName}</option>
                  ))}
                </select>
              ) : (
                <strong>{seniorName}</strong>
              )}
              {activeSenior && <span>{[relationLine(activeSenior.relation, active?.circleRole ?? null), activeSenior.location].filter(Boolean).join(' · ')}</span>}
            </div>
            <div className="context-role">
              <small>Your role</small>
              <Badge tone="blue">{circleRoleLabel(active?.circleRole ?? null)}</Badge>
              <span>{ROLE_TEXT[roleKey] ?? ''}</span>
            </div>
          </div>
        )}
        {info.title && (
          <div className="page-intro">
            <h1>{info.title}</h1>
            <p>{info.text}</p>
          </div>
        )}
        {!isRider && circles.length === 0 ? (
          <Card title="No care circle yet">
            <Empty title="You are not linked to a senior yet" hint="Ask the primary caregiver for an invite code and enter it below." />
            <JoinCircle onJoined={refreshSession} />
          </Card>
        ) : (
          <Routes>
            <Route index element={<Navigate to={`/circle/${firstTab}`} replace />} />
            <Route path="overview" element={<Overview active={active} data={data} can={can} tabs={tabs} />} />
            <Route path="trips" element={<TripsView seniorId={active?.seniorId ?? ''} isRider={isRider} riderId={session.riderId} can={can} onChanged={refresh} />} />
            <Route path="shifts" element={<ShiftsView seniorId={active?.seniorId ?? ''} userId={session.id} can={can} onChanged={refresh} />} />
            <Route path="care" element={<CarePlan seniorId={active?.seniorId ?? ''} data={data} can={can} onChanged={refresh} />} />
            <Route path="vault" element={<VaultView seniorId={active?.seniorId ?? ''} can={can} onChanged={refresh} />} />
            <Route path="circle" element={<CircleView seniorId={active?.seniorId ?? ''} can={can} onJoined={refreshSession} />} />
            <Route path="requests" element={<RequestsView seniorId={active?.seniorId ?? ''} data={data} can={can} onChanged={refresh} />} />
            <Route path="tasks" element={<TasksView seniorId={active?.seniorId ?? ''} data={data} can={can} onChanged={refresh} />} />
            <Route path="suggestions" element={<SuggestionsView seniorId={active?.seniorId ?? ''} can={can} />} />
            <Route path="*" element={<Navigate to={`/circle/${firstTab}`} replace />} />
          </Routes>
        )}
      </main>
    </div>
  );
}

function Overview({
  active,
  data,
  can,
  tabs,
}: {
  active: CircleSummary | undefined;
  data: ReturnType<typeof useApp>['data'];
  can: (capability: string) => boolean;
  tabs: Array<{ to: string; label: string }>;
}) {
  if (!active) return null;
  const senior = data.seniors.find((item) => item.id === active.seniorId);
  const granted = active.capabilities.filter((capability) => CAPABILITY_TEXT[capability]);
  const limits = LIMIT_TEXT.filter(([capability]) => !can(capability)).map(([, text]) => text);
  const waiting = data.requests.filter((item) => item.seniorId === active.seniorId && item.status === 'DRAFT_PENDING_APPROVAL');
  const openTasks = data.tasks.filter((item) => item.seniorId === active.seniorId && item.status === 'upcoming');
  const meds = data.medications.filter((item) => item.seniorId === active.seniorId);
  const dueMeds = meds.filter((item) => item.status === 'pending' || item.status === 'missed');
  const sos = data.incidents.filter((item) => item.seniorId === active.seniorId && !item.resolvedAt);

  const attention: Array<{ text: string; to: string; tone: 'red' | 'amber' | 'blue' }> = [];
  if (sos.length) attention.push({ text: `${sos.length} active emergency alert${sos.length > 1 ? 's' : ''}`, to: 'overview', tone: 'red' });
  if (can('spending') && waiting.length) attention.push({ text: `${waiting.length} request${waiting.length > 1 ? 's' : ''} waiting for your approval`, to: 'requests', tone: 'amber' });
  if (can('view_phi') && dueMeds.length) attention.push({ text: `${dueMeds.length} medicine${dueMeds.length > 1 ? 's' : ''} not yet taken or missed`, to: 'care', tone: 'amber' });
  if (openTasks.length && tabs.some((tab) => tab.to === 'tasks')) attention.push({ text: `${openTasks.length} open task${openTasks.length > 1 ? 's' : ''}`, to: 'tasks', tone: 'blue' });

  return (
    <div className="stack">
      <Card title="Needs your attention" subtitle={`What is happening for ${active.seniorName} right now`}>
        {attention.length === 0 ? (
          <Empty title="Nothing needs attention" hint="New requests, missed medicines and alerts will show here." />
        ) : (
          <ul className="plain-list">
            {attention.map((item) => (
              <li key={item.text}>
                <Badge tone={item.tone}>{item.tone === 'red' ? 'Urgent' : item.tone === 'amber' ? 'To do' : 'Open'}</Badge>{' '}
                {item.text}{' '}
                {tabs.some((tab) => tab.to === item.to) && item.to !== 'overview' && <Link className="link" to={`/circle/${item.to}`}>Open →</Link>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid grid-2">
        <Card title="Your role" subtitle={circleRoleLabel(active.circleRole)}>
          <p className="hint">{ROLE_TEXT[active.circleRole ?? ''] ?? ''}</p>
          <h3 className="mini-title">You can</h3>
          <ul className="check-list">
            {granted.map((capability) => <li key={capability}>{CAPABILITY_TEXT[capability]}</li>)}
          </ul>
          {limits.length > 0 && (
            <>
              <h3 className="mini-title">You cannot</h3>
              <ul className="check-list muted-list">
                {limits.map((text) => <li key={text}>{text.charAt(0).toUpperCase() + text.slice(1)}</li>)}
              </ul>
            </>
          )}
        </Card>

        <Card title={senior?.name ?? active.seniorName} subtitle={senior ? [relationLine(senior.relation, active.circleRole), senior.location].filter(Boolean).join(' · ') || 'Profile' : 'Profile'}>
          {senior ? (
            <dl className="facts">
              <dt>Last seen</dt><dd>{senior.lastSeen || 'Not shared yet'}</dd>
              {senior.battery !== null && senior.battery !== undefined && (<><dt>Phone battery</dt><dd>{senior.battery}%</dd></>)}
              {can('view_phi') ? (
                <>
                  <dt>Blood type</dt><dd>{senior.bloodType || 'Not recorded'}</dd>
                  <dt>Allergies</dt><dd>{senior.allergies.length ? senior.allergies.join(', ') : 'None recorded'}</dd>
                  <dt>Conditions</dt><dd>{senior.conditions.length ? senior.conditions.join(', ') : 'None recorded'}</dd>
                  <dt>Main doctor</dt><dd>{senior.physician || 'Not recorded'}</dd>
                </>
              ) : (
                <><dt>Medical details</dt><dd>Hidden for your role</dd></>
              )}
            </dl>
          ) : (
            <Empty title="Profile not loaded" hint="Refresh to load the latest profile." />
          )}
        </Card>
      </div>

      <Card title="Where to go" subtitle="Pages available to your role">
        <div className="chip-row">
          {tabs.filter((tab) => tab.to !== 'overview').map((tab) => (
            <Link key={tab.to} className="btn btn-secondary btn-sm" to={`/circle/${tab.to}`}>{tab.label}</Link>
          ))}
        </div>
      </Card>
    </div>
  );
}

function TripsView({
  seniorId,
  isRider,
  riderId,
  can,
  onChanged,
}: {
  seniorId: string;
  isRider: boolean;
  riderId?: string;
  can: (capability: string) => boolean;
  onChanged: () => Promise<void>;
}) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [message, setMessage] = useState('');
  const [pin, setPin] = useState<Record<string, string>>({});
  const [note, setNote] = useState<Record<string, string>>({});
  const [booking, setBooking] = useState({ pickupAddress: '', dropoffAddress: '', scheduledAt: '', tripType: 'ONE_WAY' as TripType });

  const load = async () => {
    const path = isRider ? '/trips' : `/trips?seniorId=${encodeURIComponent(seniorId)}`;
    if (!isRider && !seniorId) return;
    const result = await apiCall<{ trips: Trip[] }>('GET', path);
    if (result.error) setMessage(result.error);
    else setTrips(result.data?.trips ?? []);
  };

  useEffect(() => {
    void load();
    // load depends on the selected senior and role only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seniorId, isRider]);

  const book = async (event: FormEvent) => {
    event.preventDefault();
    setMessage('');
    const result = await apiCall<Trip>('POST', '/trips', {
      seniorId,
      ...booking,
      scheduledAt: new Date(booking.scheduledAt).toISOString(),
    });
    if (result.error) setMessage(result.error);
    else {
      setMessage(`Trip booked. Pickup PIN: ${result.data?.pickupPin ?? 'shared with the senior'}.`);
      setBooking({ pickupAddress: '', dropoffAddress: '', scheduledAt: '', tripType: 'ONE_WAY' });
      await load();
      await onChanged();
    }
  };

  const move = async (trip: Trip, to: TripStatus, needs?: 'pin' | 'note') => {
    setMessage('');
    const body: Record<string, string> = { to };
    if (needs === 'pin') body.pin = pin[trip.id] ?? '';
    if (needs === 'note') body.note = note[trip.id] ?? '';
    const result = await apiCall<Trip>('POST', `/trips/${trip.id}/transition`, body);
    if (result.error) setMessage(result.error);
    else await load();
  };

  const deviation = async (trip: Trip) => {
    const result = await apiCall<Trip>('POST', `/trips/${trip.id}/deviation`, { note: 'Route deviation or long stop reported' });
    if (result.error) setMessage(result.error);
    else await load();
  };

  return (
    <div className="stack">
      {message && <p className="notice">{message}</p>}
      {!isRider && can('book_trip') && (
        <Card title="Book medical transport" subtitle="A 4-digit pickup PIN is issued. The senior shares it with the rider at pickup.">
          <form className="form-grid" onSubmit={book}>
            <Field label="Pickup address">
              <input required value={booking.pickupAddress} onChange={(e) => setBooking({ ...booking, pickupAddress: e.target.value })} />
            </Field>
            <Field label="Drop-off address">
              <input required value={booking.dropoffAddress} onChange={(e) => setBooking({ ...booking, dropoffAddress: e.target.value })} />
            </Field>
            <Field label="Scheduled time">
              <input required type="datetime-local" value={booking.scheduledAt} onChange={(e) => setBooking({ ...booking, scheduledAt: e.target.value })} />
            </Field>
            <Field label="Trip type">
              <select value={booking.tripType} onChange={(e) => setBooking({ ...booking, tripType: e.target.value as TripType })}>
                {TRIP_TYPES.map((type) => <option key={type} value={type}>{type.replace(/_/g, ' ')}</option>)}
              </select>
            </Field>
            <Button type="submit">Book trip</Button>
          </form>
        </Card>
      )}

      <Card title={isRider ? 'My jobs' : 'Scheduled trips'} subtitle={isRider ? 'Only trips assigned to you. Addresses appear once you are on the trip.' : undefined}>
        {trips.length === 0 ? (
          <Empty title="No trips" hint={isRider ? 'Nothing is assigned to you right now.' : 'Book a trip above to get started.'} />
        ) : (
          <div className="stack">
            {trips.map((trip) => {
              const steps = isRider ? RIDER_STEPS[trip.status] ?? [] : [];
              return (
                <div key={trip.id} className="list-row">
                  <div>
                    <strong>{trip.pickupAddress || 'Pickup hidden until you are on the trip'} → {trip.dropoffAddress || 'Drop-off hidden'}</strong>
                    <small>{new Date(trip.scheduledAt).toLocaleString()} · {trip.tripType.replace(/_/g, ' ')}</small>
                    <div className="chip-row"><Badge tone="blue">{trip.status.replace(/_/g, ' ')}</Badge>{trip.deviationFlag && <Badge tone="red">Deviation</Badge>}</div>
                  </div>
                  {!isRider && trip.pickupPin && <Badge tone="green">PIN {trip.pickupPin}</Badge>}
                  {isRider && steps.some((step) => step.needs === 'pin') && (
                    <Field label="Senior's PIN">
                      <input inputMode="numeric" maxLength={4} value={pin[trip.id] ?? ''} onChange={(e) => setPin({ ...pin, [trip.id]: e.target.value })} />
                    </Field>
                  )}
                  {isRider && steps.some((step) => step.needs === 'note') && (
                    <Field label="Drop-off handoff note">
                      <input value={note[trip.id] ?? ''} onChange={(e) => setNote({ ...note, [trip.id]: e.target.value })} />
                    </Field>
                  )}
                  <div className="chip-row">
                    {steps.map((step) => (
                      <Button key={step.to} size="sm" variant={step.to === 'BOOKED' ? 'secondary' : 'primary'} onClick={() => void move(trip, step.to, step.needs)}>
                        {step.label}
                      </Button>
                    ))}
                    {isRider && <Button size="sm" variant="ghost" onClick={() => void deviation(trip)}>Report deviation</Button>}
                    {!isRider && trip.status === 'BOOKED' && can('book_trip') && (
                      <Button size="sm" variant="danger" onClick={() => void move(trip, 'CANCELLED')}>Cancel</Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
      {isRider && riderId && <p className="hint">Signed in as rider {riderId}. Passenger PINs are never shown to riders.</p>}
    </div>
  );
}

function ShiftsView({
  seniorId,
  userId,
  can,
  onChanged,
}: {
  seniorId: string;
  userId: string;
  can: (capability: string) => boolean;
  onChanged: () => Promise<void>;
}) {
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [message, setMessage] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = async () => {
    if (!seniorId) return;
    const result = await apiCall<{ shifts: Shift[] }>('GET', `/shifts?seniorId=${encodeURIComponent(seniorId)}`);
    if (result.error) setMessage(result.error);
    else setShifts(result.data?.shifts ?? []);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seniorId]);

  const checkIn = (shift: Shift) => {
    setMessage('');
    if (!navigator.geolocation) {
      setMessage('This browser cannot share a location, so the check-in cannot be recorded.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const result = await apiCall<Shift>('POST', `/shifts/${shift.id}/check-in`, {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
        if (result.error) setMessage(result.error);
        else {
          setMessage('Checked in. Clinical access is now open for this shift.');
          await load();
          await onChanged();
        }
      },
      () => setMessage('Location permission is needed to check in at the senior\'s home.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const checkOut = async (shift: Shift) => {
    const result = await apiCall<Shift>('POST', `/shifts/${shift.id}/check-out`, { handoffNotes: notes[shift.id] ?? '' });
    if (result.error) setMessage(result.error);
    else {
      setMessage('Checked out. Handoff notes saved.');
      await load();
      await onChanged();
    }
  };

  const mine = can('shift_checkin') ? shifts.filter((item) => item.caregiverUserId === userId) : shifts;

  return (
    <div className="stack">
      {message && <p className="notice">{message}</p>}
      <Card title="Shifts" subtitle="Clock in and out at the senior's home. Clinical records open only while you are on duty.">
        {mine.length === 0 ? (
          <Empty title="No shifts" hint="Shifts appear here once a primary caregiver schedules them." />
        ) : (
          <div className="stack">
            {mine.map((shift) => (
              <div key={shift.id} className="list-row">
                <div>
                  <strong>{new Date(shift.scheduledStart).toLocaleString()} – {new Date(shift.scheduledEnd).toLocaleTimeString()}</strong>
                  <div className="chip-row"><Badge tone={shift.status === 'on_duty' ? 'green' : 'neutral'}>{shift.status.replace(/_/g, ' ')}</Badge></div>
                </div>
                {can('shift_checkin') && shift.status === 'scheduled' && <Button size="sm" onClick={() => checkIn(shift)}>Check in</Button>}
                {can('shift_checkin') && shift.status === 'on_duty' && (
                  <>
                    <Field label="Handoff notes">
                      <textarea rows={2} value={notes[shift.id] ?? ''} onChange={(e) => setNotes({ ...notes, [shift.id]: e.target.value })} />
                    </Field>
                    <Button size="sm" variant="secondary" onClick={() => void checkOut(shift)}>Check out</Button>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

const METRIC_LABEL: Record<string, string> = {
  bloodPressure: 'Blood pressure',
  bloodSugar: 'Blood sugar',
  temperature: 'Temperature',
  mood: 'Mood (1 to 5)',
  weight: 'Weight',
};

const MED_STATUS: Record<string, { label: string; tone: 'green' | 'amber' | 'red' | 'neutral' }> = {
  taken: { label: 'Taken', tone: 'green' },
  skipped: { label: 'Skipped', tone: 'amber' },
  missed: { label: 'Missed', tone: 'red' },
  pending: { label: 'Due', tone: 'neutral' },
};

function CarePlan({
  seniorId,
  data,
  can,
  onChanged,
}: {
  seniorId: string;
  data: ReturnType<typeof useApp>['data'];
  can: (capability: string) => boolean;
  onChanged: () => Promise<void>;
}) {
  const [message, setMessage] = useState('');
  const [metric, setMetric] = useState('bloodPressure');
  const medications = data.medications.filter((item) => item.seniorId === seniorId);
  const doctors = data.doctors.filter((item) => item.seniorId === seniorId);
  const vitals = data.vitals.filter((item) => item.seniorId === seniorId).slice(0, 10);

  const logVital = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const secondary = String(values.get('secondary') ?? '').trim();
    const result = await apiCall('POST', '/care-hub/vitals', {
      seniorId,
      metric,
      value: Number(values.get('value')),
      ...(metric === 'bloodPressure' && secondary ? { secondary: Number(secondary) } : {}),
    });
    if (result.error) setMessage(result.error);
    else {
      setMessage(`${METRIC_LABEL[metric]} reading saved.`);
      form.reset();
      await onChanged();
    }
  };

  return (
    <div className="stack">
      {message && <p className="notice">{message}</p>}
      <Card title="Medicines" subtitle="What is taken, when, and whether today’s dose was logged">
        {medications.length === 0 ? <Empty title="No medicines on record" hint="The primary caregiver adds them in the mobile app." /> : (
          <ul className="detail-list">
            {medications.map((item) => {
              const status = MED_STATUS[item.status] ?? MED_STATUS.pending;
              return (
                <li key={item.id}>
                  <div>
                    <strong>{item.name}</strong> <span className="hint">{item.strength ?? item.dose}{item.form ? ` · ${item.form}` : ''}</span>
                    <div className="hint">{item.schedule || item.time}</div>
                    {item.instructions ? <div className="hint">{item.instructions}</div> : item.purpose ? <div className="hint">For {item.purpose}</div> : null}
                  </div>
                  <div className="detail-side">
                    <Badge tone={status.tone}>{status.label}</Badge>
                    {item.lifecycle && item.lifecycle !== 'active' && <Badge tone="neutral">{item.lifecycle}</Badge>}
                    {item.lastTaken && <small>Last taken {item.lastTaken}</small>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card title="Doctors" subtitle="The care team. Tap a number to call.">
        {doctors.length === 0 ? <Empty title="No doctors on record" /> : (
          <ul className="detail-list">
            {doctors.map((item) => (
              <li key={item.id}>
                <div>
                  <strong>{item.name}</strong>
                  <div className="hint">{[item.specialty, item.clinic].filter(Boolean).join(' · ')}</div>
                  {item.note && <div className="hint">{item.note}</div>}
                </div>
                <div className="detail-side">{item.phone && <a className="link" href={`tel:${item.phone.replace(/[^+0-9]/g, '')}`}>{item.phone}</a>}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Health readings" subtitle="Most recent first">
        {vitals.length === 0 ? <Empty title="No readings logged yet" /> : (
          <ul className="detail-list">
            {vitals.map((item) => (
              <li key={item.id}>
                <div><strong>{METRIC_LABEL[item.metric] ?? item.metric}</strong></div>
                <div className="detail-side">
                  <strong>{item.value}{item.secondary !== undefined ? `/${item.secondary}` : ''} {item.unit}</strong>
                  <small>{item.date}</small>
                </div>
              </li>
            ))}
          </ul>
        )}
        {can('log_care') ? (
          <form className="form-grid" onSubmit={logVital}>
            <Field label="What was measured">
              <select value={metric} onChange={(event) => setMetric(event.target.value)}>
                {Object.entries(METRIC_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </Field>
            <Field label={metric === 'bloodPressure' ? 'Top number (systolic)' : 'Reading'}>
              <input name="value" type="number" step="any" min="0" required />
            </Field>
            {metric === 'bloodPressure' && (
              <Field label="Bottom number (diastolic)"><input name="secondary" type="number" step="any" min="0" /></Field>
            )}
            <Button type="submit">Log vital</Button>
          </form>
        ) : (
          <p className="hint">Your role can view readings but not log them.</p>
        )}
      </Card>
    </div>
  );
}

function VaultView({
  seniorId,
  can,
  onChanged,
}: {
  seniorId: string;
  can: (capability: string) => boolean;
  onChanged: () => Promise<void>;
}) {
  const [documents, setDocuments] = useState<Array<{ id: string; name: string; critical?: boolean }>>([]);
  const [message, setMessage] = useState('');
  const [name, setName] = useState('');

  const load = async () => {
    if (!seniorId || !can('vault_read')) return;
    const result = await apiCall<{ documents: Array<{ id: string; name: string; critical?: boolean }> }>(
      'GET',
      `/vault/documents?seniorId=${encodeURIComponent(seniorId)}`,
    );
    if (result.error) setMessage(result.error);
    else setDocuments(result.data?.documents ?? []);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seniorId]);

  const upload = async (event: FormEvent) => {
    event.preventDefault();
    const result = await apiCall('POST', '/vault/upload', { seniorId, name: name.trim(), critical: false });
    if (result.error) setMessage(result.error);
    else {
      setName('');
      setMessage('Document added to the vault.');
      await load();
      await onChanged();
    }
  };

  const revoke = async (id: string) => {
    const result = await apiCall('POST', `/vault/documents/${id}/revoke`);
    if (result.error) setMessage(result.error);
    else await load();
  };

  return (
    <div className="stack">
      {message && <p className="notice">{message}</p>}
      <EmergencyCard seniorId={seniorId} can={can} />
      {can('vault_read') && <Card title="Medical vault" subtitle="Every open and change is recorded in the audit log.">
        {documents.length === 0 ? <Empty title="No documents" /> : (
          <ul className="plain-list">
            {documents.map((doc) => (
              <li key={doc.id}>
                {doc.name} {doc.critical && <Badge tone="red">Critical</Badge>}
                {can('vault_write') && <Button size="sm" variant="ghost" onClick={() => void revoke(doc.id)}>Revoke</Button>}
              </li>
            ))}
          </ul>
        )}
        {can('vault_write') && (
          <form className="form-grid" onSubmit={upload}>
            <Field label="Document name"><input required value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Button type="submit">Add document</Button>
          </form>
        )}
      </Card>}
    </div>
  );
}

function CircleView({ seniorId, can, onJoined }: { seniorId: string; can: (capability: string) => boolean; onJoined: () => Promise<void> }) {
  const [members, setMembers] = useState<Array<{ userId: string; name: string; circleRole: string; isBackupSos: boolean }>>([]);
  const [message, setMessage] = useState('');
  const [inviteRole, setInviteRole] = useState('family');
  const [code, setCode] = useState<string | null>(null);

  const load = async () => {
    if (!seniorId || !can('manage_circle')) return;
    const result = await apiCall<{ members: Array<{ userId: string; name: string; circleRole: string; isBackupSos: boolean }> }>(
      'GET',
      `/seniors/${seniorId}/members`,
    );
    if (result.error) setMessage(result.error);
    else setMembers(result.data?.members ?? []);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seniorId]);

  const invite = async () => {
    const result = await apiRequest<{ code?: string }>('POST', '/family-circles/invite', { seniorId, circleRole: inviteRole });
    if (result === null) setMessage('Could not create the invite. Check your permissions.');
    else setCode(result.code ?? null);
  };

  const toggleBackup = async (userId: string, value: boolean) => {
    const result = await apiCall('POST', `/family-circles/members/${userId}/backup`, { seniorId, isBackupSos: value });
    if (result.error) setMessage(result.error);
    else await load();
  };

  const remove = async (userId: string) => {
    const result = await apiCall('DELETE', `/family-circles/members/${userId}?seniorId=${encodeURIComponent(seniorId)}`);
    if (result.error) setMessage(result.error);
    else await load();
  };

  if (!can('manage_circle')) {
    return (
      <div className="stack">
        <Card title="Care circle"><Empty title="Members are managed by the primary caregiver" /></Card>
        <Card title="Join another circle" subtitle="Enter an invite code from a family member."><JoinCircle onJoined={onJoined} /></Card>
      </div>
    );
  }

  return (
    <div className="stack">
      {message && <p className="notice">{message}</p>}
      <Card title="Members" subtitle="Backup SOS contacts are alerted in order if the primary does not respond.">
        {members.length === 0 ? <Empty title="No members yet" /> : (
          <ul className="plain-list">
            {members.map((member) => (
              <li key={member.userId}>
                {member.name} · {circleRoleLabel(member.circleRole)}{' '}
                <Button size="sm" variant="ghost" onClick={() => void toggleBackup(member.userId, !member.isBackupSos)}>
                  {member.isBackupSos ? 'Remove backup' : 'Make backup'}
                </Button>
                <Button size="sm" variant="danger" onClick={() => void remove(member.userId)}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Invite someone" subtitle="Share the code with the person. They join from the app.">
        <div className="form-grid">
          <Field label="Role in this circle">
            <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
              <option value="family">Family observer</option>
              <option value="approver">Approver</option>
              <option value="active_caregiver">Active caregiver</option>
              <option value="provider">Healthcare provider</option>
            </select>
          </Field>
          <Button onClick={() => void invite()}>Create invite</Button>
        </div>
        {code && <p className="notice">Invite code: <strong>{code}</strong></p>}
      </Card>
      <Card title="Join another circle" subtitle="Enter an invite code from a family member."><JoinCircle onJoined={onJoined} /></Card>
    </div>
  );
}

function TasksView({
  seniorId,
  data,
  can,
  onChanged,
}: {
  seniorId: string;
  data: ReturnType<typeof useApp>['data'];
  can: (capability: string) => boolean;
  onChanged: () => Promise<void>;
}) {
  const [message, setMessage] = useState('');
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const tasks = data.tasks.filter((item) => item.seniorId === seniorId && item.status !== 'archived');

  const addTask = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    const result = await apiCall('POST', '/care-hub/tasks', { seniorId, title: title.trim(), dueDate: dueDate.trim() || undefined });
    if (result.error) return setMessage(result.error);
    setTitle('');
    setDueDate('');
    setMessage('Task added.');
    await onChanged();
  };

  const setStatus = async (id: string, status: 'done' | 'upcoming' | 'archived') => {
    const result = await apiCall('PATCH', `/care-hub/tasks/${id}`, { status });
    if (result.error) return setMessage(result.error);
    await onChanged();
  };

  const claim = async (id: string) => {
    const result = await apiCall('POST', `/care-hub/tasks/${id}/claim`);
    if (result.error) setMessage(result.error);
    else {
      setMessage('Task claimed.');
      await onChanged();
    }
  };

  return (
    <div className="stack">
      {message && <p className="notice">{message}</p>}
      {can('manage_tasks') && (
        <Card title="Add a task">
          <form className="form-grid" onSubmit={addTask}>
            <Field label="What needs doing"><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Pick up prescription" /></Field>
            <Field label="Due date (optional)"><input value={dueDate} onChange={(e) => setDueDate(e.target.value)} placeholder="2026-12-20" /></Field>
            <Button type="submit" disabled={!title.trim()}>Add task</Button>
          </form>
        </Card>
      )}
      <Card title="Tasks">
        {tasks.length === 0 ? <Empty title="No open tasks" /> : (
          <ul className="plain-list">
            {tasks.map((task) => (
              <li key={task.id}>
                <strong>{task.title}</strong>
                <span className="hint"> · {[task.category, task.dueDate && task.dueDate !== 'No date' ? `due ${task.dueDate}` : '', task.assignee ? `assigned to ${task.assignee}` : 'open to the circle'].filter(Boolean).join(' · ')}</span>{' '}
                {task.status === 'done' && <Badge tone="green">done</Badge>}{' '}
                {can('claim_task') && !task.assignee && <Button size="sm" onClick={() => void claim(task.id)}>Volunteer</Button>}
                {can('manage_tasks') && task.status === 'upcoming' && <Button size="sm" variant="secondary" onClick={() => void setStatus(task.id, 'done')}>Mark done</Button>}
                {can('manage_tasks') && task.status === 'done' && <Button size="sm" variant="ghost" onClick={() => void setStatus(task.id, 'archived')}>Archive</Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function SuggestionsView({ seniorId, can }: { seniorId: string; can: (capability: string) => boolean }) {
  const [suggestions, setSuggestions] = useState<Array<{ id: string; kind: string; detail: string; status: string }>>([]);
  const [message, setMessage] = useState('');
  const [detail, setDetail] = useState('');

  const load = async () => {
    if (!seniorId) return;
    const result = await apiCall<{ suggestions: Array<{ id: string; kind: string; detail: string; status: string }> }>(
      'GET',
      `/provider/suggestions?seniorId=${encodeURIComponent(seniorId)}`,
    );
    if (result.error) setMessage(result.error);
    else setSuggestions(result.data?.suggestions ?? []);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seniorId]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const result = await apiCall('POST', '/provider/suggestions', { seniorId, kind: 'note', detail: detail.trim() });
    if (result.error) setMessage(result.error);
    else {
      setDetail('');
      await load();
    }
  };

  const decide = async (id: string, decision: 'approve' | 'reject') => {
    const result = await apiCall('POST', `/provider/suggestions/${id}/decide`, { decision });
    if (result.error) setMessage(result.error);
    else await load();
  };

  return (
    <div className="stack">
      {message && <p className="notice">{message}</p>}
      {can('suggest_care') && (
        <Card title="Suggest a care change" subtitle="The primary caregiver reviews every suggestion before anything changes.">
          <form className="form-grid" onSubmit={submit}>
            <Field label="Suggestion"><textarea required rows={3} value={detail} onChange={(e) => setDetail(e.target.value)} /></Field>
            <Button type="submit">Send suggestion</Button>
          </form>
        </Card>
      )}
      <Card title="Review queue">
        {suggestions.length === 0 ? <Empty title="No suggestions" /> : (
          <ul className="plain-list">
            {suggestions.map((item) => (
              <li key={item.id}>
                <strong>{item.kind}</strong> {item.detail} <Badge tone={item.status === 'pending' ? 'amber' : 'neutral'}>{item.status}</Badge>
                {can('review_suggestion') && item.status === 'pending' && (
                  <>
                    <Button size="sm" onClick={() => void decide(item.id, 'approve')}>Approve</Button>
                    <Button size="sm" variant="danger" onClick={() => void decide(item.id, 'reject')}>Reject</Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}



/** Enter an invite code to join another senior's care circle. */
function JoinCircle({ onJoined }: { onJoined: () => Promise<void> }) {
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const join = async (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    const result = await apiCall('POST', '/family-circles/join', { code: code.trim() });
    setBusy(false);
    if (result.error) return setMessage(result.error);
    setCode('');
    setMessage('You joined the circle.');
    await onJoined();
  };

  return (
    <form className="form-grid" onSubmit={join}>
      <Field label="Invite code"><input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD-2345" /></Field>
      <Button type="submit" disabled={busy || !code.trim()}>{busy ? 'Joining…' : 'Join circle'}</Button>
      {message && <p className="notice">{message}</p>}
    </form>
  );
}

/** Concierge requests for the selected senior: create, approve the spending hold, or cancel. */
function RequestsView({
  seniorId,
  data,
  can,
  onChanged,
}: {
  seniorId: string;
  data: ReturnType<typeof useApp>['data'];
  can: (capability: string) => boolean;
  onChanged: () => Promise<void>;
}) {
  const [message, setMessage] = useState('');
  const [title, setTitle] = useState('');
  const [type, setType] = useState<'errand' | 'grocery' | 'bill' | 'ride'>('errand');
  const [amount, setAmount] = useState('');
  const requests = data.requests.filter((item) => item.seniorId === seniorId);
  const [ledger, setLedger] = useState<{
    mode: string | null;
    entries: Array<{ id: string; title: string; seniorId: string; estimatedAmount: number; capturedAmount: number; releasedAmount: number }>;
    totals: { captured: number; released: number };
  } | null>(null);

  // Payers and approvers see what was really charged and released.
  useEffect(() => {
    if (!can('spending')) return;
    void apiCall<NonNullable<typeof ledger>>('GET', '/payments/ledger').then((result) => setLedger(result.data ?? null));
  }, [data.requests]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    const result = await apiCall('POST', '/concierge/requests', {
      seniorId, title: title.trim(), type, ...(type === 'bill' ? { estimatedAmount: Number(amount) } : {}),
    });
    if (result.error) return setMessage(result.error);
    setTitle('');
    setAmount('');
    setMessage('Request created. It waits for a payer to approve the spending hold.');
    await onChanged();
  };

  const approve = async (id: string, estimate: number) => {
    const result = await apiCall('POST', `/concierge/requests/${id}/approve`, { amount: estimate });
    setMessage(result.error ?? 'Spending hold approved. Dispatch will assign a rider.');
    if (!result.error) await onChanged();
  };

  const cancel = async (id: string) => {
    if (!window.confirm('Cancel this request? Any card hold will be released.')) return;
    const result = await apiCall('POST', `/concierge/requests/${id}/cancel`, {});
    setMessage(result.error ?? 'Request canceled.');
    if (!result.error) await onChanged();
  };

  return (
    <div className="stack">
      {message && <p className="notice">{message}</p>}
      {can('request_services') && (
        <Card title="New request" subtitle="Errands, groceries, bills and rides handled by the concierge team.">
          <form className="form-grid" onSubmit={create}>
            <Field label="What is needed"><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Collect prescription" /></Field>
            <Field label="Type">
              <select value={type} onChange={(e) => setType(e.target.value as typeof type)}>
                <option value="errand">Errand</option>
                <option value="grocery">Grocery</option>
                <option value="bill">Bill settlement</option>
                <option value="ride">Ride</option>
              </select>
            </Field>
            {type === 'bill' && <Field label="Bill amount (USD)"><input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>}
            <Button type="submit" disabled={!title.trim()}>Create request</Button>
          </form>
        </Card>
      )}
      {can('spending') && ledger && (
        <Card title="Payments" subtitle={ledger.mode === 'simulated' ? 'Simulated holds: no real money moves.' : 'Card holds and charges'}>
          <p>Charged ${ledger.totals.captured.toFixed(2)} · Released ${ledger.totals.released.toFixed(2)}</p>
          {ledger.entries.filter((entry) => entry.seniorId === seniorId).length === 0 ? <Empty title="No charges yet" /> : (
            <ul className="plain-list">
              {ledger.entries.filter((entry) => entry.seniorId === seniorId).map((entry) => (
                <li key={entry.id}>{entry.title} · held ${entry.estimatedAmount.toFixed(2)} · charged ${entry.capturedAmount.toFixed(2)} · released ${entry.releasedAmount.toFixed(2)}</li>
              ))}
            </ul>
          )}
        </Card>
      )}
      <Card title="Requests">
        {requests.length === 0 ? <Empty title="No requests yet" /> : (
          <ul className="plain-list">
            {requests.map((item) => {
              const finished = item.status === 'CLOSED_COMPLETED' || item.status === 'CANCELED_REFUNDED';
              return (
                <li key={item.id}>
                  <strong>{item.title}</strong> · ${item.estimatedAmount.toFixed(2)} · <Badge tone={finished ? 'neutral' : 'blue'}>{item.status.replaceAll('_', ' ')}</Badge>{' '}
                  {can('spending') && item.status === 'DRAFT_PENDING_APPROVAL' && (
                    <Button size="sm" onClick={() => void approve(item.id, item.estimatedAmount)}>Approve hold</Button>
                  )}
                  {can('request_services') && !finished && (
                    <Button size="sm" variant="danger" onClick={() => void cancel(item.id)}>{item.status === 'DRAFT_PENDING_APPROVAL' ? 'Decline' : 'Cancel'}</Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}


type MedicalCard = {
  name: string;
  bloodType?: string;
  allergies: string[];
  conditions: string[];
  medications: string[];
  physician?: string;
  emergencyContacts: Array<{ id: string; name: string; phone: string; primary?: boolean }>;
};

/** The emergency medical ID. People with medical access open it directly; active caregivers use audited break-glass. */
function EmergencyCard({ seniorId, can }: { seniorId: string; can: (capability: string) => boolean }) {
  const [card, setCard] = useState<MedicalCard | null>(null);
  const [message, setMessage] = useState('');
  const direct = can('view_phi');
  const glass = can('break_glass');

  useEffect(() => {
    setCard(null);
    setMessage('');
  }, [seniorId]);

  if (!direct && !glass) return null;

  const open = async () => {
    setMessage('');
    if (direct) {
      const result = await apiCall<{ payload: MedicalCard }>('GET', `/vault/er-card?seniorId=${encodeURIComponent(seniorId)}`);
      if (result.error || !result.data) setMessage(result.error ?? 'Could not open the medical ID.');
      else setCard(result.data.payload);
      return;
    }
    if (!window.confirm('Emergency access is recorded in the audit log and alerts the primary caregiver. Continue?')) return;
    const result = await apiCall<{ card: MedicalCard }>('GET', `/vault/break-glass?seniorId=${encodeURIComponent(seniorId)}`);
    if (result.error || !result.data) setMessage(result.error ?? 'Could not open the medical ID.');
    else setCard(result.data.card);
  };

  return (
    <Card title="Emergency medical ID" subtitle={direct ? 'Blood type, allergies, medicines and contacts. Opening it is recorded.' : 'Break-glass access: audited, and the primary caregiver is alerted.'}>
      {message && <p className="notice">{message}</p>}
      {!card ? (
        <Button variant={direct ? 'secondary' : 'danger'} onClick={() => void open()}>{direct ? 'Open medical ID' : 'Break glass'}</Button>
      ) : (
        <div className="stack">
          <p><strong>{card.name}</strong> · Blood {card.bloodType || 'unknown'}</p>
          <p>Allergies: {card.allergies.length ? card.allergies.join(', ') : 'none recorded'}</p>
          <p>Conditions: {card.conditions.length ? card.conditions.join(', ') : 'none recorded'}</p>
          <p>Medicines: {card.medications.length ? card.medications.join(', ') : 'none recorded'}</p>
          <p>Doctor: {card.physician || 'not recorded'}</p>
          <ul className="plain-list">
            {card.emergencyContacts.map((contact) => <li key={contact.id}>{contact.name} · <a href={`tel:${contact.phone}`}>{contact.phone}</a>{contact.primary ? ' (primary)' : ''}</li>)}
          </ul>
          <Button size="sm" variant="ghost" onClick={() => setCard(null)}>Hide</Button>
        </div>
      )}
    </Card>
  );
}
