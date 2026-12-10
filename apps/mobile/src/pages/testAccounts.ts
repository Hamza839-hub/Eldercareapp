/**
 * Seed accounts for local testing. Mirrors apps/server/seed/seed.json and the web app.
 * The sign-in screen shows these as one-tap buttons in development builds only (__DEV__).
 */
export interface TestAccount {
  label: string;
  email: string;
  password: string;
}

/** The roles the mobile app serves: caregiver, senior and rider. */
export const TEST_ACCOUNTS: TestAccount[] = [
  { label: 'Caregiver (Daniel)', email: 'primary@eldercare.test', password: 'Primary-2026!' },
  { label: 'Senior (Margaret)', email: 'senior@eldercare.test', password: 'Senior-2026!' },
  { label: 'Rider', email: 'rider@eldercare.test', password: 'Rider-2026!' },
  { label: 'Caregiver (Harold)', email: 'primary2@eldercare.test', password: 'Primary2-2026!' },
  { label: 'Senior (Harold)', email: 'senior2@eldercare.test', password: 'Senior2-2026!' },
];
