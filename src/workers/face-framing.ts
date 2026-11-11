import { FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";
import {
  buildFaceFramingResult,
  faceSampleTimes,
  type FaceSample,
} from "../lib/face-framing";
import { openFaceFrames } from "../lib/face-framing-frames";
import {
  mergeDetections,
  tileRects,
  type RawDetection,
} from "../lib/face-tiles";
import assets from "../lib/face-framing-assets.json";
import type {
  FaceFramingRequest,
  FaceFramingResponse,
  FaceFramingResult,
} from "../lib/face-framing-protocol";

let active: { jobId: string; controller: AbortController } | undefined;
let started = false;

function isModuleWorker() {
  // Turbopack may bootstrap a classic worker even when the source constructor
  // requests a module. An empty importScripts is harmless in classic workers
  // and throws TypeError in native modules; use the matching public fileset.
  try {
    (
      self as unknown as { importScripts: (...urls: string[]) => void }
    ).importScripts();
    return false;
  } catch (error) {
    if (error instanceof TypeError) return true;
    throw error;
  }
}

/** Luma of an analysis frame, for cheap frame differencing. */
function grayscale(image: ImageData): Uint8Array {
  const { data, width, height } = image;
  const out = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4)
    out[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
  return out;
}

/**
 * Mean pixel change in the mouth area since the previous sample (0 to 1).
 * The model reports the mouth centre; otherwise use the lower face.
 */
function mouthMotion(
  now: Uint8Array,
  before: Uint8Array,
  width: number,
  height: number,
  box: { x: number; y: number; w: number; h: number },
  mouth?: { x: number; y: number },
): number {
  const cx = mouth ? mouth.x : box.x + box.w / 2;
  const cy = mouth ? mouth.y : box.y + box.h * 0.75;
  const halfW = Math.max(2, box.w * 0.3);
  const halfH = Math.max(2, box.h * 0.2);
  const x0 = Math.max(0, Math.floor(cx - halfW));
  const x1 = Math.min(width, Math.ceil(cx + halfW));
  const y0 = Math.max(0, Math.floor(cy - halfH));
  const y1 = Math.min(height, Math.ceil(cy + halfH));
  let sum = 0;
  let count = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      sum += Math.abs(now[y * width + x] - before[y * width + x]);
      count++;
    }
  return count ? sum / count / 255 : 0;
}

/** A copy of one tile of an analysis frame. */
function cropImage(
  image: ImageData,
  tile: { x: number; y: number; w: number; h: number },
): ImageData {
  const out = new ImageData(tile.w, tile.h);
  for (let row = 0; row < tile.h; row++) {
    const from = ((tile.y + row) * image.width + tile.x) * 4;
    out.data.set(
      image.data.subarray(from, from + tile.w * 4),
      row * tile.w * 4,
    );
  }
  return out;
}

self.onmessage = (event: MessageEvent<FaceFramingRequest>) => {
  const request = event.data;
  if (!request || typeof request.jobId !== "string" || !request.jobId) return;
  if (request.type === "abort") {
    if (active?.jobId === request.jobId) active.controller.abort();
    return;
  }
  if (request.type !== "analyze" || started) return;
  started = true;
  const controller = new AbortController();
  active = { jobId: request.jobId, controller };
  void analyze(request, controller);
};

