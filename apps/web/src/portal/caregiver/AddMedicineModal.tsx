import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { DoseStep, MedicationForm } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/useMobile';
import { Button, Field, Sheet, Switch, Tabs } from '../../components/mui';
import { colors } from '../../components/mui';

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

  if (!visible) return null;
  return (
    <Sheet title="Add medicine" onClose={close}>
      <Field label="Medicine name" value={name} onChange={setName} placeholder="e.g. Zyto" />
      <Field label="What is it for?" value={purpose} onChange={setPurpose} placeholder="e.g. blood pressure" />

      <p className="m-label">Form</p>
      <Tabs items={FORMS} value={form} onChange={setForm} />

      <Field label="Strength" value={strength} onChange={setStrength} placeholder="e.g. 500 mg" />
      <Field label="Reminder times" value={times} onChange={setTimes} placeholder="e.g. 08:00, 20:00 (leave empty for as needed)" />

      <div className="m-switch-row">
        <div className="m-grow">
          <p className="m-label" style={{ margin: 0 }}>Dose changes over time</p>
          <p className="m-sub">For example, 1 tablet for 3 days, then half a tablet for 3 days.</p>
        </div>
        <Switch value={changingDose} onChange={setChangingDose} />
      </div>

      {changingDose && (
        <div>
          {steps.map((step, index) => (
            <div key={index} className="m-step-row">
              <Field
                label={`Step ${index + 1} dose`}
                value={step.dose}
                onChange={(value) => setSteps(steps.map((item, i) => (i === index ? { ...item, dose: value } : item)))}
                placeholder="1 tablet"
              />
              <Field
                label="Days"
                value={step.days}
                numeric
                onChange={(value) => setSteps(steps.map((item, i) => (i === index ? { ...item, days: value } : item)))}
              />
              {steps.length > 1 && (
                <button
                  type="button"
                  className="m-icon-btn"
                  style={{ marginBottom: 12 }}
                  onClick={() => setSteps(steps.filter((_, i) => i !== index))}
                  aria-label={`Remove step ${index + 1}`}
                >
                  <Trash2 size={20} color={colors.red} />
                </button>
              )}
            </div>
          ))}
          {steps.length < 10 && (
            <Button title="+ Add another step" variant="secondary" onPress={() => setSteps([...steps, { dose: '', days: '3' }])} />
          )}
        </div>
      )}

      {problem ? <p className="m-err">{problem}</p> : null}
      <Button title={busy ? 'Saving…' : 'Save medicine'} onPress={() => void save()} disabled={busy} />
      <Button title="Cancel" variant="ghost" onPress={close} />
    </Sheet>
  );
}
