import { Router } from 'express';
import type { SosIncident } from '@eldercare/shared';
import { HttpError, route } from '../http.js';
import { emitRiderAlert, emitSos } from '../emitter.js';
import { store } from '../store.js';
import { db } from '../db.js';
import { sendPush } from '../integrations/push.js';
import { assertSenior, canActOnAssignment, requireSeniorId, visibleState } from '../auth/access.js';
import { requireRole } from '../auth/middleware.js';
import { assertCapability } from '../auth/circle.js';
import { placeVoiceCall, twilioEnabled } from '../integrations/twilio.js';

/** Seconds between each caregiver call in the escalation cascade. */
const CASCADE_STEP_MS = 20_000;

function appendNote(id: string, note: string): void {
  const incident = store.state.incidents.find((item) => item.id === id);
  incident?.timeline.push({ state: incident.status, at: 'Just now', note });
}

function isResolved(id: string): boolean {
  const incident = store.state.incidents.find((item) => item.id === id);
  return !incident || Boolean(incident.resolvedAt) || incident.status === 'RESOLVED_SAFE';
}

/**
 * Calls caregivers one after another, 20 seconds apart, until the incident is resolved.
 * Primary caregiver first. Runs in the background so the dispatcher gets an immediate response.
 */
function startCaregiverCascade(incidentId: string): { mode: 'twilio' | 'simulated'; contacts: number } {
  const incident = store.state.incidents.find((item) => item.id === incidentId);
  const senior = store.state.seniors.find((item) => item.id === incident?.seniorId);
  const contacts = [...(senior?.emergencyContacts ?? [])].sort((a, b) => Number(b.primary ?? false) - Number(a.primary ?? false));
  if (contacts.length === 0) {
    appendNote(incidentId, 'Escalation cascade skipped: no emergency contacts on file.');
    return { mode: 'simulated', contacts: 0 };
  }

  if (!twilioEnabled()) {
    appendNote(
      incidentId,
      `Simulated cascade to ${contacts.map((item) => item.name).join(', ')}. Real calls are off (set EMERGENCY_CALLS_ENABLED=true and Twilio credentials).`,
    );
    return { mode: 'simulated', contacts: contacts.length };
  }

  const message = `This is ElderCare. ${senior?.name ?? 'A senior'} pressed an emergency alert. Reason: ${incident?.reason ?? 'emergency'}. Location: ${incident?.location ?? 'unknown'}. Please check on them now.`;
  contacts.forEach((contact, index) => {
    setTimeout(() => {
      if (isResolved(incidentId)) return;
      placeVoiceCall(contact.phone, message)
        .then((call) => appendNote(incidentId, `Called ${contact.name} (${contact.phone}) · call ${call.sid} ${call.status}.`))
        .catch((error: unknown) =>
          appendNote(incidentId, `Could not call ${contact.name}: ${error instanceof Error ? error.message : 'unknown error'}.`),
        );
    }, index * CASCADE_STEP_MS);
  });
  return { mode: 'twilio', contacts: contacts.length };
}
import type { Request } from 'express';

/** Riders act as their own rider record; admins may name a rider explicitly. */
function actingRiderId(req: Request): string {
  if (req.user?.role === 'rider') return req.user.riderId ?? '';
  return String(req.body?.riderId ?? '');
}

export const sosRouter = Router();

function incidentOr404(id: string): SosIncident {
  const incident = store.state.incidents.find((item) => item.id === id);
  if (!incident) throw new HttpError(404, 'SOS incident not found');
  return incident;
}

function assertRider(incident: SosIncident, riderId?: string): void {
  const requested = riderId ?? incident.riderId;
  if (!incident.riderId || (requested && requested !== incident.riderId)) {
    throw new HttpError(403, 'This rider is not assigned to this incident');
  }
}

sosRouter.get(
  '/incidents',
  route((req, res) => {
    res.json({ incidents: visibleState(req.user!).incidents });
  }),
);

