import { MessageButton } from '../../components/MessageButton';
import { useEffect, useState } from 'react';
import { apiCall } from '../../api/client';
import { Badge, Button, Sheet } from '../../components/mui';

interface Choice {
  id: string;
  name: string;
  rating: number;
  jobsCompleted: number;
  status: string;
  distanceKm: number | null;
}

/** The caregiver chooses which cleared rider to send. Nearest first when locations are known. */
export function RiderPickerModal({
  visible,
  seniorId,
  preferredRiderId,
  title,
  onPick,
  onClose,
}: {
  visible: boolean;
  seniorId: string;
  /** The rider the senior asked for, shown first and marked. */
  preferredRiderId?: string;
  title: string;
  onPick: (riderId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [riders, setRiders] = useState<Choice[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    if (!visible) return;
    setRiders(null);
    setError('');
    void apiCall<{ riders: Choice[] }>('GET', `/seniors/${seniorId}/riders`).then((result) => {
      if (result.error) setError(result.error);
      else setRiders([...(result.data?.riders ?? [])].sort((a, b) => Number(b.id === preferredRiderId) - Number(a.id === preferredRiderId)));
    });
  }, [visible, seniorId, preferredRiderId]);

  const pick = async (id: string) => {
    setBusy(id);
    await onPick(id);
    setBusy('');
    onClose();
  };

  if (!visible) return null;
  return (
    <Sheet title={title} onClose={onClose}>
      {error ? <p className="m-sub">{error}</p> : null}
      {riders === null && !error ? <p className="m-sub">Looking for riders…</p> : null}
      {riders && riders.length === 0 ? <p className="m-sub">No rider is available. Riders show here when they are cleared and online.</p> : null}
      {riders?.map((rider) => (
        <div key={rider.id} className="m-picker-row">
          <div className="m-grow">
            <p className="m-strong">{rider.name}</p>
            <p className="m-sub">
              {rider.rating.toFixed(1)} stars · {rider.jobsCompleted} jobs{rider.distanceKm !== null ? ` · ${rider.distanceKm} km away` : ''}
            </p>
            {rider.id === preferredRiderId ? <Badge label="Asked for by the senior" tone="blue" /> : null}
            {rider.status === 'on_job' ? <Badge label="On a job" tone="amber" /> : null}
          </div>
          <MessageButton role="rider" name={rider.name} />
          <Button title={busy === rider.id ? 'Sending…' : 'Send'} disabled={busy !== ''} onPress={() => void pick(rider.id)} />
        </div>
      ))}
      <Button title="Close" variant="ghost" onPress={onClose} />
    </Sheet>
  );
}
