/** Which child of the family this is (BR-07), on the day the invoice is calculated. */
export interface FamilyChild {
  readonly id: string;
  readonly enrolledOn: Date;
  readonly dateOfBirth: Date;
  readonly primaryGuardians: readonly string[];
}

const firstCame = (a: FamilyChild, b: FamilyChild): number =>
  a.enrolledOn.getTime() - b.enrolledOn.getTime() ||
  a.dateOfBirth.getTime() - b.dateOfBirth.getTime() ||
  (a.id < b.id ? -1 : 1);

/**
 * Give it every child who is in care during the cycle, of all branches. Children are a family
 * when they share a primary guardian, and they count from the first who enrolled. A child with
 * two guardians gets the better of the two places.
 */
export function siblingRanks(children: readonly FamilyChild[]): ReadonlyMap<string, number> {
  const seen = new Map<string, number>();
  const ranks = new Map<string, number>();
  for (const child of [...children].sort(firstCame)) {
    let rank = 1;
    for (const guardian of new Set(child.primaryGuardians)) {
      const place = (seen.get(guardian) ?? 0) + 1;
      seen.set(guardian, place);
      rank = Math.max(rank, place);
    }
    ranks.set(child.id, rank);
  }
  return ranks;
}
