import { prepareAudioSamples } from "./audio-preparation";
import { samplesOf, type Excerpt } from "./excerpts";
import { turnsIn, type KnownVoices } from "./known-voices";
import { PROJECT_LIMITS } from "./project-limits";
import { fitsInMemory, speechSizeProblem } from "./speech-limits";
import {
  CLOUD_SPEECH_MODEL,
  type CloudSpeechModel,
  speechLanguageCode,
} from "./speech-models";
import { SoundUnsupportedError } from "./open-sound";
import { streamSpeech16k } from "./speech-stream";
import type { SpeechChunk } from "./transcript";
import type {
  PartialTranscription,
  TranscriptionOutput,
} from "./transcription-protocol";
import type { Word } from "./types";
import { createPeople, describeVoice, type Voice } from "./voices";
import { createSoundProfile, profileSound, type Waveform } from "./waveform";

const ENDPOINT = "https://openrouter.ai/api/v1/audio/transcriptions";
const SAMPLE_RATE = 16000;
/** Each request carries at most ~2 minutes of audio (about 3.8 MB of WAV). */
const WINDOW_SECONDS = 120;
/** Windows end at the quietest moment in this trailing span, not mid-word. */
const SPLIT_SEARCH_SECONDS = 8;
const REQUEST_TIMEOUT_MS = 180_000;
/** Windows quieter than this peak amplitude are skipped as silence. */
const SILENCE_PEAK = 0.002;
/** Windows transcribed at once; decoding pauses while all slots are busy. */
const CONCURRENCY = 3;
const MAX_ATTEMPTS = 3;
/** Backoff base for retried requests; tests shrink it. */
export const retryPolicy = { baseDelayMs: 1500 };

type CloudOptions = {
  key: string;
  /** Hosted speech model; defaults to Scribe v2. */
  model?: CloudSpeechModel;
  language: string;
  signal: AbortSignal;
  onStatus?: (message: string) => void;
  /** Gets every window's result in order, so that a failure loses little. */
  onPartial?: (part: PartialTranscription) => void;
  /** What everybody sounds like who has a number already. */
  voices?: ReadonlyMap<number, Voice>;
};

/** Little-endian 16-bit mono PCM WAV, the format every provider accepts. */
export function encodeWav(samples: Float32Array, sampleRate = SAMPLE_RATE) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++)
      view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

/** Index of the quietest 50 ms frame ending within the last `search` samples. */
function quietSplit(samples: Float32Array, size: number, search: number) {
  const frame = Math.round(0.05 * SAMPLE_RATE);
  let best = size;
  let bestEnergy = Infinity;
  for (let at = Math.max(0, size - search); at <= size; at += frame) {
    let energy = 0;
    const end = Math.min(samples.length, at + frame);
    for (let i = at; i < end; i++) energy += samples[i] * samples[i];
    if (energy < bestEnergy) {
      bestEnergy = energy;
      best = Math.min(samples.length, Math.round(at + frame / 2));
    }
  }
  return best;
}

/** Split into ~WINDOW_SECONDS windows, cutting at the quietest nearby frame. */
export function windowBoundaries(
  samples: Float32Array,
  windowSeconds = WINDOW_SECONDS,
  searchSeconds = SPLIT_SEARCH_SECONDS,
): Array<[number, number]> {
  const size = Math.round(windowSeconds * SAMPLE_RATE);
  const search = Math.round(searchSeconds * SAMPLE_RATE);
  const result: Array<[number, number]> = [];
  let start = 0;
  while (start < samples.length) {
    if (samples.length - start <= size + search) {
      result.push([start, samples.length]);
      break;
    }
    const end =
      start +
      quietSplit(samples.subarray(start, start + size + 1), size, search);
    result.push([start, end]);
    start = end;
  }
  return result;
}

export type SpeechWindow = { startFrame: number; samples: Float32Array };

/**
 * Cut a live stream of contiguous 16 kHz samples into windows at quiet frames,
 * holding only about one window of audio at a time.
 */
