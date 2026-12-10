import { useState, type ReactNode } from 'react';
import { CalendarDays, ListChecks, Pill, TrendingUp } from 'lucide-react';
import type { Appointment, CareTask, MedicationStatus, TaskStatus, VitalMetric } from '@eldercare/shared';
import { AddMedicineModal } from './AddMedicineModal';
import { CalendarBody } from './CalendarView';
import { API_BASE, apiCall, getAuthToken } from '../../api/client';
import { useActiveSenior, useMobile, type MobileRole } from '../../state/useMobile';
import { alertUser, askConfirm } from '../../lib/dialogs';
import { EditSeniorModal, InviteModal, NoSeniorYet } from './SeniorSetup';
import { CircleModal } from './CircleModal';
import { FinishErrandModal } from './FinishErrandModal';
import { RiderPickerModal } from './RiderPickerModal';
import { RateRider, RiderUpdate } from '../shared/RiderUpdate';
import { EmergencyCardModal } from '../shared/EmergencyCardModal';
import { CardPaymentModal } from './CardPaymentModal';
import { Avatar, Badge, Button, Card, Field, Screen, SectionTitle, StatRow, Tabs, colors } from '../../components/mui';

/** Fetches a plain-text response (for example the health report). Returns null when unreachable. */
async function apiText(path: string): Promise<string | null> {
  try {
    const token = getAuthToken();
    const response = await fetch(`${API_BASE}/api/v1${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
}

export function SeniorChips({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { data } = useMobile();
  return (
    <div className="m-chips">
      {data.seniors.map((senior) => (
        <button key={senior.id} type="button" onClick={() => onChange(senior.id)} className={value === senior.id ? 'm-chip active' : 'm-chip'}>
          <Avatar initials={senior.initials} photo={senior.photo} color={senior.avatarColor} size={24} />
          <span>{senior.name.split(' ')[0]}</span>
        </button>
      ))}
    </div>
  );
}

function toneFor(status: string): 'green' | 'amber' | 'red' | 'blue' | 'neutral' {
  if (status === 'taken' || status === 'done' || status === 'completed') return 'green';
  if (status === 'missed') return 'red';
  if (status === 'skipped' || status.includes('PENDING')) return 'amber';
  return 'blue';
}

function Row({ children }: { children: ReactNode }) {
  return <div className="m-row">{children}</div>;
}

export function CaregiverHome({ onNavigate }: { onNavigate: (screen: string) => void }) {
  const { data, call, refresh } = useMobile();
  const [seniorId, setSeniorId] = useActiveSenior();
  const [approving, setApproving] = useState<{ id: string; title: string; estimatedAmount: number } | null>(null);
  const [finishing, setFinishing] = useState<{ id: string; title: string; estimatedAmount: number } | null>(null);
  const [sending, setSending] = useState<{ id: string; title: string; preferredRiderId?: string } | null>(null);
  const senior = data.seniors.find((item) => item.id === seniorId);
  const meds = data.medications.filter((item) => item.seniorId === seniorId);
  const tasks = data.tasks.filter((item) => item.seniorId === seniorId && item.status === 'upcoming');
  const awaitingApproval = data.requests.filter((item) => item.status === 'DRAFT_PENDING_APPROVAL');
  const inFlight = data.requests.filter(
    (item) => item.seniorId === seniorId && ['HOLD_AUTHORIZED', 'RIDER_ASSIGNED', 'FULFILLMENT_IN_PROGRESS', 'RECEIPT_PENDING_VERIFY', 'PAYMENT_CAPTURING'].includes(item.status),
  );

  const cancelRequest = async (id: string, title: string) => {
    if (!askConfirm('Cancel this request?', `“${title}” will be canceled and any card hold released.`)) return;
    const result = await apiCall('POST', `/concierge/requests/${id}/cancel`, {});
    if (result.error) return alertUser('Not canceled', result.error);
    await refresh();
  };

  if (!senior) {
    return (
      <Screen title="CareHub" subtitle="Your care circle">
        <NoSeniorYet />
        <CareCircleCard />
      </Screen>
    );
  }

  return (
    <Screen title="CareHub" subtitle="Good evening · here is today's care">
      <SeniorChips value={seniorId} onChange={setSeniorId} />
      <Card>
        <div className="m-rowb">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Avatar initials={senior.initials} photo={senior.photo} color={senior.avatarColor} size={44} />
            <div>
              <p className="m-strong">{senior.name}</p>
              <p className="m-sub" style={{ marginTop: 0 }}>{senior.location} · {senior.lastSeen}</p>
            </div>
          </div>
          {senior.battery !== null ? <Badge label={`Battery ${senior.battery}%`} tone={senior.battery < 50 ? 'amber' : 'green'} /> : null}
        </div>
        <div className="m-divider" />
        <StatRow label="Medications taken today" value={`${meds.filter((item) => item.status === 'taken').length}/${meds.length}`} />
        <StatRow label="Upcoming appointments" value={data.appointments.filter((item) => item.seniorId === seniorId).length} />
        <StatRow label="Errands to do" value={inFlight.length} />
      </Card>

      {awaitingApproval.length > 0 && (
        <>
          <SectionTitle title="Waiting for your approval" hint="Approving places the estimate as a card hold" />
          <div className="m-grid">
            {awaitingApproval.map((item) => (
              <Card key={item.id}>
                <div className="m-rowb">
                  <p className="m-strong m-grow">{item.title}</p>
                  <Badge label={`$${item.estimatedAmount.toFixed(2)}`} tone="blue" />
                </div>
                <p className="m-sub">{item.description || 'Concierge request'}</p>
                {item.sentTo ? <p className="m-sub"><strong>Sent to {item.sentTo.role === 'rider' ? `rider ${item.sentTo.name} (preferred)` : item.sentTo.name}</strong></p> : null}
                <Row>
                  <Button title="Approve and add card" onPress={() => setApproving({ id: item.id, title: item.title, estimatedAmount: item.estimatedAmount })} />
                  <Button title="Decline" variant="secondary" onPress={() => void cancelRequest(item.id, item.title)} />
                </Row>
              </Card>
            ))}
          </div>
        </>
      )}

      {inFlight.length > 0 && (
        <>
          <SectionTitle title="Approved errands" hint="Send a rider, or do it yourself and mark it done" />
          <div className="m-grid">
            {inFlight.map((item) => (
              <Card key={item.id}>
                <div className="m-rowb">
                  <p className="m-strong m-grow">{item.title}</p>
                  <Badge label={item.status === 'HOLD_AUTHORIZED' ? 'Approved' : item.status === 'RIDER_ASSIGNED' ? 'Rider on the way' : item.status === 'FULFILLMENT_IN_PROGRESS' ? 'Rider shopping' : item.status === 'RECEIPT_PENDING_VERIFY' ? 'Rider at the door' : 'Finishing up'} tone="blue" />
                </div>
                <p className="m-sub">About ${item.estimatedAmount.toFixed(2)}</p>
                {item.sentTo?.role === 'rider' && item.status === 'HOLD_AUTHORIZED' ? <p className="m-sub"><strong>The senior asked for {item.sentTo.name}</strong></p> : null}
                <RiderUpdate request={item} canDecide />
                {item.status === 'HOLD_AUTHORIZED' ? (
                  <Row>
                    <Button title="Send a rider" variant="secondary" onPress={() => setSending({ id: item.id, title: item.title, preferredRiderId: item.sentTo?.riderId })} />
                    <Button title="Mark done" variant="success" onPress={() => setFinishing({ id: item.id, title: item.title, estimatedAmount: item.estimatedAmount })} />
                    <Button title="Cancel request" variant="secondary" onPress={() => void cancelRequest(item.id, item.title)} />
                  </Row>
                ) : null}
              </Card>
            ))}
          </div>
        </>
      )}

      {data.requests.filter((item) => item.seniorId === seniorId && item.status === 'CLOSED_COMPLETED' && item.riderId && !item.riderRating).slice(0, 2).map((item) => (
        <RateRider key={item.id} request={item} />
      ))}

      <SectionTitle title="Up next" hint={`Tasks for ${senior.name.split(' ')[0]} · tap done when complete`} />
      <div className="m-grid">
        {tasks.map((task) => (
          <Card key={task.id}>
            <p className="m-strong">{task.title}</p>
            <p className="m-sub">{task.notes}</p>
            <Button
              title="Mark done"
              variant="secondary"
              onPress={() => void call('PATCH', `/care-hub/tasks/${task.id}`, { status: 'done' }, (draft) => {
                const found = draft.tasks.find((item) => item.id === task.id);
                if (found) found.status = 'done';
              })}
            />
          </Card>
        ))}
      </div>
      {tasks.length === 0 && <Card><p className="m-sub">Nothing due — you're all caught up.</p></Card>}

      <SectionTitle title="Quick start" />
      <div className="m-quick-grid">
        {([
          ['Medications', 'meds', <Pill key="m" size={24} color={colors.blue} />],
          ['Calendar', 'calendar', <CalendarDays key="c" size={24} color={colors.blue} />],
          ['Health trends', 'trends', <TrendingUp key="t" size={24} color={colors.blue} />],
          ['Care tasks', 'tasks', <ListChecks key="k" size={24} color={colors.blue} />],
        ] as const).map(([label, screen, icon]) => (
          <button key={screen} type="button" className="m-quick" onClick={() => onNavigate(screen)}>
            {icon}
            <span>{label}</span>
          </button>
        ))}
      </div>

      <CareCircleCard />

      <FinishErrandModal request={finishing} onClose={() => setFinishing(null)} />
      <RiderPickerModal
        visible={sending !== null}
        seniorId={seniorId}
        preferredRiderId={sending?.preferredRiderId}
        title={`Send a rider: ${sending?.title ?? ''}`}
        onPick={async (riderId) => { if (sending) await call('POST', `/concierge/requests/${sending.id}/send-rider`, { riderId }); }}
        onClose={() => setSending(null)}
      />
      <CardPaymentModal
        request={approving}
        onClose={() => setApproving(null)}
        onApproved={() => {
          setApproving(null);
          void refresh();
        }}
      />
    </Screen>
  );
}

/** Next dose from today's reminder times, e.g. "Today, 8:00 PM" or "Tomorrow, 8:00 AM". */
function nextDoseLabel(times: string[] | undefined): string | null {
  if (!times || times.length === 0) return null;
  const now = new Date();
  const minutesNow = now.getHours() * 60 + now.getMinutes();
  const sorted = [...times].sort();
  const later = sorted.find((time) => {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m > minutesNow;
  });
  const pick = later ?? sorted[0];
  const [h, m] = pick.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  const label = `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
  return later ? `Today, ${label}` : `Tomorrow, ${label}`;
}

const lifecycleTabs = ['active', 'paused', 'completed'] as const;

export function MedsScreen() {
  const { data, call } = useMobile();
  const [seniorId, setSeniorId] = useActiveSenior();
  const [lifecycle, setLifecycle] = useState<(typeof lifecycleTabs)[number]>('active');
  const [adding, setAdding] = useState(false);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const all = data.medications.filter((item) => item.seniorId === seniorId);
  const meds = all.filter((item) => (item.lifecycle ?? 'active') === lifecycle);

  const setStatus = (id: string, status: MedicationStatus) =>
    void call('PATCH', `/care-hub/meds/${id}`, { status }, (draft) => {
      const med = draft.medications.find((item) => item.id === id);
      if (med) med.status = status;
    });

  const setLifecycleOf = (id: string, next: 'active' | 'paused' | 'completed') =>
    void call('PATCH', `/care-hub/meds/${id}`, { lifecycle: next });

  return (
    <Screen title="Care Medications" subtitle="Dosage, timing and one-tap logging">
      <SeniorChips value={seniorId} onChange={setSeniorId} />
      <Button title="+ Add medicine" onPress={() => setAdding(true)} />
      <div style={{ height: 24 }} />
      <Tabs items={lifecycleTabs} value={lifecycle} onChange={setLifecycle} />
      <p className="m-sub" style={{ marginBottom: 16 }}>
        {all.filter((item) => (item.lifecycle ?? 'active') === 'active').length} active · {all.filter((item) => item.lifecycle === 'paused').length} paused · {all.filter((item) => item.lifecycle === 'completed').length} completed
      </p>

      {meds.length === 0 && (
        <Card>
          <p className="m-sub">No {lifecycle} medicines. {lifecycle === 'active' ? 'Tap "Add medicine" to start.' : ''}</p>
        </Card>
      )}

      <div className="m-grid">
        {meds.map((med) => {
          const next = nextDoseLabel(med.reminderTimes);
          return (
            <Card key={med.id}>
              <div className="m-rowb">
                <div className="m-grow">
                  <p className="m-strong">{med.name} {med.strength ?? med.dose}</p>
                  <p className="m-sub">{[med.form, med.purpose].filter(Boolean).join(' · ') || med.instructions}</p>
                </div>
                <Badge label={med.status} tone={toneFor(med.status)} />
              </div>
              {med.doseSteps && med.doseSteps.length > 0 && (
                <div className="m-steps">
                  {med.doseSteps.map((step, index) => (
                    <p key={index}>Step {index + 1}: {step.dose} for {step.days} day{step.days === 1 ? '' : 's'}</p>
                  ))}
                </div>
              )}
              <p className="m-sub">Reminders: {med.schedule}</p>
              {next && lifecycle === 'active' ? <p className="m-nextdose">Next dose: {next}</p> : null}
              {med.lastTaken ? <p className="m-sub">Last taken: {med.lastTaken}</p> : null}

              {lifecycle === 'active' && (
                <Row>
                  <Button title="Taken" variant="success" onPress={() => setStatus(med.id, 'taken')} />
                  <Button title="Skipped" variant="secondary" onPress={() => setStatus(med.id, 'skipped')} />
                  <Button title="Missed" variant="secondary" onPress={() => setStatus(med.id, 'missed')} />
                </Row>
              )}
              <Row>
                {lifecycle === 'active' && <Button title="Pause" variant="secondary" onPress={() => setLifecycleOf(med.id, 'paused')} />}
                {lifecycle === 'paused' && <Button title="Resume" variant="success" onPress={() => setLifecycleOf(med.id, 'active')} />}
                {lifecycle !== 'completed' && <Button title="Complete course" variant="secondary" onPress={() => setLifecycleOf(med.id, 'completed')} />}
                {lifecycle === 'completed' && <Button title="Reopen" variant="secondary" onPress={() => setLifecycleOf(med.id, 'active')} />}
                <Button
                  title={openHistory === med.id ? 'Hide history' : 'History'}
                  variant="ghost"
                  onPress={() => setOpenHistory(openHistory === med.id ? null : med.id)}
                />
              </Row>
              {openHistory === med.id && (
                <div className="m-steps">
                  {(med.history ?? []).length === 0 ? (
                    <p>No doses logged yet.</p>
                  ) : (
                    (med.history ?? []).slice(0, 10).map((entry) => (
                      <p key={entry.id}>{entry.at} · {entry.status}</p>
                    ))
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      <AddMedicineModal visible={adding} seniorId={seniorId} onClose={() => setAdding(false)} onSaved={() => setAdding(false)} />
    </Screen>
  );
}

export function CalendarScreen() {
  const { data, refresh } = useMobile();
  const [seniorId, setSeniorId] = useActiveSenior();
  const appointments = data.appointments.filter((item) => item.seniorId === seniorId);

  // The fare estimate comes from the server's price list, so the app sends no amount.
  const dispatchRide = async (appointment: Appointment) => {
    const result = await apiCall('POST', '/concierge/requests', {
      title: `Ride to ${appointment.title.split(' · ')[0]}`,
      description: appointment.prepNote, seniorId, type: 'ride',
    });
    if (result.error) return alertUser('Ride not requested', result.error);
    await refresh();
  };

  return (
    <Screen title="Shared Care Calendar" subtitle="Appointments and preparation notes">
      <SeniorChips value={seniorId} onChange={setSeniorId} />
      <CalendarBody seniorId={seniorId} appointments={appointments} onDispatch={(item) => void dispatchRide(item)} />
    </Screen>
  );
}

const metrics: { key: VitalMetric; label: string; color: string }[] = [
  { key: 'bloodPressure', label: 'Blood pressure', color: colors.blue },
  { key: 'bloodSugar', label: 'Blood sugar', color: colors.teal },
  { key: 'temperature', label: 'Temperature', color: colors.amber },
  { key: 'mood', label: 'Mood', color: colors.purple },
  { key: 'weight', label: 'Weight', color: colors.green },
];

const unitFor: Record<VitalMetric, string> = {
  bloodPressure: 'mmHg',
  bloodSugar: 'mg/dL',
  temperature: '°F',
  mood: '/5',
  weight: 'kg',
};

export function TrendsScreen() {
  const { data, call } = useMobile();
  const [seniorId, setSeniorId] = useActiveSenior();
  const [metric, setMetric] = useState<VitalMetric>('bloodPressure');
  const [value, setValue] = useState('');
  const points = data.vitals.filter((item) => item.seniorId === seniorId && item.metric === metric);
  const max = Math.max(...points.map((item) => item.value), 1);

  const shareReport = async () => {
    const report = await apiText(`/care-hub/vitals/export-pdf?seniorId=${seniorId}`);
    if (!report) {
      alertUser('Report unavailable', 'Could not reach the server. Check that the API is running.');
      return;
    }
    try {
      if (navigator.share) await navigator.share({ title: 'ElderCare health report', text: report });
      else {
        await navigator.clipboard.writeText(report);
        alertUser('Report copied', 'The health report was copied to your clipboard. Paste it into an email or message to your doctor.');
      }
    } catch {
      /* the person closed the share sheet */
    }
  };

  const addReading = () => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return;
    void call('POST', '/care-hub/vitals', { seniorId, metric, value: numeric, unit: unitFor[metric] }, (draft) => {
      draft.vitals.push({ id: `v-${Date.now()}`, seniorId, metric, date: 'Just now', value: numeric, unit: unitFor[metric] });
    });
    setValue('');
  };

  const color = metrics.find((item) => item.key === metric)?.color;

  return (
    <Screen title="Shared Care Log" subtitle="Health trends over time">
      <SeniorChips value={seniorId} onChange={setSeniorId} />
      <Tabs items={metrics.map((item) => item.key)} value={metric} onChange={setMetric} />
      <div className="m-grid">
        <Card className="m-full">
          <p className="m-strong">{metrics.find((item) => item.key === metric)?.label}</p>
          <div className="m-chart">
            {points.map((point) => (
              <div key={point.id} className="m-chart-col">
                <div className="m-chart-bar" style={{ height: (point.value / max) * 110, background: color }} />
                <span className="m-chart-label">{point.date.replace('May ', '')}</span>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <Field label={`Add a reading (${unitFor[metric]})`} value={value} onChange={setValue} numeric placeholder="e.g. 120" />
          <Button title="Save reading" onPress={addReading} />
        </Card>
        <Card>
          <p className="m-strong">Share report</p>
          <p className="m-sub">Medicines, doctors and recent readings, ready to send to your doctor.</p>
          <Button title="Share report" variant="secondary" onPress={() => void shareReport()} />
        </Card>
      </div>
    </Screen>
  );
}

type FeedFilter = 'All' | 'Tasks' | 'Appointments' | 'Medications' | 'Vitals' | 'Rider';
const categories: FeedFilter[] = ['All', 'Tasks', 'Appointments', 'Medications', 'Vitals', 'Rider'];

export function FeedScreen() {
  const { data } = useMobile();
  const [category, setCategory] = useState<FeedFilter>('All');
  const [query, setQuery] = useState('');
  const entries = data.feed.filter((entry) =>
    (category === 'All' || entry.category === category.toLowerCase()) &&
    `${entry.title} ${entry.description}`.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <Screen title="Family Activity" subtitle="Real-time care circle updates">
      <Tabs items={categories} value={category} onChange={setCategory} />
      <Field label="Search updates" value={query} onChange={setQuery} placeholder="Narrow this list by keyword" />
      <div className="m-grid">
        {entries.map((entry) => (
          <Card key={entry.id}>
            <div className="m-rowb">
              <p className="m-strong m-grow">{entry.title}</p>
              <Badge label={entry.category} tone="neutral" />
            </div>
            <p className="m-sub">{entry.description}</p>
            <p className="m-sub">{entry.timestamp} · {entry.actor}</p>
          </Card>
        ))}
      </div>
    </Screen>
  );
}

export function VaultScreen() {
  const { data, call } = useMobile();
  const [seniorId, setSeniorId] = useActiveSenior();
  const [idOpen, setIdOpen] = useState(false);
  const [name, setName] = useState('');
  const documents = data.documents.filter((item) => item.seniorId === seniorId);

  const upload = () => {
    if (!name.trim()) return;
    void call('POST', '/vault/upload', { seniorId, name, critical: false }, (draft) => {
      draft.documents.unshift({
        id: `doc-${Date.now()}`, seniorId, name, size: null, addedAt: 'Just now', critical: false,
        kind: /\.(png|jpe?g)$/i.test(name) ? 'image' : 'pdf',
      });
    });
    setName('');
  };

  return (
    <Screen title="Care Documents" subtitle="Visit summaries, insurance and ER sheets">
      <SeniorChips value={seniorId} onChange={setSeniorId} />
      <div className="m-grid">
        <Card>
          <p className="m-strong">Emergency medical ID</p>
          <p className="m-sub">Blood type, allergies, medicines and emergency contacts. If your role cannot open it directly, emergency access is audited and alerts the primary caregiver.</p>
          <Button title="Open medical ID" variant="danger" onPress={() => setIdOpen(true)} />
        </Card>
        <Card>
          <Field label="Upload document name" value={name} onChange={setName} placeholder="e.g. visit-summary.pdf" />
          <Button title="Add to vault" onPress={upload} />
        </Card>
      </div>
      <EmergencyCardModal visible={idOpen} seniorId={seniorId} onClose={() => setIdOpen(false)} />
      <div className="m-grid">
        {documents.map((document) => (
          <Card key={document.id}>
            <div className="m-rowb">
              <p className="m-strong m-grow">{document.name}</p>
              <Badge label={document.kind} tone={document.kind === 'image' ? 'purple' : 'blue'} />
            </div>
            <p className="m-sub">{document.size ? `${document.size} · ` : ''}Added {document.addedAt}</p>
            {document.critical ? <div style={{ marginTop: 6 }}><Badge label="emergency critical" tone="red" /></div> : null}
            <Button
              title="Remove"
              variant="secondary"
              onPress={() => void call('DELETE', `/vault/documents/${document.id}`, undefined, (draft) => {
                draft.documents = draft.documents.filter((item) => item.id !== document.id);
              })}
            />
          </Card>
        ))}
      </div>
    </Screen>
  );
}

const taskStatuses: TaskStatus[] = ['upcoming', 'done', 'archived'];

export function TasksScreen() {
  const { data, call, refresh } = useMobile();
  const [seniorId, setSeniorId] = useActiveSenior();
  const [status, setStatus] = useState<TaskStatus>('upcoming');
  const tasks = data.tasks.filter((item) => item.seniorId === seniorId && item.status === status);

  const changeStatus = (id: string, next: TaskStatus) =>
    void call('PATCH', `/care-hub/tasks/${id}`, { status: next }, (draft) => {
      const task = draft.tasks.find((item) => item.id === id);
      if (task) task.status = next;
    });

  const delegate = async (task: CareTask) => {
    const result = await apiCall('POST', '/concierge/requests', {
      title: task.title, description: 'Delegated from mobile CareHub', seniorId, type: 'errand',
    });
    if (result.error) return alertUser('Not delegated', result.error);
    await refresh();
  };

  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [category, setCategory] = useState<'household' | 'medical' | 'errand'>('household');

  const addTask = async () => {
    if (!title.trim()) return alertUser('Add a title', 'Say what needs to be done.');
    const result = await apiCall('POST', '/care-hub/tasks', {
      seniorId, title: title.trim(), notes: notes.trim(), dueDate: dueDate.trim() || undefined, category,
    });
    if (result.error) return alertUser('Task not added', result.error);
    setTitle(''); setNotes(''); setDueDate(''); setAdding(false);
    setStatus('upcoming');
    await refresh();
  };

  return (
    <Screen title="Shared Care Tasks" subtitle="Assign, complete or delegate to concierge">
      <SeniorChips value={seniorId} onChange={setSeniorId} />
      {seniorId ? (
        adding ? (
          <Card>
            <p className="m-strong">New task</p>
            <div style={{ height: 10 }} />
            <Field label="What needs doing" value={title} onChange={setTitle} placeholder="Pick up prescription" />
            <Field label="Notes (optional)" value={notes} onChange={setNotes} multiline />
            <Field label="Due date (optional)" value={dueDate} onChange={setDueDate} placeholder="2026-12-20" />
            <Tabs items={['household', 'medical', 'errand'] as const} value={category} onChange={setCategory} />
            <Row>
              <Button title="Add task" onPress={() => void addTask()} />
              <Button title="Cancel" variant="ghost" onPress={() => setAdding(false)} />
            </Row>
          </Card>
        ) : (
          <div style={{ marginBottom: 12 }}><Button title="Add a task" variant="secondary" onPress={() => setAdding(true)} /></div>
        )
      ) : null}
      <Tabs items={taskStatuses} value={status} onChange={setStatus} />
      <div className="m-grid">
        {tasks.map((task) => (
          <Card key={task.id}>
            <div className="m-rowb">
              <p className="m-strong m-grow">{task.title}</p>
              <Badge label={task.category} tone={task.category === 'medical' ? 'purple' : 'neutral'} />
            </div>
            <p className="m-sub">{task.notes}</p>
            <p className="m-sub">Due {task.dueDate} · {task.assignee ?? 'Open to circle'}</p>
            <Row>
              {task.status !== 'done' ? <Button title="Mark done" variant="success" onPress={() => changeStatus(task.id, 'done')} /> : null}
              <Button title="Delegate" variant="secondary" onPress={() => void delegate(task)} />
            </Row>
          </Card>
        ))}
      </div>
    </Screen>
  );
}

/**
 * The phone's More screen holds the Care circle card (profile, invite, members) and links to screens that the web
 * shows as top-level tabs. On the web only the care circle card is needed, and it sits at the foot of the Hub.
 */
export function CareCircleCard() {
  const [seniorId] = useActiveSenior();
  const { data } = useMobile();
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [circleOpen, setCircleOpen] = useState(false);
  const activeSenior = data.seniors.find((item) => item.id === seniorId);

  return (
    <>
      <Card>
        <p className="m-strong">Care circle</p>
        <p className="m-sub">Manage the senior you are linked to, and invite a family member or caregiver with a one-time code.</p>
        {activeSenior ? (
          <Row>
            <Button title={`Edit ${activeSenior.name}’s profile`} variant="secondary" onPress={() => setEditing(true)} />
            <Button title={`Invite someone to ${activeSenior.name}’s care`} variant="secondary" onPress={() => setInviting(true)} />
          </Row>
        ) : (
          <p className="m-sub">No senior is linked to your account yet. Join one with an invite code from a family member.</p>
        )}
        <Row><Button title="Members & join with a code" variant="secondary" onPress={() => setCircleOpen(true)} /></Row>
      </Card>
      <CircleModal visible={circleOpen} seniorId={activeSenior?.id ?? ''} seniorName={activeSenior?.name ?? 'this circle'} onClose={() => setCircleOpen(false)} />
      {activeSenior ? (
        <EditSeniorModal visible={editing} senior={activeSenior} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
      ) : null}
      {activeSenior ? (
        <InviteModal visible={inviting} seniorId={activeSenior.id} seniorName={activeSenior.name} onClose={() => setInviting(false)} />
      ) : null}
    </>
  );
}

export const caregiverRole: MobileRole = 'caregiver';
