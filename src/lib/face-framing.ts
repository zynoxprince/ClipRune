import { cropKeyframesError } from "./crop-motion";
import { frameRect } from "./framing";
import {
  measureFocusErrorPx,
  simplifyFocusPoints,
} from "./focus-simplification";
import { ASPECTS, type CropKeyframe } from "./types";
import { planSpeakerFraming } from "./speaker-framing";
import type {
  FaceFramingInput,
  FaceFramingResult,
} from "./face-framing-protocol";

export const FACE_FRAMING_MAX_SECONDS = 90;
export const FACE_FRAMING_MAX_BYTES = 500 * 1024 * 1024;
export const FACE_FRAMING_MAX_PIXELS = 4096 * 2160;
export const FACE_FRAMING_MAX_SAMPLES = 181;
export const FACE_FRAMING_ANALYSIS_SIZE = 640;
export const FACE_FRAMING_RUNTIME = "mediapipe-tasks-vision-0.10.35";
export const FACE_FRAMING_MODEL = "blazeface-short-range-f16-v1";

export type FaceBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
  /** Mouth-region pixel change since the previous sample, 0 to 1. */
  motion?: number;
};
export type FaceSample = { time: number; faces: FaceBox[]; missing?: boolean };

/** Metadata validation is repeated inside the worker, before model loading. */
export function faceFramingInputError(
  input: FaceFramingInput,
): string | undefined {
  if (!(input.sourceBlob instanceof Blob) || !input.sourceBlob.size)
    return "Attach a readable MP4 video before suggesting face framing.";
  if (input.sourceBlob.size > FACE_FRAMING_MAX_BYTES)
    return "Face framing supports source files up to 500 MiB.";
  if (!Number.isFinite(input.sourceDuration) || input.sourceDuration <= 0)
    return "This video has no readable duration.";
  if (
    ![input.start, input.end].every(Number.isFinite) ||
    input.start < 0 ||
    input.end <= input.start ||
    input.end > input.sourceDuration
  )
    return "Choose a valid clip range before suggesting face framing.";
  if (input.end - input.start > FACE_FRAMING_MAX_SECONDS)
    return "Face framing supports selected clips up to 90 seconds.";
  if (
    ![input.sourceWidth, input.sourceHeight].every(
      (n) => Number.isFinite(n) && n > 0 && n <= 8192,
    ) ||
    input.sourceWidth * input.sourceHeight > FACE_FRAMING_MAX_PIXELS
  )
    return "This video resolution is too large for local face framing.";
  if (!Object.hasOwn(ASPECTS, input.aspect))
    return "Choose a supported output aspect ratio.";
  if (input.zoom !== undefined && !(input.zoom >= 1 && input.zoom <= 3))
    return "Choose a crop zoom between 100% and 300%.";
  if (
    input.speakers !== undefined &&
    (!Array.isArray(input.speakers) ||
      input.speakers.length > 5000 ||
      input.speakers.some(
        (turn) =>
          !turn ||
          !Number.isInteger(turn.speaker) ||
          turn.speaker < 0 ||
          !Number.isFinite(turn.start) ||
          !Number.isFinite(turn.end) ||
          turn.end <= turn.start,
      ))
  )
    return "The speaker turns for this clip are not valid.";
  if (
    !input.currentFocus ||
    ![input.currentFocus.x, input.currentFocus.y].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 100,
    )
  )
    return "Choose a valid framing position first.";
}

export function faceSampleTimes(start: number, end: number): number[] {
  if (
    ![start, end].every(Number.isFinite) ||
    start < 0 ||
    end <= start ||
    end - start > FACE_FRAMING_MAX_SECONDS
  )
    throw new Error("Choose a valid clip of up to 90 seconds.");
  const times = [start];
  for (let index = 1; index < FACE_FRAMING_MAX_SAMPLES; index++) {
    const time = start + index * 0.5;
    if (time >= end - 1e-7) break;
    times.push(time);
  }
  times.push(end);
  return times;
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));
type CropInput = Pick<
  FaceFramingInput,
  "sourceWidth" | "sourceHeight" | "aspect" | "zoom"
>;
/** The part of the source this clip shows at a given focus. */
function cropAt(input: CropInput, focus: { x: number; y: number }) {
  return frameRect(
    input.sourceWidth,
    input.sourceHeight,
    ASPECTS[input.aspect] * 1000,
    1000,
    "fill",
    focus.x,
    focus.y,
    input.zoom,
  );
}

