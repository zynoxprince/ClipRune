import {
  loudnessOf,
  quietestStep,
  STEP_SAMPLES,
  STEPS,
  stretchesOf,
} from "./speech-pauses";

/** The rate of what speech models hear. */
const SAMPLE_RATE = 16000;
/** Each request to a cloud model carries about 2 minutes (3.8 MB of WAV). */
export const WINDOW_SECONDS = 120;
/** Windows end at the quietest moment in this trailing span, not mid-word. */
const SPLIT_SEARCH_SECONDS = 8;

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

/** Decides where the first window of some sound ends. */
export type WindowRule = {
  /** How many samples it wants to choose from, unless there are no more. */
  enough: number;
  split: (samples: Float32Array, isLast: boolean) => number;
};
/** Windows of about the same length. */
export function evenWindows(
  windowSeconds = WINDOW_SECONDS,
  searchSeconds = SPLIT_SEARCH_SECONDS,
): WindowRule {
  const size = Math.round(windowSeconds * SAMPLE_RATE);
  const search = Math.round(searchSeconds * SAMPLE_RATE);
  return {
    enough: size + search,
    split: (samples, isLast) =>
      isLast ? samples.length : quietSplit(samples, size, search),
  };
}

/** Seconds in which a model hears enough to understand somebody… */
const LEAST_SECONDS = 8;
/** …and those which are too many, even if nobody pauses. */
const MOST_SECONDS = 20;
/** People take turns, and end their sentences, with pauses this long. */
const PAUSE_SECONDS = 0.5;
/** Without one, a window ends where it is quietest in the end. */
const PAUSE_SEARCH_SECONDS = 5;
/**
 * Windows that end when somebody pauses. Some models compare all that they hear
 * at once, and miss what one person says next to one who sounds different.
 */
export const PAUSE_WINDOWS: WindowRule = {
  enough: Math.round((MOST_SECONDS + PAUSE_SECONDS) * SAMPLE_RATE),
  split(samples, isLast) {
    const loudness = loudnessOf(samples);
    const [pause, least, most] = [
      ...[PAUSE_SECONDS, LEAST_SECONDS, MOST_SECONDS],
    ].map((seconds) => seconds * STEPS);
    const stretches = stretchesOf(loudness, pause);
    for (const [index, { end }] of stretches.slice(0, -1).entries()) {
      const middle = Math.round((end + stretches[index + 1].start) / 2);
      if (middle >= least && middle <= most) return middle * STEP_SAMPLES;
    }
    if (isLast && loudness.length <= most) return samples.length;
    const from = most - PAUSE_SEARCH_SECONDS * STEPS;
    return quietestStep(loudness, from, most) * STEP_SAMPLES;
  },
};

/**
 * Cut a live stream of contiguous 16 kHz samples into windows at quiet frames,
 * holding only about one window of audio at a time.
 */
export class SpeechWindower {
  private pending: Float32Array[] = [];
  private pendingFrames = 0;
  private baseFrame = 0;

  constructor(private readonly rule: WindowRule = evenWindows()) {}

  push(samples: Float32Array): SpeechWindow[] {
    this.pending.push(samples);
    this.pendingFrames += samples.length;
    const out: SpeechWindow[] = [];
    while (this.pendingFrames >= this.rule.enough) out.push(this.next(false));
    return out;
  }

  flush(): SpeechWindow[] {
    const out: SpeechWindow[] = [];
    while (this.pendingFrames) out.push(this.next(true));
    return out;
  }

  private next(isLast: boolean): SpeechWindow {
    const merged = this.merge();
    const split = this.rule.split(merged, isLast);
    const isWhole = split >= merged.length;
    const window = {
      startFrame: this.baseFrame,
      samples: isWhole ? merged : merged.slice(0, split),
    };
    const rest = isWhole ? [] : [merged.slice(split)];
    this.baseFrame += window.samples.length;
    this.pending = rest;
    this.pendingFrames -= window.samples.length;
    return window;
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
