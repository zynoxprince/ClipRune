/** Movements that were planned here, and not changed by hand since. */
const planned = new WeakSet<readonly object[]>();

export const markPlanned = (track: readonly object[]) =>
  void planned.add(track);
export const isPlanned = (track: readonly object[] | undefined): boolean =>
  !!track && planned.has(track);
/** The same movement for another shape or zoom is nothing made by hand. */
export function movedAlong<T extends object>(
  track: readonly T[],
  move: (track: readonly T[]) => T[],
): T[] {
  const moved = move(track);
  if (planned.has(track)) planned.add(moved);
  return moved;
}
