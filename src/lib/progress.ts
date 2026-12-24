/** Nobody sees smaller steps, and each of them draws a part of the page anew. */
const STEP = 0.002;

/** Passes on how much of something is done, where that says anything new. */
export function inSteps(
  report: (share: number) => void,
): (share: number) => void {
  let last: number | undefined;
  return (share) => {
    const isSmall = last !== undefined && Math.abs(share - last) < STEP;
    if (share === last || (isSmall && share < 1)) return;
    last = share;
    report(share);
  };
}