export class SpeechWindower {
  private pending: Float32Array[] = [];
  private pendingFrames = 0;
  private baseFrame = 0;
  private readonly size: number;
  private readonly search: number;

  constructor(
    windowSeconds = WINDOW_SECONDS,
    searchSeconds = SPLIT_SEARCH_SECONDS,
  ) {
    this.size = Math.round(windowSeconds * SAMPLE_RATE);
    this.search = Math.round(searchSeconds * SAMPLE_RATE);
  }

  push(samples: Float32Array): SpeechWindow[] {
    this.pending.push(samples);
    this.pendingFrames += samples.length;
    const out: SpeechWindow[] = [];
    while (this.pendingFrames >= this.size + this.search) {
      const merged = this.merge();
      const split = quietSplit(merged, this.size, this.search);
      out.push({ startFrame: this.baseFrame, samples: merged.slice(0, split) });
      this.baseFrame += split;
      const rest = merged.slice(split);
      this.pending = rest.length ? [rest] : [];
      this.pendingFrames = rest.length;
    }
    return out;
  }

  flush(): SpeechWindow[] {
    if (!this.pendingFrames) return [];
    const merged = this.merge();
    this.pending = [];
    this.pendingFrames = 0;
    return [{ startFrame: this.baseFrame, samples: merged }];
  }

  private merge() {
    if (this.pending.length === 1) return this.pending[0];
    const merged = new Float32Array(this.pendingFrames);
    let at = 0;
    for (const part of this.pending) {
      merged.set(part, at);
      at += part.length;
    }
    return merged;
  }
}

type SttWord = {
  word?: unknown;
  start?: unknown;
  end?: unknown;
  speaker?: unknown;
};
type SttSegment = { text?: unknown; start?: unknown; end?: unknown };

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** Times are rounded, so that a short word can seem to take no time at all. */
const SHORTEST_WORD = 0.04;

/** Prefer word timing; fall back to segment timing when words are absent. */
export function responseToChunks(
  body: { words?: unknown; segments?: unknown },
  offset: number,
): SpeechChunk[] {
  const toChunk = (
    text: unknown,
    start: unknown,
    end: unknown,
    speaker?: unknown,
  ): SpeechChunk[] =>
    typeof text === "string" && text.trim() && finite(start)
      ? [
          {
            text: text.trim(),
            timestamp: [
              offset + start,
              finite(end)
                ? offset + Math.max(end, start + SHORTEST_WORD)
                : null,
            ],
            ...(Number.isInteger(speaker) && (speaker as number) >= 0
              ? { speaker: speaker as number }
              : {}),
          },
        ]
      : [];
  if (Array.isArray(body.words) && body.words.length)
    return (body.words as SttWord[]).flatMap((w) =>
      toChunk(w?.word, w?.start, w?.end, w?.speaker),
    );
  if (Array.isArray(body.segments))
    return (body.segments as SttSegment[]).flatMap((s) =>
      toChunk(s?.text, s?.start, s?.end),
    );
  return [];
}

function requestError(status: number, body: unknown): Error {
  const detail =
    typeof (body as { error?: { message?: unknown } })?.error?.message ===
    "string"
      ? (body as { error: { message: string } }).error.message
      : "";
  if (status === 401 || status === 403)
    return new Error(
      "OpenRouter rejected your API key. Check it in AI settings.",
    );
  if (status === 402)
    return new Error(
      "Your OpenRouter account is out of credits. Add credits or choose on-device Whisper.",
    );
  if (status === 429)
    return new Error(
      "OpenRouter is rate limiting this key. Wait a moment and try again.",
    );
  return new Error(
    `Cloud transcription failed (${status}).${detail ? ` ${detail}` : ""}`,
  );
}

function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
  });

type WindowResult = {
  chunks: SpeechChunk[];
  text: string;
  wordLevel: boolean;
  /** What the speakers of this window sound like, as it numbers them. */
  voices: Map<number, Voice>;
};

