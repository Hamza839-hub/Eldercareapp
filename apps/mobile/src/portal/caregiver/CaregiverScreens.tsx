import { themed } from '../../theme';
import { useState } from 'react';
import { Alert, ScrollView, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { CareTask, MedicationStatus, TaskStatus, VitalMetric } from '@eldercare/shared';
import { AddMedicineModal } from './AddMedicineModal';
import { apiCall, apiText } from '../../api/client';
import { MobileRole, useActiveSenior, useMobile } from '../../state/AppProvider';
import { EditSeniorModal, NoSeniorYet } from './SeniorSetup';
import { MessageButton } from '../../components/MessageButton';
import { useDm } from '../../state/dm';
import { CircleModal } from './CircleModal';
import { FinishErrandModal } from './FinishErrandModal';
import { RiderPickerModal } from './RiderPickerModal';
import { RateRider, RiderUpdate } from '../shared/RiderUpdate';
import { stageOf } from '../../components/BillCard';
import { EmergencyCardModal } from '../shared/EmergencyCardModal';
import { CardPaymentModal } from './CardPaymentModal';
import { Avatar, Badge, Button, Card, Field, EmptyState, MenuRow, Screen, SectionTitle, StatRow, Tabs } from '../../components/ui';
import { colors, rd } from '../../styles';

export function SeniorChips({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { data } = useMobile();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips}>
      {data.seniors.map((senior) => (
        <TouchableOpacity
          key={senior.id}
          onPress={() => onChange(senior.id)}
          style={[styles.chip, value === senior.id && styles.chipActive]}
        >
          <Avatar initials={senior.initials} photo={senior.photo} color={senior.avatarColor} size={24} />
          <Text style={[styles.chipText, value === senior.id && styles.chipTextActive]}>{senior.name.split(' ')[0]}</Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

function toneFor(status: string): 'green' | 'amber' | 'red' | 'blue' | 'neutral' {
  if (status === 'taken' || status === 'done' || status === 'completed') return 'green';
  if (status === 'missed') return 'red';
  if (status === 'skipped' || status.includes('PENDING')) return 'amber';
  return 'blue';
}

export function CaregiverHome({ onNavigate }: { onNavigate: (screen: string) => void }) {
  const { data, call, refresh } = useMobile();
  const { openFind } = useDm();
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

  const cancelRequest = (id: string, title: string) =>
    Alert.alert('Cancel this request?', `“${title}” will be canceled and any card hold released.`, [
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
  if (!senior) {
    return (
      <Screen title="CareHub" subtitle="Your care circle">
        <NoSeniorYet />
      </Screen>
    );
  }

  return (
    <Screen title="CareHub" subtitle="Good evening · here is today's care">
      <SeniorChips value={seniorId} onChange={setSeniorId} />
      <MenuRow icon="person-search" label="Find & Connect" hint="Seniors and riders you can message" onPress={openFind} />
      <Card>
        <View style={styles.rowBetween}>
          <View style={styles.row}>
            <Avatar initials={senior.initials} photo={senior.photo} color={senior.avatarColor} size={44} />
            <View>
              <Text style={styles.strong}>{senior.name}</Text>
              <Text style={styles.hint}>{senior.location} · {senior.lastSeen}</Text>
            </View>
          </View>
          {senior.battery !== null ? <Badge label={`Battery ${senior.battery}%`} tone={senior.battery < 50 ? 'amber' : 'green'} /> : null}
        </View>
        <View style={styles.divider} />
        <StatRow label="Medications taken today" value={`${meds.filter((item) => item.status === 'taken').length}/${meds.length}`} />
        <StatRow label="Upcoming appointments" value={data.appointments.filter((item) => item.seniorId === seniorId).length} />
        <StatRow label="Errands to do" value={inFlight.length} />
      </Card>

      {awaitingApproval.length > 0 && (
        <>
          <SectionTitle title="Waiting for your approval" hint="Approving places the estimate as a card hold" />
          {awaitingApproval.map((item) => (
            <Card key={item.id}>
              <View style={styles.rowBetween}>
                <Text style={[styles.strong, { flex: 1 }]}>{item.title}</Text>
                {item.estimatedAmount > 0 ? <Badge label={`$${item.estimatedAmount.toFixed(2)}`} tone="blue" /> : null}
              </View>
              <Text style={styles.hint}>{item.description || 'Concierge request'}</Text>
              {item.sentTo ? <Text style={styles.nextDose}>Sent to {item.sentTo.role === 'rider' ? `rider ${item.sentTo.name} (preferred)` : item.sentTo.name}</Text> : null}
              <MessageButton role="senior" seniorId={item.seniorId} />
              <View style={styles.row}>
                {item.estimatedAmount > 0 ? (
                  <>
                    <Button title="Pay with card" onPress={() => setApproving({ id: item.id, title: item.title, estimatedAmount: item.estimatedAmount })} />
                    <Button title="Pay on delivery" variant="secondary" onPress={() => void call('POST', `/concierge/requests/${item.id}/approve`, { method: 'cod' })} />
                  </>
                ) : (
                  <Button title="Accept" onPress={() => void call('POST', `/concierge/requests/${item.id}/approve`, { method: 'cod' })} />
                )}
                <Button title="Decline" variant="secondary" onPress={() => cancelRequest(item.id, item.title)} />
              </View>
            </Card>
          ))}
        </>
      )}

      {inFlight.length > 0 && (
        <>
          <SectionTitle title="Approved errands" hint="Send a rider, or do it yourself and mark it done" />
          {inFlight.map((item) => (
            <Card key={item.id}>
              <View style={styles.rowBetween}>
                <Text style={[styles.strong, { flex: 1 }]}>{item.title}</Text>
                <Badge label={stageOf(item)} tone="blue" />
              </View>
              {item.estimatedAmount > 0 ? <Text style={styles.hint}>${item.estimatedAmount.toFixed(2)}</Text> : null}
              {item.sentTo?.role === 'rider' && item.status === 'HOLD_AUTHORIZED' ? <Text style={styles.nextDose}>The senior asked for {item.sentTo.name}</Text> : null}
              <RiderUpdate request={item} canDecide />
              {item.status === 'HOLD_AUTHORIZED' ? (
                <>
                  <Button title="Send a rider" variant="secondary" onPress={() => setSending({ id: item.id, title: item.title, preferredRiderId: item.sentTo?.riderId })} />
                  <Button title="Mark done" variant="success" onPress={() => setFinishing({ id: item.id, title: item.title, estimatedAmount: item.estimatedAmount })} />
                  <Button title="Cancel request" variant="secondary" onPress={() => cancelRequest(item.id, item.title)} />
                </>
              ) : null}
            </Card>
          ))}
        </>
      )}

      {data.requests.filter((item) => item.seniorId === seniorId && item.status === 'CLOSED_COMPLETED' && item.riderId && !item.riderRating).slice(0, 2).map((item) => (
        <RateRider key={item.id} request={item} />
      ))}

      <SectionTitle title="Up next" hint={`Tasks for ${senior.name.split(' ')[0]} · tap done when complete`} />
      {tasks.map((task) => (
        <Card key={task.id}>
          <Text style={styles.strong}>{task.title}</Text>
          <Text style={styles.hint}>{task.notes}</Text>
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
      {tasks.length === 0 && <Card><EmptyState icon="check-circle-outline" title="All caught up" hint="Nothing is due right now." /></Card>}

      <SectionTitle title="Quick start" />
      <View style={styles.quickGrid}>
        {([
          ['Medications', 'meds', 'medication'],
          ['Calendar', 'calendar', 'calendar-today'],
          ['Health trends', 'trends', 'show-chart'],
          ['Care tasks', 'tasks', 'checklist'],
        ] as const).map(([label, screen, icon]) => (
          <TouchableOpacity key={screen} style={styles.quick} onPress={() => onNavigate(screen)}>
            <MaterialIcons name={icon} size={24} color={colors.blue} />
            <Text style={styles.quickText}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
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
      <View style={{ height: 24 }} />
      <Tabs items={lifecycleTabs} value={lifecycle} onChange={setLifecycle} />
      <Text style={[styles.hint, { marginBottom: 16 }]}>
        {all.filter((item) => (item.lifecycle ?? 'active') === 'active').length} active · {all.filter((item) => item.lifecycle === 'paused').length} paused · {all.filter((item) => item.lifecycle === 'completed').length} completed
      </Text>

      {meds.length === 0 && (
        <Card>
          <Text style={styles.hint}>No {lifecycle} medicines. {lifecycle === 'active' ? 'Tap "Add medicine" to start.' : ''}</Text>
        </Card>
      )}

      {meds.map((med) => {
        const next = nextDoseLabel(med.reminderTimes);
        return (
          <Card key={med.id}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.strong}>{med.name} {med.strength ?? med.dose}</Text>
                <Text style={styles.hint}>{[med.form, med.purpose].filter(Boolean).join(' · ') || med.instructions}</Text>
              </View>
              <Badge label={med.status} tone={toneFor(med.status)} />
            </View>
            {med.doseSteps && med.doseSteps.length > 0 && (
              <View style={styles.stepsBox}>
                {med.doseSteps.map((step, index) => (
                  <Text key={index} style={styles.hint}>Step {index + 1}: {step.dose} for {step.days} day{step.days === 1 ? '' : 's'}</Text>
                ))}
              </View>
            )}
            <Text style={styles.hint}>Reminders: {med.schedule}</Text>
            {next && lifecycle === 'active' ? <Text style={styles.nextDose}>Next dose: {next}</Text> : null}
            {med.lastTaken ? <Text style={styles.hint}>Last taken: {med.lastTaken}</Text> : null}

            {lifecycle === 'active' && (
              <View style={styles.row}>
                <Button title="Taken" variant="success" onPress={() => setStatus(med.id, 'taken')} />
                <Button title="Skipped" variant="secondary" onPress={() => setStatus(med.id, 'skipped')} />
                <Button title="Missed" variant="secondary" onPress={() => setStatus(med.id, 'missed')} />
              </View>
            )}
            <View style={styles.row}>
              {lifecycle === 'active' && <Button title="Pause" variant="secondary" onPress={() => setLifecycleOf(med.id, 'paused')} />}
              {lifecycle === 'paused' && <Button title="Resume" variant="success" onPress={() => setLifecycleOf(med.id, 'active')} />}
              {lifecycle !== 'completed' && <Button title="Complete course" variant="secondary" onPress={() => setLifecycleOf(med.id, 'completed')} />}
              {lifecycle === 'completed' && <Button title="Reopen" variant="secondary" onPress={() => setLifecycleOf(med.id, 'active')} />}
              <Button
                title={openHistory === med.id ? 'Hide history' : 'History'}
                variant="ghost"
                onPress={() => setOpenHistory(openHistory === med.id ? null : med.id)}
              />
            </View>
            {openHistory === med.id && (
              <View style={styles.stepsBox}>
                {(med.history ?? []).length === 0 ? (
                  <Text style={styles.hint}>No doses logged yet.</Text>
                ) : (
                  (med.history ?? []).slice(0, 10).map((entry) => (
                    <Text key={entry.id} style={styles.hint}>{entry.at} · {entry.status}</Text>
                  ))
                )}
              </View>
            )}
          </Card>
        );
      })}

      <AddMedicineModal visible={adding} seniorId={seniorId} onClose={() => setAdding(false)} onSaved={() => setAdding(false)} />
    </Screen>
  );
}

const metricsNow = (): { key: VitalMetric; label: string; color: string }[] => [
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
      Alert.alert('Report unavailable', 'Could not reach the server. Check that the API is running.');
      return;
    }
    await Share.share({ title: 'ElderCare health report', message: report });
  };

  const addReading = () => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return;
    void call('POST', '/care-hub/vitals', { seniorId, metric, value: numeric, unit: unitFor[metric] }, (draft) => {
      draft.vitals.push({ id: `v-${Date.now()}`, seniorId, metric, date: 'Just now', value: numeric, unit: unitFor[metric] });
    });
    setValue('');
  };

  return (
    <Screen title="Shared Care Log" subtitle="Health trends over time">
      <SeniorChips value={seniorId} onChange={setSeniorId} />
      <Tabs items={metricsNow().map((item) => item.key)} value={metric} onChange={setMetric} />
      <Card>
        <Text style={styles.strong}>{metricsNow().find((item) => item.key === metric)?.label}</Text>
        <View style={styles.chart}>
          {points.map((point) => (
            <View key={point.id} style={styles.chartColumn}>
              <View style={[styles.chartBar, { height: (point.value / max) * 110, backgroundColor: metricsNow().find((item) => item.key === metric)?.color }]} />
              <Text style={styles.chartLabel}>{point.date.replace('May ', '')}</Text>
            </View>
          ))}
        </View>
      </Card>
      <Card>
        <Field label={`Add a reading (${unitFor[metric]})`} value={value} onChange={setValue} numeric placeholder="e.g. 120" />
        <Button title="Save reading" onPress={addReading} />
      </Card>
      <Card>
        <Text style={styles.strong}>Share report</Text>
        <Text style={styles.hint}>Medicines, doctors and recent readings, ready to send to your doctor.</Text>
        <Button title="Share report" variant="secondary" onPress={() => void shareReport()} />
      </Card>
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
      {entries.map((entry) => (
        <Card key={entry.id}>
          <View style={styles.rowBetween}>
            <Text style={styles.strong}>{entry.title}</Text>
            <Badge label={entry.category} tone="neutral" />
          </View>
          <Text style={styles.hint}>{entry.description}</Text>
          <Text style={styles.hint}>{entry.timestamp} · {entry.actor}</Text>
        </Card>
      ))}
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
      <Card>
        <Text style={styles.strong}>Emergency medical ID</Text>
        <Text style={styles.hint}>Blood type, allergies, medicines and emergency contacts. If your role cannot open it directly, emergency access is audited and alerts the primary caregiver.</Text>
        <Button title="Open medical ID" variant="emergency" onPress={() => setIdOpen(true)} />
      </Card>
      <EmergencyCardModal visible={idOpen} seniorId={seniorId} onClose={() => setIdOpen(false)} />
      {documents.map((document) => (
        <Card key={document.id}>
          <View style={styles.rowBetween}>
            <Text style={styles.strong}>{document.name}</Text>
            <Badge label={document.kind} tone={document.kind === 'image' ? 'purple' : 'blue'} />
          </View>
          <Text style={styles.hint}>{document.size ? `${document.size} · ` : ''}Added {document.addedAt}</Text>
          {document.critical ? <Badge label="emergency critical" tone="red" /> : null}
          <Button
            title="Remove"
            variant="secondary"
            onPress={() => void call('DELETE', `/vault/documents/${document.id}`, undefined, (draft) => {
              draft.documents = draft.documents.filter((item) => item.id !== document.id);
            })}
          />
        </Card>
      ))}
      <Card>
        <Field label="Upload document name" value={name} onChange={setName} placeholder="e.g. visit-summary.pdf" />
        <Button title="Add to vault" onPress={upload} />
      </Card>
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
    if (result.error) return Alert.alert('Not delegated', result.error);
    await refresh();
  };

  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [category, setCategory] = useState<'household' | 'medical' | 'errand'>('household');

  const addTask = async () => {
    if (!title.trim()) return Alert.alert('Add a title', 'Say what needs to be done.');
    const result = await apiCall('POST', '/care-hub/tasks', {
      seniorId, title: title.trim(), notes: notes.trim(), dueDate: dueDate.trim() || undefined, category,
    });
    if (result.error) return Alert.alert('Task not added', result.error);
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
            <Text style={styles.strong}>New task</Text>
            <Field label="What needs doing" value={title} onChange={setTitle} placeholder="Pick up prescription" />
            <Field label="Notes (optional)" value={notes} onChange={setNotes} multiline />
            <Field label="Due date (optional)" value={dueDate} onChange={setDueDate} placeholder="2026-12-20" />
            <Tabs items={['household', 'medical', 'errand'] as const} value={category} onChange={setCategory} />
            <View style={styles.row}>
              <Button title="Add task" onPress={() => void addTask()} />
              <Button title="Cancel" variant="ghost" onPress={() => setAdding(false)} />
            </View>
          </Card>
        ) : (
          <View style={{ marginTop: 16 }}>
            <Button title="Add a task" variant="secondary" onPress={() => setAdding(true)} />
          </View>
        )
      ) : null}
      <View style={{ marginTop: 24, marginBottom: 16 }}>
        <Tabs items={taskStatuses} value={status} onChange={setStatus} />
      </View>
      {tasks.map((task) => (
        <Card key={task.id}>
          <View style={styles.rowBetween}>
            <Text style={styles.strong}>{task.title}</Text>
            <Badge label={task.category} tone={task.category === 'medical' ? 'purple' : 'neutral'} />
          </View>
          <Text style={styles.hint}>{task.notes}</Text>
          <Text style={styles.hint}>Due {task.dueDate} · {task.assignee ?? 'Open to circle'}</Text>
          <View style={styles.row}>
            {task.status !== 'done' ? <Button title="Mark done" variant="success" onPress={() => changeStatus(task.id, 'done')} /> : null}
            <Button title="Delegate" variant="secondary" onPress={() => delegate(task)} />
          </View>
        </Card>
      ))}
    </Screen>
  );
}

export function MoreScreen({ onNavigate }: { onNavigate: (screen: string) => void }) {
  const { logout, online, data } = useMobile();
  const [seniorId] = useActiveSenior();
  const [editing, setEditing] = useState(false);
  const [circleOpen, setCircleOpen] = useState(false);
  const activeSenior = data.seniors.find((item) => item.id === seniorId);
  const items: { label: string; hint: string; screen: string; icon: 'show-chart' | 'group' | 'folder' | 'logout' | 'calendar-today' | 'local-hospital' | 'payments' | 'place' | 'monitor' | 'checklist' }[] = [
    { label: 'Wellbeing', hint: 'Sensors, check-ins and alerts', screen: 'wellbeing', icon: 'monitor' },
    { label: 'Tasks', hint: 'Shared to-dos for the care circle', screen: 'tasks', icon: 'checklist' },
    { label: 'Live map', hint: 'Where everyone is, and your rider’s arrival time', screen: 'live', icon: 'place' },
    { label: 'Shared calendar', hint: 'Appointments', screen: 'calendar', icon: 'calendar-today' },
    { label: 'My doctors', hint: 'Care team with one-tap calling', screen: 'doctors', icon: 'local-hospital' },
    { label: 'Payments', hint: 'Holds, charges and refunds', screen: 'payments', icon: 'payments' },
    { label: 'Health trends', hint: 'Charts, readings and PDF export', screen: 'trends', icon: 'show-chart' },
    { label: 'Family feed', hint: 'Chronological audit trail', screen: 'feed', icon: 'group' },
    { label: 'Documents vault', hint: 'Medical records and ER card', screen: 'vault', icon: 'folder' },
    { label: 'Sign out', hint: 'Return to the sign-in screen', screen: 'logout', icon: 'logout' },
  ];

  return (
    <Screen title="More" subtitle={online ? 'Connected' : 'Offline · check the connection'}>
      <Card>
        <Text style={styles.strong}>Care circle</Text>
        <Text style={styles.hint}>Manage the senior you care for and the people on their team.</Text>
        {activeSenior ? (
          <>
            <Button title={`Edit ${activeSenior.name}’s profile`} variant="secondary" onPress={() => setEditing(true)} />
          </>
        ) : (
          <Text style={styles.hint}>No senior is linked to your account yet. Connect with them, then ask them to add you to their care team.</Text>
        )}
        <Button title="Members and riders" variant="secondary" onPress={() => setCircleOpen(true)} />
      </Card>
      <CircleModal visible={circleOpen} seniorId={activeSenior?.id ?? ''} seniorName={activeSenior?.name ?? 'this circle'} onClose={() => setCircleOpen(false)} />
      {activeSenior ? (
        <EditSeniorModal visible={editing} senior={activeSenior} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
      ) : null}
      {items.map((item) => (
        <MenuRow
          key={item.screen}
          icon={item.icon}
          label={item.label}
          hint={item.hint}
          tone={item.screen === 'logout' ? 'red' : 'blue'}
          onPress={() => (item.screen === 'logout' ? logout() : onNavigate(item.screen))}
        />
      ))}
    </Screen>
  );
}

export const caregiverRole: MobileRole = 'caregiver';

const styles = themed(() => StyleSheet.create({
  stepsBox: { gap: 4, backgroundColor: colors.blueSoft, borderRadius: rd(10), padding: 10 },
  nextDose: { color: colors.blue, fontWeight: '700', fontSize: 13 },
  chips: { flexGrow: 0, marginBottom: 12 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 7, paddingHorizontal: 12, borderRadius: rd(999), backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, marginRight: 8 },
  chipActive: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  chipText: { fontSize: 14, fontWeight: '700', color: colors.muted },
  chipTextActive: { color: colors.blue },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  strong: { fontSize: 16, fontWeight: '800', color: colors.text },
  hint: { fontSize: 13, color: colors.muted, marginTop: 4 },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: 12 },
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  quick: { width: '47%', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: rd(13), padding: 16, gap: 8 },
  quickText: { fontSize: 13, fontWeight: '700', color: colors.text },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 150, marginTop: 14 },
  chartColumn: { alignItems: 'center', flex: 1 },
  chartBar: { width: '70%', minHeight: 8, borderRadius: rd(6) },
  chartLabel: { fontSize: 9, color: colors.muted, marginTop: 5 },
  moreRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: rd(13), padding: 14, marginBottom: 10 },
}));
