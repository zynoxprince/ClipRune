import { createBandPass } from "./band-pass";
import { SOUND_RATE } from "./waveform";

/** Every second sample is enough for what is lower than 4 kHz. */
const EVERY = 2;
export const TINY_RATE = SOUND_RATE / EVERY;
/** Where voices are heard, and every microphone hears something. In Hertz. */
export const HEARD_BAND = [300, 3400] as const;
/** So many samples share one number, with two bits for each of them. */
const SHARED = 16;
/** How far apart the four values are that a sample can have, for its loudness. */
const STEP = 0.8;

/**
 * A wave in as little memory as it takes to compare it with another one very
 * exactly: an hour of it needs 15 MB. What matters is where it is above zero,
 * and that its loud moments count more than the noise in between.
 */
export type TinyWave = {
  /** Two bits per sample, of which the first one is the lowest. */
  codes: Uint32Array;
  /** How much one step of these is, which tells how loud they are. */
  steps: Float32Array;
};

/** Listens to a sound at `SOUND_RATE`, piece by piece, from its beginning. */
export function createTinyWave(seconds: number) {
  const steps = new Float32Array(Math.ceil((seconds * TINY_RATE) / SHARED));
  const codes = new Uint32Array(steps.length);
  const filter = createBandPass(...HEARD_BAND);
  const few = new Float32Array(SHARED);
  let passed = new Float32Array(1);
  let heard = 0;

  /** Every one of them becomes -1.5, -0.5, 0.5 or 1.5 steps. */
  function keep(block: number) {
    const squares = few.reduce((sum, value) => sum + value * value, 0);
    const step = STEP * Math.sqrt(squares / SHARED);
    let code = 0;
    for (let index = 0; index < SHARED; index++) {
      const level = Math.floor(few[index] / step) + 2;
      code |= Math.max(0, Math.min(3, level)) << (2 * index);
    }
    codes[block] = code;
    steps[block] = step;
  }

  return {
    add(samples: Float32Array) {
      const before = passed[0];
      if (passed.length <= samples.length)
        passed = new Float32Array(samples.length + 1);
      passed[0] = before;
      filter(samples, passed.subarray(1));
      const first = Math.ceil(heard / EVERY);
      const last = Math.ceil((heard + samples.length) / EVERY);
      for (let index = first; index < last; index++) {
        const place = index * EVERY - heard;
        // Voices have little up there. Without help it would be lost.
        few[index % SHARED] = passed[place + 1] - passed[place];
        if (index % SHARED === SHARED - 1) keep(Math.floor(index / SHARED));
      }
      heard += samples.length;
      passed[0] = passed[samples.length];
    },
    finish: (): TinyWave => ({ codes, steps }),
  };
}

/** Writes some samples of it, with silence where it has none. */
export function readTinyWave(
  { codes, steps }: TinyWave,
  first: number,
  into: Float64Array,
) {
  const last = Math.min(into.length, steps.length * SHARED - first);
  into.fill(0);
  for (let place = Math.max(0, -first); place < last; place++) {
    const index = first + place;
    const block = Math.floor(index / SHARED);
    const level = (codes[block] >>> (2 * (index % SHARED))) & 3;
    into[place] = (level - 1.5) * steps[block];
  }
}