/**
 * Every window numbers its speakers anew. Told in the order of the recording,
 * this gives the same people the same number in all of them.
 */
function createSpeakerNumbers(known?: ReadonlyMap<number, Voice>) {
  const people = createPeople(known);
  return (result: WindowResult): WindowResult => {
    const numbers = people.recognize([...result.voices.values()]);
    const numberOf = new Map(
      [...result.voices.keys()].map((speaker, index) => [
        speaker,
        Math.min(numbers[index], PROJECT_LIMITS.speakers - 1),
      ]),
    );
    return {
      ...result,
      chunks: result.chunks.map((chunk) => {
        const number = numberOf.get(chunk.speaker ?? -1);
        return number === undefined ? chunk : { ...chunk, speaker: number };
      }),
    };
  };
}

/** One request, retried for rate limits, server errors and dropped connections. */
async function transcribeWindow(
  window: SpeechWindow,
  {
    key,
    language,
    signal,
    model = CLOUD_SPEECH_MODEL,
  }: Omit<CloudOptions, "onStatus" | "onPartial" | "voices">,
): Promise<WindowResult> {
  const data = toBase64(encodeWav(window.samples));
  const body = JSON.stringify({
    model: model.openRouterId,
    input_audio: { data, format: "wav" },
    language: speechLanguageCode(language),
    response_format: "verbose_json",
    timestamp_granularities: ["word"],
    diarize: true,
  });
  for (let attempt = 1; ; attempt++) {
    signal.throwIfAborted();
    let response: Response | undefined;
    let failure: Error | undefined;
    try {
      response = await fetch(ENDPOINT, {
        method: "POST",
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        ]),
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          "X-Title": "ClipRune",
        },
        body,
      });
    } catch (error) {
      signal.throwIfAborted();
      failure =
        error instanceof DOMException && error.name === "TimeoutError"
          ? new Error("Cloud transcription timed out. Try again.")
          : new Error(
              "Could not reach OpenRouter. Check your connection or choose on-device Whisper.",
            );
    }
    if (response) {
      const parsed = await response.json().catch(() => null);
      if (response.ok) {
        if (!parsed || typeof parsed !== "object")
          throw new Error(
            "Cloud transcription returned an unreadable response.",
          );
        const offset = window.startFrame / SAMPLE_RATE;
        const chunks = responseToChunks(parsed, offset);
        return {
          chunks,
          text:
            typeof parsed.text === "string" && parsed.text.trim()
              ? parsed.text.trim()
              : "",
          wordLevel: Array.isArray(parsed.words) && parsed.words.length > 0,
          voices: new Map(
            [...turnsIn(chunks, offset)].map(([speaker, turns]) => [
              speaker,
              describeVoice(window.samples, turns),
            ]),
          ),
        };
      }
      failure = requestError(response.status, parsed);
      // Keys and credits will not fix themselves; throttling and outages might.
      if (![429, 500, 502, 503, 504].includes(response.status)) throw failure;
    }
    if (attempt >= MAX_ATTEMPTS) throw failure;
    await sleep(retryPolicy.baseDelayMs * attempt * attempt, signal);
  }
}

function assemble(results: readonly WindowResult[]): TranscriptionOutput {
  const chunks = results.flatMap((r) => r.chunks);
  const words: Word[] | undefined = results.some((r) => r.wordLevel)
    ? chunks.flatMap((chunk) =>
        chunk.timestamp[0] !== null && chunk.timestamp[1] !== null
          ? [
              {
                text: chunk.text,
                start: chunk.timestamp[0],
                end: chunk.timestamp[1],
                ...(chunk.speaker === undefined
                  ? {}
                  : { speaker: chunk.speaker }),
              },
            ]
          : [],
      )
    : undefined;
  return {
    text: results
      .map((r) => r.text)
      .filter(Boolean)
      .join(" "),
    chunks,
    ...(words ? { words } : {}),
  };
}

