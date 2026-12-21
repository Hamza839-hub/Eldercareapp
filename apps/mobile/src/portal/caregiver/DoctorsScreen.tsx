import { themed } from '../../theme';
import { useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { apiCall } from '../../api/client';
import { useActiveSenior, useMobile } from '../../state/AppProvider';
import { Avatar, Button, Card, Field, Screen, SectionTitle } from '../../components/ui';
import { colors, rd, inkOn } from '../../styles';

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
      <View style={styles.chips}>
        {data.seniors.map((item) => (
          <TouchableOpacity
            key={item.id}
            onPress={() => setSeniorId(item.id)}
            style={[styles.chip, seniorId === item.id && styles.chipActive]}
          >
            <Avatar initials={item.initials} photo={item.photo} color={item.avatarColor} size={24} />
            <Text style={[styles.chipText, seniorId === item.id && styles.chipTextActive]}>{item.name.split(' ')[0]}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {doctors.length === 0 && !adding && (
        <Card>
          <View style={styles.empty}>
            <MaterialIcons name="local-hospital" size={40} color={colors.blue} />
            <Text style={styles.strong}>No doctors added yet</Text>
            <Text style={styles.hint}>Add a doctor once. Their details and phone number stay in one place.</Text>
          </View>
        </Card>
      )}

      {doctors.map((doctor) => (
        <Card key={doctor.id}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>{doctor.name}</Text>
              <Text style={styles.hint}>
                {[doctor.specialty, doctor.clinic].filter(Boolean).join(' · ') || 'Care team'}
              </Text>
              <Text style={styles.hint}>{doctor.phone}</Text>
              {doctor.note ? <Text style={styles.hint}>{doctor.note}</Text> : null}
            </View>
            <TouchableOpacity
              style={styles.iconButton}
              onPress={() => void Linking.openURL(`tel:${doctor.phone.replace(/[^+0-9]/g, '')}`)}
              accessibilityLabel={`Call ${doctor.name}`}
            >
              <MaterialIcons name="call" size={22} color={inkOn(colors.green)} />
            </TouchableOpacity>
          </View>
          <Button title="Remove" variant="ghost" onPress={() => void remove(doctor.id)} />
        </Card>
      ))}

      {adding ? (
        <Card>
          <Field label="Name" value={name} onChange={setName} placeholder="Dr. Emily Carter" />
          <Field label="What do they treat?" value={specialty} onChange={setSpecialty} placeholder="Pulmonology" />
          <Field label="Hospital or clinic" value={clinic} onChange={setClinic} placeholder="Boston Medical Center" />
          <Field label="Phone" value={phone} onChange={setPhone} placeholder="+1 617 555 0198" />
          <Field label="Note" value={note} onChange={setNote} placeholder="Follow-up every 6 months" multiline />
          {problem ? <Text style={styles.error}>{problem}</Text> : null}
          <Button title={busy ? 'Saving…' : 'Add this doctor'} onPress={() => void save()} disabled={busy} />
          <Button title="Cancel" variant="ghost" onPress={resetForm} />
        </Card>
      ) : (
        <Button title="+ Add a doctor" onPress={() => setAdding(true)} />
      )}
      {!adding && problem ? <Text style={styles.error}>{problem}</Text> : null}

      <SectionTitle title="Tip" hint="Tap the phone button on a doctor's card to call them." />
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: rd(18), backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  chipActive: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  chipText: { color: colors.muted, fontWeight: '600', fontSize: 13 },
  chipTextActive: { color: colors.blue },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 12 },
  strong: { fontSize: 15, fontWeight: '700', color: colors.text },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  error: { color: colors.red, fontSize: 13, lineHeight: 19 },
  rowBetween: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  iconButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
}));
