/**
 * Rank a territory label within one snapshot.
 *
 * Some imported world snapshots do not identify a main polity at all. In that
 * case, promote the largest labels by one tier so low-density and low-zoom
 * views still show a useful set of polity names.
 */
export function territoryLabelRank(isMain: boolean | undefined, index: number, hasMain: boolean): number {
  if (isMain) return 0;
  const rank = index < 6 ? 1 : index < 14 ? 2 : index < 30 ? 3 : 4;
  return hasMain ? rank : rank - 1;
}