/**
 * Transcribe a stream of contiguous 16 kHz samples. `produce` pushes audio into
 * the feed; it is paused while all request slots are busy, so memory stays flat.
 */
export async function transcribeStream(
  produce: (feed: (samples: Float32Array) => Promise<void>) => Promise<void>,
  {
    key,
    language,
    signal,
    onStatus,
    onPartial,
    voices,
    model = CLOUD_SPEECH_MODEL,
  }: CloudOptions,
  totalSeconds?: number,
): Promise<TranscriptionOutput> {
  signal.throwIfAborted();
  const internal = new AbortController();
  const link = () => internal.abort(signal.reason);
  signal.addEventListener("abort", link, { once: true });
  const inner = internal.signal;
  const windower = new SpeechWindower();
  const total = totalSeconds
    ? Math.max(1, Math.ceil(totalSeconds / WINDOW_SECONDS))
    : undefined;
  const results: WindowResult[] = [];
  const numberSpeakers = createSpeakerNumbers(voices);
  const inFlight = new Set<Promise<void>>();
  let failure: unknown;
  let submitted = 0;
  let finished = 0;
  const settled: boolean[] = [];
  let passedOn = 0;
  const settle = (index: number) => {
    finished++;
    settled[index] = true;
    // Windows finish in any order, but are passed on in the order of speech.
    for (; settled[passedOn]; passedOn++) {
      const result = results[passedOn] as WindowResult | undefined;
      if (!result?.chunks.length) continue;
      results[passedOn] = numberSpeakers(result);
      onPartial?.(assemble([results[passedOn]]));
    }
  };

  const submit = async (window: SpeechWindow) => {
    // Backpressure: wait for a free slot before accepting more audio.
    while (inFlight.size >= CONCURRENCY && failure === undefined)
      await Promise.race(inFlight);
    if (failure !== undefined) throw failure;
    let peak = 0;
    for (let i = 0; i < window.samples.length; i++)
      peak = Math.max(peak, Math.abs(window.samples[i]));
    const index = submitted++;
    if (peak < SILENCE_PEAK) {
      settle(index);
      return;
    }
    const task: Promise<void> = transcribeWindow(window, {
      key,
      language,
      signal: inner,
      model,
    })
      .then((result) => {
        results[index] = result;
        settle(index);
        onStatus?.(
          total
            ? `Transcribing with ${model.name}… ${Math.min(finished, total)} of ${total}`
            : `Transcribing with ${model.name}…`,
        );
      })
      .catch((error) => {
        failure ??= error;
        internal.abort(error);
      })
      .finally(() => {
        inFlight.delete(task);
      });
    inFlight.add(task);
  };

  try {
    onStatus?.(`Transcribing with ${model.name}…`);
    await produce(async (samples) => {
      inner.throwIfAborted();
      for (const window of windower.push(samples)) await submit(window);
    });
    for (const window of windower.flush()) await submit(window);
    await Promise.all(inFlight);
    if (failure !== undefined) throw failure;
    signal.throwIfAborted();
  } catch (error) {
    internal.abort(error);
    await Promise.allSettled(inFlight);
    // Report the request failure, not the abort it triggered.
    throw failure ?? error;
  } finally {
    signal.removeEventListener("abort", link);
  }

  return assemble(results.filter(Boolean));
}

/** Transcribe decoded 16 kHz mono samples with a hosted model through OpenRouter. */
export function transcribeSamples(
  samples: Float32Array,
  options: CloudOptions,
): Promise<TranscriptionOutput> {
  return transcribeStream(
    async (feed) => {
      const step = SAMPLE_RATE * 10;
      for (let at = 0; at < samples.length; at += step)
        await feed(samples.subarray(at, Math.min(samples.length, at + step)));
    },
    options,
    samples.length / SAMPLE_RATE,
  );
}

/** What people sound like, given the sound of the moments where they talk. */
const describeVoices = ({ turns }: KnownVoices, samples: Float32Array) =>
  new Map(
    [...turns].map(([speaker, own]) => [speaker, describeVoice(samples, own)]),
  );

