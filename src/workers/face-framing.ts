import { FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";
import {
  buildFaceFramingResult,
  faceSampleTimes,
  type FaceSample,
} from "../lib/face-framing";
import { openFaceFrames } from "../lib/face-framing-frames";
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
    const samples: FaceSample[] = [];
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
        const detections = detector.detectForVideo(
          frames.image,
          frame.time * 1000,
        ).detections;
        const scaleX = input.sourceWidth / frames.image.width,
          scaleY = input.sourceHeight / frames.image.height;
        sample.faces = detections.slice(0, 100).flatMap((detection) => {
          const box = detection.boundingBox;
          return box
            ? [
                {
                  x: box.originX * scaleX,
                  y: box.originY * scaleY,
                  width: box.width * scaleX,
                  height: box.height * scaleY,
                  confidence: detection.categories[0]?.score ?? 0,
                },
              ]
            : [];
        });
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
