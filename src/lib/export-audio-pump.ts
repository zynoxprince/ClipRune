import type {
  NativeAudioChunk,
  NativeAudioDecodeOptions,
} from "./native-audio-source";

type SampleHandle = { close: () => void };
type AudioSource = {
  metadata: { sampleRate: number; numberOfChannels: number };
  decode: (
    consume: (chunk: NativeAudioChunk) => Promise<void>,
    options: NativeAudioDecodeOptions,
  ) => Promise<unknown>;
};
type PumpOptions<Sample extends SampleHandle> = {
  source: AudioSource;
  startTime: number;
  endTime: number;
  signal: AbortSignal;
  makeSample: (chunk: NativeAudioChunk, timestamp: number) => Sample;
  addSample: (sample: Sample) => Promise<unknown>;
  onProgress?: (progress: number) => void;
  onActivity?: () => void;
};

/** Keeps corrected audio within one bounded chunk of the requested video window. */
export function createWindowedAudioPump<Sample extends SampleHandle>({
  source,
  startTime,
  endTime,
  signal,
  makeSample,
  addSample,
  onProgress = () => {},
  onActivity = () => {},
}: PumpOptions<Sample>) {
  const { sampleRate, numberOfChannels } = source.metadata;
  if (
    !Number.isInteger(sampleRate) ||
    sampleRate <= 0 ||
    !Number.isInteger(numberOfChannels) ||
    numberOfChannels < 1 ||
    numberOfChannels > 2 ||
    !Number.isFinite(startTime) ||
    startTime < 0 ||
    !Number.isFinite(endTime) ||
    endTime <= startTime
  ) {
    throw new Error("Invalid corrected audio range or format");
  }
  const firstFrame = Math.round(startTime * sampleRate);
  const lastFrame = Math.round(endTime * sampleRate);
  const totalFrames = lastFrame - firstFrame;
  if (totalFrames < 1)
    throw new Error("The selected audio range contains no frames");
  let allowedFrames = 0;
  let completedFrames = 0;
  let producer: Promise<void> | undefined;
  let finished = false;
  let failure: unknown;
  let failed = false;
  let releaseGate: (() => void) | undefined;
  const waiters = new Set<{
    target: number;
    resolve: () => void;
    reject: (error: unknown) => void;
  }>();
  const stats = { chunksAdded: 0, maxChunkFrames: 0 };
  const abortError = () => new DOMException("Export cancelled", "AbortError");

  function wakeGate() {
    releaseGate?.();
    releaseGate = undefined;
  }
  function reject(error: unknown) {
    if (failed || finished) return;
    failed = true;
    failure = error;
    wakeGate();
    for (const waiter of waiters) waiter.reject(error);
    waiters.clear();
  }
  const onAbort = () => reject(abortError());
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) onAbort();

  function checkRunning() {
    if (failed) throw failure;
    if (signal.aborted) throw abortError();
  }
  function settleWaiters() {
    for (const waiter of waiters) {
      if (completedFrames >= waiter.target) {
        waiters.delete(waiter);
        waiter.resolve();
      }
    }
  }
  function ensureProducer() {
    if (producer) return producer;
    checkRunning();
    producer = (async () => {
      try {
        await source.decode(
          async (chunk) => {
            checkRunning();
            if (
              chunk.sampleRate !== sampleRate ||
              chunk.numberOfChannels !== numberOfChannels ||
              !Number.isInteger(chunk.numberOfFrames) ||
              chunk.numberOfFrames < 1 ||
              chunk.numberOfFrames > 4096 ||
              chunk.startFrame !== firstFrame + completedFrames ||
              chunk.startFrame + chunk.numberOfFrames > lastFrame ||
              !Array.isArray(chunk.planes) ||
              chunk.planes.length !== numberOfChannels ||
              chunk.planes.some(
                (plane) =>
                  !(plane instanceof Float32Array) ||
                  plane.length !== chunk.numberOfFrames,
              )
            ) {
              throw new Error(
                "Corrected audio violated its dense bounded PCM contract",
              );
            }
            while (completedFrames >= allowedFrames) {
              await new Promise<void>((resolve) => {
                releaseGate = resolve;
              });
              checkRunning();
            }
            // The awaited producer callback retains at most this one <=4096-frame
            // source chunk. The encoder's promise applies writer backpressure.
            const sample = makeSample(chunk, completedFrames / sampleRate);
            try {
              await addSample(sample);
              checkRunning();
            } finally {
              sample.close();
            }
            completedFrames += chunk.numberOfFrames;
            stats.chunksAdded++;
            stats.maxChunkFrames = Math.max(
              stats.maxChunkFrames,
              chunk.numberOfFrames,
            );
            onActivity();
            onProgress(completedFrames / totalFrames);
            settleWaiters();
          },
          { startTime, endTime, onProgress: onActivity },
        );
        checkRunning();
        if (completedFrames !== totalFrames) {
          throw new Error(
            "Corrected audio ended before the selected range was filled",
          );
        }
        finished = true;
        settleWaiters();
      } catch (error) {
        reject(error);
        throw error;
      } finally {
        signal.removeEventListener("abort", onAbort);
      }
    })();
    // A producer can reject while the video side is still advancing; preserve
    // that failure for the next request without an unhandled rejection.
    void producer.catch(() => {});
    return producer;
  }

  return {
    async advanceUntil(outputTime: number) {
      checkRunning();
      if (!Number.isFinite(outputTime) || outputTime < 0)
        throw new Error("Invalid output audio boundary");
      const target = Math.min(totalFrames, Math.ceil(outputTime * sampleRate));
      allowedFrames = Math.max(allowedFrames, target);
      wakeGate();
      if (completedFrames >= target) return;
      const progress = new Promise<void>((resolve, reject) =>
        waiters.add({ target, resolve, reject }),
      );
      ensureProducer();
      await progress;
    },
    async finish() {
      checkRunning();
      allowedFrames = totalFrames;
      wakeGate();
      await ensureProducer();
    },
    cancel(error: Error = abortError()) {
      reject(error);
      signal.removeEventListener("abort", onAbort);
    },
    get stats() {
      return { ...stats, completedFrames, totalFrames, finished };
    },
  };
}
