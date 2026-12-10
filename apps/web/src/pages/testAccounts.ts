/**
 * Seed accounts for local testing. Mirrors apps/server/seed/seed.json.
 * The sign-in page shows these as one-click buttons in development builds only.
 */
export interface TestAccount {
  label: string;
  email: string;
  password: string;
}

export const ALL_TEST_ACCOUNTS: TestAccount[] = [
  { label: 'Admin', email: 'admin@eldercare.test', password: 'Admin-2026!' },
  { label: 'Primary caregiver', email: 'primary@eldercare.test', password: 'Primary-2026!' },
  { label: 'Approver', email: 'approver@eldercare.test', password: 'Approver-2026!' },
  { label: 'Active caregiver', email: 'caregiver@eldercare.test', password: 'Caregiver-2026!' },
  { label: 'Family observer', email: 'family@eldercare.test', password: 'Family-2026!' },
  { label: 'Healthcare provider', email: 'provider@eldercare.test', password: 'Provider-2026!' },
  { label: 'Senior', email: 'senior@eldercare.test', password: 'Senior-2026!' },
  { label: 'Medical rider', email: 'rider@eldercare.test', password: 'Rider-2026!' },
  { label: 'Primary caregiver (Harold)', email: 'primary2@eldercare.test', password: 'Primary2-2026!' },
  { label: 'Active caregiver (Harold)', email: 'caregiver2@eldercare.test', password: 'Caregiver2-2026!' },
  { label: 'Senior (Harold)', email: 'senior2@eldercare.test', password: 'Senior2-2026!' },
  { label: 'Medical rider 2', email: 'rider2@eldercare.test', password: 'Rider2-2026!' },
];

/** The roles in use: administrator, caregiver, senior and rider. */
export const TEST_ACCOUNTS: TestAccount[] = [
  { label: 'Admin', email: 'admin@eldercare.test', password: 'Admin-2026!' },
  { label: 'Caregiver (Daniel)', email: 'primary@eldercare.test', password: 'Primary-2026!' },
  { label: 'Senior (Margaret)', email: 'senior@eldercare.test', password: 'Senior-2026!' },
  { label: 'Rider', email: 'rider@eldercare.test', password: 'Rider-2026!' },
  { label: 'Caregiver (Harold)', email: 'primary2@eldercare.test', password: 'Primary2-2026!' },
  { label: 'Senior (Harold)', email: 'senior2@eldercare.test', password: 'Senior2-2026!' },
];