/** Face centers map to crop travel, not percentages of the whole source image. */
export function faceBoxFocus(box: FaceBox, input: CropInput) {
  const rect = cropAt(input, { x: 50, y: 50 });
  const travelX = Math.max(0, input.sourceWidth - rect.sw),
    travelY = Math.max(0, input.sourceHeight - rect.sh);
  return {
    x:
      travelX > 1e-8
        ? (100 * clamp(box.x + box.width / 2 - rect.sw / 2, travelX)) / travelX
        : 50,
    y:
      travelY > 1e-8
        ? (100 * clamp(box.y + box.height / 2 - rect.sh / 2, travelY)) / travelY
        : 50,
  };
}

function validBoxes(
  boxes: FaceBox[],
  width: number,
  height: number,
): FaceBox[] {
  return boxes
    .slice(0, 100)
    .filter(
      (box) =>
        box &&
        [box.x, box.y, box.width, box.height, box.confidence].every(
          Number.isFinite,
        ) &&
        box.width > 0 &&
        box.height > 0 &&
        box.confidence >= 0.6 &&
        box.confidence <= 1,
    )
    .map((box) => {
      const x = clamp(box.x, width),
        y = clamp(box.y, height);
      return {
        ...box,
        x,
        y,
        width: clamp(box.x + box.width, width) - x,
        height: clamp(box.y + box.height, height) - y,
      };
    })
    .filter((box) => box.width > 0 && box.height > 0);
}

/** Geometric continuity only. No identity or speaking-person inference. */
export function buildFaceFramingResult(
  samples: FaceSample[],
  input: FaceFramingInput,
): FaceFramingResult {
  const expectedTimes = faceSampleTimes(input.start, input.end);
  if (
    samples.length !== expectedTimes.length ||
    samples.some(
      (sample, index) =>
        sample.time !== expectedTimes[index] || !Array.isArray(sample.faces),
    )
  )
    throw new Error("Face analysis did not cover the selected clip.");
  const rect = cropAt(input, input.currentFocus);
  let target = { x: rect.sx + rect.sw / 2, y: rect.sy + rect.sh / 2 };
  const focus = { ...input.currentFocus };
  let detectedFrames = 0,
    multipleFaceFrames = 0,
    missingFaceFrames = 0,
    missingDecodedFrames = 0;
  let margin = Infinity;
  let points: CropKeyframe[] = [];
  const speakerPlan = input.speakers
    ? planSpeakerFraming({
        samples,
        validBoxes: (sample) =>
          validBoxes(sample.faces, input.sourceWidth, input.sourceHeight),
        segments: input.speakers,
        start: input.start,
        end: input.end,
        sourceWidth: input.sourceWidth,
        focusOf: (box) => faceBoxFocus(box, input),
        initialFocus: input.currentFocus,
      })
    : null;
  for (const sample of samples) {
    const boxes = validBoxes(
      sample.faces,
      input.sourceWidth,
      input.sourceHeight,
    );
    if (sample.missing) missingDecodedFrames++;
    else if (!boxes.length) missingFaceFrames++;
    if (boxes.length && !sample.missing) {
      detectedFrames++;
      if (boxes.length > 1) multipleFaceFrames++;
      boxes.sort(
        (a, b) =>
          Math.hypot(
            a.x + a.width / 2 - target.x,
            a.y + a.height / 2 - target.y,
          ) -
            Math.hypot(
              b.x + b.width / 2 - target.x,
              b.y + b.height / 2 - target.y,
            ) ||
          b.width * b.height - a.width * a.height ||
          a.x - b.x ||
          a.y - b.y,
      );
      const selected = boxes[0],
        next = faceBoxFocus(selected, input);
      target = {
        x: selected.x + selected.width / 2,
        y: selected.y + selected.height / 2,
      };
      // Suppress small stationary detector jitter without changing hold behavior.
      if (Math.abs(next.x - focus.x) >= 1.5) focus.x = next.x;
      if (Math.abs(next.y - focus.y) >= 1.5) focus.y = next.y;
      const crop = cropAt(input, focus);
      if (input.sourceWidth - crop.sw > 1e-8)
        margin = Math.min(
          margin,
          selected.x - crop.sx,
          crop.sx + crop.sw - selected.x - selected.width,
        );
      if (input.sourceHeight - crop.sh > 1e-8)
        margin = Math.min(
          margin,
          selected.y - crop.sy,
          crop.sy + crop.sh - selected.y - selected.height,
        );
    }
    points.push({ time: sample.time, ...focus });
  }
  if (
    missingDecodedFrames > 1 ||
    (missingDecodedFrames === 1 && !samples.at(-1)?.missing)
  )
    throw new Error(
      "Some video frames could not be decoded. Try a different MP4 source.",
    );
  if (speakerPlan && detectedFrames) {
    points = speakerPlan.points;
    margin = Infinity;
  }
  const geometry =
    (input.zoom ?? 1) > 1
      ? {
          travelX: Math.max(0, input.sourceWidth - rect.sw),
          travelY: Math.max(0, input.sourceHeight - rect.sh),
        }
      : {
          sourceWidth: input.sourceWidth,
          sourceHeight: input.sourceHeight,
          outputWidth: ASPECTS[input.aspect] * 1000,
          outputHeight: 1000,
        };
  // Scale the fixture-qualified 24px budget by source size; keep at least half
  // each observed face margin. This bounds curve error, not unsampled motion.
  const tolerancePx = Math.max(
    0,
    Math.min(
      (24 * Math.max(input.sourceWidth, input.sourceHeight)) / 960,
      margin / 2,
    ),
  );
  const simplified = detectedFrames
    ? simplifyFocusPoints(points, { ...geometry, tolerancePx })
    : [];
  const warnings: string[] = [];
  if (speakerPlan) {
    warnings.push(
      `Following ${speakerPlan.speakers} speakers across ${speakerPlan.turns} turns.`,
      ...speakerPlan.warnings,
    );
  } else if (multipleFaceFrames)
    warnings.push(
      "Multiple faces were found. Review which face stays in the crop.",
    );
  if (missingFaceFrames)
    warnings.push(
      "Some sampled frames had no detected face; framing holds through those gaps.",
    );
  if (margin < 0)
    warnings.push(
      "A detected face does not fully fit the crop. Review the framing or choose another aspect ratio.",
    );
  const result: FaceFramingResult = {
    status: detectedFrames ? "proposal" : "no-faces",
    points: simplified,
    sampledFrames: samples.length,
    detectedFrames,
    multipleFaceFrames,
    missingFaceFrames,
    missingDecodedFrames,
    maxSimplificationErrorPx: detectedFrames
      ? measureFocusErrorPx(points, simplified, geometry).max
      : 0,
    warnings,
    model: FACE_FRAMING_MODEL,
    runtime: FACE_FRAMING_RUNTIME,
  };
  const error = faceFramingResultError(result, input);
  if (error) throw new Error(error);
  return result;
}

