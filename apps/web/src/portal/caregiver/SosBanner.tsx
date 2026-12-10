import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useMobile } from '../../state/useMobile';
import { RiderPickerModal } from './RiderPickerModal';
import { SosRiderLine } from '../shared/RiderUpdate';

const OPEN_STATES = ['ACTIVE_SOS_TRIGGERED', 'PASSIVE_DRIFT_WARNING', 'ESCALATED_SOS_ALARM', 'FIELD_CHECK_IN_PROGRESS'];

const LABEL: Record<string, string> = {
  ACTIVE_SOS_TRIGGERED: 'asked for help',
  PASSIVE_DRIFT_WARNING: 'missed their usual routine',
  ESCALATED_SOS_ALARM: 'has an escalated alert',
  FIELD_CHECK_IN_PROGRESS: 'is being checked on',
};

/** Shown above every caregiver screen while someone they care for has an open emergency. */
export function SosBanner() {
  const { data, call } = useMobile();
  const [sending, setSending] = useState<{ id: string; seniorId: string } | null>(null);
  const open = data.incidents.filter((item) => !item.resolvedAt && OPEN_STATES.includes(item.status));
  if (open.length === 0) return null;

  return (
    <div className="m-sos" role="alert">
      {open.map((incident) => {
        const senior = data.seniors.find((item) => item.id === incident.seniorId);
        const first = senior?.name.split(' ')[0] ?? 'Your senior';
        const responding = incident.status === 'FIELD_CHECK_IN_PROGRESS';
        return (
          <div key={incident.id} className="m-sos-item">
            <div className="m-sos-head">
              <TriangleAlert size={22} aria-hidden="true" />
              <strong>{first} {LABEL[incident.status] ?? 'needs you'}</strong>
            </div>
            <p className="m-sos-detail">
              {[incident.reason, incident.location, incident.triggeredAt].filter(Boolean).join(' · ')}
            </p>
            <SosRiderLine incident={incident} />
            <div className="m-sos-actions">
              <a className="m-sos-btn" href="tel:911" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Call 911</a>
              {!responding ? (
                <button type="button" className="m-sos-btn" onClick={() => void call('POST', `/sos/${incident.id}/acknowledge`, {})}>I am responding</button>
              ) : null}
              {!incident.riderId ? (
                <button type="button" className="m-sos-btn" onClick={() => setSending({ id: incident.id, seniorId: incident.seniorId })}>Send a rider</button>
              ) : null}
              <button type="button" className="m-sos-btn safe" onClick={() => void call('POST', `/sos/${incident.id}/resolve`, {})}>They are safe</button>
            </div>
          </div>
        );
      })}
      <RiderPickerModal
        visible={sending !== null}
        seniorId={sending?.seniorId ?? ''}
        title="Send a rider to check"
        onPick={async (riderId) => { if (sending) await call('POST', `/sos/${sending.id}/send-rider`, { riderId }); }}
        onClose={() => setSending(null)}
      />
    </div>
  );
}
