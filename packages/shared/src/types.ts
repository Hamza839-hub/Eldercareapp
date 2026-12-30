/** Domain model shared by the mock API, web portals and mobile apps. */
import type { ConciergeState } from './state-machines';

export type Role =
  | 'payer'
  | 'approver'
  | 'viewer'
  | 'caregiver'
  | 'senior'
  | 'rider'
  | 'admin';

export type Portal = 'admin' | 'user' | 'senior' | 'rider';

export interface Contact {
  id: string;
  name: string;
  relation: string;
  phone: string;
  primary?: boolean;
}

export interface Senior {
  id: string;
  name: string;
  relation: string;
  initials: string;
  avatarColor: string;
  /** Custom profile picture (small image data URL), if one was added. */
  photo?: string;
  age: number;
  location: string;
  /** Phone battery percentage, or null until the phone reports it. */
  battery: number | null;
  lastSeen: string;
  bloodType: string;
  allergies: string[];
  physician: string;
  conditions: string[];
  emergencyContacts: Contact[];
  /** Riders on this senior's care team, assigned by an administrator. They see the profile and live location. */
  riderIds: string[];
  /** Latest GPS fix shared from the senior's phone. Absent until the phone has shared one. */
  position?: GeoPosition;
  /** Home geofence used for EVV check-in. Set by the primary caregiver. */
  home?: { lat: number; lng: number; radiusM: number };
}

/** A person's role inside one care circle. A user can hold different roles in different circles. */
export type CircleRole = 'primary' | 'approver' | 'active_caregiver' | 'family' | 'provider';

export interface Membership {
  id: string;
  seniorId: string;
  userId: string;
  circleRole: CircleRole;
  /** Priority 2 backup contact for SOS cascade. */
  isBackupSos: boolean;
  status: 'active' | 'revoked';
  createdAt: string;
}

export interface Shift {
  id: string;
  seniorId: string;
  caregiverUserId: string;
  scheduledStart: string;
  scheduledEnd: string;
  checkInAt?: string;
  checkInLat?: number;
  checkInLng?: number;
  checkOutAt?: string;
  handoffNotes?: string;
  status: 'scheduled' | 'on_duty' | 'completed';
}

export type TripType = 'ONE_WAY' | 'ROUND_TRIP' | 'WAIT_AND_RETURN';

export type TripStatus =
  | 'BOOKED'
  | 'RIDER_ASSIGNED'
  | 'ACCEPTED'
  | 'EN_ROUTE'
  | 'ARRIVED_PICKUP'
  | 'SENIOR_ONBOARD'
  | 'ARRIVED_FACILITY'
  | 'WAITING'
  | 'RETURN_TRIP'
  | 'COMPLETED'
  | 'CANCELLED';

export interface Trip {
  id: string;
  seniorId: string;
  bookedByUserId: string;
  riderId?: string;
  tripType: TripType;
  pickupAddress: string;
  dropoffAddress: string;
  mobilityFlags: string[];
  scheduledAt: string;
  status: TripStatus;
  /** 4-digit pickup PIN. The senior shares it with the rider; riders never see it before pickup. */
  pickupPin: string;
  pickupPinVerified: boolean;
  /** Set when the rider's position leaves the expected route by more than 10 minutes. */
  deviationFlag: boolean;
  handoffNote?: string;
  createdAt: string;
  timeline: TimelineEntry[];
}

export interface AuditEntry {
  id: string;
  at: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  seniorId?: string;
  detail?: string;
}

export interface ProviderSuggestion {
  id: string;
  seniorId: string;
  providerUserId: string;
  kind: 'dose_change' | 'prescription' | 'note';
  detail: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  decidedByUserId?: string;
  decidedAt?: string;
}

/** A GPS fix. `at` is an ISO timestamp from the device or server. */
export interface GeoPosition {
  lat: number;
  lng: number;
  accuracy?: number;
  at: string;
}

export type MedicationStatus = 'taken' | 'skipped' | 'missed' | 'pending';

export type MedicationForm =
  | 'Tablet'
  | 'Capsule'
  | 'Liquid'
  | 'Injection'
  | 'Drops'
  | 'Inhaler'
  | 'Patch'
  | 'Cream'
  | 'Spray'
  | 'Suppository'
  | 'Other';

export type MedicationLifecycle = 'active' | 'paused' | 'completed';

/** One stage of a dose that changes over time, for example 1 tablet for 3 days. */
export interface DoseStep {
  dose: string;
  days: number;
}

export interface DoseHistoryEntry {
  id: string;
  status: MedicationStatus;
  at: string;
}

