export const MAX_AUDIO_PREPARATION_BYTES = 100 * 1024 * 1024;
export const MAX_AUDIO_PREPARATION_SECONDS = 20 * 60;
const SAMPLE_RATE = 16000;

export type AudioPreparationOptions = {
  signal?: AbortSignal;
  duration?: number;
  onStage?: (message: string) => void;
};

// Web Audio decoding and offline rendering cannot reliably be interrupted.
// Keep their queue slot until native work and cleanup really finish, even if
// the caller has already received its cancellation rejection.
let preparationTail: Promise<void> = Promise.resolve();
let pendingPreparations = 0;

function checkDuration(duration: number) {
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("This source has no readable audio duration.");
  }
  if (duration > MAX_AUDIO_PREPARATION_SECONDS) {
    throw new Error(
      "Local audio preparation supports sources up to 20 minutes. Use a shorter video or import captions.",
    );
  }
}

function abortable<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    // Always observe the native task, including when cancellation wins first.
    work.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
    if (signal.aborted) abort();
  });
}

async function prepare(
  file: Blob,
  { signal, onStage }: AudioPreparationOptions,
): Promise<Float32Array> {
  let context: AudioContext | undefined;
  let source: AudioBufferSourceNode | undefined;
  const stage = (message: string) => {
    signal?.throwIfAborted();
    onStage?.(message);
    signal?.throwIfAborted();
  };
  try {
    stage("Reading source audio…");
    const bytes = await file.arrayBuffer();
    stage("Decoding source audio…");
    context = new AudioContext({ sampleRate: SAMPLE_RATE });
    const decoded = await context.decodeAudioData(bytes);
    signal?.throwIfAborted();
    checkDuration(decoded.duration);

    stage("Preparing mono audio…");
    const offline = new OfflineAudioContext(
      1,
      Math.ceil(decoded.duration * SAMPLE_RATE),
      SAMPLE_RATE,
    );
    source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    signal?.throwIfAborted();
    const rendered = await offline.startRendering();
    signal?.throwIfAborted();
    return rendered.getChannelData(0);
  } finally {
    if (source) {
      try {
        source.disconnect();
        source.buffer = null;
      } catch {
        // Continue releasing the context if a browser rejects node cleanup.
      }
    }
    if (context) {
      // A close failure must not mask a useful decode/render/cancel error.
      try {
        await context.close();
      } catch {
        // Closing an already closed context can reject in some browsers.
      }
    }
  }
}

/** Bounded compatibility path for browsers that decode audio with Web Audio. */
export async function prepareAudioSamples(
  file: Blob,
  options: AudioPreparationOptions = {},
): Promise<Float32Array> {
  options.signal?.throwIfAborted();
  if (file.size > MAX_AUDIO_PREPARATION_BYTES) {
    throw new Error(
      "Local audio preparation supports files up to 100 MiB. Use a smaller video or import captions.",
    );
  }
  if (options.duration !== undefined) checkDuration(options.duration);

  if (pendingPreparations > 0) {
    options.onStage?.("Waiting for earlier audio preparation to finish…");
  }
  options.signal?.throwIfAborted();
  pendingPreparations += 1;
  const work = preparationTail
    .then(() => prepare(file, options))
    .finally(() => {
      pendingPreparations -= 1;
    });
  preparationTail = work.then(
    () => undefined,
    () => undefined,
  );
  return abortable(work, options.signal);
}
