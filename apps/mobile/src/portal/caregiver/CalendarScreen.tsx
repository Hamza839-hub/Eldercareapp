import { themed } from '../../theme';
import { useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { Appointment } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useActiveSenior, useMobile } from '../../state/AppProvider';
import { Badge, Button, Card, EmptyState, Screen, Tabs } from '../../components/ui';
import { SeniorChips } from './CaregiverScreens';
import { AddAppointmentModal } from './AddAppointmentModal';
import {
  WEEKDAYS_SHORT, addDays, addMonths, buildListSections, buildMonthGrid, dateHeading, groupByDate, monthTitle,
  parseIso, shortDate, todayIso, weekRange,
} from '../../lib/calendar';
import { colors, radius } from '../../styles';

type View_ = 'List' | 'Week' | 'Month';

function NavBar({ title, onPrev, onNext, onToday }: { title: string; onPrev: () => void; onNext: () => void; onToday: () => void }) {
  return (
    <View style={styles.nav}>
      <TouchableOpacity activeOpacity={0.7} style={styles.navBtn} onPress={onPrev} accessibilityLabel="Previous">
        <MaterialIcons name="chevron-left" size={26} color={colors.blue} />
      </TouchableOpacity>
      <Text style={styles.navTitle}>{title}</Text>
      <TouchableOpacity activeOpacity={0.7} style={styles.navBtn} onPress={onNext} accessibilityLabel="Next">
        <MaterialIcons name="chevron-right" size={26} color={colors.blue} />
      </TouchableOpacity>
      <TouchableOpacity activeOpacity={0.7} style={styles.todayBtn} onPress={onToday} accessibilityRole="button">
        <Text style={styles.todayText}>Today</Text>
      </TouchableOpacity>
    </View>
  );
}

