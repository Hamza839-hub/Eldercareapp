import { useState } from 'react';
import { LiveMap } from '../../components/LiveMap';
import { useMobile } from '../../state/useMobile';
import { startCaregiverShare, stopCaregiverShare, useCaregiverShare } from '../../state/location';
import { Button, Card, Screen, SectionTitle } from '../../components/mui';

const DURATIONS = [
  { label: '15 min', minutes: 15 },
  { label: '1 hour', minutes: 60 },
  { label: '8 hours', minutes: 480 },
  { label: 'Until I stop', minutes: 0 },
];

const timeOf = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Live map of one senior: who is sharing, and each rider on the way with distance and arrival time. */
export function LiveView({ seniorId, canShare }: { seniorId: string; canShare: boolean }) {
  const [problem, setProblem] = useState('');
  const [minutes, setMinutes] = useState(60);
  const sharing = useCaregiverShare();
  const on = sharing !== undefined;

  const toggleShare = async (value: boolean) => {
    setProblem('');
    if (!value) return stopCaregiverShare();
    const error = await startCaregiverShare(minutes);
    if (error) setProblem(error);
  };

  return (
    <div className="m-live-wrap">
      <LiveMap seniorId={seniorId} height={320} share={false} />
      {problem ? <p style={{ color: '#b0222f', fontSize: 14, margin: 0 }}>{problem}</p> : null}
      {canShare ? (
        <div className="m-share">
          <p className="m-strong">{on ? 'You are sharing your live location' : 'Share your live location'}</p>
          <p className="m-hint" style={{ fontSize: 14 }}>
            {on
              ? sharing
                ? `Visible to the family until ${timeOf(sharing)}.`
                : 'Visible to the family until you stop.'
              : 'Only the family and the rider on your errands see it, and only while you share.'}
          </p>
          {!on ? (
            <div className="m-chips">
              {DURATIONS.map((item) => (
                <button key={item.minutes} type="button" className={minutes === item.minutes ? 'm-chip on' : 'm-chip'} aria-pressed={minutes === item.minutes} onClick={() => setMinutes(item.minutes)}>
                  {item.label}
                </button>
              ))}
            </div>
          ) : null}
          <Button title={on ? 'Stop sharing' : 'Start sharing'} variant={on ? 'secondary' : 'primary'} onPress={() => void toggleShare(!on)} />
        </div>
      ) : null}
    </div>
  );
}

/** A card for dashboards. */
export function LiveCard({ seniorId, canShare = false }: { seniorId: string; canShare?: boolean }) {
  return (
    <Card>
      <SectionTitle title="Where everyone is" hint="Updates every few seconds" />
      <LiveView seniorId={seniorId} canShare={canShare} />
    </Card>
  );
}

/** Full screen: the caregiver's Live map. */
export function LiveScreen() {
  const { data, role, activeSeniorId } = useMobile();
  const seniorId = role === 'rider' ? data.seniors[0]?.id ?? '' : activeSeniorId;
  const senior = data.seniors.find((item) => item.id === seniorId);
  if (!seniorId) {
    return (
      <Screen title="Live map" subtitle="See where everyone is">
        <p className="m-hint" style={{ fontSize: 14 }}>The live map opens once a senior is linked to your account.</p>
      </Screen>
    );
  }
  return (
    <Screen title="Live map" subtitle={senior ? `${senior.name} and the people helping` : 'Where everyone is'}>
      <LiveView seniorId={seniorId} canShare={role !== 'rider' && role !== 'senior'} />
    </Screen>
  );
}