/** What the Rider App polls: direct alerts plus emergency jobs still waiting for a rider. */
sosRouter.get(
  '/alerts',
  requireRole('rider', 'admin'),
  route((req, res) => {
    const riderId = req.user?.role === 'rider' ? (req.user.riderId ?? '') : String(req.query.riderId ?? '');
    const open = store.state.incidents.filter(
      (item) => !item.resolvedAt && !item.status.includes('ARCHIVED'),
    );
    res.json({
      assigned: open.filter((item) => item.riderId === riderId),
      offered: open.filter(
        (item) =>
          !item.riderId &&
          ['ACTIVE_SOS_TRIGGERED', 'PASSIVE_DRIFT_WARNING', 'ESCALATED_SOS_ALARM'].includes(
            item.status,
          ),
      ),
    });
  }),
);

sosRouter.post(
  '/trigger',
  route((req, res) => {
    // A parent's SOS is always for their own profile, even when the app does not send an id.
    const seniorId = requireSeniorId(req.user, req.body?.seniorId ?? (req.user?.role === 'senior' ? req.user.seniorId : undefined));
    const type: 'active' | 'passive' = req.body?.type === 'passive' ? 'passive' : 'active';
    const reason = String(req.body?.reason ?? '').trim();
    const senior = store.state.seniors.find((item) => item.id === seniorId);
    if (!senior) throw new HttpError(404, 'Senior not found');
    assertSenior(req.user, seniorId);

    const incident: SosIncident = {
      id: `SOS-${Date.now().toString(36).toUpperCase()}`,
      seniorId,
      type,
      reason: reason || (type === 'passive' ? 'No routine activity detected' : 'Emergency SOS'),
      status: type === 'active' ? 'ACTIVE_SOS_TRIGGERED' : 'PASSIVE_DRIFT_WARNING',
      triggeredAt: 'Just now',
      location: senior.position
        ? `GPS ${senior.position.lat.toFixed(5)}, ${senior.position.lng.toFixed(5)}${senior.position.accuracy ? ` (±${Math.round(senior.position.accuracy)} m)` : ''} · ${senior.location}`
        : senior.location,
      timeline: [
        {
          state: type === 'active' ? 'ACTIVE_SOS_TRIGGERED' : 'PASSIVE_DRIFT_WARNING',
          at: 'Just now',
          note: reason
            ? `Senior reported: "${reason}".`
            : type === 'active'
              ? 'Tile 4 one-tap SOS pressed.'
              : 'Passive routine drift detected by BullMQ timer.',
        },
      ],
    };
    store.state.incidents.unshift(incident);

    // A senior tap goes straight to the nearest cleared rider. If no rider is free the SOS still stands:
    // it stays open for dispatch, and the family call cascade starts below.
    if (req.body?.autoRider !== false) {
      try {
        store.dispatchSosRider(incident.id);
      } catch {
        appendNote(incident.id, 'No cleared rider is free right now. The SOS stays open for dispatch.');
      }
    }

    const cascade = type === 'active' ? startCaregiverCascade(incident.id) : undefined;

    const current = incidentOr404(incident.id);
    const payload = {
      id: current.id,
      seniorId,
      reason: current.reason,
      status: current.status,
      location: current.location,
      riderId: current.riderId,
      riderName: current.riderName,
      etaMinutes: current.etaMinutes,
    };
    emitSos(payload);
    emitRiderAlert(payload);
    const toTell = db.accounts.filter(
      (item) => !item.disabled && item.id !== req.user!.id && ((item.role === 'rider' && item.riderId && item.riderId === current.riderId) || db.memberships.some((entry) => entry.userId === item.id && entry.seniorId === seniorId && entry.status === 'active') || item.seniorIds.includes(seniorId)),
    );
    for (const person of toTell) sendPush(person.id, `SOS: ${senior.name}`, `${current.reason} · ${current.location}`, { type: 'sos' });
    res.status(201).json({ ...current, cascade });
  }),
);

