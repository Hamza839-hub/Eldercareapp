import { useEffect, useState } from 'react';
import { MapPinOff, Navigation } from 'lucide-react';
import { apiCall } from '../api/client';
import { currentPosition, onFix, onGpsState, startSharing, stopSharing, type GpsState } from '../lib/gps';
import { colors } from '../components/mui';

/** A GPS fix from this device. */
export interface LiveFix {
  lat: number;
  lng: number;
  accuracy?: number;
  at: number;
}

export type LocationStatus = 'checking' | 'sharing' | 'denied' | 'services-off' | 'error';

/* ---- Latest fix, shared between the sharer banner and the screens that show a map ---- */

export function useLatestFix(): LiveFix | null {
  const [fix, setFix] = useState<LiveFix | null>(null);
  useEffect(
    () => onFix((value) => setFix(value ? { lat: value.lat, lng: value.lng, accuracy: value.accuracy, at: Date.now() } : null)),
    [],
  );
  return fix;
}

/** Distance between two points, in kilometres. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** Opens a maps page with directions to a point. */
export function openDirections(point: { lat: number; lng: number }) {
  window.open(`https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}`, '_blank', 'noopener');
}

function useGpsStatus(): LocationStatus {
  const [gps, setGps] = useState<GpsState>('off');
  useEffect(() => onGpsState(setGps), []);
  return gps === 'sharing' ? 'sharing' : gps === 'denied' ? 'denied' : gps === 'unavailable' ? 'services-off' : 'checking';
}

const barStyle = (ok: boolean) => ({
  display: 'flex' as const,
  alignItems: 'center' as const,
  gap: 8,
  padding: '8px 14px',
  borderRadius: 10,
  marginBottom: 12,
  background: ok ? '#e5f6ef' : '#fdf2dc',
});
const linkBtn = { border: 0, background: 'transparent', color: colors.blue, fontWeight: 800, fontSize: 12, minHeight: 36, minWidth: 44, cursor: 'pointer' } as const;

/**
 * Shows GPS status for the signed-in senior or rider, and sends their position to the server.
 * Placed above every screen, so the position is shared whenever the page is open.
 */
export function LocationSharer({ role }: { role: 'senior' | 'rider' }) {
  const endpoint = role === 'rider' ? '/location/rider' : '/location/senior';
  const status = useGpsStatus();

  useEffect(() => {
    startSharing(endpoint, 0);
    return () => stopSharing();
  }, [endpoint]);

  if (status === 'sharing') {
    return (
      <div style={barStyle(true)}>
        <Navigation size={14} color={colors.green} />
        <span style={{ fontSize: 12, fontWeight: 700, color: colors.green }}>
          Sharing live location{role === 'senior' ? ' with your caregivers' : ' with dispatch'}
        </span>
      </div>
    );
  }

  const message =
    status === 'denied'
      ? 'Location is blocked. Allow location for this site in your browser settings so help can find you.'
      : status === 'services-off'
        ? 'This browser could not read your location. Turn on location services to share your position.'
        : status === 'error'
          ? 'Could not read the GPS. Check the signal and try again.'
          : 'Finding your location…';

  return (
    <div style={barStyle(false)}>
      <MapPinOff size={16} color={colors.amber} />
      <span style={{ flex: 1, fontSize: 12, color: '#7a4f07', lineHeight: '16px' }}>{message}</span>
      {status !== 'checking' && (
        <button type="button" style={linkBtn} onClick={() => startSharing(endpoint, 0)}>Try again</button>
      )}
    </div>
  );
}

/* ---- Caregiver sharing: timed, started on purpose ---- */

/** undefined = not sharing, null = until stopped, number = ends at this time (ms). */
let shareUntil: number | null | undefined;
const shareListeners = new Set<(value: number | null | undefined) => void>();

function setShare(value: number | null | undefined) {
  shareUntil = value;
  shareListeners.forEach((listener) => listener(value));
}

export function useCaregiverShare(): number | null | undefined {
  const [value, setValue] = useState(shareUntil);
  useEffect(() => {
    shareListeners.add(setValue);
    return () => {
      shareListeners.delete(setValue);
    };
  }, []);
  return value;
}

/** Starts sharing this device's position with the family for `minutes` (0 = until stopped). Returns a problem, or ''. */
export async function startCaregiverShare(minutes: number): Promise<string> {
  const result = await apiCall('POST', '/live/share', { on: true, minutes });
  if (result.error) return result.error;
  startSharing('/live/position', minutes);
  setShare(minutes > 0 ? Date.now() + minutes * 60_000 : null);
  return '';
}

export async function stopCaregiverShare(): Promise<void> {
  setShare(undefined);
  stopSharing();
  await apiCall('POST', '/live/share', { on: false });
}

/** One position from this device, for dropping a pin in the chat. */
export async function currentFix(): Promise<{ lat: number; lng: number }> {
  return currentPosition();
}

/** Sends a caregiver's position while they have chosen to share, and shows a bar they can stop it from. */
export function CaregiverSharer() {
  const until = useCaregiverShare();
  const on = until !== undefined && (until === null || until > Date.now());
  const status = useGpsStatus();

  useEffect(() => {
    if (until === undefined || until === null) return;
    const wait = until - Date.now();
    const timer = setTimeout(() => void stopCaregiverShare(), Math.max(0, wait));
    return () => clearTimeout(timer);
  }, [until]);

  if (!on) return null;
  const ends = until ? new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null;
  const warn = status === 'denied' || status === 'services-off';
  return (
    <div style={barStyle(!warn)}>
      <Navigation size={14} color={colors.green} />
      <span style={{ flex: 1, fontSize: 12, fontWeight: 700, color: colors.green }}>
        {status === 'denied' ? 'Location is blocked in browser settings' : status === 'services-off' ? 'Turn on location to share' : `Sharing live location${ends ? ` until ${ends}` : ' until you stop'}`}
      </span>
      <button type="button" style={linkBtn} aria-label="Stop sharing" onClick={() => void stopCaregiverShare()}>Stop</button>
    </div>
  );
}
