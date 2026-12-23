import { timeOfLook } from "./face-scan";
import { lookThrough, type LookOptions } from "./look-job";
import {
  COLUMNS,
  looksOf,
  ROWS,
  type ScreenLook,
  type Watched,
} from "./screen-changes";

/** What to look at: the left part of a video, with a screen in it. */
export type ScreenInput = {
  source: Blob;
  width: number;
  height: number;
  /** How wide the screen is, in pixels of the video. */
  screen: number;
  stretches: Watched[];
};
export type SeenScreen = Watched & { looks: ScreenLook[] };

/** Finds out what changes on a screen, and where. */
export const findChanges = (
  input: ScreenInput,
  options: LookOptions<SeenScreen>,
): Promise<void> =>
  lookThrough(
    input,
    {
      total: input.stretches.flatMap(looksOf).length,
      start: () =>
        new Worker(new URL("../workers/screen-changes.ts", import.meta.url), {
          type: "module",
          name: "cliprune-screen-changes",
        }),
      problemWith: (seen, index) =>
        isSeen(seen, input.stretches[index]) ? undefined : UNREADABLE,
      says: {
        unsupported:
          "This browser cannot look through videos. Switch the views by hand instead.",
        silent:
          "Looking through the screen stopped responding. Try again, or switch the views by hand.",
        broken:
          "The search for what happens on the screen could not load. Try again, or switch the views by hand.",
        unreadable: UNREADABLE,
      },
    },
    options,
  );
const UNREADABLE = "What happens on this screen could not be read.";

const isField = (field: number) =>
  Number.isInteger(field) && field >= 0 && field < COLUMNS * ROWS;
const isSeen = (
  { first, last, jump, looks }: SeenScreen,
  asked: Watched | undefined,
): boolean =>
  first === asked?.first &&
  last === asked.last &&
  jump === asked.jump &&
  looks.every(
    ({ time, changed }, index) =>
      time >= timeOfLook(first) &&
      time <= timeOfLook(last) &&
      (!index || time > looks[index - 1].time) &&
      changed.every(isField),
  );
