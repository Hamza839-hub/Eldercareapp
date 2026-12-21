import { themed } from '../theme';
import { showOnMap } from '../components/PlaceMap';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Location from 'expo-location';
import { MaterialIcons } from '@expo/vector-icons';
import { apiCall } from '../api/client';
import { colors } from '../styles';

/** A GPS fix from this phone. */
export interface LiveFix {
  lat: number;
  lng: number;
  accuracy?: number;
  at: number;
}

export type LocationStatus = 'checking' | 'sharing' | 'denied' | 'services-off' | 'error';

/* ---- Latest fix, shared between the sharer banner and the screens that show a map ---- */

let latestFix: LiveFix | null = null;
const listeners = new Set<(fix: LiveFix) => void>();

function publishFix(fix: LiveFix) {
  latestFix = fix;
  listeners.forEach((listener) => listener(fix));
}

export function useLatestFix(): LiveFix | null {
  const [fix, setFix] = useState<LiveFix | null>(latestFix);
  useEffect(() => {
    listeners.add(setFix);
    return () => {
      listeners.delete(setFix);
    };
  }, []);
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

/** Shows a point on the in-app map. */
export function openDirections(point: { lat: number; lng: number }) {
  showOnMap({ ...point, label: 'Destination' });
}

/* ---- Watching the GPS ---- */

/**
 * Watches the phone's GPS while `enabled`. Fixes are published to the shared store on every
 * change, and sent to `onSend` at most once per `minIntervalMs`.
 */
function useGpsWatch(enabled: boolean, onSend: (fix: LiveFix) => void, minIntervalMs: number, retryKey: number) {
  const [status, setStatus] = useState<LocationStatus>('checking');
  const sendRef = useRef(onSend);
  sendRef.current = onSend;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;
    let lastSent = 0;

    (async () => {
      setStatus('checking');
      const current = await Location.getForegroundPermissionsAsync();
      const permission = current.granted ? current : await Location.requestForegroundPermissionsAsync();
      if (cancelled) return;
      if (!permission.granted) {
        setStatus('denied');
        return;
      }
      if (!(await Location.hasServicesEnabledAsync())) {
        setStatus('services-off');
        return;
      }
      subscription = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 5000, distanceInterval: 10 },
        (position) => {
          const fix: LiveFix = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracy: position.coords.accuracy ?? undefined,
            at: position.timestamp,
          };
          publishFix(fix);
          setStatus('sharing');
          const now = Date.now();
          if (now - lastSent >= minIntervalMs) {
            lastSent = now;
            sendRef.current(fix);
          }
        },
      );
    })().catch(() => {
      if (!cancelled) setStatus('error');
    });

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [enabled, minIntervalMs, retryKey]);

  return status;
}

/**
 * Shows GPS status for the signed-in senior or rider, and sends their position to the server.
 * Placed above every screen, so the position is shared whenever the app is open.
 */
export function LocationSharer({ role }: { role: 'senior' | 'rider' }) {
  const [retryKey, setRetryKey] = useState(0);
  const endpoint = role === 'rider' ? '/location/rider' : '/location/senior';
  const status = useGpsWatch(
    true,
    (fix) => {
      void apiCall('POST', endpoint, { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy });
    },
    15_000,
    retryKey,
  );

  if (status === 'sharing') {
    return (
      <View style={[styles.bar, styles.barOk]}>
        <MaterialIcons name="gps-fixed" size={14} color={colors.green} />
        <Text style={[styles.barText, { color: colors.green }]}>
          Sharing live location{role === 'senior' ? ' with your caregivers' : ' with dispatch'}
        </Text>
      </View>
    );
  }

  const message =
    status === 'denied'
      ? 'Location is blocked. Allow location for ElderCare in phone settings so help can find you.'
      : status === 'services-off'
        ? 'Location services are off. Turn on GPS to share your position.'
        : status === 'error'
          ? 'Could not read the GPS. Check the signal and try again.'
          : 'Finding your location…';

  return (
    <View style={[styles.bar, styles.barWarn]}>
      <MaterialIcons name="location-off" size={16} color={colors.amber} />
      <Text style={styles.warnText}>{message}</Text>
      {status !== 'checking' && (
        <TouchableOpacity onPress={() => setRetryKey((value) => value + 1)} accessibilityRole="button">
          <Text style={styles.retry}>Try again</Text>
        </TouchableOpacity>
      )}
    </View>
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

/** Starts sharing this phone's position with the family for `minutes` (0 = until stopped). Returns a problem, or ''. */
export async function startCaregiverShare(minutes: number): Promise<string> {
  const result = await apiCall('POST', '/live/share', { on: true, minutes });
  if (result.error) return result.error;
  setShare(minutes > 0 ? Date.now() + minutes * 60_000 : null);
  return '';
}

export async function stopCaregiverShare(): Promise<void> {
  setShare(undefined);
  await apiCall('POST', '/live/share', { on: false });
}

/** One position from this phone, for dropping a pin in the chat. */
export async function currentFix(): Promise<{ lat: number; lng: number }> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new Error('Location is blocked. Allow it in your phone settings to share where you are.');
  const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  return { lat: position.coords.latitude, lng: position.coords.longitude };
}

/** Sends a caregiver's position while they have chosen to share, and shows a bar they can stop it from. */
export function CaregiverSharer() {
  const until = useCaregiverShare();
  const on = until !== undefined && (until === null || until > Date.now());
  const status = useGpsWatch(
    on,
    (fix) => {
      void apiCall('POST', '/live/position', { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy });
    },
    10_000,
    0,
  );

  useEffect(() => {
    if (until === undefined || until === null) return;
    const wait = until - Date.now();
    const timer = setTimeout(() => void stopCaregiverShare(), Math.max(0, wait));
    return () => clearTimeout(timer);
  }, [until]);

  if (!on) return null;
  const ends = until ? new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null;
  return (
    <View style={[styles.bar, status === 'denied' || status === 'services-off' ? styles.barWarn : styles.barOk]}>
      <MaterialIcons name="gps-fixed" size={14} color={colors.green} />
      <Text style={[styles.barText, { color: colors.green, flex: 1 }]}>
        {status === 'denied' ? 'Location is blocked in phone settings' : status === 'services-off' ? 'Turn on GPS to share' : `Sharing live location${ends ? ` until ${ends}` : ' until you stop'}`}
      </Text>
      <TouchableOpacity onPress={() => void stopCaregiverShare()} accessibilityRole="button" accessibilityLabel="Stop sharing" style={styles.stopHit}>
        <Text style={styles.retry}>Stop</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  stopHit: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8 },
  barOk: { backgroundColor: colors.greenSoft },
  barWarn: { backgroundColor: colors.amberSoft },
  barText: { fontSize: 12, fontWeight: '700' },
  warnText: { flex: 1, fontSize: 12, color: colors.amberInk, lineHeight: 16 },
  retry: { fontSize: 12, fontWeight: '800', color: colors.blue },
}));