/** Validate worker output before an owning editor may preview or apply it. */
export function faceFramingResultError(
  result: FaceFramingResult,
  input: FaceFramingInput,
): string | undefined {
  const invalid = "Could not read the generated framing. Try analyzing again.";
  if (
    !result ||
    !["proposal", "no-faces"].includes(result.status) ||
    result.model !== FACE_FRAMING_MODEL ||
    result.runtime !== FACE_FRAMING_RUNTIME
  )
    return invalid;
  const counts = [
    result.sampledFrames,
    result.detectedFrames,
    result.multipleFaceFrames,
    result.missingFaceFrames,
    result.missingDecodedFrames,
  ];
  if (
    counts.some(
      (n) => !Number.isInteger(n) || n < 0 || n > FACE_FRAMING_MAX_SAMPLES,
    ) ||
    result.sampledFrames !== faceSampleTimes(input.start, input.end).length ||
    result.detectedFrames +
      result.missingFaceFrames +
      result.missingDecodedFrames !==
      result.sampledFrames ||
    result.multipleFaceFrames > result.detectedFrames ||
    !Number.isFinite(result.maxSimplificationErrorPx) ||
    result.maxSimplificationErrorPx < 0 ||
    !Array.isArray(result.warnings) ||
    result.warnings.length > 10 ||
    result.warnings.some((w) => typeof w !== "string" || w.length > 500) ||
    !Array.isArray(result.points) ||
    result.points.length > FACE_FRAMING_MAX_SAMPLES ||
    cropKeyframesError(result.points, input.sourceDuration)
  )
    return invalid;
  if (result.status === "no-faces")
    return result.points.length || result.detectedFrames ? invalid : undefined;
  if (
    !result.detectedFrames ||
    result.points.length < 2 ||
    result.points[0].time !== input.start ||
    result.points.at(-1)?.time !== input.end ||
    result.points.some((p) => p.time < input.start || p.time > input.end)
  )
    return invalid;
}
