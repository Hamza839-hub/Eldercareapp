import type { AppState } from './types';

/**
 * The starting state of a new database: no people, records, riders or requests.
 * Everything is created by users (registration, senior profiles, medicines, requests and so on).
 */
export function emptyState(): AppState {
  return {
    seniors: [],
    medications: [],
    doctors: [],
    appointments: [],
    vitals: [],
    documents: [],
    feed: [],
    tasks: [],
    requests: [],
    riders: [],
    incidents: [],
    adminUsers: [],
    sensorEvents: [],
    familyLocations: [],
    careMessages: [],
    reminders: [],
  };
}
