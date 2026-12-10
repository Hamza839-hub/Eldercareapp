import { useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import type { Contact, Senior } from '@eldercare/shared';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/useMobile';
import { alertUser } from '../../lib/dialogs';
import { Button, Card, Field, Sheet, colors } from '../../components/mui';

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

  if (!visible) return null;
  return (
    <Sheet title="Edit senior profile" onClose={close}>
      <Field label="Name" value={name} onChange={setName} placeholder="Arthur Morgan" />
      <Field label="Relation to you" value={relation} onChange={setRelation} placeholder="Dad, Mom, Grandmother…" />
      <Field label="Date of birth (leave empty to keep the current age)" value={dateOfBirth} onChange={setDateOfBirth} placeholder="1951-03-14" />
      <Field label="Home address" value={location} onChange={setLocation} placeholder="14 Willow Lane" />
      <Field label="Blood type (optional)" value={bloodType} onChange={setBloodType} placeholder="O+" />
      <Field label="Allergies (comma separated)" value={allergies} onChange={setAllergies} placeholder="Penicillin, Shellfish" />
      <Field label="Conditions (comma separated)" value={conditions} onChange={setConditions} placeholder="Hypertension" />
      <Field label="Main doctor (optional)" value={physician} onChange={setPhysician} placeholder="Dr. Helen Price" />
      <p className="m-label">Primary emergency contact</p>
      <Field label="Name" value={contactName} onChange={setContactName} placeholder="Sarah Morgan" />
      <Field label="Phone" value={contactPhone} onChange={setContactPhone} placeholder="+1 415 555 0142" />
      <p className="m-sub">Other emergency contacts stay as they are.</p>
      {problem ? <p className="m-err">{problem}</p> : null}
      <Button title={busy ? 'Saving…' : 'Save changes'} onPress={() => void save()} disabled={busy} />
      <Button title="Cancel" variant="ghost" onPress={close} />
    </Sheet>
  );
}

/** Shown where a caregiver has no linked senior yet. Only an administrator can link one. */
export function NoSeniorYet() {
  return (
    <Card>
      <div className="m-empty">
        <Heart size={40} color={colors.blue} aria-hidden="true" />
        <p className="m-strong" style={{ fontSize: 15 }}>No one to care for yet</p>
        <p className="m-sub">
          Your administrator links you to the senior you look after. Their medicines, appointments, readings and documents will appear here.
        </p>
      </div>
    </Card>
  );
}

/** Creates a one-time code for a family member or caregiver. The person enters it when they sign up, which links them to this senior. */
export function InviteModal({
  visible,
  seniorId,
  seniorName,
  onClose,
}: {
  visible: boolean;
  seniorId: string;
  seniorName: string;
  onClose: () => void;
}) {
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [open, setOpen] = useState<Array<{ code: string; circleRole: string | null; expiresAt: string }>>([]);

  // Codes that have not been used yet, so a code that was lost can be found again.
  useEffect(() => {
    if (!visible) return;
    void apiCall<{ invites: Array<{ code: string; circleRole: string | null; expiresAt: string }> }>('GET', `/seniors/${seniorId}/invites`).then(
      (result) => setOpen(result.data?.invites ?? []),
    );
  }, [visible, seniorId, code]);

  const create = async () => {
    setBusy(true);
    setProblem('');
    const result = await apiCall<{ code: string; expiresAt: string }>('POST', `/seniors/${seniorId}/invites`, { role: 'caregiver' });
    setBusy(false);
    if (result.error || !result.data) return setProblem(result.error ?? 'Could not create a code.');
    setCode(result.data);
  };

  const close = () => {
    setCode(null);
    setProblem('');
    onClose();
  };

  /** Web share sheet where the browser has one, otherwise the message is copied. */
  const share = async () => {
    if (!code) return;
    const message = `Join ${seniorName}’s care circle on ElderCare with code ${code.code}. The code expires in 7 days.`;
    try {
      if (navigator.share) await navigator.share({ text: message });
      else {
        await navigator.clipboard.writeText(message);
        alertUser('Copied', 'The invite message was copied. Paste it into a message to send it.');
      }
    } catch {
      /* the person closed the share sheet */
    }
  };

  if (!visible) return null;
  return (
    <Sheet title={`Invite to ${seniorName}’s care`} onClose={close}>
      {!code ? (
        <>
          <p className="m-sub">Create a code for a family member or caregiver. They sign up with it and can help manage this senior’s care.</p>
          {problem ? <p className="m-err">{problem}</p> : null}
          <Button title={busy ? 'Creating…' : 'Create invite code'} onPress={() => void create()} disabled={busy} />
        </>
      ) : (
        <>
          <p className="m-sub" style={{ marginBottom: 10 }}>Share this code. It can be used once and expires in 7 days.</p>
          <div className="m-codebox">{code.code}</div>
          <Button title="Share code" onPress={() => void share()} />
          <Button title="Create another" variant="secondary" onPress={() => setCode(null)} />
        </>
      )}
      {open.length > 0 ? (
        <>
          <p className="m-label">Unused codes</p>
          {open.map((invite) => (
            <p key={invite.code} className="m-sub">
              {invite.code} · {invite.circleRole ?? 'member'} · expires {new Date(invite.expiresAt).toLocaleDateString()}
            </p>
          ))}
        </>
      ) : null}
    </Sheet>
  );
}
