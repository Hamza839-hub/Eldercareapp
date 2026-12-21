import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useApp } from '../state/AppProvider';

const FRESH_MS = 10 * 60 * 1000;
const initials = (name: string) => name.trim().split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || '?';
const pin = (className: string, label: string) =>
  L.divIcon({ className: 'live-pin-wrap', html: `<span class="live-pin ${className}">${label}</span>`, iconSize: [36, 36], iconAnchor: [18, 18] });

/** Real map of every rider and senior whose phone has shared a location in the last ten minutes. */
export function RiderRadar({ height = 340 }: { height?: number }) {
  const { data } = useApp();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const framed = useRef(false);

  const fresh = (at?: string) => !!at && Date.now() - new Date(at).getTime() < FRESH_MS;
  const riders = data.riders.filter((rider) => fresh(rider.locationUpdatedAt));
  const seniors = data.seniors.filter((senior) => senior.position && fresh(senior.position.at));
  const without = data.riders.length - riders.length;

  useEffect(() => {
    if (!host.current || map.current) return;
    map.current = L.map(host.current).setView([40.7128, -74.006], 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    const resize = window.setTimeout(() => map.current?.invalidateSize(), 150);
    // The card changes width when the page switches between one and two columns; keep the tiles in step.
    const watcher = new ResizeObserver(() => map.current?.invalidateSize());
    watcher.observe(host.current);
    return () => {
      window.clearTimeout(resize);
      watcher.disconnect();
      map.current?.remove();
      map.current = null;
      framed.current = false;
    };
  }, []);

  useEffect(() => {
    if (!map.current || !layer.current) return;
    layer.current.clearLayers();
    const points: L.LatLngTuple[] = [];
    for (const rider of riders) {
      const at: L.LatLngTuple = [rider.lat, rider.lng];
      points.push(at);
      const state = rider.status === 'on_job' ? 'rider busy' : 'rider';
      L.marker(at, { icon: pin(state, initials(rider.name)), title: `${rider.name} · ${rider.status.replace('_', ' ')}`, keyboard: false })
        .bindTooltip(`${rider.name} · ${rider.status.replace('_', ' ')}`)
        .addTo(layer.current);
    }
    for (const senior of seniors) {
      const at: L.LatLngTuple = [senior.position!.lat, senior.position!.lng];
      points.push(at);
      L.marker(at, { icon: pin('senior', initials(senior.name)), title: senior.name, keyboard: false })
        .bindTooltip(`${senior.name} · senior`)
        .addTo(layer.current);
    }
    // Frame everyone the first time points appear; after that leave the view where the admin put it.
    if (points.length && !framed.current) {
      framed.current = true;
      if (points.length === 1) map.current.setView(points[0], 15);
      else map.current.fitBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: 15 });
    }
  }, [riders, seniors]);

  return (
    <div style={{ position: 'relative', isolation: 'isolate', overflow: 'hidden' }}>
      <div ref={host} style={{ height, width: '100%' }} aria-label="Live map of riders and seniors" />
      <p className="hint" style={{ padding: '10px 16px', margin: 0 }}>
        {riders.length} rider(s) and {seniors.length} senior(s) sharing now
        {without > 0 ? ` · ${without} rider(s) without a recent location` : ''}
      </p>
    </div>
  );
}
