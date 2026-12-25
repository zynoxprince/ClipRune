import type { CutoutState } from "./cutout-player";
import type { CutPicture } from "./cutout-protocol";

/** What the preview knows about people, for others who show the same video. */
export type CutoutNews = CutoutState & {
  /** Gives it another chance, after a problem. */
  retry?: () => void;
  /** What is seen while nothing plays, and only for as long as it is. */
  resting?: CutPicture & { video: HTMLVideoElement };
};
export const NO_NEWS: CutoutNews = { isLoading: false };

let news = NO_NEWS;
const listeners = new Set<() => void>();

export const cutoutNews = () => news;
export function onCutoutNews(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
/** Tells why nobody can be found, once for every time that this happens. */
export function onCutoutProblem(
  tell: (problem: string, retry?: () => void) => void,
): () => void {
  let last = news.problem;
  return onCutoutNews(() => {
    const { problem, retry } = news;
    if (problem && problem !== last) tell(problem, retry);
    last = problem;
  });
}
export function tellCutoutNews(next: Partial<CutoutNews>) {
  const isOld = (Object.keys(next) as (keyof CutoutNews)[]).every(
    (key) => news[key] === next[key],
  );
  if (isOld) return;
  news = { ...news, ...next };
  for (const listener of [...listeners]) listener();
}
/** The preview shows this now, and stays there. */
export function tellResting(
  video: HTMLVideoElement,
  cut: CutPicture | undefined,
) {
  if (news.resting?.cutout === cut?.cutout) return;
  tellCutoutNews({ resting: cut && { ...cut, video } });
}
/** Nobody looks for people anymore. */
export function endCutoutNews() {
  if (news === NO_NEWS) return;
  news = NO_NEWS;
  for (const listener of [...listeners]) listener();
}

/**
 * The people in what a video shows, as long as it rests near this moment. What
 * was found out about another picture is gone by then.
 */
export function restingCut(
  { resting }: CutoutNews,
  video: HTMLVideoElement | null | undefined,
  time: number,
): CutPicture | undefined {
  if (!resting || resting.video !== video) return;
  const isThere = resting.cutout.mask.width > 0;
  const isNear = Math.abs(resting.pictureTime - time) < NEAR;
  return isThere && isNear ? resting : undefined;
}
/** Pictures begin up to this many seconds before the moment they are seen at. */
const NEAR = 0.25;
