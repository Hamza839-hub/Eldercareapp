import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed } from 'lucide-react';
import type { LivePerson } from '@eldercare/shared';
import { apiCall } from '../api/client';
import { Empty } from '../components/ui';

const POLL_MS = 5000;
const DEFAULT_CENTRE: [number, number] = [40.7128, -74.006];
const ROLE_NAME = { senior: 'Senior', caregiver: 'Caregiver', rider: 'Rider' } as const;
const initial = (name: string) => name.trim().charAt(0).toUpperCase() || '?';
const pin = (role: string, name: string) =>
  L.divIcon({ className: 'live-pin-wrap', html: `<span class="live-pin ${role}">${initial(name)}</span>`, iconSize: [36, 36], iconAnchor: [18, 18] });

/** Live map of everyone who is sharing their location right now. Only people who chose to share are on it. */
export function FamilyMap({ height = 340 }: { height?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const framed = useRef('');
  const [people, setPeople] = useState<LivePerson[] | null>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (!host.current || map.current) return;
    map.current = L.map(host.current).setView(DEFAULT_CENTRE, 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    // The card can be laid out after the map is created, so the map re-measures itself once it is on screen.
    const fix = setTimeout(() => map.current?.invalidateSize(), 250);
    return () => {
      clearTimeout(fix);
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const result = await apiCall<{ people: LivePerson[] }>('GET', '/live/admin/people');
      if (cancelled) return;
      if (result.error || !result.data) return setProblem(result.error ?? 'Could not load the map');
      setProblem('');
      setPeople(result.data.people);
    };
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const target = map.current;
    const group = layer.current;
    if (!target || !group || !people) return;
    group.clearLayers();
    const points: L.LatLngTuple[] = [];
    for (const person of people) {
      const at: L.LatLngTuple = [person.lat, person.lng];
      points.push(at);
      L.marker(at, { icon: pin(person.role, person.name), title: `${person.name} (${ROLE_NAME[person.role]})`, keyboard: false }).addTo(group);
    }
    if (points.length === 0) return;
    const key = people.map((item) => item.id).sort().join(',');
    if (framed.current !== key) {
      framed.current = key;
      if (points.length === 1) target.setView(points[0]!, 15);
      else target.fitBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: 16 });
    }
  }, [people]);

  return (
    <div>
      <div className="live-map-wrap" style={{ height }}>
        <div ref={host} className="live-map" role="img" aria-label="Family map" />
        {people && people.length === 0 && (
          <div className="live-empty">
            <Empty icon={<LocateFixed size={30} aria-hidden="true" />} title="No one is sharing right now" hint="Seniors, caregivers and riders appear here only while they are sharing their location." />
          </div>
        )}
      </div>
      {problem && <p className="notice error-banner" role="alert">{problem}</p>}
      {people && people.length > 0 && (
        <ul className="who-list" aria-label="Who is on the map">
          {people.map((person) => (
            <li key={`${person.role}:${person.id}`}>
              <span className={`live-pin small ${person.role}`}>{initial(person.name)}</span>
              <strong>{person.name}</strong>
              <span className="muted">{ROLE_NAME[person.role]} · updated {new Date(person.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
