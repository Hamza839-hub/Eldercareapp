/** What accepting a request opens up, said before the person taps Accept. */
export function linkNote(mine: string | null | undefined, theirs: string): string {
  if (mine === 'senior') {
    return theirs === 'rider'
      ? 'Accepting adds this rider to your care team. They get your errands and emergency alerts, including where you are.'
      : 'Accepting adds them to your care team. They can see your health details, visits and location, and approve requests.';
  }
  if (mine === 'rider') return 'Accepting joins you to the care team as a rider, with their errands and emergency alerts.';
  return theirs === 'rider' ? 'Accepting adds this rider for the seniors you manage.' : 'Accepting joins you to their care team.';
}
