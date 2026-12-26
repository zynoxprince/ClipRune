import { PROJECT_LIMITS } from "./project-limits";
import {
  evenWindows,
  SpeechWindower,
  type SpeechWindow,
  type WindowRule,
} from "./quiet-windows";
import { joinCaptions } from "./sentences";
import { SPEECH_SAMPLE_RATE, type SpeechAudioChunk } from "./speech-windowing";
import type { SpeechChunk } from "./transcript";
import type {
  PartialTranscription,
  TranscriptionOutput,
} from "./transcription-protocol";
import type { Word } from "./types";

export type Recognizer = {
  /** Understands some seconds of sound. Times begin where they do. */
  listen: (samples: Float32Array) => Promise<Word[]>;
  /** How it wants to have a longer sound. */
  windows: WindowRule;
};
/** For models that hear up to 35 seconds at a time, whoever speaks. */
export const LONG_WINDOWS = evenWindows(30, 5);
/** Nobody can be heard in what is quieter than this. */
const SILENCE_PEAK = 0.002;
const isSilent = (samples: Float32Array) =>
  samples.every((sample) => Math.abs(sample) < SILENCE_PEAK);

const chunkOf = ({ text, start, end }: Word): SpeechChunk => ({
  text,
  timestamp: [start, end],
});

/** Transcribes a sound of any length, holding little of it in memory. */
export async function recognizeSpeech(
  sound: AsyncIterable<SpeechAudioChunk> | Iterable<SpeechAudioChunk>,
  { listen, windows }: Recognizer,
  {
    timesWords,
    signal,
    onHeard,
    onPartial,
  }: {
    /** Whether anybody can rely on when a single word is said. */
    timesWords: boolean;
    signal: AbortSignal;
    /** Gets how many samples have been listened to so far. */
    onHeard?: (samples: number) => void;
    /** Gets the words of every window right away. */
    onPartial?: (part: PartialTranscription) => void;
  },
): Promise<TranscriptionOutput> {
  const output = (words: Word[]): PartialTranscription => ({
    chunks: words.map(chunkOf),
    ...(timesWords && { words }),
  });
  const windower = new SpeechWindower(windows);
  const words: Word[] = [];
  const hear = async ({ startFrame, samples }: SpeechWindow) => {
    signal.throwIfAborted();
    const offset = startFrame / SPEECH_SAMPLE_RATE;
    const heard = isSilent(samples) ? [] : await listen(samples);
    signal.throwIfAborted();
    const said = heard.map((word) => ({
      ...word,
      start: offset + word.start,
      end: offset + word.end,
    }));
    if (words.length + said.length > PROJECT_LIMITS.words)
      throw new Error(
        "The generated transcript is too large. Try a shorter recording or import captions.",
      );
    words.push(...said);
    if (said.length) onPartial?.(output(said));
    onHeard?.(startFrame + samples.length);
  };
  for await (const { samples } of sound)
    for (const window of windower.push(samples)) await hear(window);
  for (const window of windower.flush()) await hear(window);
  return {
    text: joinCaptions(words.map(({ text }) => text)),
    ...output(words),
  };
}
