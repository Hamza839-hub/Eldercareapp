import { useCallback, useEffect, useState } from 'react';
import { apiCall } from '../../api/client';
import { Badge, Button, Card, Sheet } from '../../components/mui';
import { alertUser, askConfirm } from '../../lib/dialogs';

interface MedicalCard {
  name: string;
  bloodType?: string;
  allergies: string[];
  conditions: string[];
  medications: string[];
  physician?: string;
  emergencyContacts: { id: string; name: string; phone: string; primary?: boolean }[];
}

/**
 * The medical ID a first responder needs. The senior and primary caregiver open it directly.
 * An active caregiver uses break-glass instead, which asks first because every use is audited and alerts the family.
 */
export function EmergencyCardModal({
  visible,
  seniorId,
  onClose,
}: {
  visible: boolean;
  seniorId: string;
  onClose: () => void;
}) {
  const [card, setCard] = useState<MedicalCard | null>(null);
  const [critical, setCritical] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [needsBreakGlass, setNeedsBreakGlass] = useState(false);
  const [problem, setProblem] = useState('');

  const openCard = useCallback(async () => {
    setBusy(true);
    setProblem('');
    const result = await apiCall<{ payload: MedicalCard }>('GET', `/vault/er-card?seniorId=${encodeURIComponent(seniorId)}`);
    setBusy(false);
    if (result.data?.payload) {
      setCard(result.data.payload);
      setNeedsBreakGlass(false);
    } else {
      // No direct access: an active caregiver can still open it in an emergency through break-glass.
      setNeedsBreakGlass(true);
    }
  }, [seniorId]);

  useEffect(() => {
    if (visible && seniorId) void openCard();
    if (!visible) {
      setCard(null);
      setCritical([]);
      setNeedsBreakGlass(false);
      setProblem('');
    }
  }, [visible, seniorId, openCard]);

  const breakGlass = async () => {
    if (!askConfirm('Emergency access', 'Use this only in an emergency. Your access is recorded in the audit log and the primary caregiver is alerted.\n\nOpen the medical ID?')) return;
    setBusy(true);
    const result = await apiCall<{ card: MedicalCard; criticalDocuments: { id: string; name: string }[] }>(
      'GET',
      `/vault/break-glass?seniorId=${encodeURIComponent(seniorId)}`,
    );
    setBusy(false);
    if (result.error || !result.data) return setProblem(result.error ?? 'Could not open the medical ID.');
    setCard(result.data.card);
    setCritical(result.data.criticalDocuments ?? []);
    setNeedsBreakGlass(false);
  };

  const dial = (phone: string) => {
    const number = phone.replace(/[^+0-9]/g, '');
    if (!number) return alertUser('Cannot place the call', `Dial ${phone} from your phone.`);
    window.location.href = `tel:${number}`;
  };

  if (!visible) return null;

  return (
    <Sheet title="Medical ID" onClose={onClose}>
      {busy ? <p className="m-hint">Loading…</p> : null}
      {needsBreakGlass && !card ? (
        <Card>
          <p className="m-strong">Emergency access needed</p>
          <p className="m-hint">Your role cannot open the medical ID directly. In an emergency you can break the glass.</p>
          <Button title="Break glass" variant="danger" onPress={() => void breakGlass()} />
        </Card>
      ) : null}
      {problem ? <p className="m-error">{problem}</p> : null}
      {card ? (
        <>
          <Card>
            <div className="m-row-between">
              <p className="m-strong">{card.name}</p>
              <Badge label={card.bloodType ? `Blood ${card.bloodType}` : 'Blood type unknown'} tone="red" />
            </div>
            <p className="m-label">Allergies</p>
            <p className="m-hint">{card.allergies.length ? card.allergies.join(', ') : 'None recorded'}</p>
            <p className="m-label">Conditions</p>
            <p className="m-hint">{card.conditions.length ? card.conditions.join(', ') : 'None recorded'}</p>
            <p className="m-label">Medicines</p>
            <p className="m-hint">{card.medications.length ? card.medications.join(', ') : 'None recorded'}</p>
            <p className="m-label">Doctor</p>
            <p className="m-hint">{card.physician || 'Not recorded'}</p>
          </Card>
          <p className="m-label">Emergency contacts</p>
          {card.emergencyContacts.map((contact) => (
            <Button key={contact.id} title={`Call ${contact.name}${contact.primary ? ' (primary)' : ''}`} variant="secondary" onPress={() => dial(contact.phone)} style={{ width: '100%' }} />
          ))}
          {card.emergencyContacts.length === 0 ? <p className="m-hint">No contacts on file.</p> : null}
          {critical.length > 0 ? (
            <>
              <p className="m-label">Critical documents</p>
              {critical.map((item) => <p key={item.id} className="m-hint">• {item.name}</p>)}
            </>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}
