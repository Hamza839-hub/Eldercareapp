import { BadgeCheck, KeyRound, Phone, Star } from 'lucide-react';
import type { ConciergeRequest, SosIncident } from '@eldercare/shared';
import { useApp } from '../state/AppProvider';
import { Button } from '../components/ui';
import { money } from './labels';

const WITH_RIDER = ['RIDER_ASSIGNED', 'FULFILLMENT_IN_PROGRESS', 'RECEIPT_PENDING_VERIFY'];

/**
 * What a caregiver or the senior sees once a rider has the job: who is coming and when, the safe-entry
 * PIN to share at the door, and any new price the rider wants approved.
 */
export function RiderUpdate({ req, canDecide }: { req: ConciergeRequest; canDecide: boolean }) {
  const { data, call } = useApp();
  if (!WITH_RIDER.includes(req.status)) return null;
  const rider = data.riders.find((item) => item.id === req.riderId);
  const change = req.priceChange;

  return (
    <div className="rider-note">
      <div className="rider-line">
        <BadgeCheck size={16} aria-hidden="true" />
        <span>
          <strong>{rider?.name ?? 'A rider'}</strong>
          {req.riderAccepted ? `, ID checked, about ${req.etaMinutes ?? 15} minutes away` : ' has been sent and has not accepted yet'}
        </span>
        {rider?.phone && <a className="btn btn-secondary btn-sm" href={`tel:${rider.phone.replace(/[^+0-9]/g, '')}`}><Phone size={14} aria-hidden="true" /> Call</a>}
      </div>
      {req.safeEntryPin && (
        <div className="rider-line">
          <KeyRound size={16} aria-hidden="true" />
          <span>Safe-entry PIN <strong className="pin-digits">{req.safeEntryPin}</strong>. Give it only when the rider is at the door.</span>
        </div>
      )}
      {change?.status === 'pending' && (
        <div className="rider-ask">
          <p><strong>New total {money(change.amount)}.</strong> {change.note}</p>
          {canDecide ? (
            <div className="row">
              <Button size="sm" onClick={() => void call('POST', `/concierge/requests/${req.id}/price-change/respond`, { approve: true })}>Approve {money(change.amount)}</Button>
              <Button size="sm" variant="secondary" onClick={() => void call('POST', `/concierge/requests/${req.id}/price-change/respond`, { approve: false })}>Decline</Button>
            </div>
          ) : (
            <p className="muted">Your caregiver will answer the rider.</p>
          )}
        </div>
      )}
      {change?.status === 'declined' && <p className="muted">The new total was declined. The rider will keep to the first budget.</p>}
    </div>
  );
}

const STAGE: Record<string, string> = { alerted: 'has been alerted', en_route: 'is on the way', on_site: 'is at the door' };

/** The rider on an emergency, for the caregiver and the senior: who, how far, and a way to call them. */
export function SosRiderLine({ incident }: { incident: SosIncident }) {
  const { data } = useApp();
  if (!incident.riderId) return null;
  const rider = data.riders.find((item) => item.id === incident.riderId);
  const name = incident.riderName ?? rider?.name ?? 'A rider';
  return (
    <div className="rider-line sos-rider">
      <BadgeCheck size={16} aria-hidden="true" />
      <span>
        <strong>{name}</strong> {STAGE[incident.riderStatus ?? 'alerted']}
        {incident.etaMinutes ? `, about ${incident.etaMinutes} minutes away` : ''}
      </span>
      {rider?.phone && <a className="btn btn-secondary btn-sm" href={`tel:${rider.phone.replace(/[^+0-9]/g, '')}`}><Phone size={14} aria-hidden="true" /> Call</a>}
    </div>
  );
}

/** Stars the caregiver gives the rider once the job is done. */
export function RateRider({ req }: { req: ConciergeRequest }) {
  const { data, call } = useApp();
  if (req.status !== 'CLOSED_COMPLETED' || !req.riderId) return null;
  const rider = data.riders.find((item) => item.id === req.riderId);
  if (req.riderRating) {
    return <div className="meta">You rated {rider?.name ?? 'the rider'} {req.riderRating} out of 5.</div>;
  }
  return (
    <div className="rate-row" role="group" aria-label={`Rate ${rider?.name ?? 'the rider'}`}>
      <span className="meta">Rate {rider?.name ?? 'the rider'}</span>
      {[1, 2, 3, 4, 5].map((stars) => (
        <button key={stars} type="button" className="star-btn" aria-label={`${stars} star${stars > 1 ? 's' : ''}`} onClick={() => void call('POST', `/concierge/requests/${req.id}/rate`, { stars })}>
          <Star size={20} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
