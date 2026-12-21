import type { Realtime } from './realtime';

let realtime: Realtime | null = null;

export function setEmitter(value: Realtime): void {
  realtime = value;
}

/** Safe no-ops keep the REST API usable when Socket.io is not initialised. */
export function emitFeed(payload: Record<string, unknown>): void {
  realtime?.emitFeed(payload);
}

export function emitSos(payload: Record<string, unknown>): void {
  realtime?.emitSos(payload);
}

export function emitLocation(payload: Record<string, unknown>): void {
  realtime?.emitLocation(payload);
}

export function emitSeniorLocation(payload: Record<string, unknown>): void {
  realtime?.emitSeniorLocation(payload);
}

/** Direct SOS push to every connected rider on the /tracking namespace. */
export function emitRiderAlert(payload: Record<string, unknown>): void {
  realtime?.emitRiderAlert(payload);
}

/** Sends a direct-chat event to every open socket of one account (phone and browser both). */
export function emitToUser(userId: string, event: string, payload: Record<string, unknown>): void {
  realtime?.emitToUser(userId, event, payload);
}

export function isUserOnline(userId: string): boolean {
  return realtime?.isOnline(userId) ?? false;
}
