import type { ConciergeRequest, SosIncident } from '@eldercare/shared';

type Tone = 'neutral' | 'blue' | 'green' | 'amber' | 'red';

/** Plain-language request status for people, not state machines. */
export function requestStatus(status: ConciergeRequest['status']): { label: string; tone: Tone; open: boolean } {
  switch (status) {
    case 'DRAFT_PENDING_APPROVAL':
      return { label: 'Waiting for approval', tone: 'amber', open: true };
    case 'HOLD_AUTHORIZED':
      return { label: 'Approved, to do', tone: 'blue', open: true };
    case 'CLOSED_COMPLETED':
      return { label: 'Done', tone: 'green', open: false };
    case 'CANCELED_REFUNDED':
      return { label: 'Canceled', tone: 'neutral', open: false };
    case 'RIDER_ASSIGNED':
      return { label: 'Rider on the way', tone: 'blue', open: true };
    case 'FULFILLMENT_IN_PROGRESS':
      return { label: 'Rider shopping', tone: 'blue', open: true };
    case 'RECEIPT_PENDING_VERIFY':
      return { label: 'Rider at the door', tone: 'blue', open: true };
    default:
      return { label: 'Finishing up', tone: 'blue', open: true };
  }
}

export const REQUEST_TYPE: Record<ConciergeRequest['type'], string> = {
  errand: 'Errand',
  grocery: 'Groceries',
  bill: 'Bill',
  ride: 'Ride',
};

export function incidentStatus(status: SosIncident['status']): { label: string; responding: boolean } {
  switch (status) {
    case 'ACTIVE_SOS_TRIGGERED':
      return { label: 'Asked for help', responding: false };
    case 'PASSIVE_DRIFT_WARNING':
      return { label: 'Missed their usual routine', responding: false };
    case 'ESCALATED_SOS_ALARM':
      return { label: 'Escalated, calls started', responding: false };
    case 'FIELD_CHECK_IN_PROGRESS':
      return { label: 'Someone is on their way', responding: true };
    case 'RESOLVED_SAFE':
      return { label: 'Safe', responding: true };
    case 'EMERGENCY_SERVICES_SENT':
      return { label: 'Emergency services called', responding: true };
    default:
      return { label: 'Closed', responding: true };
  }
}

export const MED_STATUS: Record<string, { label: string; tone: Tone }> = {
  taken: { label: 'Taken', tone: 'green' },
  skipped: { label: 'Skipped', tone: 'amber' },
  missed: { label: 'Missed', tone: 'red' },
  pending: { label: 'Due', tone: 'neutral' },
};

export const METRIC_LABEL: Record<string, string> = {
  bloodPressure: 'Blood pressure',
  bloodSugar: 'Blood sugar',
  temperature: 'Temperature',
  mood: 'Mood (1 to 5)',
  weight: 'Weight',
};

export function firstName(name: string | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] ?? '';
}

export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .map((part) => part[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export function money(value: number | undefined): string {
  return `$${(value ?? 0).toFixed(2)}`;
}

export function circleRoleLabel(role: string | null): string {
  switch (role) {
    case 'primary':
      return 'Caregiver';
    case 'active_caregiver':
      return 'Caregiver';
    case 'approver':
      return 'Approver';
    case 'family':
      return 'Family';
    case 'provider':
      return 'Provider';
    default:
      return 'Member';
  }
}
