import { prepareAudioSamples } from "./audio-preparation";
import { CLOUD_SPEECH_MODEL, speechLanguageCode } from "./speech-models";
import type { SpeechChunk } from "./transcript";
import type { TranscriptionOutput } from "./transcription-protocol";
import type { Word } from "./types";
import { buildWaveform, type Waveform } from "./waveform";

const ENDPOINT = "https://openrouter.ai/api/v1/audio/transcriptions";
const SAMPLE_RATE = 16000;
/** Each request carries at most ~2 minutes of audio (about 3.8 MB of WAV). */
const WINDOW_SECONDS = 120;
/** Windows end at the quietest moment in this trailing span, not mid-word. */
const SPLIT_SEARCH_SECONDS = 8;
const REQUEST_TIMEOUT_MS = 180_000;
/** Windows quieter than this peak amplitude are skipped as silence. */
const SILENCE_PEAK = 0.002;

type CloudOptions = {
  key: string;
  language: string;
  signal: AbortSignal;
  onStatus?: (message: string) => void;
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

/** Split into ~WINDOW_SECONDS windows, cutting at the quietest nearby frame. */
export function windowBoundaries(
  samples: Float32Array,
  windowSeconds = WINDOW_SECONDS,
  searchSeconds = SPLIT_SEARCH_SECONDS,
): Array<[number, number]> {
  const size = Math.round(windowSeconds * SAMPLE_RATE);
  const search = Math.round(searchSeconds * SAMPLE_RATE);
  const frame = Math.round(0.05 * SAMPLE_RATE);
  const result: Array<[number, number]> = [];
  let start = 0;
  while (start < samples.length) {
    if (samples.length - start <= size + search) {
      result.push([start, samples.length]);
      break;
    }
    let best = start + size;
    let bestEnergy = Infinity;
    for (let at = start + size - search; at <= start + size; at += frame) {
      let energy = 0;
      for (let i = at; i < at + frame; i++) energy += samples[i] * samples[i];
      if (energy < bestEnergy) {
        bestEnergy = energy;
        best = at + frame / 2;
      }
    }
    const end = Math.round(best);
    result.push([start, end]);
    start = end;
  }
  return result;
}

type ScribeWord = {
  word?: unknown;
  start?: unknown;
  end?: unknown;
  speaker?: unknown;
};
type ScribeSegment = { text?: unknown; start?: unknown; end?: unknown };

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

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
            timestamp: [offset + start, finite(end) ? offset + end : null],
            ...(Number.isInteger(speaker) && (speaker as number) >= 0
              ? { speaker: speaker as number }
              : {}),
          },
        ]
      : [];
  if (Array.isArray(body.words) && body.words.length)
    return (body.words as ScribeWord[]).flatMap((w) =>
      toChunk(w?.word, w?.start, w?.end, w?.speaker),
    );
  if (Array.isArray(body.segments))
    return (body.segments as ScribeSegment[]).flatMap((s) =>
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

/** Transcribe decoded 16 kHz mono samples with Scribe v2 through OpenRouter. */
export async function transcribeSamples(
  samples: Float32Array,
  { key, language, signal, onStatus }: CloudOptions,
): Promise<TranscriptionOutput> {
  const windows = windowBoundaries(samples);
  const chunks: SpeechChunk[] = [];
  const texts: string[] = [];
  let wordLevel = false;
  const code = speechLanguageCode(language);
  for (let index = 0; index < windows.length; index++) {
    signal.throwIfAborted();
    const [from, to] = windows[index];
    const part = samples.subarray(from, to);
    let peak = 0;
    for (let i = 0; i < part.length; i++)
      peak = Math.max(peak, Math.abs(part[i]));
    if (peak < SILENCE_PEAK) continue;
    onStatus?.(
      windows.length > 1
        ? `Transcribing with Scribe v2… ${index + 1} of ${windows.length}`
        : "Transcribing with Scribe v2…",
    );
    const data = toBase64(encodeWav(part));
    signal.throwIfAborted();
    let response: Response;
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
        body: JSON.stringify({
          model: CLOUD_SPEECH_MODEL.openRouterId,
          input_audio: { data, format: "wav" },
          language: code,
          response_format: "verbose_json",
          timestamp_granularities: ["word"],
          diarize: true,
        }),
      });
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof DOMException && error.name === "TimeoutError")
        throw new Error("Cloud transcription timed out. Try again.");
      throw new Error(
        "Could not reach OpenRouter. Check your connection or choose on-device Whisper.",
      );
    }
    const body = await response.json().catch(() => null);
    if (!response.ok) throw requestError(response.status, body);
    if (!body || typeof body !== "object")
      throw new Error("Cloud transcription returned an unreadable response.");
    const converted = responseToChunks(body, from / SAMPLE_RATE);
    if (Array.isArray(body.words) && body.words.length) wordLevel = true;
    chunks.push(...converted);
    if (typeof body.text === "string" && body.text.trim())
      texts.push(body.text.trim());
  }
  const words: Word[] | undefined = wordLevel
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
  return { text: texts.join(" "), chunks, ...(words ? { words } : {}) };
}

/** Decode the source locally, then send short windows to Scribe v2. */
export async function runCloudTranscription({
  source,
  duration,
  key,
  language,
  signal,
  onStatus,
  onWaveform,
}: CloudOptions & {
  source: Blob;
  duration: number;
  onWaveform?: (waveform: Waveform) => void;
}): Promise<TranscriptionOutput> {
  if (!key.trim()) throw new Error("Add your OpenRouter API key in Settings.");
  const samples = await prepareAudioSamples(source, {
    duration,
    signal,
    onStage: onStatus,
  });
  signal.throwIfAborted();
  onWaveform?.(buildWaveform(samples));
  return transcribeSamples(samples, { key, language, signal, onStatus });
}