export function CalendarScreen() {
  const { data, call, refresh, role } = useMobile();
  const [seniorId, setSeniorId] = useActiveSenior();
  const [view, setView] = useState<View_>('List');
  const [selected, setSelected] = useState(todayIso());
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [weekAnchor, setWeekAnchor] = useState(todayIso());
  const [adding, setAdding] = useState<string | null>(null);
  const isCaregiver = role === 'caregiver';
  const today = todayIso();

  const appointments = useMemo(() => data.appointments.filter((item) => item.seniorId === seniorId), [data.appointments, seniorId]);
  const byDate = useMemo(() => groupByDate(appointments), [appointments]);

  const toggle = (appointment: Appointment) =>
    void call(
      'PATCH', `/care-hub/appointments/${appointment.id}`,
      { status: appointment.status === 'completed' ? 'upcoming' : 'completed' },
    );

  const remove = (appointment: Appointment) =>
    Alert.alert('Delete appointment?', `${appointment.title} will be removed for everyone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void call('DELETE', `/care-hub/appointments/${appointment.id}`) },
    ]);

  // The fare estimate comes from the server's price list, so the app sends no amount.
  const dispatchRide = async (appointment: Appointment) => {
    const result = await apiCall('POST', '/concierge/requests', {
      title: `Ride to ${appointment.title.split(' · ')[0]}`,
      description: appointment.prepNote, seniorId, type: 'ride',
    });
    if (result.error) return Alert.alert('Ride not requested', result.error);
    await refresh();
  };

  const card = (appointment: Appointment) => {
    const done = appointment.status === 'completed';
    return (
      <Card key={appointment.id}>
        <View style={styles.rowBetween}>
          <Text style={styles.strong}>{appointment.title}</Text>
          <Badge label={appointment.status} tone={done ? 'green' : 'blue'} />
        </View>
        <Text style={styles.hint}>{appointment.date} · {appointment.time} · {appointment.duration}</Text>
        {appointment.prepNote ? <Text style={styles.hint}>{appointment.prepNote}</Text> : null}
        <View style={styles.actions}>
          <Button title={done ? 'Reopen' : 'Mark complete'} variant="secondary" onPress={() => toggle(appointment)} />
          <Button title="Dispatch ride" onPress={() => void dispatchRide(appointment)} />
          <Button title="Delete" variant="danger" onPress={() => remove(appointment)} />
        </View>
      </Card>
    );
  };

  const selectDay = (iso: string) => {
    setSelected(iso);
    const date = parseIso(iso);
    if (date) setCursor({ year: date.getFullYear(), month: date.getMonth() });
    setWeekAnchor(iso);
  };

  const goToday = () => selectDay(today);

  const renderList = () => {
    const { upcoming, past, undated } = buildListSections(appointments, today);
    if (appointments.length === 0) {
      return (
        <EmptyState
          icon="event"
          title="No appointments yet"
          hint={isCaregiver ? 'Add the first one so everyone in the circle can see it.' : 'Your caregiver can add appointments here.'}
          actionTitle={isCaregiver ? 'Add appointment' : undefined}
          onAction={() => setAdding(today)}
        />
      );
    }
    return (
      <>
        {upcoming.length === 0 ? <Text style={styles.hint}>Nothing coming up.</Text> : null}
        {upcoming.map((group) => (
          <View key={group.date} style={styles.group}>
            <Text style={styles.heading}>{dateHeading(group.date, today)}</Text>
            {group.items.map(card)}
          </View>
        ))}
        {past.length > 0 && (
          <View style={styles.group}>
            <Text style={styles.heading}>Past and completed</Text>
            {past.map(card)}
          </View>
        )}
        {undated.length > 0 && (
          <View style={styles.group}>
            <Text style={styles.heading}>Undated</Text>
            {undated.map(card)}
          </View>
        )}
      </>
    );
  };

  const renderWeek = () => {
    const days = weekRange(weekAnchor);
    const first = shortDate(days[0]);
    const last = shortDate(days[6]);
    return (
      <>
        <NavBar
          title={`${first} – ${last}`}
          onPrev={() => setWeekAnchor(addDays(weekAnchor, -7))}
          onNext={() => setWeekAnchor(addDays(weekAnchor, 7))}
          onToday={() => setWeekAnchor(today)}
        />
        {days.map((iso, index) => {
          const items = byDate.get(iso) ?? [];
          const date = parseIso(iso);
          return (
            <Card key={iso} style={iso === today ? styles.todayCard : undefined}>
              <View style={styles.rowBetween}>
                <Text style={styles.strong}>{WEEKDAYS_SHORT[index]} {date?.getDate()}{iso === today ? ' · Today' : ''}</Text>
                {isCaregiver && (
                  <TouchableOpacity activeOpacity={0.7} style={styles.addBtn} onPress={() => setAdding(iso)} accessibilityLabel={`Add appointment on ${shortDate(iso)}`}>
                    <MaterialIcons name="add" size={24} color={colors.blue} />
                  </TouchableOpacity>
                )}
              </View>
              {items.length === 0 ? <Text style={styles.hint}>Nothing planned</Text> : null}
              {items.map((item) => (
                <View key={item.id} style={styles.weekItem}>
                  <Text style={styles.weekTime}>{item.time}</Text>
                  <Text style={[styles.weekTitle, item.status === 'completed' && styles.struck]}>{item.title}</Text>
                  <Badge label={item.status} tone={item.status === 'completed' ? 'green' : 'blue'} />
                </View>
              ))}
            </Card>
          );
        })}
      </>
    );
  };

  const renderMonth = () => {
    const cells = buildMonthGrid(cursor.year, cursor.month);
    const rows: typeof cells[] = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    const dayItems = byDate.get(selected) ?? [];
    return (
      <>
        <NavBar
          title={monthTitle(cursor.year, cursor.month)}
          onPrev={() => setCursor(addMonths(cursor.year, cursor.month, -1))}
          onNext={() => setCursor(addMonths(cursor.year, cursor.month, 1))}
          onToday={goToday}
        />
        <Card>
          <View style={styles.gridRow}>
            {WEEKDAYS_SHORT.map((name) => <Text key={name} style={styles.weekday}>{name}</Text>)}
          </View>
          {rows.map((row, r) => (
            <View key={r} style={styles.gridRow}>
              {row.map((cell) => {
                const items = byDate.get(cell.iso) ?? [];
                const upcoming = items.filter((item) => item.status !== 'completed').length;
                const completed = items.length - upcoming;
                const isSel = cell.iso === selected;
                const isToday = cell.iso === today;
                return (
                  <TouchableOpacity
                    key={cell.iso}
                    activeOpacity={0.7}
                    onPress={() => selectDay(cell.iso)}
                    accessibilityLabel={`${shortDate(cell.iso)}, ${items.length} appointments`}
                    style={[styles.cell, isToday && styles.cellToday, isSel && styles.cellSelected]}
                  >
                    <Text style={[styles.cellText, !cell.inMonth && styles.cellDim, isSel && styles.cellTextSel]}>{cell.day}</Text>
                    <View style={styles.dots}>
                      {upcoming > 0 && <View style={[styles.dot, { backgroundColor: isSel ? colors.onBlue : colors.blue }]} />}
                      {completed > 0 && <View style={[styles.dot, { backgroundColor: isSel ? colors.onBlue : colors.green }]} />}
                      {items.length > 1 && <Text style={[styles.count, isSel && styles.cellTextSel]}>{items.length}</Text>}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
          <View style={styles.legend}>
            <View style={[styles.dot, { backgroundColor: colors.blue }]} /><Text style={styles.hint}>Upcoming</Text>
            <View style={[styles.dot, { backgroundColor: colors.green }]} /><Text style={styles.hint}>Completed</Text>
          </View>
        </Card>
        <Text style={styles.heading}>{dateHeading(selected, today)} · {shortDate(selected)}</Text>
        {dayItems.length === 0 ? (
          <EmptyState
            icon="event-available"
            title="Nothing planned"
            hint="No appointments on this day."
            actionTitle={isCaregiver ? 'Add appointment' : undefined}
            onAction={() => setAdding(selected)}
          />
        ) : dayItems.map(card)}
      </>
    );
  };

  return (
    <Screen title="Shared Care Calendar" subtitle="Appointments and preparation notes">
      <SeniorChips value={seniorId} onChange={setSeniorId} />
      {isCaregiver && (
        <View style={styles.addWrap}>
          <Button title="+ Add appointment" onPress={() => setAdding(view === 'Month' ? selected : today)} />
        </View>
      )}
      <View style={styles.tabsWrap}>
        <Tabs items={['List', 'Week', 'Month'] as const} value={view} onChange={setView} />
      </View>
      {view === 'List' ? renderList() : view === 'Week' ? renderWeek() : renderMonth()}

      <AddAppointmentModal
        visible={adding !== null}
        seniorId={seniorId}
        initialDate={adding ?? today}
        onClose={() => setAdding(null)}
        onSaved={(date) => {
          setAdding(null);
          selectDay(date);
        }}
      />
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  addWrap: { marginTop: 16 },
  tabsWrap: { marginTop: 24, marginBottom: 16 },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  navBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.button, backgroundColor: colors.blueSoft },
  navTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '800', color: colors.text },
  todayBtn: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderRadius: radius.button, backgroundColor: colors.blueSoft },
  todayText: { color: colors.blue, fontWeight: '700', fontSize: 15 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  strong: { fontSize: 16, fontWeight: '800', color: colors.text, flexShrink: 1 },
  hint: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  heading: { fontSize: 18, fontWeight: '800', color: colors.text },
  group: { gap: 8 },
  actions: { gap: 8, marginTop: 8 },
  todayCard: { borderWidth: 2, borderColor: colors.blue },
  addBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.button, backgroundColor: colors.blueSoft },
  weekItem: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 },
  weekTime: { width: 52, fontSize: 14, fontWeight: '700', color: colors.body },
  weekTitle: { flex: 1, fontSize: 15, color: colors.text },
  struck: { color: colors.muted, textDecorationLine: 'line-through' },
  gridRow: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '700', color: colors.muted, paddingVertical: 8 },
  cell: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.button, margin: 1 },
  cellToday: { borderWidth: 2, borderColor: colors.blue },
  cellSelected: { backgroundColor: colors.blue },
  cellText: { fontSize: 15, fontWeight: '600', color: colors.text },
  cellDim: { color: colors.inactive, fontWeight: '400' },
  cellTextSel: { color: colors.onBlue },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 8 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  count: { fontSize: 9, fontWeight: '700', color: colors.muted },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
}));
