import { useState } from 'react';
import { Phone, Stethoscope } from 'lucide-react';
import { apiCall } from '../../api/client';
import { useActiveSenior, useMobile } from '../../state/useMobile';
import { Avatar, Button, Card, Field, Screen, SectionTitle, colors } from '../../components/mui';

/** "My doctors": a care-team directory with one-tap calling. */
export function DoctorsScreen() {
  const { data, refresh } = useMobile();
  const [seniorId, setSeniorId] = useActiveSenior();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [clinic, setClinic] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const doctors = data.doctors.filter((item) => item.seniorId === seniorId);
  const senior = data.seniors.find((item) => item.id === seniorId);

  const resetForm = () => {
    setName('');
    setSpecialty('');
    setClinic('');
    setPhone('');
    setNote('');
    setProblem('');
    setAdding(false);
  };

  const save = async () => {
    setBusy(true);
    setProblem('');
    const result = await apiCall('POST', '/care-hub/doctors', { seniorId, name, specialty, clinic, phone, note });
    setBusy(false);
    if (result.error) {
      setProblem(result.error);
      return;
    }
    await refresh();
    resetForm();
  };

  const remove = async (id: string) => {
    const result = await apiCall('DELETE', `/care-hub/doctors/${id}`);
    if (result.error) {
      setProblem(result.error);
      return;
    }
    await refresh();
  };

  return (
    <Screen title="My doctors" subtitle={`Care team for ${senior?.name.split(' ')[0] ?? 'your senior'}`}>
      <div className="m-chips">
        {data.seniors.map((item) => (
          <button key={item.id} type="button" onClick={() => setSeniorId(item.id)} className={seniorId === item.id ? 'm-chip active' : 'm-chip'}>
            <Avatar initials={item.initials} photo={item.photo} color={item.avatarColor} size={24} />
            <span>{item.name.split(' ')[0]}</span>
          </button>
        ))}
      </div>

      {doctors.length === 0 && !adding && (
        <Card>
          <div className="m-empty">
            <Stethoscope size={40} color={colors.blue} aria-hidden="true" />
            <p className="m-strong" style={{ fontSize: 15 }}>No doctors added yet</p>
            <p className="m-sub">Add a doctor once. Their details and phone number stay in one place.</p>
          </div>
        </Card>
      )}

      <div className="m-grid">
        {doctors.map((doctor) => (
          <Card key={doctor.id}>
            <div className="m-rowb" style={{ alignItems: 'flex-start' }}>
              <div className="m-grow">
                <p className="m-strong" style={{ fontSize: 15 }}>{doctor.name}</p>
                <p className="m-sub">{[doctor.specialty, doctor.clinic].filter(Boolean).join(' · ') || 'Care team'}</p>
                <p className="m-sub">{doctor.phone}</p>
                {doctor.note ? <p className="m-sub">{doctor.note}</p> : null}
              </div>
              <a className="m-call" href={`tel:${doctor.phone.replace(/[^+0-9]/g, '')}`} aria-label={`Call ${doctor.name}`}>
                <Phone size={22} aria-hidden="true" />
              </a>
            </div>
            <Button title="Remove" variant="ghost" onPress={() => void remove(doctor.id)} />
          </Card>
        ))}
      </div>

      {adding ? (
        <Card>
          <Field label="Name" value={name} onChange={setName} placeholder="Dr. Emily Carter" />
          <Field label="What do they treat?" value={specialty} onChange={setSpecialty} placeholder="Pulmonology" />
          <Field label="Hospital or clinic" value={clinic} onChange={setClinic} placeholder="Boston Medical Center" />
          <Field label="Phone" value={phone} onChange={setPhone} placeholder="+1 617 555 0198" />
          <Field label="Note" value={note} onChange={setNote} placeholder="Follow-up every 6 months" multiline />
          {problem ? <p className="m-err">{problem}</p> : null}
          <Button title={busy ? 'Saving…' : 'Add this doctor'} onPress={() => void save()} disabled={busy} />
          <Button title="Cancel" variant="ghost" onPress={resetForm} />
        </Card>
      ) : (
        <Button title="+ Add a doctor" onPress={() => setAdding(true)} />
      )}
      {!adding && problem ? <p className="m-err">{problem}</p> : null}

      <SectionTitle title="Tip" hint="Tap the phone button on a doctor's card to call them." />
    </Screen>
  );
}
