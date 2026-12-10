import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { apiCall } from '../api/client';
import { Badge, Button, Empty, Modal } from '../components/ui';

interface Choice {
  id: string;
  name: string;
  rating: number;
  jobsCompleted: number;
  status: string;
  distanceKm: number | null;
}

/** Lets a caregiver choose which cleared rider to send. Nearest first when locations are known. */
export function RiderPicker({ seniorId, title, onPick, onClose }: { seniorId: string; title: string; onPick: (riderId: string) => Promise<void> | void; onClose: () => void }) {
  const [riders, setRiders] = useState<Choice[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    void apiCall<{ riders: Choice[] }>('GET', `/seniors/${seniorId}/riders`).then((result) => {
      if (result.error) setError(result.error);
      else setRiders(result.data?.riders ?? []);
    });
  }, [seniorId]);

  const pick = async (id: string) => {
    setBusy(id);
    await onPick(id);
    setBusy('');
    onClose();
  };

  return (
    <Modal title={title} onClose={onClose}>
      {error && <p className="notice error-banner" role="alert">{error}</p>}
      {riders === null && !error && <p className="muted">Looking for riders…</p>}
      {riders && riders.length === 0 && <Empty title="No rider is available" hint="Riders appear here when they are cleared and online." />}
      {riders && riders.length > 0 && (
        <ul className="rows" style={{ margin: '0 -20px' }}>
          {riders.map((rider) => (
            <li key={rider.id}>
              <div className="main">
                <div className="title">{rider.name}</div>
                <div className="meta"><Star size={13} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> {rider.rating.toFixed(1)} · {rider.jobsCompleted} jobs{rider.distanceKm !== null ? ` · ${rider.distanceKm} km away` : ''}</div>
              </div>
              <div className="end">
                {rider.status === 'on_job' && <Badge tone="amber">On a job</Badge>}
                <Button size="sm" disabled={busy !== ''} onClick={() => void pick(rider.id)}>{busy === rider.id ? 'Sending…' : 'Send'}</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
