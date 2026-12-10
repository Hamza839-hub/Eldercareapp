import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Clock, LocateFixed, MapPinOff, Navigation, Radio } from 'lucide-react';
import type { LivePerson, LiveSnapshot, LiveTrip } from '@eldercare/shared';
import { apiCall } from '../api/client';
import { currentPosition, mapsLink, onFix, onGpsState, resumeSharing, savedUntil, startSharing, stopSharing, type GpsState } from '../lib/gps';
import { useApp } from '../state/AppProvider';
import { Button, Card, Empty } from './ui';

const POLL_MS = 5000;
const DEFAULT_CENTRE: [number, number] = [40.7128, -74.006];
const ROLE_NAME = { senior: 'Senior', caregiver: 'Caregiver', rider: 'Rider' } as const;
const DURATIONS = [
  { label: '15 minutes', minutes: 15 },
  { label: '1 hour', minutes: 60 },
  { label: '8 hours', minutes: 480 },
  { label: 'Until I stop', minutes: 0 },
];

const initial = (name: string) => name.trim().charAt(0).toUpperCase() || '?';
const pin = (className: string, label: string) =>
  L.divIcon({ className: 'live-pin-wrap', html: `<span class="live-pin ${className}">${label}</span>`, iconSize: [36, 36], iconAnchor: [18, 18] });
const place = (className: string) => L.divIcon({ className: 'live-pin-wrap', html: `<span class="live-dest ${className}"></span>`, iconSize: [18, 18], iconAnchor: [9, 9] });

function distanceText(meters: number | null): string {
  if (meters === null) return '';
  return meters < 1000 ? `${meters} m` : `${(meters / 1000).toFixed(1)} km`;
}

function etaText(trip: LiveTrip): string {
  if (trip.arrived) return 'Arrived';
  if (trip.etaMinutes === null) return 'Waiting for a location';
  return `${trip.etaMinutes} min away`;
}

/** Lets the signed-in person start or stop sharing where they are. Seniors and riders share while the app is open. */
export function ShareLocation({ role }: { role: 'caregiver' | 'senior' | 'rider' }) {
  const [gps, setGps] = useState<GpsState>('off');
  const [minutes, setMinutes] = useState(60);
  const [until, setUntil] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const timed = role === 'caregiver';
  const endpoint = role === 'rider' ? '/location/rider' : role === 'senior' ? '/location/senior' : '/live/position';

  useEffect(() => onGpsState(setGps), []);
  useEffect(() => setUntil(savedUntil()), [gps]);

  const start = async () => {
    setProblem('');
    if (timed) {
      const result = await apiCall('POST', '/live/share', { on: true, minutes });
      if (result.error) return setProblem(result.error);
    }
    startSharing(endpoint, timed ? minutes : 0);
  };
  const stop = async () => {
    stopSharing();
    if (timed) await apiCall('POST', '/live/share', { on: false });
  };

  const on = gps === 'sharing' || gps === 'starting';
  const who = role === 'caregiver' ? 'the family and the rider on your errands' : role === 'senior' ? 'your caregivers' : 'the family while you are on a job';
  return (
    <div className="share-box">
      <div className="share-head">
        <span className={`share-dot${on ? ' on' : ''}`} aria-hidden="true" />
        <div className="grow">
          <strong>{gps === 'starting' ? 'Finding your location…' : on ? 'You are sharing your live location' : 'Share your live location'}</strong>
          <p className="muted">
            {on
              ? until
                ? `Visible to ${who} until ${new Date(until).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.`
                : `Visible to ${who} until you stop.`
              : `Only ${who} can see it, and only while you share.`}
          </p>
        </div>
      </div>
      {!on && timed && (
        <div className="share-durations" role="group" aria-label="How long to share">
          {DURATIONS.map((item) => (
            <button key={item.minutes} type="button" className={`chip${minutes === item.minutes ? ' on' : ''}`} aria-pressed={minutes === item.minutes} onClick={() => setMinutes(item.minutes)}>
              {item.label}
            </button>
          ))}
        </div>
      )}
      {gps === 'denied' && <p className="notice error-banner" role="alert">Location is blocked. Allow it for this site in your browser settings, then try again.</p>}
      {gps === 'unavailable' && <p className="notice error-banner" role="alert">This browser could not read your location.</p>}
      {problem && <p className="notice error-banner" role="alert">{problem}</p>}
      {on ? (
        <Button variant="secondary" onClick={() => void stop()}><MapPinOff size={18} aria-hidden="true" /> Stop sharing</Button>
      ) : (
        <Button onClick={() => void start()}><Radio size={18} aria-hidden="true" /> Start sharing</Button>
      )}
    </div>
  );
}

