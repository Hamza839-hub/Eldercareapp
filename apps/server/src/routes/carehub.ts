import { Router } from 'express';
import type { Appointment, AppointmentStatus, DoseStep, Medication, MedicationForm, MedicationLifecycle, MedicationStatus, TaskStatus, VitalMetric } from '@eldercare/shared';
import { HttpError, requiredString, route, timestamp } from '../http.js';
import { store } from '../store.js';
import { requireSeniorId, visibleState } from '../auth/access.js';
import { assertCapability, audit } from '../auth/circle.js';

export const careHubRouter = Router();

const medStatuses: MedicationStatus[] = ['taken', 'skipped', 'missed', 'pending'];
const lifecycles: MedicationLifecycle[] = ['active', 'paused', 'completed'];
const forms: MedicationForm[] = ['Tablet', 'Capsule', 'Liquid', 'Injection', 'Drops', 'Inhaler', 'Patch', 'Cream', 'Spray', 'Suppository', 'Other'];
const taskStatuses: TaskStatus[] = ['upcoming', 'done', 'archived'];
const metrics: VitalMetric[] = ['bloodPressure', 'bloodSugar', 'temperature', 'mood', 'weight'];
const defaultUnits: Record<VitalMetric, string> = {
  bloodPressure: 'mmHg',
  bloodSugar: 'mg/dL',
  temperature: '°F',
  mood: '/5',
  weight: 'kg',
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const PHONE_PATTERN = /^\+?[0-9 ()\-]{7,20}$/;

/** "08:00" → "8:00 AM" for display. */
export function to12Hour(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

function parseReminderTimes(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new HttpError(400, 'reminderTimes must be a list of HH:MM times');
  return value.map((item) => {
    const time = String(item).trim();
    if (!TIME_PATTERN.test(time)) throw new HttpError(400, `"${time}" is not a valid time (use HH:MM, 24-hour)`);
    return time;
  });
}

function parseDoseSteps(value: unknown): DoseStep[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 10) throw new HttpError(400, 'doseSteps must be a list of up to 10 steps');
  return value.map((item, index) => {
    const dose = String(item?.dose ?? '').trim();
    const days = Number(item?.days);
    if (!dose) throw new HttpError(400, `Step ${index + 1} needs a dose`);
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new HttpError(400, `Step ${index + 1} needs 1–365 days`);
    return { dose, days };
  });
}

careHubRouter.get(
  '/dashboard',
  route((req, res) => {
    res.json(visibleState(req.user!));
  }),
);

/** Add a medicine. Only the primary caregiver changes the care plan. */
careHubRouter.post(
  '/meds',
  route((req, res) => {
    const name = requiredString(req.body?.name, 'Medicine name');
    const seniorId = requireSeniorId(req.user, req.body?.seniorId);
    assertCapability(req.user, seniorId, 'manage_care_plan');
    const form = (req.body?.form ?? 'Tablet') as MedicationForm;
    if (!forms.includes(form)) throw new HttpError(400, 'Choose a valid medicine form');
    const strength = String(req.body?.strength ?? '').trim();
    const purpose = String(req.body?.purpose ?? '').trim();
    const reminderTimes = parseReminderTimes(req.body?.reminderTimes);
    const doseSteps = parseDoseSteps(req.body?.doseSteps);

    const schedule = reminderTimes.length ? `Daily · ${reminderTimes.map(to12Hour).join(', ')}` : 'As needed';
    const medication: Medication = {
      id: `med-${Date.now()}`,
      seniorId,
      name,
      dose: strength || doseSteps[0]?.dose || 'As prescribed',
      instructions: [purpose && `For ${purpose}.`, doseSteps.length ? 'Dose changes over time.' : ''].filter(Boolean).join(' '),
      schedule,
      time: reminderTimes[0] ? to12Hour(reminderTimes[0]) : '—',
      status: 'pending',
      purpose,
      form,
      strength,
      lifecycle: 'active',
      reminderTimes,
      doseSteps,
      history: [],
    };
    store.state.medications.push(medication);
    audit(req.user, 'medication.create', 'medication', medication.id, seniorId, name);
    store.addFeed({
      seniorId,
      category: 'medications',
      title: `Added medicine: ${name}`,
      description: `${strength || form} · ${schedule}`,
    });
    res.status(201).json(medication);
  }),
);

/**
 * Logs a dose, or changes lifecycle. Doses are appended to history and never removed.
 * Logging a dose needs log_care (caregivers on shift, approvers, primary) or confirm_own_meds (the senior).
 * Changing lifecycle is a care-plan change and needs manage_care_plan.
 */
careHubRouter.patch(
  '/meds/:id',
  route((req, res) => {
    const medication = store.state.medications.find((item) => item.id === req.params.id);
    if (!medication) throw new HttpError(404, 'Medication not found');
    if (req.body?.status === undefined && req.body?.lifecycle === undefined) {
      throw new HttpError(400, 'Send a status or a lifecycle');
    }

    if (req.body?.status !== undefined) {
      const status = req.body.status as MedicationStatus;
      if (!medStatuses.includes(status)) throw new HttpError(400, 'Invalid medication status');
      const seniorOwnDose = req.user?.role === 'senior' && (status === 'taken' || status === 'skipped');
      if (!seniorOwnDose) assertCapability(req.user, medication.seniorId, 'log_care');
      else assertCapability(req.user, medication.seniorId, 'confirm_own_meds');
      medication.status = status;
      if (status === 'taken') medication.lastTaken = `Today, ${timestamp()}`;
      const entry = { id: `dose-${Date.now()}`, status, at: `Today, ${timestamp()}` };
      medication.history = [entry, ...(medication.history ?? [])];
      audit(req.user, 'medication.log', 'medication', medication.id, medication.seniorId, status);
      store.addFeed({
        seniorId: medication.seniorId,
        category: 'medications',
        title: `Marked ${medication.name} as ${status}`,
        description: `${medication.dose} · ${medication.schedule}`,
      });
    }

    if (req.body?.lifecycle !== undefined) {
      assertCapability(req.user, medication.seniorId, 'manage_care_plan');
      const lifecycle = req.body.lifecycle as MedicationLifecycle;
      if (!lifecycles.includes(lifecycle)) throw new HttpError(400, 'Invalid lifecycle');
      medication.lifecycle = lifecycle;
      audit(req.user, 'medication.lifecycle', 'medication', medication.id, medication.seniorId, lifecycle);
      store.addFeed({
        seniorId: medication.seniorId,
        category: 'medications',
        title: `${medication.name} is now ${lifecycle}`,
        description: 'Updated from CareHub medications',
      });
    }
    res.json(medication);
  }),
);

careHubRouter.get(
  '/doctors',
  route((req, res) => {
    const seniorId = req.query.seniorId ? String(req.query.seniorId) : null;
    if (seniorId) assertCapability(req.user, seniorId, 'view_phi');
    const doctors = visibleState(req.user!).doctors.filter((item) => !seniorId || item.seniorId === seniorId);
    res.json({ doctors });
  }),
);

careHubRouter.post(
  '/doctors',
  route((req, res) => {
    const name = requiredString(req.body?.name, 'Doctor name');
    const seniorId = requireSeniorId(req.user, req.body?.seniorId);
    assertCapability(req.user, seniorId, 'manage_care_plan');
    const phone = requiredString(req.body?.phone, 'Phone number');
    if (!PHONE_PATTERN.test(phone)) throw new HttpError(400, 'Enter a valid phone number');
    const doctor = {
      id: `doc-${Date.now()}`,
      seniorId,
      name,
      specialty: String(req.body?.specialty ?? '').trim(),
      clinic: String(req.body?.clinic ?? '').trim(),
      phone,
      note: String(req.body?.note ?? '').trim(),
    };
    store.state.doctors.push(doctor);
    audit(req.user, 'doctor.create', 'doctor', doctor.id, seniorId, name);
    store.addFeed({
      seniorId,
      category: 'medications',
      title: `Added doctor: ${name}`,
      description: [doctor.specialty, doctor.clinic].filter(Boolean).join(' · ') || 'Care team',
    });
    res.status(201).json(doctor);
  }),
);

careHubRouter.delete(
  '/doctors/:id',
  route((req, res) => {
    const index = store.state.doctors.findIndex((item) => item.id === req.params.id);
    if (index === -1) throw new HttpError(404, 'Doctor not found');
    assertCapability(req.user, store.state.doctors[index].seniorId, 'manage_care_plan');
    const [removed] = store.state.doctors.splice(index, 1);
    audit(req.user, 'doctor.remove', 'doctor', removed.id, removed.seniorId, removed.name);
    store.addFeed({
      seniorId: removed.seniorId,
      category: 'medications',
      title: `Removed doctor: ${removed.name}`,
      description: 'Updated from CareHub',
    });
    res.json({ removed: removed.id });
  }),
);

careHubRouter.post(
  '/vitals',
  route((req, res) => {
    const metric = String(req.body?.metric ?? 'bloodPressure') as VitalMetric;
    if (!metrics.includes(metric)) throw new HttpError(400, 'Unknown reading type');
    const value = Number(req.body?.value);
    if (!Number.isFinite(value) || value <= 0) throw new HttpError(400, 'A positive numeric reading is required');
    const seniorId = requireSeniorId(req.user, req.body?.seniorId);
    assertCapability(req.user, seniorId, 'log_care');
    const vital = {
      id: `v-${Date.now()}`,
      seniorId,
      metric,
      date: `Today, ${timestamp()}`,
      value,
      secondary: req.body?.secondary === undefined ? undefined : Number(req.body.secondary),
      unit: String(req.body?.unit || defaultUnits[metric]),
    };
    store.state.vitals.push(vital);
    audit(req.user, 'vital.log', 'vital', vital.id, seniorId, metric);
    store.addFeed({
      seniorId,
      category: 'vitals',
      title: `New ${metric.replace(/([A-Z])/g, ' $1').toLowerCase()} reading: ${value} ${vital.unit}`,
      description: 'Added from CareHub',
    });
    res.status(201).json(vital);
  }),
);

/** Plain-text report for sharing with a doctor: medicines, doctors and recent readings. Reading it is audited. */
careHubRouter.get(
  '/vitals/export-pdf',
  route((req, res) => {
    const seniorId = requireSeniorId(req.user, req.query.seniorId);
    assertCapability(req.user, seniorId, 'view_phi');
    audit(req.user, 'report.export', 'senior', seniorId, seniorId, 'health report');
    const senior = store.state.seniors.find((item) => item.id === seniorId);
    const readings = store.state.vitals.filter((item) => item.seniorId === seniorId);
    const medications = store.state.medications.filter((item) => item.seniorId === seniorId);
    const doctors = store.state.doctors.filter((item) => item.seniorId === seniorId);
    const lines = [
      'ElderCare · Health report',
      `Senior: ${senior?.name ?? seniorId}`,
      `Generated: ${new Date().toISOString()}`,
      '',
      'Medicines',
      ...(medications.length
        ? medications.map((item) => `- ${item.name} ${item.strength ?? item.dose} (${item.form ?? 'medicine'}), ${item.lifecycle ?? 'active'}, ${item.schedule}`)
        : ['- none recorded']),
      '',
      'Doctors',
      ...(doctors.length
        ? doctors.map((item) => `- ${item.name}${item.specialty ? `, ${item.specialty}` : ''}${item.clinic ? `, ${item.clinic}` : ''} · ${item.phone}`)
        : ['- none recorded']),
      '',
      'Readings',
      ...(readings.length
        ? readings.map((item) => `- ${item.date}  ${item.metric}: ${item.value}${item.secondary ? `/${item.secondary}` : ''} ${item.unit}`)
        : ['- none recorded']),
    ];
    res.type('text/plain').send(lines.join('\n'));
  }),
);

/** A real calendar date in YYYY-MM-DD form, so the calendar can place it on the right day. */
function isoDate(value: unknown): string {
  const text = String(value ?? '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const parsed = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
  if (!match || !parsed || parsed.getUTCMonth() !== Number(match[2]) - 1 || parsed.getUTCDate() !== Number(match[3])) {
    throw new HttpError(400, 'Choose a real date, for example 2026-12-18');
  }
  return text;
}

careHubRouter.post(
  '/appointments',
  route((req, res) => {
    const title = String(req.body?.title ?? '').trim();
    if (!title) throw new HttpError(400, 'Give the appointment a title');
    if (title.length > 120) throw new HttpError(400, 'Keep the title under 120 characters');
    const seniorId = requireSeniorId(req.user, req.body?.seniorId);
    assertCapability(req.user, seniorId, 'manage_care_plan');
    const date = isoDate(req.body?.date);
    const time = String(req.body?.time ?? '').trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new HttpError(400, 'Enter the time as HH:MM, for example 14:30');
    const appointment: Appointment = {
      id: `appt-${Date.now().toString(36)}-${store.state.appointments.length}`,
      seniorId,
      title,
      date,
      time,
      duration: String(req.body?.duration ?? '').trim().slice(0, 30) || '30 min',
      prepNote: String(req.body?.prepNote ?? '').trim().slice(0, 500),
      status: 'upcoming',
    };
    store.state.appointments.unshift(appointment);
    audit(req.user, 'appointment.create', 'appointment', appointment.id, seniorId, title);
    store.addFeed({ seniorId, category: 'tasks', title: `Appointment added: ${title}`, description: `${date} at ${time}`, actor: req.user!.name });
    res.status(201).json(appointment);
  }),
);

careHubRouter.patch(
  '/appointments/:id',
  route((req, res) => {
    const appointment = store.state.appointments.find((item) => item.id === String(req.params.id));
    if (!appointment) throw new HttpError(404, 'Appointment not found');
    assertCapability(req.user, appointment.seniorId, 'manage_care_plan');
    const status = req.body?.status as AppointmentStatus | undefined;
    if (status !== undefined) {
      if (status !== 'upcoming' && status !== 'completed') throw new HttpError(400, 'Status must be upcoming or completed');
      appointment.status = status;
    }
    if (req.body?.date !== undefined) appointment.date = isoDate(req.body.date);
    if (req.body?.time !== undefined) {
      const time = String(req.body.time);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new HttpError(400, 'Enter the time as HH:MM, for example 14:30');
      appointment.time = time;
    }
    if (req.body?.title !== undefined && String(req.body.title).trim()) appointment.title = String(req.body.title).trim().slice(0, 120);
    if (req.body?.prepNote !== undefined) appointment.prepNote = String(req.body.prepNote).slice(0, 500);
    audit(req.user, 'appointment.update', 'appointment', appointment.id, appointment.seniorId, appointment.title);
    res.json(appointment);
  }),
);

careHubRouter.delete(
  '/appointments/:id',
  route((req, res) => {
    const index = store.state.appointments.findIndex((item) => item.id === String(req.params.id));
    const appointment = store.state.appointments[index];
    if (!appointment) throw new HttpError(404, 'Appointment not found');
    assertCapability(req.user, appointment.seniorId, 'manage_care_plan');
    store.state.appointments.splice(index, 1);
    audit(req.user, 'appointment.delete', 'appointment', appointment.id, appointment.seniorId, appointment.title);
    res.json({ ok: true });
  }),
);

careHubRouter.post(
  '/tasks',
  route((req, res) => {
    const title = String(req.body?.title ?? '').trim();
    if (!title) throw new HttpError(400, 'Task title is required');
    const seniorId = requireSeniorId(req.user, req.body?.seniorId);
    assertCapability(req.user, seniorId, 'manage_tasks');
    const task = {
      id: `task-${Date.now()}`,
      seniorId,
      title,
      notes: String(req.body?.notes ?? ''),
      dueDate: String(req.body?.dueDate ?? 'No date'),
      category: (req.body?.category ?? 'household') as 'medical' | 'household' | 'errand',
      status: 'upcoming' as TaskStatus,
      volunteer: Boolean(req.body?.volunteer),
    };
    store.state.tasks.unshift(task);
    audit(req.user, 'task.create', 'task', task.id, seniorId, title);
    store.addFeed({
      seniorId: task.seniorId,
      category: 'tasks',
      title: `You added a task: ${task.title}`,
      description: task.dueDate,
    });
    res.status(201).json(task);
  }),
);

/** A family observer volunteers for an open task. The primary caregiver can reassign it. */
careHubRouter.post(
  '/tasks/:id/claim',
  route((req, res) => {
    const task = store.state.tasks.find((item) => item.id === req.params.id);
    if (!task) throw new HttpError(404, 'Task not found');
    assertCapability(req.user, task.seniorId, 'claim_task');
    if (task.assignee && task.assignee !== req.user!.name) throw new HttpError(409, `${task.assignee} already claimed this task`);
    task.assignee = req.user!.name;
    task.delegated = true;
    audit(req.user, 'task.claim', 'task', task.id, task.seniorId, task.title);
    store.addFeed({
      seniorId: task.seniorId,
      category: 'tasks',
      title: `${req.user!.name} volunteered for: ${task.title}`,
      description: 'Claimed from the task board',
    });
    res.json(task);
  }),
);

careHubRouter.patch(
  '/tasks/:id',
  route((req, res) => {
    const task = store.state.tasks.find((item) => item.id === req.params.id);
    if (!task) throw new HttpError(404, 'Task not found');
    const status = req.body?.status as TaskStatus;
    if (!taskStatuses.includes(status)) throw new HttpError(400, 'Invalid task status');
    const isAssignee = Boolean(task.assignee) && task.assignee === req.user?.name;
    if (!isAssignee) assertCapability(req.user, task.seniorId, 'manage_tasks');
    task.status = status;
    audit(req.user, 'task.update', 'task', task.id, task.seniorId, status);
    store.addFeed({
      seniorId: task.seniorId,
      category: 'tasks',
      title: `${task.title} → ${status}`,
      description: 'Updated from the task board',
    });
    res.json(task);
  }),
);