sosRouter.post(
  '/:id/dispatch-rider',
  requireRole('admin', 'rider'),
  route((req, res) => {
    // A rider can take an alert nobody has taken yet, for themselves, if they are on that senior's care team.
    // Only an administrator can send a different rider or re-route one that is already assigned.
    let riderId = String(req.body?.riderId ?? '');
    if (req.user?.role === 'rider') {
      const target = incidentOr404(String(req.params.id));
      if (target.resolvedAt) throw new HttpError(409, 'This alert is already resolved');
      if (target.riderId && target.riderId !== req.user.riderId) throw new HttpError(409, 'Another rider has already taken this alert');
      if (!canActOnAssignment(req.user, target.riderId, target.seniorId)) throw new HttpError(403, 'You are not on this care team');
      riderId = req.user.riderId ?? '';
    }
    const incident = store.dispatchSosRider(String(req.params.id), riderId);
    emitRiderAlert({
      id: incident.id,
      seniorId: incident.seniorId,
      riderId: incident.riderId,
      riderName: incident.riderName,
      etaMinutes: incident.etaMinutes,
      status: incident.status,
      reason: incident.reason,
    });
    emitSos({ id: incident.id, status: incident.status });
    res.json(incident);
  }),
);

sosRouter.post(
  '/:id/rider/accept',
  requireRole('rider', 'admin'),
  route((req, res) => {
    const incident = incidentOr404(String(req.params.id));
    assertRider(incident, actingRiderId(req));
    const updated = store.setRiderStage(incident.id, 'en_route', `${incident.riderName} accepted · heading to ${incident.location}.`);
    emitSos({ id: updated.id, status: updated.status, riderStatus: updated.riderStatus });
    res.json(updated);
  }),
);

sosRouter.post(
  '/:id/rider/on-site',
  requireRole('rider', 'admin'),
  route((req, res) => {
    const incident = incidentOr404(String(req.params.id));
    assertRider(incident, actingRiderId(req));
    const updated = store.setRiderStage(incident.id, 'on_site', `${incident.riderName} arrived at the doorstep.`);
    emitSos({ id: updated.id, status: updated.status, riderStatus: updated.riderStatus });
    res.json(updated);
  }),
);

sosRouter.post(
  '/:id/rider/safe',
  requireRole('rider', 'admin'),
  route((req, res) => {
    const incident = incidentOr404(String(req.params.id));
    assertRider(incident, actingRiderId(req));
    const status = store.advanceIncident(incident.id, 'RIDER_CONFIRMS_SAFETY', `${incident.riderName} confirmed the senior is safe.`);
    emitSos({ id: incident.id, status });
    res.json({ id: incident.id, status });
  }),
);

sosRouter.post(
  '/:id/escalate',
  requireRole('admin'),
  route((req, res) => {
    const id = String(req.params.id);
    if (incidentOr404(id).resolvedAt) throw new HttpError(409, 'This incident is already resolved');
    // Escalation is a safety action: start the caregiver calls even when the state machine
    // has no ESCALATE transition from the current state (for example, once a rider is on the way).
    const incident = incidentOr404(id);
    let status = incident.status;
    try {
      status = store.advanceIncident(id, 'ESCALATE', 'Caregiver call cascade started.');
    } catch {
      appendNote(id, 'Caregiver call cascade started while the rider is already assigned.');
    }
    const cascade = startCaregiverCascade(id);
    emitSos({ id, status });
    res.json({ id, status, cascade });
  }),
);

/** Legacy dispatcher action — now delegates to the same direct rider link. */
sosRouter.post(
  '/:id/dispatch-welfare',
  requireRole('admin'),
  route((req, res) => {
    const incident = store.dispatchSosRider(String(req.params.id), String(req.body?.riderId ?? ''));
    emitRiderAlert({ id: incident.id, riderId: incident.riderId, riderName: incident.riderName });
    res.json({ id: incident.id, status: incident.status, riderId: incident.riderId });
  }),
);

