import { themed } from '../../theme';
import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { DoseStep, MedicationForm } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/AppProvider';
import { Button, Field, Tabs } from '../../components/ui';
import { colors, rd } from '../../styles';

const FORMS: MedicationForm[] = ['Tablet', 'Capsule', 'Liquid', 'Injection', 'Drops', 'Inhaler', 'Patch', 'Cream', 'Spray', 'Suppository', 'Other'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

interface StepDraft {
  dose: string;
  days: string;
}

/** Medicine form: name, purpose, form, strength, reminder times and an optional changing dose. */
export function AddMedicineModal({
  visible,
  seniorId,
  onClose,
  onSaved,
}: {
  visible: boolean;
  seniorId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { refresh } = useMobile();
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [form, setForm] = useState<MedicationForm>('Tablet');
  const [strength, setStrength] = useState('');
  const [times, setTimes] = useState('08:00');
  const [changingDose, setChangingDose] = useState(false);
  const [steps, setSteps] = useState<StepDraft[]>([{ dose: '1 tablet', days: '3' }]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const reset = () => {
    setName('');
    setPurpose('');
    setForm('Tablet');
    setStrength('');
    setTimes('08:00');
    setChangingDose(false);
    setSteps([{ dose: '1 tablet', days: '3' }]);
    setProblem('');
  };

  const close = () => {
    reset();
    onClose();
  };

  const parseTimes = (): string[] | string => {
    const parts = times.split(',').map((item) => item.trim()).filter(Boolean);
    for (const part of parts) {
      if (!TIME.test(part)) return `"${part}" is not a time. Use 24-hour HH:MM, like 08:00 or 20:30.`;
    }
    return parts;
  };

  const parseSteps = (): DoseStep[] | string => {
    const result: DoseStep[] = [];
    for (const [index, step] of steps.entries()) {
      const days = Number(step.days);
      if (!step.dose.trim()) return `Step ${index + 1} needs a dose, for example "1 tablet".`;
      if (!Number.isInteger(days) || days < 1) return `Step ${index + 1} needs a whole number of days.`;
      result.push({ dose: step.dose.trim(), days });
    }
    return result;
  };

  const save = async () => {
    if (!name.trim()) {
      setProblem('Medicine name is required.');
      return;
    }
    const parsedTimes = parseTimes();
    if (typeof parsedTimes === 'string') return setProblem(parsedTimes);
    const parsedSteps = changingDose ? parseSteps() : [];
    if (typeof parsedSteps === 'string') return setProblem(parsedSteps);

    setBusy(true);
    setProblem('');
    const result = await apiCall('POST', '/care-hub/meds', {
      seniorId,
      name: name.trim(),
      purpose: purpose.trim(),
      form,
      strength: strength.trim(),
      reminderTimes: parsedTimes,
      doseSteps: parsedSteps,
    });
    setBusy(false);
    if (result.error) {
      setProblem(result.error);
      return;
    }
    await refresh();
    reset();
    onSaved();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Add medicine</Text>
            <TouchableOpacity onPress={close} hitSlop={12} accessibilityLabel="Close">
              <MaterialIcons name="close" size={22} color={colors.muted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            <Field label="Medicine name" value={name} onChange={setName} placeholder="e.g. Zyto" />
            <Field label="What is it for?" value={purpose} onChange={setPurpose} placeholder="e.g. blood pressure" />

            <Text style={styles.label}>Form</Text>
            <Tabs items={FORMS} value={form} onChange={setForm} />

            <Field label="Strength" value={strength} onChange={setStrength} placeholder="e.g. 500 mg" />
            <Field
              label="Reminder times"
              value={times}
              onChange={setTimes}
              placeholder="e.g. 08:00, 20:00 (leave empty for as needed)"
            />

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Dose changes over time</Text>
                <Text style={styles.hint}>For example, 1 tablet for 3 days, then half a tablet for 3 days.</Text>
              </View>
              <Switch value={changingDose} onValueChange={setChangingDose} trackColor={{ true: colors.blue }} />
            </View>

            {changingDose && (
              <View style={styles.steps}>
                {steps.map((step, index) => (
                  <View key={index} style={styles.stepRow}>
                    <View style={{ flex: 2 }}>
                      <Field
                        label={`Step ${index + 1} dose`}
                        value={step.dose}
                        onChange={(value) => setSteps(steps.map((item, i) => (i === index ? { ...item, dose: value } : item)))}
                        placeholder="1 tablet"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Field
                        label="Days"
                        value={step.days}
                        numeric
                        onChange={(value) => setSteps(steps.map((item, i) => (i === index ? { ...item, days: value } : item)))}
                      />
                    </View>
                    {steps.length > 1 && (
                      <TouchableOpacity
                        style={styles.remove}
                        onPress={() => setSteps(steps.filter((_, i) => i !== index))}
                        accessibilityLabel={`Remove step ${index + 1}`}
                      >
                        <MaterialIcons name="delete-outline" size={20} color={colors.red} />
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
                {steps.length < 10 && (
                  <Button
                    title="+ Add another step"
                    variant="secondary"
                    onPress={() => setSteps([...steps, { dose: '', days: '3' }])}
                  />
                )}
              </View>
            )}

            {problem ? <Text style={styles.error}>{problem}</Text> : null}
            <Button title={busy ? 'Saving…' : 'Save medicine'} onPress={() => void save()} disabled={busy} />
            <Button title="Cancel" variant="ghost" onPress={close} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: rd(22), borderTopRightRadius: rd(22), maxHeight: '90%', padding: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  body: { gap: 12, paddingBottom: 24 },
  label: { fontSize: 13, fontWeight: '700', color: colors.text },
  hint: { color: colors.muted, fontSize: 14, lineHeight: 17 },
  error: { color: colors.red, fontSize: 13, lineHeight: 19 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  steps: { gap: 10 },
  stepRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
  remove: { paddingBottom: 14 },
}));
