import {
  faceFramingInputError,
  faceFramingResultError,
  faceSampleTimes,
} from "./face-framing";
import type {
  FaceFramingInput,
  FaceFramingProgress,
  FaceFramingRequest,
  FaceFramingResponse,
  FaceFramingResult,
} from "./face-framing-protocol";

export type FaceFramingJobOptions = FaceFramingInput & {
  signal: AbortSignal;
  onProgress?: (progress: FaceFramingProgress) => void;
};
const LOAD_TIMEOUT_MS = 60_000;
const FRAME_TIMEOUT_MS = 20_000;
const ABORT_GRACE_MS = 100;

/** One worker per proposal. The caller owns project/clip identity and Apply. */
export async function runFaceFramingJob(
  options: FaceFramingJobOptions,
): Promise<FaceFramingResult> {
  options.signal.throwIfAborted();
  const error = faceFramingInputError(options);
  if (error) throw new Error(error);
  if (typeof Worker === "undefined")
    throw new Error("This browser does not support local face framing.");
  const { signal, onProgress, ...values } = options;
  const input: FaceFramingInput = {
    ...values,
    currentFocus: { ...values.currentFocus },
  };
  const total = faceSampleTimes(input.start, input.end).length;
  const jobId = crypto.randomUUID();
  const worker = new Worker(
    new URL("../workers/face-framing.ts", import.meta.url),
    { type: "module", name: "cliprune-face-framing" },
  );
  return new Promise((resolve, reject) => {
    let settled = false,
      terminated = false,
      completed = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abortTimer: ReturnType<typeof setTimeout> | undefined;
    const terminate = () => {
      if (terminated) return;
      terminated = true;
      clearTimeout(timer);
      clearTimeout(abortTimer);
      signal.removeEventListener("abort", abort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    };
    const fail = (reason: unknown) => {
      if (settled) return;
      settled = true;
      terminate();
      reject(reason);
    };
    const touch = (milliseconds: number) => {
      clearTimeout(timer);
      timer = setTimeout(
        () =>
          fail(
            new Error(
              "Face analysis stopped responding. Try a shorter clip or adjust framing manually.",
            ),
          ),
        milliseconds,
      );
    };
    const abort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      // Settle the UI immediately; allow bounded cooperative decoder cleanup.
      reject(
        signal.reason ??
          new DOMException("Face analysis cancelled", "AbortError"),
      );
      abortTimer = setTimeout(terminate, ABORT_GRACE_MS);
      try {
        worker.postMessage({
          type: "abort",
          jobId,
        } satisfies FaceFramingRequest);
      } catch {
        terminate();
      }
    };
    worker.onmessage = (event: MessageEvent<FaceFramingResponse>) => {
      const message = event.data;
      if (message?.jobId !== jobId || terminated) return;
      if (settled) {
        if (
          message.type === "aborted" ||
          message.type === "complete" ||
          message.type === "error"
        )
          terminate();
        return;
      }
      if (signal.aborted) {
        abort();
        return;
      }
      try {
        if (message.type === "progress") {
          const p = message.progress;
          if (
            !p ||
            !["preflight", "loading", "analyzing"].includes(p.stage) ||
            p.total !== total ||
            !Number.isInteger(p.completed) ||
            p.completed < completed ||
            p.completed > total
          )
            throw new Error("Could not read face analysis progress.");
          completed = p.completed;
          touch(p.stage === "analyzing" ? FRAME_TIMEOUT_MS : LOAD_TIMEOUT_MS);
          onProgress?.(p);
        } else if (message.type === "complete") {
          const invalid = faceFramingResultError(message.result, input);
          if (invalid) throw new Error(invalid);
          settled = true;
          terminate();
          resolve(message.result);
        } else if (message.type === "error") {
          fail(
            new Error(
              typeof message.message === "string"
                ? message.message.slice(0, 1000)
                : "Face analysis failed.",
            ),
          );
        } else if (message.type === "aborted") {
          fail(new DOMException("Face analysis cancelled", "AbortError"));
        }
      } catch (error) {
        fail(error);
      }
    };
    worker.onerror = () => {
      if (settled) terminate();
      else
        fail(
          new Error(
            "Face framing could not load. Try again or adjust framing manually.",
          ),
        );
    };
    worker.onmessageerror = () => {
      if (settled) terminate();
      else fail(new Error("Could not read the face framing result."));
    };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      abort();
      return;
    }
    touch(LOAD_TIMEOUT_MS);
    try {
      worker.postMessage({
        type: "analyze",
        jobId,
        input,
      } satisfies FaceFramingRequest);
    } catch (error) {
      fail(error);
    }
  });
}
