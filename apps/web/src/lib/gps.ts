import { apiCall } from '../api/client';

/**
 * Sends this browser's GPS position to the server while sharing is on. One watcher for the whole app,
 * so moving between pages does not stop it. The choice to share is remembered across page reloads.
 */

const STORE_KEY = 'eldercare.share';
const SEND_EVERY_MS = 10_000;

export type GpsState = 'off' | 'starting' | 'sharing' | 'denied' | 'unavailable';

interface Saved {
  endpoint: string;
  /** ISO time sharing ends. null means until the person stops. */
  until: string | null;
}

let watchId: number | null = null;
let lastSent = 0;
let lastFix: { lat: number; lng: number; accuracy?: number } | null = null;
const fixListeners = new Set<(fix: { lat: number; lng: number; accuracy?: number } | null) => void>();

/** This browser's latest position, so the map can show "You" before the server has echoed it back. */
export function onFix(listener: (fix: { lat: number; lng: number; accuracy?: number } | null) => void): () => void {
  fixListeners.add(listener);
  listener(lastFix);
  return () => {
    fixListeners.delete(listener);
  };
}
let state: GpsState = 'off';
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<(value: GpsState) => void>();

function setState(value: GpsState) {
  state = value;
  listeners.forEach((listener) => listener(value));
}

export function onGpsState(listener: (value: GpsState) => void): () => void {
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

function read(): Saved | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

function write(value: Saved | null) {
  try {
    if (value) localStorage.setItem(STORE_KEY, JSON.stringify(value));
    else localStorage.removeItem(STORE_KEY);
  } catch {
    // Storage can be blocked; sharing then lasts until the page closes.
  }
}

function clearWatch() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  if (expiryTimer) clearTimeout(expiryTimer);
  expiryTimer = undefined;
}

/** Starts sending positions to `endpoint`. `minutes` of 0 means until stopped. */
export function startSharing(endpoint: string, minutes: number): void {
  if (!('geolocation' in navigator)) return setState('unavailable');
  clearWatch();
  const until = minutes > 0 ? new Date(Date.now() + minutes * 60_000).toISOString() : null;
  write({ endpoint, until });
  begin(endpoint, until);
}

function begin(endpoint: string, until: string | null) {
  if (!('geolocation' in navigator)) return setState('unavailable');
  setState('starting');
  if (until) {
    const wait = Date.parse(until) - Date.now();
    if (wait <= 0) return stopSharing();
    expiryTimer = setTimeout(stopSharing, wait);
  }
  watchId = navigator.geolocation.watchPosition(
    (position) => {
      setState('sharing');
      lastFix = { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy };
      fixListeners.forEach((listener) => listener(lastFix));
      const now = Date.now();
      if (now - lastSent < SEND_EVERY_MS) return;
      lastSent = now;
      void apiCall('POST', endpoint, { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy }).then(() => window.dispatchEvent(new Event('eldercare:live-sent')));
    },
    (error) => {
      clearWatch();
      setState(error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable');
    },
    { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
  );
}

export function stopSharing(): void {
  clearWatch();
  lastFix = null;
  lastSent = 0;
  fixListeners.forEach((listener) => listener(null));
  write(null);
  setState('off');
}

/** Picks sharing back up after a reload, if it was on and has not run out. */
export function resumeSharing(): void {
  if (watchId !== null) return;
  const saved = read();
  if (!saved) return;
  if (saved.until && Date.parse(saved.until) <= Date.now()) return stopSharing();
  begin(saved.endpoint, saved.until);
}

export function savedUntil(): string | null {
  return read()?.until ?? null;
}

/** One-off position, for dropping a pin in the chat. */
export function currentPosition(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('This browser cannot read your location'));
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
      (error) => reject(new Error(error.code === error.PERMISSION_DENIED ? 'Location is blocked. Allow it in your browser to share where you are.' : 'Could not read your location. Try again.')),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  });
}

export function mapsLink(point: { lat: number; lng: number }): string {
  return `https://www.google.com/maps?q=${point.lat},${point.lng}`;
}