/**
 * Decode the source locally, then send short windows to the hosted model. Audio is
 * streamed, so long videos never need their whole soundtrack in memory.
 */
export async function runCloudTranscription({
  source,
  duration,
  excerpt,
  known,
  key,
  language,
  signal,
  onStatus,
  onPartial,
  onWaveform,
  model = CLOUD_SPEECH_MODEL,
}: Omit<CloudOptions, "voices"> & {
  source: Blob;
  duration: number;
  /** Only this is wanted of it. All times are those of the excerpt then. */
  excerpt?: Pick<Excerpt, "duration" | "stretches">;
  /** People who talk in the rest of it, and keep their numbers. */
  known?: KnownVoices;
  onWaveform?: (waveform: Waveform) => void;
}): Promise<TranscriptionOutput> {
  if (!key.trim()) throw new Error("Add your OpenRouter API key in Settings.");
  if (!source.size) throw new Error("This source has no readable audio.");
  if (!Number.isFinite(duration) || duration <= 0)
    throw new Error("This source has no readable audio duration.");
  const size = { duration, bytes: source.size };
  const seconds = excerpt?.duration ?? duration;
  const tooLarge = speechSizeProblem(size, seconds);
  if (tooLarge) throw new Error(tooLarge);
  const options = { key, language, signal, onStatus, onPartial, model };
  onStatus?.("Reading source audio…");
  try {
    const frames = Math.max(1, Math.round(seconds * SAMPLE_RATE));
    const profile = createSoundProfile(frames);
    let consumed = 0;
    // The waveform is a nicety; it must never be able to fail a transcription.
    // It is about all of a source, or about nothing.
    let waveformOk = !excerpt;
    const voices = known && (await meet(source, { duration, signal }, known));
    const output = await transcribeStream(
      async (feed) => {
        await streamSpeech16k(source, {
          duration,
          excerpt,
          signal,
          async onChunk(samples, startFrame) {
            // The waveform needs the same contiguous 16 kHz timeline.
            if (waveformOk)
              try {
                profile.add(samples, startFrame);
              } catch {
                waveformOk = false;
              }
            consumed = startFrame + samples.length;
            await feed(samples);
          },
        });
      },
      { ...options, voices },
      seconds,
    );
    if (waveformOk && consumed >= frames) onWaveform?.(profile.finish());
    return output;
  } catch (error) {
    if (!(error instanceof SoundUnsupportedError)) throw error;
    // Short files can still use the in-memory Web Audio decoder.
    if (!fitsInMemory(size))
      throw new Error(
        `${error.message} Re-export this video as MP4 with AAC audio to transcribe it.`,
      );
    const samples = await prepareAudioSamples(source, {
      duration,
      signal,
      onStage: onStatus,
    });
    signal.throwIfAborted();
    onWaveform?.(profileSound(samples));
    return transcribeSamples(
      excerpt ? samplesOf(samples, excerpt, SAMPLE_RATE) : samples,
      {
        ...options,
        voices:
          known &&
          describeVoices(known, samplesOf(samples, known.excerpt, SAMPLE_RATE)),
      },
    );
  }
}

/** Listens to people who are known already, to recognize them later. */
async function meet(
  source: Blob,
  options: { duration: number; signal: AbortSignal },
  known: KnownVoices,
): Promise<Map<number, Voice>> {
  const { excerpt } = known;
  const samples = new Float32Array(Math.round(excerpt.duration * SAMPLE_RATE));
  if (!samples.length) return describeVoices(known, samples);
  try {
    await streamSpeech16k(source, {
      ...options,
      excerpt,
      onChunk: (chunk, startFrame) => samples.set(chunk, startFrame),
    });
    return describeVoices(known, samples);
  } catch (error) {
    options.signal.throwIfAborted();
    if (error instanceof SoundUnsupportedError) throw error;
    // Everybody is somebody new then, which people can change by hand.
    return describeVoices(known, new Float32Array());
  }
}
