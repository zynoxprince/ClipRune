import type { Tensor } from "@huggingface/transformers";
import type { SpeechChunk } from "./transcript";
import {
  MAX_SPEECH_WINDOW_TOKENS,
  SpeechSegmentMerger,
  type SpeechStride,
  type SpeechTokenizer,
} from "./speech-merge";

export const SPEECH_SAMPLE_RATE = 16000;
export const SPEECH_WINDOW_SECONDS = 30;
export const SPEECH_STRIDE_SECONDS = 5;
export const MAX_GENERATED_SPEECH_CHARACTERS = 500_000;
export const MAX_GENERATED_SPEECH_SEGMENTS = 20_000;

export type SpeechAudioChunk = {
  startFrame: number;
  samples: Float32Array;
};
export type SpeechWindow = {
  startFrame: number;
  samples: Float32Array;
  stride: SpeechStride;
  isLast: boolean;
};
export type SpeechComponents = {
  processor: {
    (audio: Float32Array): Promise<{ input_features: Tensor }>;
    feature_extractor?: { config: unknown };
  };
  model: {
    config: object;
    generate: (options: {
      inputs: Tensor;
      num_frames: number;
      return_timestamps: true;
      language: string;
      task: "transcribe";
    }) => Promise<unknown>;
  };
  tokenizer: SpeechTokenizer;
};

type SpeechOptions = {
  signal?: AbortSignal;
  language: string;
  onWindow?: (completed: number) => void;
  /** Gets finished segments right away, before the whole result. */
  onSegments?: (segments: SpeechChunk[]) => void;
};

/**
 * Backpressured PCM window assembly. The source must provide contiguous 16 kHz
 * mono PCM on its original timeline; gaps must be filled before this boundary.
 * Stage one feeds views of an already-decoded buffer, so full PCM remains held.
 */
export async function* speechAudioWindows(
  chunks: AsyncIterable<SpeechAudioChunk> | Iterable<SpeechAudioChunk>,
  {
    sampleRate = SPEECH_SAMPLE_RATE,
    signal,
  }: { sampleRate?: number; signal?: AbortSignal } = {},
): AsyncGenerator<SpeechWindow> {
  if (
    !Number.isSafeInteger(sampleRate) ||
    sampleRate <= 0 ||
    sampleRate > SPEECH_SAMPLE_RATE
  )
    throw new Error("Unsupported speech sample rate.");
  const capacity = sampleRate * SPEECH_WINDOW_SECONDS;
  const stride = sampleRate * SPEECH_STRIDE_SECONDS;
  const step = capacity - 2 * stride;
  const buffer = new Float32Array(capacity);
  let filled = 0;
  let offset = 0;
  let expectedFrame = 0;
  for await (const chunk of chunks) {
    signal?.throwIfAborted();
    if (
      !(chunk.samples instanceof Float32Array) ||
      chunk.startFrame !== expectedFrame ||
      chunk.samples.length > sampleRate * 2
    )
      throw new Error(
        "Speech audio chunks must be contiguous and at most two seconds.",
      );
    expectedFrame += chunk.samples.length;
    let consumed = 0;
    while (consumed < chunk.samples.length) {
      signal?.throwIfAborted();
      if (filled === capacity) {
        yield {
          samples: buffer.slice(),
          startFrame: offset,
          stride: [
            SPEECH_WINDOW_SECONDS,
            offset === 0 ? 0 : SPEECH_STRIDE_SECONDS,
            SPEECH_STRIDE_SECONDS,
          ],
          isLast: false,
        };
        signal?.throwIfAborted();
        buffer.copyWithin(0, step, capacity);
        filled = capacity - step;
        offset += step;
      }
      const count = Math.min(
        capacity - filled,
        chunk.samples.length - consumed,
      );
      buffer.set(chunk.samples.subarray(consumed, consumed + count), filled);
      filled += count;
      consumed += count;
    }
  }
  signal?.throwIfAborted();
  if (filled)
    yield {
      samples: buffer.slice(0, filled),
      startFrame: offset,
      stride: [
        filled / sampleRate,
        offset === 0 ? 0 : SPEECH_STRIDE_SECONDS,
        0,
      ],
      isLast: true,
    };
}

/** Existing worker input: the whole transferred buffer is retained for this job. */
export function* speechAudioChunks(
  audio: Float32Array,
): Generator<SpeechAudioChunk> {
  for (let frame = 0; frame < audio.length; frame += SPEECH_SAMPLE_RATE)
    yield {
      startFrame: frame,
      samples: audio.subarray(frame, frame + SPEECH_SAMPLE_RATE),
    };
}

