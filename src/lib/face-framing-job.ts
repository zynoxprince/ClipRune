import type { FaceFramingInput } from "./face-framing-protocol";
import { looksIn, seenStretchError, type SeenStretch } from "./face-scan";
import { lookThrough, type LookOptions } from "./look-job";
import type { LookProgress } from "./look-protocol";

export type FaceFramingProgress = LookProgress;

/** Looks for faces in stretches of a video. */
export const findFaces = (
  input: FaceFramingInput,
  options: LookOptions<SeenStretch>,
): Promise<void> =>
  lookThrough(
    input,
    {
      total: looksIn(input.stretches),
      start: () =>
        new Worker(new URL("../workers/face-framing.ts", import.meta.url), {
          type: "module",
          name: "cliprune-face-framing",
        }),
      problemWith: (seen, index) => seenStretchError(seen, input, index),
      says: {
        unsupported:
          "This browser cannot look for faces. Move the crop by hand instead.",
        silent:
          "The search for faces stopped responding. Try again, or move the crop by hand.",
        broken:
          "The search for faces could not load. Try again, or move the crop by hand.",
        unreadable: "The faces in this video could not be read.",
      },
    },
    options,
  );
