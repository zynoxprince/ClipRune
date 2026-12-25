export function waitForMediaEvent(
  target: EventTarget,
  event: string,
  signal: AbortSignal,
  timeout: number,
  begin: () => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Export cancelled", "AbortError"));
      return;
    }
    const cleanup = () => {
      clearTimeout(timer);
      target.removeEventListener(event, ready);
      target.removeEventListener("error", failed);
      signal.removeEventListener("abort", aborted);
    };
    const ready = () => {
      cleanup();
      resolve();
    };
    const failed = () => {
      cleanup();
      reject(new Error("Unable to decode this video."));
    };
    const aborted = () => {
      cleanup();
      reject(new DOMException("Export cancelled", "AbortError"));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(
        new Error(
          event === "seeked"
            ? "Video seek timed out."
            : "Video loading timed out.",
        ),
      );
    }, timeout);
    target.addEventListener(event, ready, { once: true });
    target.addEventListener("error", failed, { once: true });
    signal.addEventListener("abort", aborted, { once: true });
    try {
      begin();
    } catch (e) {
      cleanup();
      reject(e);
    }
  });
}
export function abortableMediaTask<T>(
  task: Promise<T>,
  signal: AbortSignal,
  /** Infinite for something that notices by itself when it takes too long. */
  timeout = 20000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", aborted);
    };
    const aborted = () => {
      cleanup();
      reject(new DOMException("Export cancelled", "AbortError"));
    };
    const giveUp = () => {
      cleanup();
      reject(
        new Error(
          "Video playback could not start. Try again or use a different source encoding.",
        ),
      );
    };
    const timer = timeout < Infinity ? setTimeout(giveUp, timeout) : undefined;
    signal.addEventListener("abort", aborted, { once: true });
    task.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
    if (signal.aborted) aborted();
  });
}
