import { Router } from 'express';
import { assertSenior, requireSeniorId, visibleState } from '../auth/access.js';
import { requireRole } from '../auth/middleware.js';
import { HttpError, route, timestamp } from '../http.js';
import { store } from '../store.js';

/** Automatic sensors, daily reminders, icon messages and the private family map. */
export const monitoringRouter = Router();

function optionalSenior(seniorId: unknown): string | undefined {
  return seniorId ? String(seniorId) : undefined;
}

monitoringRouter.get(
  '/sensors',
  route((req, res) => {
    const seniorId = optionalSenior(req.query.seniorId);
    if (seniorId) assertSenior(req.user, seniorId);
    const events = visibleState(req.user!).sensorEvents.filter((item) => !seniorId || item.seniorId === seniorId);
    res.json(events);
  }),
);

const SENSOR_KINDS = [
  'first-motion', 'wake-up', 'phone-off', 'screen-on', 'left-home', 'returned-home', 'medicine-late',
  'medicine-taken', 'charging-stopped', 'charging-started', 'call', 'panic', 'hospital',
] as const;
const SENSOR_TITLES: Record<string, string> = {
  'first-motion': 'First movement of the day',
  'wake-up': 'Woke up',
  'phone-off': 'Phone switched off',
  'screen-on': 'Phone in use',
  'left-home': 'Left home',
  'returned-home': 'Back home',
  'medicine-late': 'Medicine is late',
  'medicine-taken': 'Medicine taken',
  'charging-stopped': 'Phone stopped charging',
  'charging-started': 'Phone charging',
  call: 'Phone call',
  panic: 'Panic signal',
  hospital: 'At hospital',
};

/** Readings come from the senior's own phone (or an administrator on their behalf), never from other family members. */
monitoringRouter.post(
  '/sensors',
  route((req, res) => {
    if (req.user!.role !== 'senior' && req.user!.role !== 'admin') {
      throw new HttpError(403, "Only the senior's own phone or an administrator can report sensor readings");
    }
    const seniorId = requireSeniorId(req.user, req.body?.seniorId);
    const kind = String(req.body?.kind ?? 'first-motion');
    if (!(SENSOR_KINDS as readonly string[]).includes(kind)) throw new HttpError(400, 'Unknown sensor kind');
    const priority = String(req.body?.priority ?? 'info');
    if (!['info', 'warning', 'critical'].includes(priority)) throw new HttpError(400, 'Priority must be info, warning or critical');
    const title = String(req.body?.title ?? '').trim() || SENSOR_TITLES[kind];
    const event = {
      id: `se-${Date.now()}`,
      seniorId,
      kind: kind as (typeof store.state.sensorEvents)[number]['kind'],
      title,
      detail: String(req.body?.detail ?? ''),
      at: timestamp(),
      date: 'Today',
      priority: priority as 'info' | 'warning' | 'critical',
      icon: String(req.body?.icon ?? 'info'),
    };
    store.state.sensorEvents.unshift(event);
    store.addFeed({
      seniorId,
      category: 'sensors',
      title: `Sensor: ${title}`,
      description: event.detail,
      actor: 'Automatic sensors',
    });
    res.status(201).json(event);
  }),
);

/** Private family map: administrators only until members opt in to sharing. */
monitoringRouter.get(
  '/family-map',
  requireRole('admin'),
  route((_req, res) => {
    res.json(store.state.familyLocations);
  }),
);

monitoringRouter.patch(
  '/family-map/:id',
  requireRole('admin'),
  route((req, res) => {
    const location = store.state.familyLocations.find((item) => item.id === String(req.params.id));
    if (!location) throw new HttpError(404, 'Family location not found');
    if (req.body?.sharing !== undefined) location.sharing = Boolean(req.body.sharing);
    if (req.body?.place !== undefined) location.place = String(req.body.place);
    location.lastSeen = 'Just now';
    res.json(location);
  }),
);

monitoringRouter.get(
  '/messages',
  route((req, res) => {
    const seniorId = optionalSenior(req.query.seniorId);
    if (seniorId) assertSenior(req.user, seniorId);
    const messages = visibleState(req.user!).careMessages.filter((item) => !seniorId || item.seniorId === seniorId);
    res.json(messages);
  }),
);

monitoringRouter.post(
  '/messages',
  route((req, res) => {
    const seniorId = requireSeniorId(req.user, req.body?.seniorId);
    const emoji = String(req.body?.emoji ?? '').trim();
    const label = String(req.body?.label ?? '').trim();
    if (!emoji || !label) throw new HttpError(400, 'An icon and label are required');
    const message = {
      id: `cm-${Date.now()}`,
      seniorId,
      emoji,
      label,
      category: String(req.body?.category ?? 'Feelings'),
      note: String(req.body?.note ?? ''),
      at: `Today, ${timestamp()}`,
      sender: req.user!.name,
      sharedWithFamily: req.body?.sharedWithFamily !== false,
    };
    store.state.careMessages.unshift(message);
    store.addFeed({
      seniorId,
      category: 'care-needs',
      title: `${emoji} ${label}`,
      description: message.note || 'Shared with the care circle',
      actor: message.sender,
    });
    res.status(201).json(message);
  }),
);

monitoringRouter.get(
  '/reminders',
  route((req, res) => {
    const seniorId = optionalSenior(req.query.seniorId);
    if (seniorId) assertSenior(req.user, seniorId);
    const reminders = visibleState(req.user!).reminders.filter((item) => !seniorId || item.seniorId === seniorId);
    res.json(reminders);
  }),
);

monitoringRouter.post(
  '/reminders/:id/confirm',
  route((req, res) => {
    const reminder = store.state.reminders.find((item) => item.id === String(req.params.id));
    if (!reminder) throw new HttpError(404, 'Reminder not found');
    assertSenior(req.user, reminder.seniorId);
    reminder.confirmedAt = `Today, ${timestamp()}`;
    store.addFeed({
      seniorId: reminder.seniorId,
      category: 'medications',
      title: `Confirmed daily reminder: ${reminder.title}`,
      description: reminder.detail,
      actor: req.user!.name,
    });
    res.json(reminder);
  }),
);
