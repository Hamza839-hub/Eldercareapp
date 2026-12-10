import type { Role } from './types';

export type PermissionKey =
  | 'manageBilling'
  | 'authorizeSpending'
  | 'requestServices'
  | 'logCare'
  | 'viewCare'
  | 'triggerSos';

export interface Permission {
  key: PermissionKey;
  label: string;
  payer: boolean;
  approver: boolean;
  viewer: boolean;
  caregiver: boolean;
}

/** RBAC matrix from section 4 of the system blueprint. */
export const PERMISSIONS: Permission[] = [
  {
    key: 'manageBilling',
    label: 'Manage billing, cards & monthly caps',
    payer: true,
    approver: false,
    viewer: false,
    caregiver: false,
  },
  {
    key: 'authorizeSpending',
    label: 'Authorize concierge spending holds',
    payer: true,
    approver: true,
    viewer: false,
    caregiver: false,
  },
  {
    key: 'requestServices',
    label: 'Request errands, rides & bill settlements',
    payer: true,
    approver: true,
    viewer: false,
    caregiver: true,
  },
  {
    key: 'logCare',
    label: 'Log vitals, medications & vault documents',
    payer: true,
    approver: true,
    viewer: false,
    caregiver: true,
  },
  {
    key: 'viewCare',
    label: 'View health trends, activity feed & live map',
    payer: true,
    approver: true,
    viewer: true,
    caregiver: true,
  },
  {
    key: 'triggerSos',
    label: 'Trigger manual emergency SOS',
    payer: true,
    approver: true,
    viewer: true,
    caregiver: true,
  },
];

type RoleColumn = 'payer' | 'approver' | 'viewer' | 'caregiver';

function normalizedRole(role: Role): RoleColumn {
  if (role === 'senior' || role === 'rider' || role === 'admin') return 'viewer';
  return role;
}

export function can(role: Role, permission: PermissionKey): boolean {
  const permissionRow = PERMISSIONS.find((item) => item.key === permission);
  return permissionRow ? permissionRow[normalizedRole(role)] : false;
}
