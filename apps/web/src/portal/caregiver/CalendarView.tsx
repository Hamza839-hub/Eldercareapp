import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { Appointment } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/useMobile';
import { alertUser, askConfirm } from '../../lib/dialogs';
import { Badge, Button, Card, Row, SectionTitle, Sheet, Tabs } from '../../components/mui';
import {
  WEEKDAYS_SHORT, addDays, addMonths, formatDateLong, groupByDate, groupForList, isISODate,
  monthGrid, monthTitle, shortDayLabel, todayISO, weekRange, weekTitle,
} from '../../lib/calendar';

type View = 'List' | 'Week' | 'Month';
const DURATIONS = ['15 min', '30 min', '45 min', '1 hour', '2 hours'] as const;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const tone = (status: string) => (status === 'completed' ? 'green' : 'blue');

function AddAppointmentSheet({ seniorId, initialDate, onClose, onSaved }: {
  seniorId: string;
  initialDate: string;
  onClose: () => void;
  onSaved: (date: string) => void;
}) {
  const { refresh } = useMobile();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState('09:00');
  const [duration, setDuration] = useState<string>('30 min');
  const [prepNote, setPrepNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const save = async () => {
    if (!title.trim()) return setProblem('Title is required.');
    if (!isISODate(date)) return setProblem('Choose a valid date.');
    if (!TIME.test(time)) return setProblem('Choose a time.');
    setBusy(true);
    setProblem('');
    const result = await apiCall('POST', '/care-hub/appointments', {
      seniorId, title: title.trim(), date, time, duration, prepNote: prepNote.trim(),
    });
    setBusy(false);
    if (result.error) return setProblem(result.error);
    await refresh();
    onSaved(date);
  };

  return (
    <Sheet title="Add appointment" onClose={onClose}>
      <label className="m-field">
        <span>Title</span>
        <input value={title} placeholder="e.g. Cardiology check-up" onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="m-field">
        <span>Date</span>
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
      <label className="m-field">
        <span>Time</span>
        <input type="time" value={time} onChange={(event) => setTime(event.target.value)} />
      </label>
      <p className="m-label">Duration</p>
      <div className="m-chips" role="group" aria-label="Duration">
        {DURATIONS.map((item) => (
          <button key={item} type="button" className={duration === item ? 'm-chip active' : 'm-chip'} aria-pressed={duration === item} onClick={() => setDuration(item)}>
            {item}
          </button>
        ))}
      </div>
      <label className="m-field">
        <span>Preparation notes</span>
        <textarea value={prepNote} rows={3} placeholder="e.g. Bring the medicine list, fast from midnight" onChange={(event) => setPrepNote(event.target.value)} />
      </label>
      {problem ? <p className="m-err">{problem}</p> : null}
      <Button title={busy ? 'Saving…' : 'Save appointment'} onPress={() => void save()} disabled={busy} />
      <Button title="Cancel" variant="ghost" onPress={onClose} />
    </Sheet>
  );
}

function AppointmentCard({ appointment, onDispatch, canManage }: {
  appointment: Appointment;
  onDispatch: (appointment: Appointment) => void;
  canManage: boolean;
}) {
  const { refresh } = useMobile();
  const done = appointment.status === 'completed';

  const setStatus = async () => {
    const result = await apiCall('PATCH', `/care-hub/appointments/${appointment.id}`, { status: done ? 'upcoming' : 'completed' });
    if (result.error) return alertUser('Could not update appointment', result.error);
    await refresh();
  };

  const remove = async () => {
    if (!(askConfirm('Delete appointment?', `"${appointment.title}" will be removed from the calendar.`))) return;
    const result = await apiCall('DELETE', `/care-hub/appointments/${appointment.id}`);
    if (result.error) return alertUser('Could not delete appointment', result.error);
    await refresh();
  };

  return (
    <Card>
      <div className="m-rowb">
        <p className="m-strong m-grow">{appointment.title}</p>
        <Badge label={appointment.status} tone={tone(appointment.status)} />
      </div>
      <p className="m-sub">{appointment.date} · {appointment.time} · {appointment.duration}</p>
      {appointment.prepNote ? <p className="m-sub">{appointment.prepNote}</p> : null}
      <Row wrap style={{ marginTop: 10 }}>
        <Button title={done ? 'Reopen' : 'Mark complete'} variant="secondary" onPress={() => void setStatus()} />
        <Button title="Dispatch ride" onPress={() => onDispatch(appointment)} />
        {canManage ? <Button title="Delete" variant="danger" onPress={() => void remove()} /> : null}
      </Row>
    </Card>
  );
}

export function CalendarBody({ seniorId, appointments, onDispatch }: {
  seniorId: string;
  appointments: Appointment[];
  onDispatch: (appointment: Appointment) => void;
}) {
  const { role } = useMobile();
  const canAdd = role === 'caregiver';
  const today = todayISO();
  const [view, setView] = useState<View>('List');
  const [selected, setSelected] = useState(today);
  const [adding, setAdding] = useState<string | null>(null);

  const byDate = useMemo(() => groupByDate(appointments), [appointments]);
  const listGroups = useMemo(() => groupForList(appointments, today), [appointments, today]);
  const cardsFor = (iso: string) => (byDate.get(iso) ?? []);

  const renderCard = (appointment: Appointment) => (
    <AppointmentCard key={appointment.id} appointment={appointment} onDispatch={onDispatch} canManage={canAdd} />
  );

  const nav = (label: string, prev: () => void, next: () => void) => (
    <div className="m-cal-nav">
      <button type="button" className="m-icon-btn" onClick={prev} aria-label="Previous"><ChevronLeft size={20} /></button>
      <h2 className="m-cal-title" aria-live="polite">{label}</h2>
      <button type="button" className="m-icon-btn" onClick={next} aria-label="Next"><ChevronRight size={20} /></button>
      <Button title="Today" variant="secondary" onPress={() => setSelected(today)} />
    </div>
  );

  const month = () => {
    const cells = monthGrid(selected);
    const monthKey = selected.slice(0, 7);
    const dayItems = cardsFor(selected);
    return (
      <div className="m-cal-split">
        <div>
          {nav(monthTitle(selected), () => setSelected(addMonths(selected, -1)), () => setSelected(addMonths(selected, 1)))}
          <div className="m-cal-month" role="grid" aria-label={monthTitle(selected)}>
            {WEEKDAYS_SHORT.map((day) => <div key={day} className="m-cal-dow" role="columnheader">{day}</div>)}
            {cells.map((cell) => {
              const items = cardsFor(cell.iso);
              const open = items.filter((item) => item.status !== 'completed').length;
              const doneCount = items.length - open;
              const cls = ['m-cal-cell'];
              if (!cell.iso.startsWith(monthKey)) cls.push('out');
              if (cell.iso === today) cls.push('today');
              if (cell.iso === selected) cls.push('selected');
              return (
                <button
                  key={cell.iso}
                  type="button"
                  className={cls.join(' ')}
                  aria-pressed={cell.iso === selected}
                  aria-label={`${formatDateLong(cell.iso)}, ${items.length} appointment${items.length === 1 ? '' : 's'}`}
                  onClick={() => setSelected(cell.iso)}
                >
                  <span className="m-cal-num">{cell.day}</span>
                  <span className="m-cal-titles">
                    {items.slice(0, 2).map((item) => (
                      <span key={item.id} className={item.status === 'completed' ? 'm-cal-ev done' : 'm-cal-ev'}>{item.title}</span>
                    ))}
                    {items.length > 2 ? <span className="m-cal-more">+{items.length - 2} more</span> : null}
                  </span>
                  {items.length > 0 && (
                    <span className="m-cal-dots" aria-hidden="true">
                      {open > 0 && <i className="m-cal-dot" />}
                      {doneCount > 0 && <i className="m-cal-dot done" />}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <SectionTitle title={formatDateLong(selected)} />
          {dayItems.length === 0 ? (
            <Card>
              <p className="m-sub">Nothing planned for this day.</p>
              {canAdd ? <div style={{ marginTop: 10 }}><Button title="Add appointment" onPress={() => setAdding(selected)} /></div> : null}
            </Card>
          ) : (
            <div className="m-cal-stack">{dayItems.map(renderCard)}</div>
          )}
        </div>
      </div>
    );
  };

  const week = () => {
    const days = weekRange(selected);
    return (
      <div>
        {nav(weekTitle(days), () => setSelected(addDays(selected, -7)), () => setSelected(addDays(selected, 7)))}
        <div className="m-cal-week">
          {days.map((iso) => {
            const items = cardsFor(iso);
            return (
              <section key={iso} className={iso === today ? 'm-cal-col today' : 'm-cal-col'} aria-label={formatDateLong(iso)}>
                <header className="m-cal-colhead">
                  <strong>{iso === today ? 'Today' : shortDayLabel(iso)}</strong>
                  {canAdd ? (
                    <button type="button" className="m-icon-btn" aria-label={`Add appointment on ${formatDateLong(iso)}`} onClick={() => setAdding(iso)}>
                      <Plus size={18} />
                    </button>
                  ) : null}
                </header>
                {items.length === 0 ? <p className="m-sub">Nothing planned</p> : items.map((item) => (
                  <div key={item.id} className="m-cal-wk-item">
                    <span className="m-sub">{item.time}</span>
                    <p className="m-strong">{item.title}</p>
                    <Badge label={item.status} tone={tone(item.status)} />
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      </div>
    );
  };

  const list = () => (
    listGroups.length === 0 ? (
      <Card><p className="m-sub">No appointments yet.{canAdd ? ' Use "Add appointment" to plan one.' : ''}</p></Card>
    ) : (
      <div>
        {listGroups.map((group) => (
          <div key={group.heading}>
            <SectionTitle title={group.heading} />
            <div className="m-grid">{group.items.map(renderCard)}</div>
          </div>
        ))}
      </div>
    )
  );

  return (
    <>
      {canAdd ? <Button title="+ Add appointment" onPress={() => setAdding(isISODate(selected) ? selected : today)} /> : null}
      <div style={{ height: 24 }} />
      <Tabs items={['List', 'Week', 'Month'] as const} value={view} onChange={setView} />
      {view === 'Month' ? month() : view === 'Week' ? week() : list()}
      {adding !== null && (
        <AddAppointmentSheet
          seniorId={seniorId}
          initialDate={adding}
          onClose={() => setAdding(null)}
          onSaved={(date) => { setAdding(null); setSelected(date); }}
        />
      )}
    </>
  );
}