export interface Medication {
  id: string;
  seniorId: string;
  name: string;
  dose: string;
  instructions: string;
  schedule: string;
  time: string;
  status: MedicationStatus;
  lastTaken?: string;
  /** Added from the app: details, lifecycle, reminder times, dose steps and history. */
  purpose?: string;
  form?: MedicationForm;
  strength?: string;
  lifecycle?: MedicationLifecycle;
  reminderTimes?: string[];
  doseSteps?: DoseStep[];
  history?: DoseHistoryEntry[];
}

export interface Doctor {
  id: string;
  seniorId: string;
  name: string;
  specialty: string;
  clinic: string;
  phone: string;
  note: string;
}

export type AppointmentStatus = 'upcoming' | 'completed';

export interface Appointment {
  id: string;
  seniorId: string;
  title: string;
  date: string;
  time: string;
  duration: string;
  prepNote: string;
  status: AppointmentStatus;
  relatedTaskId?: string;
}

export type VitalMetric = 'bloodPressure' | 'bloodSugar' | 'temperature' | 'mood' | 'weight';

export interface VitalPoint {
  id: string;
  seniorId: string;
  metric: VitalMetric;
  date: string;
  value: number;
  secondary?: number;
  unit: string;
}

export interface CareDocument {
  id: string;
  seniorId: string;
  name: string;
  /** File size as reported by the uploader, or null when none was given. */
  size: string | null;
  addedAt: string;
  critical: boolean;
  kind: 'pdf' | 'image';
  /** Set when the document is revoked. Revoked documents are hidden from every list but kept in the audit trail. */
  revokedAt?: string;
}

export type FeedCategory =
  | 'tasks'
  | 'appointments'
  | 'medications'
  | 'vitals'
  | 'rider'
  | 'sensors'
  | 'care-needs'
  | 'safety';

export interface FeedEntry {
  id: string;
  seniorId: string;
  category: FeedCategory;
  title: string;
  description: string;
  timestamp: string;
  actor: string;
}

export type TaskStatus = 'upcoming' | 'done' | 'archived';
export type TaskCategory = 'medical' | 'household' | 'errand';

export interface CareTask {
  id: string;
  seniorId: string;
  title: string;
  notes: string;
  dueDate: string;
  category: TaskCategory;
  status: TaskStatus;
  assignee?: string;
  delegated?: boolean;
}

/** The rider's bill for an order: the shop slip, what the items cost, the delivery fee, and how it was paid. */
export interface RequestBill {
  itemCost: number;
  deliveryFee: number;
  total: number;
  /** Photo of the shop or pharmacy receipt, as a small image data URL. */
  slip: string;
  submittedAt: string;
  method?: 'cod' | 'card';
  approvedAt?: string;
  approvedBy?: string;
  paidAt?: string;
  deliveredAt?: string;
  /** What the senior or caregiver says is wrong. The rider sends a corrected bill. */
  issue?: string;
}

export interface ConciergeRequest {
  /** The rider enters the real price and slip, and the senior or caregiver approves it. No price is set up front. */
  riderBills?: boolean;
  bill?: RequestBill;
  id: string;
  type: 'errand' | 'grocery' | 'bill' | 'ride';
  seniorId: string;
  title: string;
  description: string;
  estimatedAmount: number;
  receiptTotal?: number;
  capturedAmount?: number;
  status: ConciergeState;
  riderId?: string;
  /**
   * Who the senior asked when they made the request. A caregiver still approves and pays before anyone is
   * dispatched; a rider here is only the preferred rider, who the caregiver sees pre-selected.
   */
  sentTo?: { role: 'caregiver' | 'rider'; name: string; accountId?: string; riderId?: string };
  /** The rider has taken the job (they can also hand it back before they start). */
  riderAccepted?: boolean;
  /** Stars (1 to 5) the caregiver gave the rider after the job. */
  riderRating?: number;
  /** Minutes until the rider reaches the senior, set when they accept and kept up to date from their live position. */
  etaMinutes?: number;
  /** When the rider's phone came within a short walk of the senior. */
  arrivedAt?: string;
  /** The rider found a different price (item out of stock, bill differs). The caregiver approves or declines it. */
  priceChange?: { amount: number; note: string; status: 'pending' | 'approved' | 'declined' };
  /** 4-digit safe-entry PIN the senior shares with the rider. Riders never receive it. */
  safeEntryPin?: string;
  /** Set on orders the senior made by voice or text with the AI helper: the confirmed shopping list. */
  items?: Array<{ name: string; quantity: string; kind: 'grocery' | 'medicine' | 'task' }>;
  /** Set on a voice or text request that is not a shopping list (a ride, a repair, a visit): what it is and who the senior's words were routed to. */
  need?: { category: string; route: 'caregiver' | 'rider'; urgent: boolean };
  /** How it is paid. cod: the senior pays the rider in cash on delivery. family_card: a caregiver approves and pays by card first. */
  payment?: 'cod' | 'family_card' | 'card';
  /** The account that made the request. They may pay for it by card themselves. */
  createdBy?: string;
  /** A photo of the medicine box or prescription, so the rider brings the exact item (small image data URL). */
  prescriptionPhoto?: string;
  /** The rider currently asked to take the job, when they must answer by, and the riders who already passed or timed out. */
  offer?: { riderId: string; expiresAt: string; tried: string[] };
  createdAt: string;
  timeline: TimelineEntry[];
}

