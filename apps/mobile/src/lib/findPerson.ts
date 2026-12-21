import type { DmPerson, DmRole } from '@eldercare/shared';

/**
 * Finds the care-team member a Message or Call button points at. Give personId when the account id is known;
 * otherwise match by role (and first name, and the senior they care for).
 */
export function findPerson(people: DmPerson[], want: { personId?: string; role: DmRole; name?: string; seniorName?: string }, myId?: string): DmPerson | undefined {
  const first = (value: string) => value.trim().toLowerCase().split(' ')[0];
  let found = want.personId ? people.find((item) => item.id === want.personId) : undefined;
  if (!found && want.name) found = people.find((item) => item.role === want.role && first(item.name) === first(want.name!));
  if (!found) {
    const ofRole = people.filter((item) => item.role === want.role && item.id !== myId);
    found = (want.seniorName ? ofRole.find((item) => item.context?.includes(want.seniorName!)) : undefined) ?? ofRole[0];
  }
  return found;
}
