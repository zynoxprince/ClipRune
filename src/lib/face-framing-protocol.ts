import type { SeenStretch, Stretch } from "./face-scan";
import type { LookRequest, LookResponse } from "./look-protocol";

/** What to look at, in a video of this size. */
export type FaceFramingInput = {
  source: Blob;
  width: number;
  height: number;
  stretches: Stretch[];
};
export type FaceFramingRequest = LookRequest<FaceFramingInput>;
export type FaceFramingResponse = LookResponse<SeenStretch>;
