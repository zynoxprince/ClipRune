/** How long something still takes, as roughly as anybody can know it. */
export function describeTimeLeft(seconds: number): string {
  if (seconds < 50) return "less than a minute left";
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 90) return `about ${minutes} min left`;
  const rounded = Math.round(minutes / 5) * 5;
  const rest = rounded % 60;
  return `about ${Math.floor(rounded / 60)} h${rest ? ` ${rest} min` : ""} left`;
}

/** How many steps back the pace is measured, to follow a changing one. */
const RECENT_STEPS = 8;
/** The first steps include warming up and say little about the rest. */
const FIRST_STEPS = 2;

/** Estimates what is left of a job that goes in even steps. */
export function createTimeEstimate(total: number) {
  const moments: number[] = [];
  return {
    /** Call after every step; `now` is in milliseconds. */
    step(now: number): string | undefined {
      moments.push(now);
      const left = total - moments.length;
      const back = Math.min(RECENT_STEPS, moments.length - FIRST_STEPS);
      if (back < 1 || left < 1) return undefined;
      const spent = now - moments[moments.length - 1 - back];
      return describeTimeLeft(((spent / back) * left) / 1000);
    },
  };
}

/** Before this, an estimate says more about starting up than about the rest. */
const FIRST_SECONDS = 3;
const FIRST_SHARE = 0.03;

/** Estimates what is left of a job, starting now, from how much is done. */
export function followShare(now = () => performance.now()) {
  let started = now();
  let last = 0;
  return (share: number): string | undefined => {
    // Something did not work out, and begins anew in another way.
    if (share < last) started = now();
    last = share;
    const spent = (now() - started) / 1000;
    if (spent < FIRST_SECONDS || !(share >= FIRST_SHARE && share < 1)) return;
    return describeTimeLeft(spent / share - spent);
  };
}

/** How far something is. */
export type Progress = {
  /** From 0 to 1. */
  share: number;
  /** How long the rest takes, once that can be told. */
  left?: string;
};
/** Adds the time that is left to all reports about a job that starts now. */
export function withTimeLeft(
  report: (progress: Progress) => void,
): (share: number) => void {
  const timeLeft = followShare();
  return (share) => report({ share, left: timeLeft(share) });
}
/** Such as “42% · about 3 min left”. */
export const describeProgress = ({ share, left }: Progress) =>
  `${Math.round(share * 100)}%${left ? ` · ${left}` : ""}`;