sosRouter.post(
  '/:id/resolve',
  route((req, res) => {
    const target = incidentOr404(String(req.params.id));
    if (req.user?.role === 'rider') {
      if (!canActOnAssignment(req.user, target.riderId, target.seniorId)) {
        throw new HttpError(403, 'This incident is assigned to another rider');
      }
    } else {
      assertSenior(req.user, target.seniorId);
    }
    const who = req.user?.role === 'senior' ? 'The senior confirmed they are safe.' : `${req.user?.name ?? 'A caregiver'} confirmed the senior is safe.`;
    // With no rider on the way, the person who answers the alert is the one checking in.
    if (['ACTIVE_SOS_TRIGGERED', 'PASSIVE_DRIFT_WARNING', 'ESCALATED_SOS_ALARM'].includes(target.status)) {
      store.advanceIncident(target.id, 'WELFARE_RIDER_DISPATCHED', req.user?.role === 'senior' ? 'The senior answered the alert.' : `${req.user?.name ?? 'A caregiver'} is responding.`);
    }
    const status = store.advanceIncident(target.id, 'RIDER_CONFIRMS_SAFETY', who);
    emitSos({ id: target.id, status });
    res.json({ id: target.id, status });
  }),
);

/** A caregiver sends a rider to check on the senior. The rider joins the senior's care team so they can see it. */
sosRouter.post(
  '/:id/send-rider',
  route((req, res) => {
    const target = incidentOr404(String(req.params.id));
    if (req.user?.role === 'rider') throw new HttpError(403, 'Your account cannot perform this action');
    assertCapability(req.user, target.seniorId, 'manage_care_plan');
    if (target.resolvedAt) throw new HttpError(409, 'This alert is already resolved');
    const riderId = req.body?.riderId ? String(req.body.riderId) : undefined;
    const incident = store.dispatchSosRider(target.id, riderId);
    const senior = store.state.seniors.find((item) => item.id === incident.seniorId);
    if (senior && incident.riderId && !senior.riderIds.includes(incident.riderId)) senior.riderIds.push(incident.riderId);
    emitRiderAlert({ id: incident.id, seniorId: incident.seniorId, riderId: incident.riderId, riderName: incident.riderName, etaMinutes: incident.etaMinutes, status: incident.status, reason: incident.reason });
    emitSos({ id: incident.id, status: incident.status });
    res.json(incident);
  }),
);

/** A caregiver tells the circle they are on their way, so nobody else has to wonder. */
sosRouter.post(
  '/:id/acknowledge',
  route((req, res) => {
    const target = incidentOr404(String(req.params.id));
    if (req.user?.role === 'rider') throw new HttpError(403, 'Your account cannot perform this action');
    assertCapability(req.user, target.seniorId, 'manage_care_plan');
    if (target.resolvedAt) throw new HttpError(409, 'This alert is already resolved');
    const note = `${req.user?.name ?? 'A caregiver'} is responding.`;
    let status = target.status;
    if (['ACTIVE_SOS_TRIGGERED', 'PASSIVE_DRIFT_WARNING', 'ESCALATED_SOS_ALARM'].includes(target.status)) {
      status = store.advanceIncident(target.id, 'WELFARE_RIDER_DISPATCHED', note);
    } else {
      appendNote(target.id, note);
    }
    emitSos({ id: target.id, status });
    res.json({ id: target.id, status });
  }),
);

sosRouter.post(
  '/:id/close',
  requireRole('admin'),
  route((req, res) => {
    const status = store.advanceIncident(String(req.params.id), 'SUPERVISOR_CLOSE_INCIDENT', 'Incident archived in Care Vault.');
    res.json({ id: String(req.params.id), status });
  }),
);

sosRouter.post(
  '/:id/911',
  requireRole('rider', 'admin'),
  route((req, res) => {
    const status = store.advanceIncident(
      String(req.params.id),
      'ESCALATE_911',
      'Emergency call requested from the rider app. GPS and ER card shared with the rider.',
    );
    res.json({ id: String(req.params.id), status });
  }),
);
