import { createWatchdog } from "./watchdog";

export type Job = {
  /** Throws if nobody waits for the result anymore. */
  check: () => void;
  /** Says that something happens, so that nobody calls it stuck. */
  touch: () => void;
};

/**
 * Does something that takes a while, can be called off, and could get stuck
 * inside of the browser. Whatever it holds is released in the end, also while
 * it still waits for something.
 */
export async function supervised<T>(
  work: (job: Job) => Promise<T>,
  {
    signal,
    silence,
    stuck,
    release,
  }: {
    signal: AbortSignal;
    /** It is stuck after so many milliseconds without any news. */
    silence: number;
    stuck: () => Error;
    release: () => void;
  },
): Promise<T> {
  signal.throwIfAborted();
  let reason: { error: unknown } | undefined;
  let interrupt: (error: unknown) => void = () => {};
  const interruption = new Promise<never>((_, reject) => {
    interrupt = reject;
  });
  const stop = (error: unknown) => {
    reason = { error };
    interrupt(error);
    release();
  };
  const watchdog = createWatchdog(() => stop(stuck()));
  const onAbort = () => stop(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  const touch = () => {
    if (!reason) watchdog.expect(silence);
  };
  touch();
  const running = work({
    check() {
      if (reason) throw reason.error;
    },
    touch,
  });
  // What was released can still fail later, when nobody listens anymore.
  void running.catch(() => {});
  try {
    return await Promise.race([running, interruption]);
  } finally {
    watchdog.stop();
    signal.removeEventListener("abort", onAbort);
    if (!reason) release();
  }
}