export function speechWindowCount(sampleCount: number) {
  const seconds = sampleCount / SPEECH_SAMPLE_RATE;
  return seconds <= 0
    ? 0
    : Math.max(
        1,
        Math.ceil(
          (seconds - SPEECH_WINDOW_SECONDS) /
            (SPEECH_WINDOW_SECONDS - 2 * SPEECH_STRIDE_SECONDS),
        ) + 1,
      );
}

function isTokenTensor(value: unknown): value is Tensor {
  return (
    typeof value === "object" &&
    value !== null &&
    "dims" in value &&
    Array.isArray(value.dims) &&
    value.dims.length === 2 &&
    value.dims[0] === 1 &&
    Number.isSafeInteger(value.dims[1]) &&
    value.dims[1] >= 0 &&
    value.dims[1] <= MAX_SPEECH_WINDOW_TOKENS &&
    "tolist" in value &&
    typeof value.tolist === "function" &&
    "dispose" in value &&
    typeof value.dispose === "function"
  );
}

function dispose(value: unknown) {
  if (
    typeof value === "object" &&
    value !== null &&
    "dispose" in value &&
    typeof value.dispose === "function"
  )
    value.dispose();
}

/** Generate and dispose one feature tensor before preparing the next window. */
export async function transcribeSpeechWindows(
  windows: AsyncIterable<SpeechWindow> | Iterable<SpeechWindow>,
  { processor, model, tokenizer }: SpeechComponents,
  { language, signal, onWindow, onSegments }: SpeechOptions,
): Promise<{ text: string; chunks: SpeechChunk[] }> {
  const config = processor.feature_extractor?.config;
  if (
    typeof config !== "object" ||
    config === null ||
    !("sampling_rate" in config) ||
    config.sampling_rate !== SPEECH_SAMPLE_RATE ||
    !("chunk_length" in config) ||
    config.chunk_length !== SPEECH_WINDOW_SECONDS ||
    !("hop_length" in config) ||
    config.hop_length !== 160 ||
    !("max_source_positions" in model.config) ||
    model.config.max_source_positions !== 1500
  )
    throw new Error("Unsupported speech model window configuration.");
  if (!language.trim())
    throw new Error("Choose a spoken language before transcribing.");
  const merger = new SpeechSegmentMerger(tokenizer);
  const chunks: SpeechChunk[] = [];
  let characters = 0;
  let windowsProcessed = 0;
  let encounteredSignal = false;
  const collect = (segments: SpeechChunk[]) => {
    const nextCharacters =
      characters +
      segments.reduce((sum, segment) => sum + segment.text.length, 0);
    if (
      nextCharacters > MAX_GENERATED_SPEECH_CHARACTERS ||
      chunks.length + segments.length > MAX_GENERATED_SPEECH_SEGMENTS
    )
      throw new Error(
        "The generated transcript is too large. Try a shorter recording or import captions.",
      );
    characters = nextCharacters;
    chunks.push(...segments);
    if (segments.length) onSegments?.(segments);
  };
  for await (const window of windows) {
    signal?.throwIfAborted();
    // Before any signal, empty model output can only advance the timeline.
    // After speech begins, pending overlap state makes skipping unsafe: it can
    // merge repeated phrases across silence. Never apply a loudness threshold.
    if (!encounteredSignal) {
      if (window.samples.every((sample) => sample === 0)) {
        collect(merger.push([], window.stride));
        onWindow?.(++windowsProcessed);
        continue;
      }
      encounteredSignal = true;
    }
    let features: { input_features: Tensor } | undefined;
    let output: unknown;
    try {
      features = await processor(window.samples);
      signal?.throwIfAborted();
      output = await model.generate({
        inputs: features.input_features,
        num_frames: Math.floor(window.samples.length / config.hop_length),
        return_timestamps: true,
        language,
        task: "transcribe",
      });
      signal?.throwIfAborted();
      if (!isTokenTensor(output))
        throw new Error("The speech model returned unexpected tokens.");
      const tokens: unknown = output.tolist()[0];
      if (
        !Array.isArray(tokens) ||
        !tokens.every(
          (token: unknown) =>
            typeof token === "number" || typeof token === "bigint",
        )
      )
        throw new Error("The speech model returned invalid tokens.");
      collect(merger.push(tokens, window.stride));
      windowsProcessed++;
      onWindow?.(windowsProcessed);
    } finally {
      try {
        dispose(output);
      } finally {
        features?.input_features.dispose();
      }
    }
  }
  signal?.throwIfAborted();
  collect(merger.finish());
  return { text: chunks.map((chunk) => chunk.text).join(""), chunks };
}
