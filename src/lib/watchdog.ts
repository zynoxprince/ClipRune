/** A timer that goes off this many milliseconds late says the page slept. */
const LATE = 2_000;

/**
 * Notices when work that reports again and again has gone silent. Browsers
 * freeze hidden tabs, and computers sleep. Afterwards a timer can go off before
 * the work had any chance to go on, so then it gets the same time once more.
 */
export function createWatchdog(onSilence: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = (milliseconds: number, forgiving: boolean) => {
    clearTimeout(timer);
    const since = performance.now();
    timer = setTimeout(() => {
      const late = performance.now() - since > milliseconds + LATE;
      if (late && forgiving) wait(milliseconds, false);
      else onSilence();
    }, milliseconds);
  };
  return {
    /** There is news, and more has to follow within this time. */
    expect: (milliseconds: number) => wait(milliseconds, true),
    stop: () => clearTimeout(timer),
  };
}
