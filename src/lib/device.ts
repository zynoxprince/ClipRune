/** Less than this many gigabytes are soon used up by everything else. */
const ENOUGH_MEMORY = 4;
/** Phones, tablets, and computers with little memory. */
export function isSmallDevice(): boolean {
  // Only some browsers tell how much memory there is, in rough steps.
  const { deviceMemory = Infinity } = navigator as { deviceMemory?: number };
  const { userAgent, maxTouchPoints } = navigator;
  return (
    deviceMemory <= ENOUGH_MEMORY ||
    /Android|iPhone|iPad|iPod|Mobile/.test(userAgent) ||
    // An iPad says that it is a Mac, but no Mac has a touch screen.
    (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
  );
}
