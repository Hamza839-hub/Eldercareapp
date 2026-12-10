/** State machines from sections 8 of the system blueprint. */

export const CONCIERGE_STATES = [
  'IDLE',
  'DRAFT_PENDING_APPROVAL',
  'HOLD_AUTHORIZED',
  'RIDER_ASSIGNED',
  'FULFILLMENT_IN_PROGRESS',
  'RECEIPT_PENDING_VERIFY',
  'PAYMENT_CAPTURING',
  'CLOSED_COMPLETED',
  'CANCELED_REFUNDED',
] as const;

export type ConciergeState = (typeof CONCIERGE_STATES)[number];

export interface Transition<S extends string> {
  event: string;
  next: S;
  action: string;
}

export const CONCIERGE_TRANSITIONS: Record<
  ConciergeState,
  Transition<ConciergeState>[]
> = {
  IDLE: [
    {
      event: 'CREATE_REQUEST',
      next: 'DRAFT_PENDING_APPROVAL',
      action: 'Parse voice/photo/task and estimate total.',
    },
  ],
  DRAFT_PENDING_APPROVAL: [
    {
      event: 'PAYER_APPROVE',
      next: 'HOLD_AUTHORIZED',
      action: 'Issue Stripe manual-capture hold.',
    },
  ],
  HOLD_AUTHORIZED: [
    {
      event: 'DISPATCH_RIDER',
      next: 'RIDER_ASSIGNED',
      action: 'Find nearest cleared rider and assign.',
    },
  ],
  RIDER_ASSIGNED: [
    {
      event: 'RIDER_ARRIVE_STORE',
      next: 'FULFILLMENT_IN_PROGRESS',
      action: 'Stream live GPS on /tracking.',
    },
  ],
  FULFILLMENT_IN_PROGRESS: [
    {
      event: 'UPLOAD_RECEIPT_OCR',
      next: 'RECEIPT_PENDING_VERIFY',
      action: 'Extract receipt total via OCR engine.',
    },
  ],
  RECEIPT_PENDING_VERIFY: [
    {
      event: 'SAFE_ENTRY_PIN_VERIFIED',
      next: 'PAYMENT_CAPTURING',
      action: 'Validate the 4-digit Safe-Entry PIN.',
    },
  ],
  PAYMENT_CAPTURING: [
    {
      event: 'STRIPE_CAPTURE_SUCCESS',
      next: 'CLOSED_COMPLETED',
      action: 'Capture exact sum, release excess and archive.',
    },
  ],
  CLOSED_COMPLETED: [],
  CANCELED_REFUNDED: [],
};

export const SOS_STATES = [
  'NORMAL_MONITORING',
  'ACTIVE_SOS_TRIGGERED',
  'PASSIVE_DRIFT_WARNING',
  'ESCALATED_SOS_ALARM',
  'FIELD_CHECK_IN_PROGRESS',
  'RESOLVED_SAFE',
  'EMERGENCY_SERVICES_SENT',
  'ARCHIVED_AUDIT',
] as const;

export type SosState = (typeof SOS_STATES)[number];

export const SOS_TRANSITIONS: Record<SosState, Transition<SosState>[]> = {
  NORMAL_MONITORING: [
    {
      event: 'SOS_BUTTON_PRESS',
      next: 'ACTIVE_SOS_TRIGGERED',
      action: 'Sound War Room siren and send DND-override push.',
    },
    {
      event: 'ROUTINE_DRIFT_TIMEOUT',
      next: 'PASSIVE_DRIFT_WARNING',
      action: 'Send a soft check-in to senior and family.',
    },
  ],
  ACTIVE_SOS_TRIGGERED: [
    {
      event: 'WELFARE_RIDER_DISPATCHED',
      next: 'FIELD_CHECK_IN_PROGRESS',
      action: 'Alert the nearest cleared rider directly from the senior SOS tap.',
    },
    {
      event: 'ESCALATE',
      next: 'ESCALATED_SOS_ALARM',
      action: 'Start Twilio voice cascade and render ER card.',
    },
  ],
  PASSIVE_DRIFT_WARNING: [
    {
      event: 'WELFARE_RIDER_DISPATCHED',
      next: 'FIELD_CHECK_IN_PROGRESS',
      action: 'Alert the nearest cleared rider for an illness or routine check.',
    },
    {
      event: 'BATTERY_EXHAUSTION_15MIN',
      next: 'ESCALATED_SOS_ALARM',
      action: 'Start Twilio voice cascade and alert War Room.',
    },
  ],
  ESCALATED_SOS_ALARM: [
    {
      event: 'WELFARE_RIDER_DISPATCHED',
      next: 'FIELD_CHECK_IN_PROGRESS',
      action: 'Route the nearest cleared rider for a doorstep check.',
    },
  ],
  FIELD_CHECK_IN_PROGRESS: [
    {
      event: 'RIDER_CONFIRMS_SAFETY',
      next: 'RESOLVED_SAFE',
      action: 'Clear the alarm and notify caregivers.',
    },
    {
      event: 'ESCALATE_911',
      next: 'EMERGENCY_SERVICES_SENT',
      action: 'Relay GPS and medical profile to EMS/911.',
    },
  ],
  RESOLVED_SAFE: [
    {
      event: 'SUPERVISOR_CLOSE_INCIDENT',
      next: 'ARCHIVED_AUDIT',
      action: 'Lock the incident log and archive in Care Vault.',
    },
  ],
  EMERGENCY_SERVICES_SENT: [],
  ARCHIVED_AUDIT: [],
};

export function nextState<S extends string>(
  transitions: Record<S, Transition<S>[]>,
  current: S,
  event: string,
): S | undefined {
  return transitions[current]?.find((item) => item.event === event)?.next;
}
