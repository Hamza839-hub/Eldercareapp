import { Navigation, Phone } from 'lucide-react';
import type { Senior } from '@eldercare/shared';

/** Directions to the senior's door, and a call to their main contact, for whoever is on the job. */
export function Reach({ senior }: { senior?: Senior }) {
  if (!senior) return null;
  const destination = senior.position ? `${senior.position.lat},${senior.position.lng}` : senior.location;
  const contact = senior.emergencyContacts[0];
  return (
    <div className="m-reach">
      {destination ? (
        <a className="m-link-btn" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`}>
          <Navigation size={18} />
          <span>Directions</span>
        </a>
      ) : null}
      {contact ? (
        <a className="m-link-btn" href={`tel:${contact.phone.replace(/[^+0-9]/g, '')}`}>
          <Phone size={18} />
          <span>Call {contact.name.split(' ')[0]} ({contact.relation})</span>
        </a>
      ) : null}
    </div>
  );
}
