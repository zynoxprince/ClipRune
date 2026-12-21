import type { Aspect, CropKeyframe } from "./types";
import type { SpeakerSegment } from "./speaker-framing";

export type FaceFramingInput = {
  sourceBlob: Blob;
  start: number;
  end: number;
  sourceDuration: number;
  sourceWidth: number;
  sourceHeight: number;
  aspect: Aspect;
  /** Crop scale; 1 or absent shows as much of the source as fits. */
  zoom?: number;
  currentFocus: { x: number; y: number };
  /** Diarized talking turns; with two or more voices, framing follows them. */
  speakers?: SpeakerSegment[];
};

export type FaceFramingProgress = {
  stage: "preflight" | "loading" | "analyzing";
  completed: number;
  total: number;
};

export type FaceFramingResult = {
  status: "proposal" | "no-faces";
  points: CropKeyframe[];
  sampledFrames: number;
  detectedFrames: number;
  multipleFaceFrames: number;
  missingFaceFrames: number;
  missingDecodedFrames: number;
  maxSimplificationErrorPx: number;
  warnings: string[];
  model: "blazeface-short-range-f16-v1";
  runtime: "mediapipe-tasks-vision-0.10.35";
};

export type FaceFramingRequest =
  | { type: "analyze"; jobId: string; input: FaceFramingInput }
  | { type: "abort"; jobId: string };

export type FaceFramingResponse =
  | { type: "progress"; jobId: string; progress: FaceFramingProgress }
  | { type: "complete"; jobId: string; result: FaceFramingResult }
  | { type: "error"; jobId: string; message: string }
  | { type: "aborted"; jobId: string };
