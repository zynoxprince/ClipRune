import {
  MAX_AUDIO_PREPARATION_BYTES,
  MAX_AUDIO_PREPARATION_SECONDS,
} from "./audio-preparation";

export type SpeechSource = { duration: number; bytes: number };

/** Audio is streamed, so longer videos take longer but need no more memory. */
export const MAX_SPEECH_SECONDS = 4 * 60 * 60;
/** Browsers read big files lazily, but keep a sane ceiling. */
export const MAX_SPEECH_BYTES = 8 * 1024 * 1024 * 1024;

/** Whether all of a source's audio may be decoded into memory at once. */
export function fitsInMemory({ duration, bytes }: SpeechSource): boolean {
  return (
    duration <= MAX_AUDIO_PREPARATION_SECONDS &&
    bytes <= MAX_AUDIO_PREPARATION_BYTES
  );
}

/** Why a source is too much to transcribe in this browser, if it is. */
export function speechSizeProblem(
  source: SpeechSource,
  /** How much of it is wanted, in seconds. */
  heard = source.duration,
): string | undefined {
  if (heard > MAX_SPEECH_SECONDS || source.bytes > MAX_SPEECH_BYTES)
    return "Videos can be transcribed up to 4 hours and 8 GB.";
  // Without WebCodecs there is only Web Audio, which decodes all or nothing.
  if (typeof AudioDecoder === "undefined" && !fitsInMemory(source))
    return "This browser can only transcribe videos up to 20 minutes and 100 MiB. A current Chrome, Edge, Firefox or Safari reads longer ones.";
}
