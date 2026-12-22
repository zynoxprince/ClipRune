import type { Sight } from "./face-framing";
import { findFaces, type FaceFramingProgress } from "./face-framing-job";
import { looksIn, type SeenStretch, type Stretch } from "./face-scan";
import type { Look } from "./face-tracks";
import { joined, piecesOf, sightsIn, stretchesFor, unseen } from "./sights";

type Range = { start: number; end: number };
export type People = ReturnType<typeof peopleIn>;

/** Half a minute. What was seen is kept, piece by piece. */
const PIECE_LOOKS = 150;
/** Each worker loads its own models, which takes as long as some looks. */
const WORTH_A_WORKER = 100;
const MAX_WORKERS = 3;
/** One worker keeps more than one core busy, and others have work to do too. */
const CORES_PER_WORKER = 4;

/** Finds the people in a video, and remembers where they are to be seen. */
export function peopleIn({
  source,
  width,
  height,
  duration,
}: {
  source: Blob;
  width: number;
  height: number;
  duration: number;
}) {
  let seen: Stretch[] = [];
  const looks = new Map<number, Look>();
  const cuts = new Set<number>();
  const remember = (stretch: SeenStretch) => {
    for (const look of stretch.looks) looks.set(look.time, look);
    for (const cut of stretch.cuts) cuts.add(cut);
    seen = joined([...seen, { first: stretch.first, last: stretch.last }]);
  };
  const missing = (ranges: readonly Range[]) =>
    unseen(stretchesFor(ranges, duration), seen);

  async function lookWith(
    workers: number,
    stretches: readonly Stretch[],
    { signal, onProgress }: LookOptions,
  ) {
    const pieces = piecesOf(stretches, PIECE_LOOKS);
    const shares = Array.from({ length: workers }, (_, worker) =>
      pieces.filter((_, index) => index % workers === worker),
    ).filter((share) => share.length);
    const all = shares.map((share): FaceFramingProgress => ({
      stage: "loading",
      done: 0,
      total: looksIn(share),
    }));
    const sum = (key: "done" | "total") =>
      all.reduce((total, progress) => total + progress[key], 0);
    // If one of them fails, the others stop as well.
    const together = new AbortController();
    try {
      await Promise.all(
        shares.map((stretches, index) =>
          findFaces(
            { source, width, height, stretches },
            {
              signal: AbortSignal.any([signal, together.signal]),
              onSeen: remember,
              onProgress(progress) {
                all[index] = progress;
                const loaded = all.some(({ stage }) => stage === "looking");
                onProgress?.({
                  stage: loaded ? "looking" : "loading",
                  done: sum("done"),
                  total: sum("total"),
                });
              },
            },
          ),
        ),
      );
    } finally {
      together.abort();
    }
  }

  return {
    /** Whether all of these ranges have been looked at. */
    knows: (ranges: readonly Range[]) => !missing(ranges).length,
    /** Looks at whatever is not known yet. What it sees stays, even if stopped. */
    async look(ranges: readonly Range[], options: LookOptions) {
      const stretches = missing(ranges);
      if (!stretches.length) return;
      const workers = workersFor(looksIn(stretches));
      try {
        await lookWith(workers, stretches, options);
      } catch (error) {
        if (workers === 1 || options.signal.aborted) throw error;
        // There may not be enough memory for several of them.
        await lookWith(1, missing(ranges), options);
      }
    },
    sights: (ranges: readonly Range[]): Sight[] =>
      sightsIn(ranges, looks, cuts),
  };
}

type LookOptions = {
  signal: AbortSignal;
  onProgress?: (progress: FaceFramingProgress) => void;
};

function workersFor(looks: number) {
  const cores = navigator.hardwareConcurrency || 1;
  return Math.max(
    1,
    Math.min(
      MAX_WORKERS,
      Math.floor(cores / CORES_PER_WORKER),
      Math.floor(looks / WORTH_A_WORKER),
    ),
  );
}