/** One message in a senior's care chat. A `pin` message carries the safe-entry PIN for one errand. */
export interface ChatMessage {
  id: string;
  seniorId: string;
  requestId?: string;
  senderId: string;
  senderName: string;
  senderRole: 'caregiver' | 'senior' | 'rider' | 'assistant';
  kind: 'text' | 'pin' | 'location';
  text: string;
  /** A receipt the rider attached to the order. */
  photo?: string;
  /** Set on a shared location: the point the sender pinned. */
  location?: { lat: number; lng: number };
  at: string;
}

/** One person on the live map: the senior, or a caregiver or rider who is sharing right now. */
export interface LivePerson {
  id: string;
  name: string;
  role: 'senior' | 'caregiver' | 'rider';
  lat: number;
  lng: number;
  accuracy?: number;
  at: string;
  /** Sharing ends at this time. Absent when the person shares until they stop. */
  until?: string;
}

/** A rider on the way to a senior, with the distance and arrival estimate worked out from their live position. */
export interface LiveTrip {
  requestId: string;
  title: string;
  riderId: string;
  riderName: string;
  rider: { lat: number; lng: number; at: string } | null;
  destination: { lat: number; lng: number; label: string } | null;
  distanceMeters: number | null;
  etaMinutes: number | null;
  arrived: boolean;
}

export interface LiveSnapshot {
  seniorId: string;
  people: LivePerson[];
  trips: LiveTrip[];
  /** The caller's own sharing state. */
  me: { sharing: boolean; until?: string };
  /** Whether the senior's own phone is sending a position, so the map can say why it is empty. */
  senior: { name: string; live: boolean; at?: string };
  at: string;
}

export interface TimelineEntry {
  state: string;
  at: string;
  note: string;
}

export type RiderStatus = 'online' | 'offline' | 'on_job';
export type ClearanceStatus = 'cleared' | 'pending' | 'revoked';

export interface Rider {
  id: string;
  /** How many ratings make up `rating`. Seeded riders count each finished job. */
  ratingCount?: number;
  name: string;
  initials: string;
  /** Custom profile picture (small image data URL), if one was added. */
  photo?: string;
  phone: string;
  status: RiderStatus;
  clearanceLimit: number;
  clearanceStatus: ClearanceStatus;
  rating: number;
  jobsCompleted: number;
  lat: number;
  lng: number;
  /** ISO time of the last GPS fix the rider's phone sent. */
  locationUpdatedAt?: string;
}

export type SosStatus =
  | 'ACTIVE_SOS_TRIGGERED'
  | 'PASSIVE_DRIFT_WARNING'
  | 'ESCALATED_SOS_ALARM'
  | 'FIELD_CHECK_IN_PROGRESS'
  | 'RESOLVED_SAFE'
  | 'EMERGENCY_SERVICES_SENT'
  | 'ARCHIVED_AUDIT';

export type SosRiderStage = 'alerted' | 'en_route' | 'on_site';

export interface SosIncident {
  id: string;
  seniorId: string;
  type: 'active' | 'passive';
  reason?: string;
  status: SosStatus;
  triggeredAt: string;
  location: string;
  resolvedAt?: string;
  /** Nearest cleared rider assigned directly from the senior's SOS tap. */
  riderId?: string;
  riderName?: string;
  riderStatus?: SosRiderStage;
  etaMinutes?: number;
  distanceKm?: number;
  timeline: TimelineEntry[];
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: 'dispatcher' | 'sos-supervisor' | 'fleet-manager' | 'finance';
  department: string;
}

