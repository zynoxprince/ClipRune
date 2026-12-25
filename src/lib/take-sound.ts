import { readerOf } from "./audio-reader";
import { cleanAudio } from "./clean-audio";
import { noiseUnder } from "./clip-noise";
import { channelsOf, decodeAudio, decodeFile } from "./decode-audio";
import { fitsOneClip } from "./export-settings";
import { decibels, measureLoudness } from "./loudness";
import { MIX_RATE } from "./mix-audio";
import { NoAudioError } from "./no-audio-error";
import { createQuietDetector } from "./quiet";
import { NOISE_LEFT, type Range } from "./sound-mix";
import type { Converting } from "./source-file";
import { placePhrases, type VoiceTake } from "./voice-takes";

/** A take as it was recorded, and without most of the noise behind it. */
export type ReadTake = Omit<VoiceTake, "samples"> & {
  recorded: Float32Array;
  quieted: Float32Array;
};
type Wanted = Pick<ReadTake, "id" | "name"> & {
  /** The moment of the clip before which nothing is heard. */
  begins: number;
  /** Which moment of it was seen, by seconds of the recording. */
  at: (seconds: number) => number;
};

/** Gets a recording ready to be heard at the moments that it was made for. */
export async function readTake(file: Blob, wanted: Wanted): Promise<ReadTake> {
  const voice = voiceIn(
    await decodeAudio(file, "a voice"),
    "Nothing was heard. Check the microphone, then try again.",
  );
  return takeOf(voice, withoutHandling(speechIn(voice)), wanted);
}
/** The same for a file that somebody has, which begins at some moment. */
export async function readVoiceFile(
  file: File,
  {
    id,
    begins,
    converting,
  }: Pick<Wanted, "id" | "begins"> & { converting?: Converting },
): Promise<ReadTake> {
  const { buffer } = await decodeFile(file, {
    as: "a voice",
    check(seconds) {
      if (!fitsOneClip(seconds))
        throw new Error("Choose a file of up to 30 minutes.");
    },
    converting,
  });
  const voice = voiceIn(buffer, "This file is silent. Choose another one.");
  return takeOf(voice, speechIn(voice), {
    ...{ id, begins },
    name: file.name.replace(/\.[^.]*$/, "").trim() || "Your file",
    at: (seconds) => begins + seconds,
  });
}

/** Quieter than this, in LUFS, there is only the noise of a room. */
const NOBODY = -50;
type Voice = Pick<ReadTake, "recorded" | "loudness"> & {
  seconds: number;
  /** When nobody says anything. */
  quiet: readonly Range[];
};
function voiceIn(buffer: AudioBuffer, silence: string): Voice {
  const [left, right] = channelsOf(buffer);
  const recorded = right
    ? left.map((value, at) => (value + right[at]) / 2)
    : left;
  const loudness = measureLoudness([recorded], MIX_RATE);
  if (loudness === undefined || loudness < NOBODY)
    throw new NoAudioError(silence);
  const quiet = createQuietDetector(MIX_RATE);
  quiet.add(recorded);
  return {
    ...{ recorded, loudness, quiet: quiet.finish() },
    seconds: recorded.length / MIX_RATE,
  };
}

/** When somebody speaks: everything between the pauses. */
function speechIn({ quiet, seconds }: Voice): Range[] {
  const speech: Range[] = [];
  let from = 0;
  for (const [start, end] of [...quiet, [seconds, seconds]]) {
    if (start > from) speech.push([from, start]);
    from = end;
  }
  return speech;
}
/** Whoever starts or ends a recording may be heard doing that. */
const HANDLING = 0.3;
function withoutHandling(speech: Range[]): Range[] {
  const end = speech[speech.length - 1][1];
  const words = speech.filter(
    ([from, to]) => to > HANDLING && from < end - HANDLING,
  );
  return words.length ? words : speech;
}

/** So many decibels below a voice, nobody hears what is behind it. */
const UNHEARD = 50;
/** Samples of which it is known how loud they are together: 20 ms. */
const WINDOW = MIX_RATE / 50;
/**
 * Whether there is nothing behind a voice, because a machine has made it or a
 * microphone leaves its pauses out. Its own sound would be taken for noise.
 */
function isAlone({ recorded, loudness, quiet }: Voice): boolean {
  const powers = quiet.flatMap(([start, end]) => {
    const first = Math.round(start * MIX_RATE);
    const count = Math.floor(((end - start) * MIX_RATE) / WINDOW);
    return Array.from({ length: count }, (_, index) => {
      const from = first + index * WINDOW;
      return recorded
        .subarray(from, from + WINDOW)
        .reduce((sum, value) => sum + (value * value) / WINDOW, 0);
    });
  });
  // Words fade away, so the middle one says what a pause is like.
  const usual = powers.sort((a, b) => a - b)[powers.length >> 1];
  return usual !== undefined && decibels(usual) < loudness - UNHEARD;
}

/** The page answers after so many milliseconds of work at the latest. */
const BUSY_MS = 40;
/** Lets it do something else in between. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function takeOf(
  voice: Voice,
  speech: Range[],
  { id, name, begins, at }: Wanted,
): Promise<ReadTake> {
  const { recorded, loudness } = voice;
  await breathe();
  return {
    ...{ id, name, recorded, loudness, speech },
    quieted: isAlone(voice) ? recorded : await withoutNoise(voice),
    phrases: placePhrases(speech, at, begins),
  };
}

async function withoutNoise({ recorded, seconds }: Voice) {
  const reader = readerOf([recorded], MIX_RATE);
  const noise = await noiseUnder(reader, [[0, seconds]]);
  const quieted = new Float32Array(recorded.length);
  let since = performance.now();
  await cleanAudio(reader, {
    least: NOISE_LEFT.reduce,
    noise,
  }).decode(async ({ planes: [plane], startFrame }) => {
    quieted.set(plane, startFrame);
    if (performance.now() - since < BUSY_MS) return;
    await breathe();
    since = performance.now();
  });
  return quieted;
}
