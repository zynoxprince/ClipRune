import { createLoudnessMeter } from "./loudness";
import { createQuietDetector, type QuietRange } from "./quiet";
import { createLevelMeter } from "./sound-levels";

export type Waveform = {
  peaks: number[];
  duration: number;
  /** Silent stretches; absent when nobody has listened for them yet. */
  quiet?: QuietRange[];
  /**
   * How loud each of many equal windows is, in decibels below full scale.
   * Absent when it was not measured.
   */
  loudness?: number[];
  /** Twenty levels for each second, for pictures that move with the sound. */
  levels?: string;
};
/** Normalized peak envelope. The waveform shows relative level, not loudness units. */
export function buildWaveform(
  samples: Float32Array,
  sampleRate = 16000,
  bins = 1200,
): Waveform {
  if (!samples.length || sampleRate <= 0 || !Number.isFinite(sampleRate))
    throw new Error("No decodable audio was found.");
  const count = Math.min(Math.max(1, Math.floor(bins)), 4096, samples.length);
  const peaks: number[] = [];
  let maximum = 0;
  for (let i = 0; i < count; i++) {
    const start = Math.floor((i * samples.length) / count);
    const end = Math.floor(((i + 1) * samples.length) / count);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const value = Math.abs(samples[j]);
      if (Number.isFinite(value)) peak = Math.max(peak, value);
    }
    peaks.push(peak);
    maximum = Math.max(maximum, peak);
  }
  return {
    duration: samples.length / sampleRate,
    peaks: peaks.map((p) =>
      maximum ? Math.round((p / maximum) * 1000) / 1000 : 0,
    ),
  };
}

/** Accumulate source-ordered PCM into a bounded peak envelope without retaining chunks. */
export function createWaveformAccumulator(
  totalFrames: number,
  sampleRate = 16000,
  bins = 1200,
): {
  add: (samples: Float32Array, startFrame: number) => void;
  finish: () => Waveform;
} {
  if (!Number.isSafeInteger(totalFrames) || totalFrames <= 0)
    throw new Error("Waveform frame count must be a positive safe integer.");
  if (!Number.isFinite(sampleRate) || sampleRate <= 0)
    throw new Error("Waveform sample rate must be finite and positive.");
  const duration = totalFrames / sampleRate;
  if (!Number.isFinite(duration) || duration > 24 * 60 * 60)
    throw new Error("Waveform audio must be no longer than 24 hours.");
  const count = Math.min(Math.max(1, Math.floor(bins)), 4096, totalFrames);
  if (!Number.isSafeInteger(count))
    throw new Error("Choose a valid waveform bin count.");

  // Only these <=4096 values survive an add call. Boundaries are defined from
  // the complete source length, so packet partitioning cannot move a transient.
  const peaks = new Array<number>(count).fill(0);
  let maximum = 0;
  let consumedFrames = 0;
  let bin = 0;
  const binEnd = () =>
    bin === count - 1
      ? totalFrames
      : Math.floor(((bin + 1) * totalFrames) / count);
  let nextBinEnd = binEnd();
  let finished = false;

  return {
    add(samples, startFrame) {
      if (finished) throw new Error("This waveform has already finished.");
      if (!(samples instanceof Float32Array) || !samples.length)
        throw new Error("Supply a non-empty Float32Array waveform chunk.");
      if (!Number.isSafeInteger(startFrame) || startFrame < 0)
        throw new Error(
          "Waveform chunk start must be a nonnegative safe integer.",
        );
      if (startFrame !== consumedFrames)
        throw new Error(
          "Waveform chunks must be contiguous, without gaps or overlaps.",
        );
      if (samples.length > totalFrames - consumedFrames)
        throw new Error(
          "Waveform chunk exceeds the declared source frame count.",
        );

      for (let index = 0; index < samples.length; index++) {
        while (consumedFrames >= nextBinEnd) {
          bin++;
          nextBinEnd = binEnd();
        }
        const value = Math.abs(samples[index]);
        if (Number.isFinite(value) && value > peaks[bin]) {
          peaks[bin] = value;
          maximum = Math.max(maximum, value);
        }
        consumedFrames++;
      }
    },
    finish() {
      if (finished) throw new Error("This waveform has already finished.");
      if (consumedFrames !== totalFrames)
        throw new Error(
          "Waveform audio is incomplete; add all source frames before finishing.",
        );
      finished = true;
      return {
        duration,
        peaks: peaks.map((peak) =>
          maximum ? Math.round((peak / maximum) * 1000) / 1000 : 0,
        ),
      };
    },
  };
}

/** Everything here is found out about sound at this rate. */
export const SOUND_RATE = 16_000;
/** Longer sources get more detail, up to what a project may store. */
const peakCount = (seconds: number) =>
  Math.min(4096, Math.max(1200, Math.round(seconds * 2)));

/** Hears 16 kHz audio once for everything that somebody may want to know. */
export function createSoundProfile(totalFrames: number) {
  const waveform = createWaveformAccumulator(
    totalFrames,
    SOUND_RATE,
    peakCount(totalFrames / SOUND_RATE),
  );
  const quiet = createQuietDetector(SOUND_RATE);
  const loudness = createLoudnessMeter(totalFrames, SOUND_RATE);
  const levels = createLevelMeter(SOUND_RATE);
  return {
    add(samples: Float32Array, startFrame: number) {
      waveform.add(samples, startFrame);
      quiet.add(samples);
      loudness.add(samples);
      levels.add(samples);
    },
    finish: (): Waveform => ({
      ...waveform.finish(),
      quiet: quiet.finish(),
      loudness: loudness.finish(),
      levels: levels.finish(),
    }),
  };
}

/** The same for audio that is in memory already. */
export function profileSound(samples: Float32Array): Waveform {
  const quiet = createQuietDetector(SOUND_RATE);
  const loudness = createLoudnessMeter(samples.length, SOUND_RATE);
  quiet.add(samples);
  loudness.add(samples);
  return {
    ...sketchSound(samples),
    quiet: quiet.finish(),
    loudness: loudness.finish(),
  };
}
/** Only what is good enough to look at, for sound that is not placed exactly. */
export function sketchSound(samples: Float32Array): Waveform {
  const levels = createLevelMeter(SOUND_RATE);
  levels.add(samples);
  return {
    ...buildWaveform(
      samples,
      SOUND_RATE,
      peakCount(samples.length / SOUND_RATE),
    ),
    levels: levels.finish(),
  };
}
