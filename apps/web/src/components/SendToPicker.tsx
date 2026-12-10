import { useEffect, useState } from 'react';
import { apiCall } from '../api/client';

export interface SendTo {
  role: 'caregiver' | 'rider';
  accountId?: string;
  riderId?: string;
}

interface Recipients {
  caregivers: Array<{ id: string; name: string }>;
  riders: Array<{ riderId: string; name: string; status: string }>;
}

/**
 * Lets a senior choose who a request goes to. A caregiver always approves and pays before anything is sent,
 * so choosing a rider only says who they would like to do it.
 */
export function SendToPicker({ seniorId, value, onChange }: { seniorId: string; value: SendTo | null; onChange: (next: SendTo | null) => void }) {
  const [options, setOptions] = useState<Recipients | null>(null);

  useEffect(() => {
    void apiCall<Recipients>('GET', `/concierge/recipients?seniorId=${encodeURIComponent(seniorId)}`).then((result) => setOptions(result.data ?? null));
  }, [seniorId]);

  if (!options || (options.caregivers.length === 0 && options.riders.length === 0)) return null;
  const chip = (key: string, label: string, selected: boolean, onPress: () => void) => (
    <button key={key} type="button" className={selected ? 'm-pill active' : 'm-pill'} aria-pressed={selected} onClick={onPress}>
      {label}
    </button>
  );

  return (
    <div className="m-field">
      <span>Send to</span>
      <div className="m-pills" style={{ flexWrap: 'wrap' }}>
        {chip('all', 'My caregivers', value === null, () => onChange(null))}
        {options.caregivers.map((item) => chip(`c-${item.id}`, `Caregiver: ${item.name}`, value?.accountId === item.id, () => onChange({ role: 'caregiver', accountId: item.id })))}
        {options.riders.map((item) => chip(`r-${item.riderId}`, `Rider: ${item.name}`, value?.riderId === item.riderId, () => onChange({ role: 'rider', riderId: item.riderId })))}
      </div>
      <p className="m-hint">
        {value?.role === 'rider'
          ? 'Your caregiver still has to approve and pay first. They will see that you asked for this rider.'
          : 'Your caregiver approves and pays, then a rider is sent.'}
      </p>
    </div>
  );
}
