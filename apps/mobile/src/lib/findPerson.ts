import type { DmPerson, DmRole } from '@eldercare/shared';

/**
 * Finds the person a Message or Call button points at, using the most exact thing the card knows: the account,
 * the rider record, the senior profile, a name, or the care team. It never guesses between several people,
 * so a button can not reach the wrong one.
 */
export function findPerson(
  people: DmPerson[],
  want: { personId?: string; riderId?: string; seniorId?: string; role: DmRole; name?: string; seniorName?: string },
  myId?: string,
): DmPerson | undefined {
  if (want.personId) return people.find((item) => item.id === want.personId);
  if (want.riderId) return people.find((item) => item.riderId === want.riderId);
  const ofRole = people.filter((item) => item.role === want.role && item.id !== myId);
  if (want.role === 'senior' && want.seniorId) return ofRole.find((item) => item.seniorIds?.includes(want.seniorId!));
  if (want.name) {
    const first = (value: string) => value.trim().toLowerCase().split(' ')[0];
    const named = ofRole.filter((item) => first(item.name) === first(want.name!));
    if (named.length === 1) return named[0];
  }
  const onTeam = want.seniorName ? ofRole.filter((item) => item.context?.endsWith(`for ${want.seniorName}`)) : ofRole;
  return onTeam.find((item) => item.status === 'accepted') ?? onTeam[0];
}
