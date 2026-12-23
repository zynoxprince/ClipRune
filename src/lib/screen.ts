import { LOOKS_PER_SECOND, timeOfLook, type Stretch } from "./face-scan";
import type { LookProgress } from "./look-protocol";
import type { ScreenLook, Watched } from "./screen-changes";
import { findChanges, type SeenScreen } from "./screen-job";
import { joined, piecesOf, stretchesFor, unseen } from "./sights";

type Range = { start: number; end: number };
/** What a clip shows of a video, one part after the other. */
type Parts = readonly Range[];
export type Screen = ReturnType<typeof screenIn>;

/** A minute. What was seen is kept, piece by piece. */
const PIECE_LOOKS = 300;

/**
 * Finds out what changes in a picture, like that of a recorded screen, and
 * remembers it.
 */
export function screenIn({
  source,
  width,
  height,
  duration,
  cameraAt = 1,
}: {
  source: Blob;
  width: number;
  height: number;
  duration: number;
  /** Where the picture of a camera next to it begins, if there is one. */
  cameraAt?: number;
}) {
  let seen: Stretch[] = [];
  const looks = new Map<number, ScreenLook>();
  /** What is different after a part that a clip leaves out. */
  const jumps = new Map<string, ScreenLook["changed"]>();
  const remember = ({ first, last, jump, looks: found }: SeenScreen) => {
    if (jump) {
      jumps.set(nameOf({ first, last }), found[1]?.changed ?? []);
      return;
    }
    for (const look of found) {
      // The first look of a piece has nothing to compare with, but it is also
      // the last one of the piece before.
      const known = looks.get(look.time);
      if (!known?.changed.length) looks.set(look.time, look);
    }
    seen = joined([...seen, { first, last }]);
  };
  const missing = (clips: readonly Parts[]): Watched[] => [
    ...piecesOf(
      unseen(stretchesFor(clips.flat(), duration), seen),
      PIECE_LOOKS,
    ),
    ...new Map(
      clips
        .flatMap(jumpsIn)
        .map((jump) => [nameOf(jump), { ...jump, jump: true }] as const)
        .filter(([name]) => !jumps.has(name)),
    ).values(),
  ];
  return {
    /** Whether all of these clips have been looked at. */
    knows: (clips: readonly Parts[]) => !missing(clips).length,
    /** Looks at whatever is not known yet. What it sees stays, even if stopped. */
    async look(
      clips: readonly Parts[],
      options: {
        signal: AbortSignal;
        onProgress?: (progress: LookProgress) => void;
      },
    ) {
      const stretches = missing(clips);
      if (!stretches.length) return;
      const screen = Math.floor(width * cameraAt);
      await findChanges(
        { source, width, height, screen, stretches },
        { ...options, onSeen: remember },
      );
    },
    /** What is different at every look at a clip, compared to the one before. */
    changes: (parts: Parts): ScreenLook[] =>
      looksIn(parts).flatMap(({ first, last }, index, all) => {
        const found: ScreenLook[] = [];
        for (let look = first; look <= last; look++) {
          const known = looks.get(timeOfLook(look));
          if (known) found.push(known);
        }
        const changed =
          index && jumps.get(nameOf(jumpBetween(all[index - 1], all[index])));
        if (found.length && changed) found[0] = { ...found[0], changed };
        return found;
      }),
  };
}

/** Not even rounding makes a look out of this, in looks. */
const CRUMB = 1e-6;
/** The looks inside of each part, if it is not too short for any. */
const looksIn = (parts: Parts): Stretch[] =>
  parts
    .map(({ start, end }) => ({
      first: Math.ceil(start * LOOKS_PER_SECOND - CRUMB),
      last: Math.floor(end * LOOKS_PER_SECOND + CRUMB),
    }))
    .filter(({ first, last }) => last >= first);
/** From the last look at a part to the first one at the next. */
const jumpBetween = (before: Stretch, next: Stretch): Stretch => ({
  first: before.last,
  last: next.first,
});
const jumpsIn = (parts: Parts): Stretch[] =>
  looksIn(parts).flatMap((part, index, all) =>
    index ? [jumpBetween(all[index - 1], part)] : [],
  );
const nameOf = ({ first, last }: Stretch) => `${first}-${last}`;
