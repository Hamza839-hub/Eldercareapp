import { themed } from '../../theme';
import { useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/AppProvider';
import { Button, Field } from '../../components/ui';
import { addDays, parseIso, shortDate, TIME_24H, todayIso } from '../../lib/calendar';
import { colors, radius, rd } from '../../styles';

const TIMES = ['09:00', '12:00', '15:00'];
const DURATIONS = ['15 min', '30 min', '45 min', '1 hour', '2 hours'];

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity activeOpacity={0.7} onPress={onPress} style={[styles.chip, active && styles.chipActive]} accessibilityRole="button">
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

/** Appointment form: title, date, time, duration and preparation notes. */
export function AddAppointmentModal({
  visible,
  seniorId,
  initialDate,
  onClose,
  onSaved,
}: {
  visible: boolean;
  seniorId: string;
  initialDate: string;
  onClose: () => void;
  onSaved: (date: string) => void;
}) {
  const { refresh } = useMobile();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState('09:00');
  const [duration, setDuration] = useState('30 min');
  const [prepNote, setPrepNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (visible) {
      setTitle('');
      setDate(initialDate);
      setTime('09:00');
      setDuration('30 min');
      setPrepNote('');
      setProblem('');
    }
  }, [visible, initialDate]);

  const step = (days: number) => setDate((current) => addDays(parseIso(current) ? current : todayIso(), days));

  const save = async () => {
    if (!title.trim()) return setProblem('A title is required.');
    if (!parseIso(date.trim())) return setProblem('Date must be a real date like 2026-12-18.');
    if (!TIME_24H.test(time.trim())) return setProblem('Time must be 24-hour HH:MM, like 09:00 or 15:30.');
    setBusy(true);
    setProblem('');
    const result = await apiCall('POST', '/care-hub/appointments', {
      seniorId,
      title: title.trim(),
      date: date.trim(),
      time: time.trim(),
      duration,
      prepNote: prepNote.trim(),
    });
    setBusy(false);
    if (result.error) return setProblem(result.error);
    await refresh();
    onSaved(date.trim());
  };

  const today = todayIso();
  const valid = parseIso(date);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Add appointment</Text>
            <TouchableOpacity activeOpacity={0.7} onPress={onClose} hitSlop={12} accessibilityLabel="Close" style={styles.close}>
              <MaterialIcons name="close" size={22} color={colors.muted} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            <Field label="Title" value={title} onChange={setTitle} placeholder="e.g. Dr. Rao check-up" />

            <Field label="Date (YYYY-MM-DD)" value={date} onChange={setDate} placeholder="2026-12-18" />
            <View style={styles.chipRow}>
              <TouchableOpacity activeOpacity={0.7} style={styles.step} onPress={() => step(-1)} accessibilityLabel="Previous day">
                <MaterialIcons name="chevron-left" size={24} color={colors.blue} />
              </TouchableOpacity>
              <Text style={styles.stepText}>{valid ? shortDate(date) : 'Not a date'}</Text>
              <TouchableOpacity activeOpacity={0.7} style={styles.step} onPress={() => step(1)} accessibilityLabel="Next day">
                <MaterialIcons name="chevron-right" size={24} color={colors.blue} />
              </TouchableOpacity>
            </View>
            <View style={styles.chipRow}>
              <Chip label="Today" active={date === today} onPress={() => setDate(today)} />
              <Chip label="Tomorrow" active={date === addDays(today, 1)} onPress={() => setDate(addDays(today, 1))} />
              <Chip label="In a week" active={date === addDays(today, 7)} onPress={() => setDate(addDays(today, 7))} />
            </View>

            <Field label="Time (24-hour HH:MM)" value={time} onChange={setTime} placeholder="09:00" />
            <View style={styles.chipRow}>
              {TIMES.map((item) => <Chip key={item} label={item} active={time === item} onPress={() => setTime(item)} />)}
            </View>

            <Text style={styles.label}>Duration</Text>
            <View style={styles.chipRow}>
              {DURATIONS.map((item) => <Chip key={item} label={item} active={duration === item} onPress={() => setDuration(item)} />)}
            </View>

            <Field label="Preparation notes" value={prepNote} onChange={setPrepNote} multiline placeholder="e.g. Bring the medicine list, fast from midnight" />

            {problem ? <Text style={styles.error}>{problem}</Text> : null}
            <Button title={busy ? 'Saving…' : 'Save appointment'} onPress={() => void save()} disabled={busy} />
            <Button title="Cancel" variant="ghost" onPress={onClose} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: rd(22), borderTopRightRadius: rd(22), maxHeight: '92%', padding: 24 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  body: { gap: 16, paddingBottom: 24 },
  label: { fontSize: 13, fontWeight: '700', color: colors.text },
  error: { color: colors.red, fontSize: 13, lineHeight: 19 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  chip: {
    minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderRadius: radius.pill,
    backgroundColor: colors.field, borderWidth: 1, borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.blueSoft, borderColor: colors.blue },
  chipText: { fontSize: 15, fontWeight: '600', color: colors.body },
  chipTextActive: { color: colors.blue },
  step: {
    width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.button,
    backgroundColor: colors.blueSoft,
  },
  stepText: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '700', color: colors.text },
}));