async function analyze(
  request: Extract<FaceFramingRequest, { type: "analyze" }>,
  controller: AbortController,
) {
  const { jobId, input } = request,
    { signal } = controller;
  let frames: Awaited<ReturnType<typeof openFaceFrames>> | undefined;
  let detector: FaceDetector | undefined;
  let result: FaceFramingResult | undefined;
  let failure: unknown;
  const post = (response: FaceFramingResponse) => self.postMessage(response);
  try {
    const total = faceSampleTimes(input.start, input.end).length;
    post({
      type: "progress",
      jobId,
      progress: { stage: "preflight", completed: 0, total },
    });
    frames = await openFaceFrames(input, signal);
    signal.throwIfAborted();
    post({
      type: "progress",
      jobId,
      progress: { stage: "loading", completed: 0, total },
    });
    const useModule = isModuleWorker();
    if (!(await FilesetResolver.isSimdSupported(useModule)))
      throw new Error(
        "This browser does not support the local face detector. Adjust framing manually.",
      );
    signal.throwIfAborted();
    // Same-origin, immutable versioned assets. No user media or detections leave
    // this worker. Model integrity is checked again before inference.
    const model = assets.assets.find((asset) =>
      asset.name.endsWith(".tflite"),
    )!;
    const response = await fetch(`${assets.publicPath}/${model.name}`, {
      signal,
    });
    if (!response.ok)
      throw new Error(
        "Face framing is unavailable on this installation. You can still adjust framing manually.",
      );
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== model.bytes)
      throw new Error("The face model download is incomplete. Try again.");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    if (
      Array.from(digest, (value) => value.toString(16).padStart(2, "0")).join(
        "",
      ) !== model.sha256
    )
      throw new Error("The face model could not be verified. Try again.");
    signal.throwIfAborted();
    const fileset = await FilesetResolver.forVisionTasks(
      assets.publicPath,
      useModule,
    );
    detector = await FaceDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: new Uint8Array(bytes), delegate: "CPU" },
      runningMode: "VIDEO",
      minDetectionConfidence: 0.6,
      minSuppressionThreshold: 0.3,
    });
    signal.throwIfAborted();
    // Wide shots of several people need tiled detection, which makes more than
    // one call per frame; that is only allowed in image mode.
    if (input.speakers) await detector.setOptions({ runningMode: "IMAGE" });
    const tiles = input.speakers
      ? tileRects(frames.image.width, frames.image.height)
      : undefined;
    const samples: FaceSample[] = [];
    // Only measure mouth motion when there are voices to match faces against.
    let previousGray: Uint8Array | undefined;
    for (let index = 0; index < total; index++) {
      // Yield a task between frames so abort messages can reach this worker.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
      const frame = await frames.next();
      if (!frame)
        throw new Error("Face analysis did not cover the selected clip.");
      const sample: FaceSample = {
        time: frame.time,
        faces: [],
        missing: frame.missing,
      };
      if (!frame.missing) {
        const scaleX = input.sourceWidth / frames.image.width,
          scaleY = input.sourceHeight / frames.image.height;
        const imageWidth = frames.image.width,
          imageHeight = frames.image.height;
        let found: RawDetection[];
        if (tiles) {
          found = [];
          for (const tile of tiles) {
            const crop =
              tile.w === imageWidth && tile.h === imageHeight
                ? frames.image
                : cropImage(frames.image, tile);
            for (const detection of detector.detect(crop).detections) {
              const box = detection.boundingBox;
              if (!box) continue;
              const mouth = detection.keypoints?.[3];
              found.push({
                box: {
                  x: tile.x + box.originX,
                  y: tile.y + box.originY,
                  w: box.width,
                  h: box.height,
                },
                confidence: detection.categories[0]?.score ?? 0,
                ...(mouth
                  ? {
                      mouth: {
                        x: tile.x + mouth.x * tile.w,
                        y: tile.y + mouth.y * tile.h,
                      },
                    }
                  : {}),
              });
            }
          }
          found = mergeDetections(found);
        } else {
          found = detector
            .detectForVideo(frames.image, frame.time * 1000)
            .detections.slice(0, 100)
            .flatMap((detection) => {
              const box = detection.boundingBox;
              if (!box) return [];
              const mouth = detection.keypoints?.[3];
              return [
                {
                  box: {
                    x: box.originX,
                    y: box.originY,
                    w: box.width,
                    h: box.height,
                  },
                  confidence: detection.categories[0]?.score ?? 0,
                  ...(mouth
                    ? {
                        mouth: {
                          x: mouth.x * imageWidth,
                          y: mouth.y * imageHeight,
                        },
                      }
                    : {}),
                },
              ];
            });
        }
        const gray = input.speakers ? grayscale(frames.image) : undefined;
        sample.faces = found.slice(0, 100).map((detection) => {
          const motion =
            gray && previousGray
              ? mouthMotion(
                  gray,
                  previousGray,
                  imageWidth,
                  imageHeight,
                  detection.box,
                  detection.mouth,
                )
              : undefined;
          return {
            x: detection.box.x * scaleX,
            y: detection.box.y * scaleY,
            width: detection.box.w * scaleX,
            height: detection.box.h * scaleY,
            confidence: detection.confidence,
            ...(motion === undefined ? {} : { motion }),
          };
        });
        if (gray) previousGray = gray;
      }
      samples.push(sample);
      post({
        type: "progress",
        jobId,
        progress: { stage: "analyzing", completed: index + 1, total },
      });
    }
    result = buildFaceFramingResult(samples, input);
  } catch (error) {
    failure = error;
  } finally {
    try {
      await frames?.close();
    } catch (error) {
      failure ??= error;
    }
    try {
      detector?.close();
    } catch (error) {
      failure ??= error;
    }
    active = undefined;
  }
  if (signal.aborted) post({ type: "aborted", jobId });
  else if (failure || !result)
    post({
      type: "error",
      jobId,
      message:
        failure instanceof Error
          ? failure.message
          : "Face analysis failed. Try a different MP4 source.",
    });
  else post({ type: "complete", jobId, result });
}
