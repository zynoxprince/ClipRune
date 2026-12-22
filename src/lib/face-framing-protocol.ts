import type { SeenStretch, Stretch } from "./face-scan";

/** What to look at, in a video of this size. */
export type FaceFramingInput = {
  source: Blob;
  width: number;
  height: number;
  stretches: Stretch[];
};
export type FaceFramingRequest =
  { type: "look"; input: FaceFramingInput } | { type: "stop" };

export type FaceFramingResponse =
  /** The video is open and the models are loaded. */
  | { type: "ready" }
  /** One more look is done. */
  | { type: "looked" }
  | { type: "seen"; stretch: SeenStretch }
  | { type: "done" }
  | { type: "failed"; message: string }
  | { type: "stopped" };
