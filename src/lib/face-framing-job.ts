import type {
  FaceFramingInput,
  FaceFramingRequest,
  FaceFramingResponse,
} from "./face-framing-protocol";
import { looksIn, seenStretchError, type SeenStretch } from "./face-scan";

export type FaceFramingProgress = {
  stage: "loading" | "looking";
  /** Looks that are done, of how many. */
  done: number;
  total: number;
};
const LOAD_TIMEOUT_MS = 60_000;
const LOOK_TIMEOUT_MS = 20_000;
const STOP_GRACE_MS = 100;

/**
 * Looks for faces in stretches of a video, in a worker of its own that is gone
 * afterwards. Whatever was seen arrives as soon as a stretch is through.
 */
export async function findFaces(
  input: FaceFramingInput,
  {
    signal,
    onProgress,
    onSeen,
  }: {
    signal: AbortSignal;
    onProgress?: (progress: FaceFramingProgress) => void;
    onSeen: (stretch: SeenStretch) => void;
  },
): Promise<void> {
  signal.throwIfAborted();
  if (typeof Worker === "undefined")
    throw new Error(
      "This browser cannot look for faces. Move the crop by hand instead.",
    );
  const total = looksIn(input.stretches);
  const worker = new Worker(
    new URL("../workers/face-framing.ts", import.meta.url),
    { type: "module", name: "cliprune-face-framing" },
  );
  const send = (request: FaceFramingRequest) => worker.postMessage(request);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finish = () => {};
  try {
    await new Promise<void>((resolve, reject) => {
      const expect = (milliseconds: number) => {
        clearTimeout(timer);
        timer = setTimeout(
          () =>
            reject(
              new Error(
                "The search for faces stopped responding. Try again, or move the crop by hand.",
              ),
            ),
          milliseconds,
        );
      };
      let done = 0;
      let seen = 0;
      const report = (stage: FaceFramingProgress["stage"]) => {
        expect(stage === "loading" ? LOAD_TIMEOUT_MS : LOOK_TIMEOUT_MS);
        onProgress?.({ stage, done, total });
      };
      const receive = (message: FaceFramingResponse) => {
        if (message.type === "ready") report("looking");
        else if (message.type === "looked") {
          done = Math.min(total, done + 1);
          report("looking");
        } else if (message.type === "seen") {
          const problem = seenStretchError(message.stretch, input, seen++);
          if (problem) throw new Error(problem);
          onSeen(message.stretch);
        } else if (message.type === "done") {
          if (seen !== input.stretches.length)
            throw new Error("A part of this video was not looked at.");
          resolve();
        } else if (message.type === "failed")
          throw new Error(message.message.slice(0, 1_000));
      };
      worker.onmessage = ({ data }: MessageEvent<FaceFramingResponse>) => {
        if (signal.aborted) return;
        try {
          receive(data);
        } catch (error) {
          reject(error);
        }
      };
      worker.onerror = () =>
        reject(
          new Error(
            "The search for faces could not load. Try again, or move the crop by hand.",
          ),
        );
      worker.onmessageerror = () =>
        reject(new Error("The faces in this video could not be read."));
      const stop = () => reject(signal.reason);
      signal.addEventListener("abort", stop, { once: true });
      finish = () => signal.removeEventListener("abort", stop);
      report("loading");
      send({ type: "look", input });
    });
  } finally {
    finish();
    clearTimeout(timer);
    worker.onmessage = worker.onerror = worker.onmessageerror = null;
    if (signal.aborted) {
      // Nobody waits for this, but it can still close what it has open.
      try {
        send({ type: "stop" });
      } catch {}
      setTimeout(() => worker.terminate(), STOP_GRACE_MS);
    } else worker.terminate();
  }
}