/** Automatic sensor readings from the elderly-care monitoring template. */
export type SensorEventKind =
  | 'first-motion'
  | 'wake-up'
  | 'phone-off'
  | 'screen-on'
  | 'left-home'
  | 'returned-home'
  | 'medicine-late'
  | 'medicine-taken'
  | 'charging-stopped'
  | 'charging-started'
  | 'call'
  | 'panic'
  | 'hospital';

export interface SensorEvent {
  id: string;
  seniorId: string;
  kind: SensorEventKind;
  title: string;
  detail: string;
  at: string;
  date: string;
  priority: 'info' | 'warning' | 'critical';
  icon: string;
}

/** Location of a consenting family member on the private family map. */
export interface FamilyLocation {
  id: string;
  name: string;
  relation: string;
  place: string;
  lat: number;
  lng: number;
  x: number;
  y: number;
  lastSeen: string;
  sharing: boolean;
  color: string;
}

/** A tap on the feelings / care-needs icon board, shared with the care circle. */
export interface CareNeedMessage {
  id: string;
  seniorId: string;
  emoji: string;
  label: string;
  category: string;
  note?: string;
  at: string;
  sender: string;
  sharedWithFamily: boolean;
}

/** A daily health reminder with an explicit confirmation. */
export interface DailyReminder {
  id: string;
  seniorId: string;
  title: string;
  detail: string;
  time: string;
  date: string;
  confirmedAt?: string;
}

export interface AppState {
  seniors: Senior[];
  medications: Medication[];
  doctors: Doctor[];
  appointments: Appointment[];
  vitals: VitalPoint[];
  documents: CareDocument[];
  feed: FeedEntry[];
  tasks: CareTask[];
  requests: ConciergeRequest[];
  riders: Rider[];
  incidents: SosIncident[];
  adminUsers: AdminUser[];
  sensorEvents: SensorEvent[];
  familyLocations: FamilyLocation[];
  careMessages: CareNeedMessage[];
  reminders: DailyReminder[];
}

/** The three roles that can message each other directly. */
export type DmRole = 'caregiver' | 'senior' | 'rider';

/**
 * One connection between two people. A single table serves every role pair (caregiver and senior,
 * caregiver and rider, senior and rider), so no pair needs its own logic.
 */
export interface DmConnection {
  /** Seniors this connection has already been linked to, and the ones where that added someone to the team. */
  linked?: string[];
  added?: string[];
  id: string;
  senderId: string;
  senderRole: DmRole;
  receiverId: string;
  receiverRole: DmRole;
  /** pending: waiting for the receiver. accepted: chat is open. declined: hidden from the receiver, shown to the sender as still pending. blocked: no messages either way. */
  status: 'pending' | 'accepted' | 'declined' | 'blocked';
  /** Who blocked, when status is blocked. */
  blockedBy?: string;
  /** Accepted automatically because the two have an active booking together. */
  auto?: boolean;
  createdAt: string;
  respondedAt?: string;
}

/** One direct message inside a connection. The first message travels with the request. */
export interface DirectMessage {
  id: string;
  connectionId: string;
  senderId: string;
  text: string;
  at: string;
  deliveredAt?: string;
  readAt?: string;
}

/** A person the signed-in account may start a chat with: someone on the same care team. */
export interface DmPerson {
  id: string;
  name: string;
  role: DmRole;
  photo?: string;
  /** The senior this person is linked to, for context such as "Caregiver for Margaret". */
  context?: string;
  /** The existing connection with this person, if any. */
  connectionId?: string;
  status?: DmConnection['status'];
  /** Who asked, when there is a connection. */
  direction?: 'incoming' | 'outgoing';
  online: boolean;
  /** City or area the person typed for themselves. */
  city?: string;
  /** Rider accounts: the fleet record, so job cards can find their chat. */
  riderId?: string;
  /** Senior accounts: the profiles this login belongs to. */
  seniorIds?: string[];
  /** Riders only: whether an administrator has cleared them. */
  riderCleared?: boolean;
  /** On the care team or connected, so calls are allowed. */
  canCall?: boolean;
  /** Set for a senior looking at a caregiver. */
  onMyCareTeam?: boolean;
}

/** One row of the chat list or the requests inbox. */
export interface DmThread {
  connectionId: string;
  status: DmConnection['status'];
  /** incoming: the other person asked you. outgoing: you asked them. */
  direction: 'incoming' | 'outgoing';
  other: { id: string; name: string; role: DmRole; online: boolean; photo?: string };
  lastMessage?: { text: string; at: string; fromMe: boolean };
  unread: number;
  auto?: boolean;
  /** When the request was sent or answered; orders chats that have no messages yet. */
  since: string;
}
