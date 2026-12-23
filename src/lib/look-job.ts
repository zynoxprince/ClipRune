import type { LookProgress, LookRequest, LookResponse } from "./look-protocol";
import { createWatchdog } from "./watchdog";

const LOAD_TIMEOUT_MS = 60_000;
const LOOK_TIMEOUT_MS = 20_000;
const STOP_GRACE_MS = 100;

export type LookOptions<Seen> = {
  signal: AbortSignal;
  onProgress?: (progress: LookProgress) => void;
  onSeen: (stretch: Seen) => void;
};

/**
 * Looks through stretches of a video in a worker of its own, which is gone
 * afterwards. Whatever was seen arrives as soon as a stretch is through.
 */
export async function lookThrough<
  Input extends { stretches: readonly unknown[] },
  Seen,
>(
  input: Input,
  {
    total,
    start,
    problemWith,
    says,
  }: {
    /** How many looks that takes. */
    total: number;
    start: () => Worker;
    /** What is wrong with something that came back, if anything. */
    problemWith: (seen: Seen, index: number) => string | undefined;
    /** What people read when it does not work. */
    says: Record<"unsupported" | "silent" | "broken" | "unreadable", string>;
  },
  { signal, onProgress, onSeen }: LookOptions<Seen>,
): Promise<void> {
  signal.throwIfAborted();
  if (typeof Worker === "undefined") throw new Error(says.unsupported);
  const worker = start();
  const send = (request: LookRequest<Input>) => worker.postMessage(request);
  let finish = () => {};
  try {
    await new Promise<void>((resolve, reject) => {
      const watchdog = createWatchdog(() => reject(new Error(says.silent)));
      let done = 0;
      let seen = 0;
      const report = (stage: LookProgress["stage"]) => {
        watchdog.expect(
          stage === "loading" ? LOAD_TIMEOUT_MS : LOOK_TIMEOUT_MS,
        );
        onProgress?.({ stage, done, total });
      };
      const receive = (message: LookResponse<Seen>) => {
        if (message.type === "ready") report("looking");
        else if (message.type === "looked") {
          done = Math.min(total, done + 1);
          report("looking");
        } else if (message.type === "seen") {
          const problem = problemWith(message.stretch, seen++);
          if (problem) throw new Error(problem);
          onSeen(message.stretch);
        } else if (message.type === "done") {
          if (seen !== input.stretches.length)
            throw new Error("A part of this video was not looked at.");
          resolve();
        } else if (message.type === "failed")
          throw new Error(message.message.slice(0, 1_000));
      };
      worker.onmessage = ({ data }: MessageEvent<LookResponse<Seen>>) => {
        if (signal.aborted) return;
        try {
          receive(data);
        } catch (error) {
          reject(error);
        }
      };
      worker.onerror = () => reject(new Error(says.broken));
      worker.onmessageerror = () => reject(new Error(says.unreadable));
      const stop = () => reject(signal.reason);
      signal.addEventListener("abort", stop, { once: true });
      finish = () => {
        watchdog.stop();
        signal.removeEventListener("abort", stop);
      };
      report("loading");
      send({ type: "look", input });
    });
  } finally {
    finish();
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
