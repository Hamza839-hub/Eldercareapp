import { Phone, ShieldCheck, Star, KeyRound } from 'lucide-react';
import type { ConciergeRequest, SosIncident } from '@eldercare/shared';
import { useMobile } from '../../state/useMobile';
import { Button } from '../../components/mui';
import { MessageButton } from '../../components/MessageButton';

const WITH_RIDER = ['RIDER_ASSIGNED', 'FULFILLMENT_IN_PROGRESS', 'RECEIPT_PENDING_VERIFY'];

/**
 * What a caregiver or the senior sees once a rider has the job: who is coming and when, the safe-entry
 * PIN to share at the door, and any new price the rider wants approved.
 */
export function RiderUpdate({ request, canDecide }: { request: ConciergeRequest; canDecide: boolean }) {
  const { data, call } = useMobile();
  if (!WITH_RIDER.includes(request.status)) return null;
  const rider = data.riders.find((item) => item.id === request.riderId);
  const change = request.priceChange;
  const answer = (approve: boolean) =>
    void call('POST', `/concierge/requests/${request.id}/price-change/respond`, { approve }, (draft) => {
      const found = draft.requests.find((item) => item.id === request.id);
      if (found?.priceChange) {
        found.priceChange.status = approve ? 'approved' : 'declined';
        if (approve) found.estimatedAmount = found.priceChange.amount;
      }
    });

  return (
    <div className="m-rider-box">
      <div className="m-rider-line">
        <ShieldCheck size={16} />
        <span>
          <strong>{rider?.name ?? 'A rider'}</strong>
          {request.riderAccepted ? `, ID checked, about ${request.etaMinutes ?? 15} minutes away` : ' has been sent and has not accepted yet'}
        </span>
      </div>
      {rider?.phone ? <CallRider phone={rider.phone} name={rider.name} /> : null}
      {rider ? <MessageButton role="rider" name={rider.name} /> : null}
      {request.safeEntryPin ? (
        <div className="m-rider-line">
          <KeyRound size={16} />
          <span>
            Safe-entry PIN <span className="m-rider-pin">{request.safeEntryPin}</span>. Give it only when the rider is at the door.
          </span>
        </div>
      ) : null}
      {change?.status === 'pending' ? (
        <div className="m-rider-ask">
          <span className="m-rider-line">
            <span><strong>New total ${change.amount.toFixed(2)}.</strong> {change.note}</span>
          </span>
          {canDecide ? (
            <>
              <Button title={`Approve $${change.amount.toFixed(2)}`} onPress={() => answer(true)} />
              <Button title="Decline" variant="secondary" onPress={() => answer(false)} />
            </>
          ) : (
            <p className="m-hint-lg">Your caregiver will answer the rider.</p>
          )}
        </div>
      ) : null}
      {change?.status === 'declined' ? <p className="m-hint-lg">The new total was declined. The rider keeps to the first budget.</p> : null}
    </div>
  );
}

function CallRider({ phone, name }: { phone: string; name: string }) {
  return (
    <a className="m-call-link" href={`tel:${phone.replace(/[^+0-9]/g, '')}`} aria-label={`Call ${name}`}>
      <Phone size={18} /> Call {name.split(' ')[0]}
    </a>
  );
}

const STAGE: Record<string, string> = { alerted: 'has been alerted', en_route: 'is on the way', on_site: 'is at the door' };

/** The rider on an emergency, for the caregiver and the senior: who, how far, and a way to call them. */
export function SosRiderLine({ incident }: { incident: SosIncident }) {
  const { data } = useMobile();
  if (!incident.riderId) return null;
  const rider = data.riders.find((item) => item.id === incident.riderId);
  const name = incident.riderName ?? rider?.name ?? 'A rider';
  return (
    <div className="m-rider-box">
      <div className="m-rider-line">
        <ShieldCheck size={16} />
        <span>
          <strong>{name}</strong> {STAGE[incident.riderStatus ?? 'alerted']}
          {incident.etaMinutes ? `, about ${incident.etaMinutes} minutes away` : ''}
        </span>
      </div>
      {rider?.phone ? <CallRider phone={rider.phone} name={name} /> : null}
      <MessageButton role="rider" name={name} />
    </div>
  );
}

/** Stars the caregiver gives the rider once the job is done. */
export function RateRider({ request }: { request: ConciergeRequest }) {
  const { data, call } = useMobile();
  if (request.status !== 'CLOSED_COMPLETED' || !request.riderId || request.riderRating) return null;
  const rider = data.riders.find((item) => item.id === request.riderId);
  const rate = (stars: number) =>
    void call('POST', `/concierge/requests/${request.id}/rate`, { stars }, (draft) => {
      const found = draft.requests.find((item) => item.id === request.id);
      if (found) found.riderRating = stars;
    });
  return (
    <div className="m-rider-box">
      <span className="m-rider-line">
        <span><strong>{request.title}</strong> is done. How was {rider?.name ?? 'the rider'}?</span>
      </span>
      <div className="m-stars">
        {[1, 2, 3, 4, 5].map((stars) => (
          <button key={stars} type="button" className="m-star" onClick={() => rate(stars)} aria-label={`${stars} star${stars > 1 ? 's' : ''}`}>
            <Star size={28} fill="#b07a00" />
          </button>
        ))}
      </div>
    </div>
  );
}
