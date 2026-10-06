/** A single owned chunk; the writer is acknowledged after consumption resumes. */
export class SpeechChannel<T> implements AsyncIterable<T> {
  private slot: {
    value: T;
    resolve: () => void;
    reject: (error: unknown) => void;
  } | null = null;
  private waiter: (() => void) | null = null;
  private ended = false;
  private failure: { error: unknown } | null = null;
  private started = false;
  private readonly abort: () => void;

  constructor(private readonly signal: AbortSignal) {
    this.abort = () => this.fail(signal.reason);
    signal.addEventListener("abort", this.abort, { once: true });
    if (signal.aborted) this.abort();
  }

  write(value: T): Promise<void> {
    if (this.failure) return Promise.reject(this.failure.error);
    if (this.ended || this.slot)
      return Promise.reject(
        new Error("The audio producer exceeded its single-chunk credit."),
      );
    return new Promise((resolve, reject) => {
      this.slot = { value, resolve, reject };
      this.waiter?.();
      this.waiter = null;
    });
  }

  finish() {
    this.ended = true;
    this.waiter?.();
    this.waiter = null;
    this.signal.removeEventListener("abort", this.abort);
  }

  fail(error: unknown) {
    this.failure ??= { error };
    this.slot?.reject(this.failure.error);
    this.waiter?.();
    this.waiter = null;
    this.signal.removeEventListener("abort", this.abort);
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<T> {
    if (this.started)
      throw new Error("The audio channel supports one consumer.");
    this.started = true;
    try {
      while (true) {
        if (this.failure) throw this.failure.error;
        if (!this.slot) {
          if (this.ended) return;
          await new Promise<void>((resolve) => {
            this.waiter = resolve;
          });
          continue;
        }
        const current = this.slot;
        try {
          yield current.value;
        } finally {
          if (this.slot === current) this.slot = null;
          current.resolve();
        }
      }
    } finally {
      this.signal.removeEventListener("abort", this.abort);
      if (!this.ended && !this.failure)
        this.fail(
          new Error("The audio consumer stopped before the source ended."),
        );
    }
  }
}

/** Observe the underlying task even if cancellation wins the race. */
export function awaitWithSignal<T>(
  work: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
    if (signal.aborted) abort();
  });
}