/** Keeps a caregiver's sharing going after a page reload. Mount once near the top of the portal. */
export function ShareResume() {
  useEffect(() => resumeSharing(), []);
  return null;
}

/**
 * A live map for one senior: the senior's phone, caregivers who are sharing, and any rider on the way with
 * the distance and arrival time worked out from their phone. Refreshes every few seconds.
 */
export function LiveMap({ seniorId, height = 380, share = true }: { seniorId: string; height?: number; share?: boolean }) {
  const { session } = useApp();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const framed = useRef('');
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [problem, setProblem] = useState('');
  const [mine, setMine] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null);
  const [gps, setGps] = useState<GpsState>('off');
  const role = session?.role === 'rider' ? 'rider' : session?.role === 'senior' ? 'senior' : 'caregiver';

  useEffect(() => {
    if (!host.current || map.current) return;
    map.current = L.map(host.current, { zoomControl: true, attributionControl: true }).setView(DEFAULT_CENTRE, 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => onFix(setMine), []);
  useEffect(() => onGpsState(setGps), []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const result = await apiCall<LiveSnapshot>('GET', `/live/${encodeURIComponent(seniorId)}`);
      if (cancelled) return;
      if (result.error || !result.data) return setProblem(result.error ?? 'Could not load the map');
      setProblem('');
      setSnapshot(result.data);
    };
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    const soon = () => void load();
    window.addEventListener('eldercare:live-sent', soon);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('eldercare:live-sent', soon);
    };
  }, [seniorId]);

  useEffect(() => {
    const target = map.current;
    const group = layer.current;
    if (!target || !group || !snapshot) return;
    group.clearLayers();
    const points: L.LatLngTuple[] = [];
    for (const person of snapshot.people) {
      const at: L.LatLngTuple = [person.lat, person.lng];
      points.push(at);
      L.marker(at, { icon: pin(person.role, initial(person.name)), title: `${person.name} (${ROLE_NAME[person.role]})`, keyboard: false }).addTo(group);
      if (person.accuracy && person.accuracy < 500) L.circle(at, { radius: person.accuracy, weight: 1, color: '#1d5fa8', fillOpacity: 0.08, interactive: false }).addTo(group);
    }
    for (const trip of snapshot.trips) {
      if (!trip.destination) continue;
      const to: L.LatLngTuple = [trip.destination.lat, trip.destination.lng];
      points.push(to);
      L.marker(to, { icon: place('home'), title: trip.destination.label, keyboard: false }).addTo(group);
      if (trip.rider && !trip.arrived) L.polyline([[trip.rider.lat, trip.rider.lng], to], { weight: 3, color: '#4b2a8a', dashArray: '6 8', opacity: 0.8, interactive: false }).addTo(group);
    }
    // This browser's own position shows at once, even before the server lists it.
    const echoed = snapshot.people.some((item) => item.id === session?.id);
    if (mine && !echoed && role !== 'senior' && role !== 'rider') {
      const at: L.LatLngTuple = [mine.lat, mine.lng];
      points.push(at);
      L.marker(at, { icon: pin('caregiver', 'Me'), title: 'You', keyboard: false }).addTo(group);
    }
    if (points.length === 0) return;
    // Re-frame only when the set of things on the map changes, so the map does not jump while someone pans it.
    const key = `${snapshot.people.map((item) => item.id).sort().join(',')}|${snapshot.trips.map((item) => item.requestId).join(',')}`;
    if (framed.current !== key) {
      framed.current = key;
      if (points.length === 1) target.setView(points[0]!, 15);
      else target.fitBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: 16 });
    }
  }, [snapshot, mine, session?.id, role]);

  const nobody = snapshot && snapshot.people.length === 0 && snapshot.trips.length === 0 && !mine;
  return (
    <div className="live">
      <div className="live-map-wrap" style={{ height }}>
        <div ref={host} className="live-map" role="img" aria-label="Live map" />
        {nobody && (
          <div className="live-empty">
            <Empty icon={<LocateFixed size={30} aria-hidden="true" />} title="No one is sharing right now" hint="The senior's phone, caregivers who choose to share, and riders on a job appear here live." />
          </div>
        )}
      </div>
      {problem && <p className="notice error-banner" role="alert">{problem}</p>}
      {snapshot && snapshot.trips.length > 0 && (
        <ul className="trip-list" aria-label="Riders on the way">
          {snapshot.trips.map((trip) => (
            <li key={trip.requestId} className={`trip${trip.arrived ? ' arrived' : ''}`}>
              <div className="grow">
                <strong>{trip.riderName.split(' ')[0]}</strong>
                <span className="muted"> · {trip.title}</span>
                <p className="muted">{trip.destination?.label ?? 'Destination not shared yet'}{trip.distanceMeters !== null && !trip.arrived ? ` · ${distanceText(trip.distanceMeters)} to go` : ''}</p>
              </div>
              <span className="trip-eta"><Clock size={16} aria-hidden="true" /> {etaText(trip)}</span>
              {trip.destination && (
                <a className="btn btn-secondary btn-sm" target="_blank" rel="noreferrer" href={mapsLink(trip.destination)}>
                  <Navigation size={16} aria-hidden="true" /> Open in Maps
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {snapshot && snapshot.people.length > 0 && (
        <ul className="who-list" aria-label="Who is on the map">
          {snapshot.people.map((person: LivePerson) => (
            <li key={`${person.role}:${person.id}`}>
              <span className={`live-pin small ${person.role}`}>{initial(person.name)}</span>
              <strong>{person.name}</strong>
              <span className="muted">{ROLE_NAME[person.role]} · updated {new Date(person.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
            </li>
          ))}
        </ul>
      )}
      {snapshot && (
        <ul className="status-list" aria-label="Who is sharing">
          <li className={snapshot.senior.live ? 'ok' : ''}>
            <strong>{snapshot.senior.name.split(' ')[0]}</strong>
            <span>{snapshot.senior.live ? 'Sharing from their phone' : 'Not sharing yet. Open the senior app or page on their phone, allow location, and tap Start sharing.'}</span>
          </li>
          {role !== 'senior' && role !== 'rider' && (
            <li className={gps === 'sharing' ? 'ok' : ''}>
              <strong>You</strong>
              <span>{gps === 'sharing' ? 'Sharing from this browser' : gps === 'starting' ? 'Finding your location. Allow it if the browser asks.' : 'Not sharing. Use the buttons below.'}</span>
            </li>
          )}
          <li className={snapshot.trips.length > 0 ? 'ok' : ''}>
            <strong>Riders</strong>
            <span>{snapshot.trips.length > 0 ? 'On the way, shown above' : 'A rider shows here only while they are on an accepted errand for this senior.'}</span>
          </li>
        </ul>
      )}
      {share && role !== 'rider' && <ShareLocation role={role} />}
    </div>
  );
}

/** The map and trips inside a card, for dashboards. */
export function LiveMapCard({ seniorId, title = 'Live map', height = 320, share = false }: { seniorId: string; title?: string; height?: number; share?: boolean }) {
  return (
    <Card title={title} subtitle="Updates every few seconds">
      <div className="card-body">
        <LiveMap seniorId={seniorId} height={height} share={share} />
      </div>
    </Card>
  );
}

/** Drop a pin of where you are into the chat. */
export async function shareChatLocation(seniorId: string): Promise<string | null> {
  try {
    const point = await currentPosition();
    const result = await apiCall('POST', `/chat/${encodeURIComponent(seniorId)}/share-location`, point);
    return result.error ?? null;
  } catch (error) {
    return error instanceof Error ? error.message : 'Could not share your location';
  }
}
