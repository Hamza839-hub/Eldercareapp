import {
  CONCIERGE_TRANSITIONS,
  SOS_TRANSITIONS,
  nextState,
  type AppState,
  type ConciergeState,
  type FeedCategory,
  type Rider,
  type SosIncident,
  type SosRiderStage,
  type SosState,
  type SosStatus,
  type TimelineEntry,
} from '@eldercare/shared';
import { db } from './db.js';
import { HttpError, timestamp } from './http.js';

/** Live GPS point for a senior, once their phone has shared one. Undefined until then. */
export function seniorPoint(seniorId: string): { lat: number; lng: number } | undefined {
  const senior = db.state.seniors.find((item) => item.id === seniorId);
  return senior?.position ? { lat: senior.position.lat, lng: senior.position.lng } : undefined;
}

export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** Distance from a senior to a rider, or Infinity when either position is unknown. */
function kmToRider(from: { lat: number; lng: number } | undefined, rider: Rider): number {
  if (!from || !rider.locationUpdatedAt) return Number.POSITIVE_INFINITY;
  return distanceKm(from.lat, from.lng, rider.lat, rider.lng);
}

/**
 * In-memory state backed by the JSON database (see db.ts). All routes read and write through this class,
 * so changes are saved to disk within a second.
 */
class Store {
  get state(): AppState {
    return db.state;
  }

  snapshot(): AppState {
    return structuredClone(db.state);
  }

  addFeed(input: {
    seniorId: string;
    category: FeedCategory;
    title: string;
    description: string;
    actor?: string;
  }): void {
    db.state.feed.unshift({
      id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      seniorId: input.seniorId,
      category: input.category,
      title: input.title,
      description: input.description,
      timestamp: `Today, ${timestamp()}`,
      actor: input.actor ?? 'ElderCare',
    });
    db.state.feed = db.state.feed.slice(0, 200);
  }

  /** A rider who finished, was handed back, or whose job was canceled is available again unless they still have other work. */
  releaseRider(riderId: string | undefined): void {
    if (!riderId) return;
    const rider = db.state.riders.find((item) => item.id === riderId);
    if (!rider || rider.status !== 'on_job') return;
    const busyJob = db.state.requests.some((item) => item.riderId === riderId && ['RIDER_ASSIGNED', 'FULFILLMENT_IN_PROGRESS', 'RECEIPT_PENDING_VERIFY', 'PAYMENT_CAPTURING'].includes(item.status));
    const busyAlert = db.state.incidents.some((item) => item.riderId === riderId && !item.resolvedAt);
    if (!busyJob && !busyAlert) rider.status = 'online';
  }

  advanceRequest(id: string, event: string, note?: string): ConciergeState {
    const request = db.state.requests.find((item) => item.id === id);
    if (!request) throw new HttpError(404, `Request ${id} not found`);
    const target = nextState(CONCIERGE_TRANSITIONS, request.status, event);
    if (!target) throw new HttpError(409, `Event ${event} is invalid from ${request.status}`);
    const entry: TimelineEntry = {
      state: target,
      at: timestamp(),
      note: note ?? CONCIERGE_TRANSITIONS[request.status].find((t) => t.event === event)?.action ?? '',
    };
    request.status = target;
    request.timeline.push(entry);
    if (target === 'CLOSED_COMPLETED' && request.riderId) {
      const done = db.state.riders.find((item) => item.id === request.riderId);
      if (done) done.jobsCompleted += 1;
      this.releaseRider(request.riderId);
    }
    this.addFeed({
      seniorId: request.seniorId,
      category: 'rider',
      title: `${request.title} → ${target.replaceAll('_', ' ').toLowerCase()}`,
      description: entry.note,
      actor: 'Concierge',
    });
    return target;
  }

  /** Connect a senior SOS directly to the nearest cleared rider with a known position, or the first cleared rider. */
  dispatchSosRider(id: string, riderId?: string): SosIncident {
    const incident = db.state.incidents.find((item) => item.id === id);
    if (!incident) throw new HttpError(404, `Incident ${id} not found`);
    const from = seniorPoint(incident.seniorId);
    const available = db.state.riders.filter(
      (rider) => rider.clearanceStatus === 'cleared' && rider.status !== 'offline',
    );
    const rider = riderId
      ? available.find((item) => item.id === riderId)
      : [...available].sort((a, b) => kmToRider(from, a) - kmToRider(from, b))[0];
    if (!rider) throw new HttpError(409, 'No cleared rider is available for this SOS');

    const km = kmToRider(from, rider);
    const known = Number.isFinite(km);
    const eta = known ? Math.max(2, Math.round(km * 4)) : undefined;
    const target = nextState(SOS_TRANSITIONS, incident.status as SosState, 'WELFARE_RIDER_DISPATCHED');
    incident.riderId = rider.id;
    incident.riderName = rider.name;
    incident.riderStatus = 'alerted';
    incident.etaMinutes = eta;
    incident.distanceKm = known ? Number(km.toFixed(1)) : undefined;
    const detail = known
      ? `${km.toFixed(1)} km away · ETA ${eta} min.`
      : 'Distance unknown until the rider shares GPS.';
    if (target) {
      incident.status = target as SosStatus;
      incident.timeline.push({ state: target, at: timestamp(), note: `${rider.name} alerted directly · ${detail}` });
    } else {
      incident.timeline.push({ state: incident.status, at: timestamp(), note: `Rider re-routed to ${rider.name} · ${detail}` });
    }
    rider.status = 'on_job';
    this.addFeed({
      seniorId: incident.seniorId,
      category: 'safety',
      title: `Rider alerted: ${rider.name}`,
      description: `${incident.reason ?? 'Emergency SOS'} · ${detail} · ${incident.location}`,
      actor: 'Direct SOS dispatch',
    });
    return incident;
  }

  /** Rider App writes its live progress without bypassing the incident timeline. */
  setRiderStage(id: string, stage: SosRiderStage, note: string): SosIncident {
    const incident = db.state.incidents.find((item) => item.id === id);
    if (!incident) throw new HttpError(404, `Incident ${id} not found`);
    if (!incident.riderId) throw new HttpError(409, `Incident ${id} has no assigned rider`);
    incident.riderStatus = stage;
    incident.timeline.push({
      state: stage === 'on_site' ? 'RIDER_ON_SITE' : `RIDER_${stage.toUpperCase()}`,
      at: timestamp(),
      note,
    });
    return incident;
  }

  advanceIncident(id: string, event: string, note?: string): SosStatus {
    const incident = db.state.incidents.find((item) => item.id === id);
    if (!incident) throw new HttpError(404, `Incident ${id} not found`);
    const currentState = incident.status as SosState;
    const target = nextState(SOS_TRANSITIONS, currentState, event);
    if (!target) throw new HttpError(409, `Event ${event} is invalid from ${incident.status}`);
    const entry: TimelineEntry = {
      state: target,
      at: timestamp(),
      note: note ?? SOS_TRANSITIONS[currentState].find((t) => t.event === event)?.action ?? '',
    };
    incident.status = target as SosStatus;
    incident.timeline.push(entry);
    if (target === 'RESOLVED_SAFE') {
      incident.resolvedAt = `Today, ${timestamp()}`;
      this.releaseRider(incident.riderId);
    }
    return target as SosStatus;
  }
}

export const store = new Store();
