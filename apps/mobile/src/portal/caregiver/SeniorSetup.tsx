import { themed } from '../../theme';
import { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View, ScrollView } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { Contact, Senior } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/AppProvider';
import { useDm } from '../../state/dm';
import { Button, Card, Field } from '../../components/ui';
import { colors, rd } from '../../styles';

const PHONE = /^\+?[0-9 ()\-]{7,20}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function list(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean);
}

/**
 * Edits the profile of a senior the caregiver is already linked to.
 * Caregivers cannot create senior profiles: an administrator links them, and the senior's own sign-up creates the profile.
 */
export function EditSeniorModal({
  visible,
  senior,
  onClose,
  onSaved,
}: {
  visible: boolean;
  senior: Senior;
  onClose: () => void;
  onSaved: (seniorId: string) => void;
}) {
  const { refresh } = useMobile();
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [location, setLocation] = useState('');
  const [bloodType, setBloodType] = useState('');
  const [allergies, setAllergies] = useState('');
  const [conditions, setConditions] = useState('');
  const [physician, setPhysician] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  // Fill the form from the profile.
  useEffect(() => {
    if (!visible) return;
    const contact = senior.emergencyContacts.find((item) => item.primary) ?? senior.emergencyContacts[0];
    setName(senior.name);
    setRelation(senior.relation ?? '');
    setDateOfBirth('');
    setLocation(senior.location);
    setBloodType(senior.bloodType ?? '');
    setAllergies((senior.allergies ?? []).join(', '));
    setConditions((senior.conditions ?? []).join(', '));
    setPhysician(senior.physician ?? '');
    setContactName(contact?.name ?? '');
    setContactPhone(contact?.phone ?? '');
    setProblem('');
  }, [visible, senior]);

  const close = () => {
    setProblem('');
    onClose();
  };

  /** Edits keep every existing contact; the first one is updated from the form. */
  const contactsToSave = (): Contact[] | undefined => {
    const existing = senior.emergencyContacts ?? [];
    if (!contactName.trim() && existing.length === 0) return undefined;
    if (existing.length === 0) {
      return [{ id: '', name: contactName.trim(), relation: 'Emergency contact', phone: contactPhone.trim(), primary: true }];
    }
    return existing.map((item, index) =>
      index === 0 && contactName.trim()
        ? { ...item, name: contactName.trim(), phone: contactPhone.trim() }
        : item,
    );
  };

  const save = async () => {
    if (!name.trim()) return setProblem('Enter the senior’s name.');
    if (dateOfBirth && !DATE.test(dateOfBirth)) return setProblem('Date of birth should look like 1951-03-14.');
    if (contactPhone && !PHONE.test(contactPhone.trim())) return setProblem('Enter a valid phone number for the emergency contact.');
    if (contactPhone && !contactName.trim()) return setProblem('Add a name for the emergency contact.');

    setBusy(true);
    setProblem('');
    const contacts = contactsToSave();
    const body = {
      name: name.trim(),
      relation: relation.trim() || undefined,
      dateOfBirth: dateOfBirth || undefined,
      bloodType: bloodType.trim(),
      allergies: list(allergies),
      conditions: list(conditions),
      physician: physician.trim(),
      location: location.trim() || undefined,
      ...(contacts ? { emergencyContacts: contacts } : {}),
    };
    const result = await apiCall<Senior>('PATCH', `/seniors/${senior.id}`, body);
    setBusy(false);
    if (result.error || !result.data) {
      setProblem(result.error ?? 'Could not save the profile.');
      return;
    }
    await refresh();
    onSaved(senior.id);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Edit senior profile</Text>
            <TouchableOpacity onPress={close} hitSlop={12} accessibilityLabel="Close">
              <MaterialIcons name="close" size={22} color={colors.muted} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Field label="Name" value={name} onChange={setName} placeholder="Arthur Morgan" />
            <Field label="Relation to you" value={relation} onChange={setRelation} placeholder="Dad, Mom, Grandmother…" />
            <Field
              label="Date of birth (leave empty to keep the current age)"
              value={dateOfBirth}
              onChange={setDateOfBirth}
              placeholder="1951-03-14"
            />
            <Field label="Home address" value={location} onChange={setLocation} placeholder="14 Willow Lane" />
            <Field label="Blood type (optional)" value={bloodType} onChange={setBloodType} placeholder="O+" />
            <Field label="Allergies (comma separated)" value={allergies} onChange={setAllergies} placeholder="Penicillin, Shellfish" />
            <Field label="Conditions (comma separated)" value={conditions} onChange={setConditions} placeholder="Hypertension" />
            <Field label="Main doctor (optional)" value={physician} onChange={setPhysician} placeholder="Dr. Helen Price" />
            <Text style={styles.label}>Primary emergency contact</Text>
            <Field label="Name" value={contactName} onChange={setContactName} placeholder="Sarah Morgan" />
            <Field label="Phone" value={contactPhone} onChange={setContactPhone} placeholder="+1 415 555 0142" />
            <Text style={styles.hint}>Other emergency contacts stay as they are.</Text>
            {problem ? <Text style={styles.error}>{problem}</Text> : null}
            <Button title={busy ? 'Saving…' : 'Save changes'} onPress={() => void save()} disabled={busy} />
            <Button title="Cancel" variant="ghost" onPress={close} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** Shown where a caregiver has no linked senior yet. The senior adds them from Find & Connect. */
export function NoSeniorYet() {
  const { openFind } = useDm();
  return (
    <Card>
      <View style={styles.empty}>
        <MaterialIcons name="favorite-border" size={40} color={colors.blue} />
        <Text style={styles.strong}>No one to care for yet</Text>
        <Text style={styles.hint}>
          Connect with the senior you look after. Once they add you to their care team, their medicines, appointments, readings and documents appear here.
        </Text>
      </View>
      <Button title="Find & Connect" onPress={openFind} />
    </Card>
  );
}

const styles = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: rd(22), borderTopRightRadius: rd(22), maxHeight: '92%', padding: 20, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '800', color: colors.text, flex: 1 },
  body: { gap: 12, paddingBottom: 24 },
  label: { fontSize: 13, fontWeight: '700', color: colors.text, marginTop: 4 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 10 },
  strong: { fontSize: 15, fontWeight: '700', color: colors.text },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  error: { color: colors.red, fontSize: 13, lineHeight: 19 },
}));
