// @ts-check
/**
 * Takes steady noise out of a recording: a fan, hiss, hum, a street. It knows
 * how strong the noise is at every pitch, looks at about 40 ms at a time, and
 * turns down whatever does not stand out from it.
 *
 * Exports import this file. The preview loads the same file as an AudioWorklet,
 * and browsers get it exactly as it is written here: it has to stay JavaScript,
 * and must not import anything.
 */

/**
 * How strong the noise of a recording is: its power at evenly spaced pitches,
 * from 0 Hz up to half of the sample rate.
 * @typedef {{ sampleRate: number, powers: Float32Array }} Noise
 */
/**
 * `least` is what remains of the noise, as a share of its amplitude. `noise`
 * is what was measured already; without it, the first two seconds show it.
 * @typedef {{ least?: number, noise?: Noise }} NoiseSettings
 */

/** Seconds from the start of a clip that show how it sounds without a voice. */
export const NOISE_SECONDS = 4;
/** The same where nobody can listen in advance. Until then, nothing changes. */
const FIRST_SECONDS = 2;

/** At least this long at a time, so that single tones can be told apart. */
const FRAME_SECONDS = 0.03;
/** Below this power, about -85 dB, a recording is silent, or muted. */
const SILENCE = 3e-9;

/** @param {number} decibels */
const times = (decibels) => 10 ** (decibels / 10);
/** Never more noise than noise, so that nothing is divided by zero. */
const TINY = 1e-12;

/** Exponents that `fade` can answer, and in which steps. */
const FADED = 64;
const STEPS = 128;
const powersOfE = Float64Array.from({ length: FADED * STEPS + 2 }, (_, at) =>
  Math.exp(-at / STEPS),
);
/**
 * e to the power of -x, from a table: this is asked for all the time.
 * @param {number} x at least 0
 */
function fade(x) {
  const place = Math.min(FADED, x) * STEPS;
  const at = Math.floor(place);
  return powersOfE[at] + (powersOfE[at + 1] - powersOfE[at]) * (place - at);
}

/**
 * How likely it is that there is more than noise, by how strong the sound is
 * compared to the noise. A voice is expected to be `stronger` times as strong;
 * the more independent `looks` an average contains, the clearer the answer.
 * @param {number} stronger
 * @param {number} looks
 */
function createJudge(stronger, looks) {
  const scale = (1 + stronger) ** looks;
  const slope = (looks * stronger) / (1 + stronger);
  return (/** @type {number} */ ratio) => 1 / (1 + scale * fade(slope * ratio));
}

/** @param {number} sampleRate */
function frameSize(sampleRate) {
  let size = 256;
  while (size < FRAME_SECONDS * sampleRate) size *= 2;
  return size;
}
/**
 * Applied before and after the work, two overlapping frames add up to one.
 * @param {number} size
 */
const createWindow = (size) =>
  Float64Array.from({ length: size }, (_, at) =>
    Math.sin((Math.PI * at) / size),
  );

/**
 * A fast Fourier transform of complex numbers, in place. With both parts
 * swapped it goes the other way, up to a factor of `size`.
 * @param {number} size a power of two
 */
export function createTransform(size) {
  const bits = Math.log2(size);
  const cosines = new Float64Array(size);
  const sines = new Float64Array(size);
  /** @type {number[]} */
  const swaps = [];
  for (let at = 0; at < size; at++) {
    cosines[at] = Math.cos((2 * Math.PI * at) / size);
    sines[at] = -Math.sin((2 * Math.PI * at) / size);
    let mirrored = 0;
    for (let bit = 0; bit < bits; bit++)
      if (at & (1 << bit)) mirrored |= size >> (bit + 1);
    if (at < mirrored) swaps.push(at, mirrored);
  }
  return (/** @type {Float64Array} */ re, /** @type {Float64Array} */ im) => {
    for (let pair = 0; pair < swaps.length; pair += 2) {
      const one = swaps[pair];
      const two = swaps[pair + 1];
      const real = re[one];
      const imaginary = im[one];
      re[one] = re[two];
      im[one] = im[two];
      re[two] = real;
      im[two] = imaginary;
    }
    let quarter = 1;
    if (bits % 2) {
      for (let a = 0; a < size; a += 2) {
        const real = re[a + 1];
        const imaginary = im[a + 1];
        re[a + 1] = re[a] - real;
        im[a + 1] = im[a] - imaginary;
        re[a] += real;
        im[a] += imaginary;
      }
      quarter = 2;
    }
    // Four parts at a time become one that is four times as long.
    for (; quarter < size; quarter *= 4) {
      const stride = size / (4 * quarter);
      for (let step = 0; step < quarter; step++) {
        const turn = step * stride;
        const c1 = cosines[turn];
        const s1 = sines[turn];
        const c2 = cosines[2 * turn];
        const s2 = sines[2 * turn];
        const c3 = cosines[3 * turn];
        const s3 = sines[3 * turn];
        for (let a = step; a < size; a += 4 * quarter) {
          const b = a + quarter;
          const c = b + quarter;
          const d = c + quarter;
          const br = re[b] * c2 - im[b] * s2;
          const bi = re[b] * s2 + im[b] * c2;
          const cr = re[c] * c1 - im[c] * s1;
          const ci = re[c] * s1 + im[c] * c1;
          const dr = re[d] * c3 - im[d] * s3;
          const di = re[d] * s3 + im[d] * c3;
          const evenR = re[a] + br;
          const evenI = im[a] + bi;
          const oddR = re[a] - br;
          const oddI = im[a] - bi;
          re[a] = evenR + cr + dr;
          im[a] = evenI + ci + di;
          re[c] = evenR - cr - dr;
          im[c] = evenI - ci - di;
          re[b] = oddR + ci - di;
          im[b] = oddI + dr - cr;
          re[d] = oddR - ci + di;
          im[d] = oddI - dr + cr;
        }
      }
    }
  };
}

/**
 * The power at one pitch, on average over the channels. Both of them went
 * through one transform, the right one as the imaginary part.
 * @param {Float64Array} re
 * @param {Float64Array} im
 * @param {number} bin
 * @param {number} channels
 */
function powerAt(re, im, bin, channels) {
  const mirrored = bin && re.length - bin;
  return (
    (re[bin] * re[bin] +
      im[bin] * im[bin] +
      re[mirrored] * re[mirrored] +
      im[mirrored] * im[mirrored]) /
      (2 * channels) +
    TINY
  );
}

/**
 * Finds out how much noise there is under a sound: what every pitch falls back
 * to between words.
 * @param {number} sampleRate
 */
function createMeter(sampleRate) {
  const hop = frameSize(sampleRate) / 2;
  // An average over a few frames, because noise is a lottery at every moment.
  const memory = Math.exp(-hop / sampleRate / 0.06);
  /** @type {Float64Array[]} */
  const frames = [];
  return {
    /** Seconds of sound that were heard. */
    seconds: () => (frames.length * hop) / sampleRate,
    /**
     * Hears one more transformed frame.
     * @param {Float64Array} re
     * @param {Float64Array} im
     * @param {number} channels
     */
    add(re, im, channels) {
      const last = frames[frames.length - 1];
      frames.push(
        Float64Array.from({ length: hop + 1 }, (_, bin) => {
          const power = powerAt(re, im, bin, channels);
          return last ? memory * last[bin] + (1 - memory) * power : power;
        }),
      );
    },
    /** @returns {Noise | undefined} */
    finish() {
      if (!frames.length) return undefined;
      const low = Math.floor(0.15 * (frames.length - 1));
      const powers = Float32Array.from(
        { length: hop + 1 },
        // Even an average is a little too low at its lower end.
        (_, bin) => 1.15 * frames.map((frame) => frame[bin]).sort(byValue)[low],
      );
      return { sampleRate, powers };
    },
  };
}
/** @param {number} a @param {number} b */
const byValue = (a, b) => a - b;
/** Also not, where a broken file holds something that is no number. */
const isAudible = (/** @type {number} */ power) =>
  power >= SILENCE && power < Infinity;

/**
 * How much noise there is under a sound, or undefined for silence.
 * @param {readonly Float32Array[]} planes one or two channels
 * @param {number} sampleRate
 */
export function measureNoise(planes, sampleRate) {
  const size = frameSize(sampleRate);
  const transform = createTransform(size);
  const window = createWindow(size);
  const meter = createMeter(sampleRate);
  for (let start = 0; start + size <= planes[0].length; start += size / 2) {
    const [re, im] = [new Float64Array(size), new Float64Array(size)];
    let energy = 0;
    for (const [side, plane] of planes.entries())
      for (let at = 0; at < size; at++) {
        const value = plane[start + at];
        energy += value * value;
        (side ? im : re)[at] = value * window[at];
      }
    if (!isAudible(energy / (size * planes.length))) continue;
    transform(re, im);
    meter.add(re, im, planes.length);
  }
  return meter.finish();
}

/**
 * Works through a sound with one or two channels, in pieces of any length. The
 * result comes `delay` frames later.
 * @param {number} sampleRate
 * @param {NoiseSettings} settings
 */
export function createNoiseRemover(sampleRate, settings) {
  const size = frameSize(sampleRate);
  const hop = size / 2;
  const bins = hop + 1;
  const transform = createTransform(size);
  const window = createWindow(size);
  /** What remains after a frame of a quantity that lasts so many seconds. */
  const memory = (/** @type {number} */ seconds) =>
    Math.exp(-hop / sampleRate / seconds);
  const reach = (/** @type {number} */ hertz) =>
    Math.max(1, Math.round((hertz * size) / sampleRate));

  // Whether a single pitch is noise: this decides what the noise is like.
  const isVoice = createJudge(times(15), 1);
  const noiseMemory = memory(0.07);
  const voiceMemory = memory(0.15);
  /** What stands out for seconds without a break is new noise, not a voice. */
  const LONG = 0.998;
  // Whether a voice is heard: a tone of it is as wide as a few pitches…
  const near = {
    reach: reach(50),
    memory: memory(0.03),
    judge: createJudge(times(3), 3),
  };
  // …and never comes alone, while single pitches of noise often stand out.
  const wide = {
    reach: reach(500),
    memory: memory(0.08),
    judge: createJudge(times(7), 24),
  };
  const strengthMemory = memory(0.4);
  const weakest = times(-18);
  const release = memory(0.03);

  const zeros = () => new Float64Array(bins);
  /** The power of the noise, as far as it is known. */
  const noise = zeros();
  /** How sure it was lately that there is a voice. */
  const voice = zeros().fill(0.5);
  /** How far the sound stands out: right now, and lately around each pitch. */
  const ratios = zeros();
  const nearby = zeros().fill(1);
  const widely = zeros().fill(1);
  /** Sums from the lowest pitch on, for averages of any width. */
  const nearSums = new Float64Array(bins + 1);
  const wideSums = new Float64Array(bins + 1);
  /** The power of the voice in the frame before. */
  const passed = zeros();
  const gains = zeros();
  let least = 1;
  /** Listens first, unless somebody else did that already. */
  let meter = settings.noise ? undefined : createMeter(sampleRate);

  const input = [new Float64Array(size), new Float64Array(size)];
  const output = [new Float64Array(size), new Float64Array(size)];
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let channels = 1;
  let filled = 0;

  /** @param {NoiseSettings} settings */
  function set({ least: share = least, noise: measured }) {
    least = share;
    if (!measured) return;
    // It may have been measured at another rate than this sound is played at.
    const { powers } = measured;
    const last = powers.length - 1;
    const rates = sampleRate / measured.sampleRate;
    const sizes = size / (2 * last);
    for (let bin = 0; bin < bins; bin++) {
      const place = Math.min(last, (bin * rates) / sizes);
      const at = Math.floor(place);
      const next = powers[Math.min(last, at + 1)];
      const power = powers[at] + (next - powers[at]) * (place - at);
      noise[bin] = power * rates * sizes;
    }
    meter = undefined;
  }
  set(settings);
  gains.fill(least);

  /**
   * @param {Float64Array} sums
   * @param {number} bin
   * @param {number} reach
   */
  function average(sums, bin, reach) {
    const from = Math.max(0, bin - reach);
    const to = Math.min(bins, bin + reach + 1);
    return (sums[to] - sums[from]) / (to - from);
  }

  /** Learns from this frame what is noise. */
  function listen() {
    for (let bin = 0; bin < bins; bin++) {
      const power = powerAt(re, im, bin, channels);
      const heard = isVoice(power / noise[bin]);
      voice[bin] = voiceMemory * voice[bin] + (1 - voiceMemory) * heard;
      const share =
        (1 - noiseMemory) *
        (1 - (voice[bin] > LONG ? Math.min(LONG, heard) : heard));
      noise[bin] += share * (power - noise[bin]);
      const ratio = power / noise[bin];
      ratios[bin] = ratio;
      nearby[bin] += (1 - near.memory) * (ratio - nearby[bin]);
      widely[bin] += (1 - wide.memory) * (Math.min(20, ratio) - widely[bin]);
      nearSums[bin + 1] = nearSums[bin] + nearby[bin];
      wideSums[bin + 1] = wideSums[bin] + widely[bin];
    }
  }
  /** Turns down what is noise. */
  function clean() {
    for (let bin = 0; bin < bins; bin++) {
      const heard =
        near.judge(average(nearSums, bin, near.reach)) *
        wide.judge(average(wideSums, bin, wide.reach));
      // How strong the voice is without the noise, from now and just before.
      const strength = Math.max(
        weakest,
        strengthMemory * (passed[bin] / noise[bin]) +
          (1 - strengthMemory) * Math.max(0, ratios[bin] - 1),
      );
      const share = strength / (1 + strength);
      passed[bin] = share * ratios[bin] * noise[bin];
      const certain = heard * heard;
      const gain = Math.max(
        least,
        certain * Math.sqrt(share) + (1 - certain) * least,
        // Words fade away; noise must not cut them off.
        release * gains[bin],
      );
      gains[bin] = gain;
      re[bin] *= gain;
      im[bin] *= gain;
      if (!bin || bin === hop) continue;
      re[size - bin] *= gain;
      im[size - bin] *= gain;
    }
  }
  function work() {
    let energy = 0;
    const [left, right] = input;
    for (let at = 0; at < size; at++) {
      energy += left[at] * left[at] + right[at] * right[at];
      re[at] = left[at] * window[at];
      im[at] = right[at] * window[at];
    }
    if (!isAudible(energy / (size * channels))) {
      // Silence tells nothing about the noise that returns after it.
      passed.fill(0);
      return;
    }
    transform(re, im);
    if (meter) {
      // A guess could take the first word for noise, so that waits.
      meter.add(re, im, channels);
      if (meter.seconds() >= FIRST_SECONDS) set({ noise: meter.finish() });
    } else {
      listen();
      clean();
    }
    transform(im, re);
    for (let at = 0; at < size; at++) {
      output[0][at] += (re[at] * window[at]) / size;
      output[1][at] += (im[at] * window[at]) / size;
    }
  }

  return {
    /** Frames until a sound that went in comes out again. */
    delay: size,
    set,
    /**
     * Replaces the sound in these channels.
     * @param {readonly Float32Array[]} planes one or two
     */
    process(planes) {
      channels = planes.length;
      for (let at = 0; at < planes[0].length; at++) {
        for (let side = 0; side < 2; side++) {
          const plane = planes[side];
          input[side][hop + filled] = plane ? plane[at] : 0;
          if (plane) plane[at] = output[side][filled];
        }
        if (++filled < hop) continue;
        filled = 0;
        for (const sound of output) sound.copyWithin(0, hop).fill(0, hop);
        work();
        for (const sound of input) sound.copyWithin(0, hop);
      }
    },
  };
}

// In an AudioWorklet, this file is all there is.
const { AudioWorkletProcessor, registerProcessor } = /** @type {any} */ (
  globalThis
);
if (registerProcessor)
  registerProcessor(
    "noise-remover",
    class extends AudioWorkletProcessor {
      /** @param {{ processorOptions: NoiseSettings }} options */
      constructor({ processorOptions }) {
        super();
        const remover = createNoiseRemover(
          /** @type {any} */ (globalThis).sampleRate,
          processorOptions,
        );
        this.remover = remover;
        this.closed = false;
        this.port.onmessage = (
          /** @type {{ data: NoiseSettings | null }} */ { data },
        ) => {
          if (data) remover.set(data);
          else this.closed = true;
        };
      }
      /**
       * @param {Float32Array[][]} inputs
       * @param {Float32Array[][]} outputs
       */
      process([input], [output]) {
        for (const [side, plane] of output.entries())
          if (input[side]) plane.set(input[side]);
        this.remover.process(output);
        // Browsers keep a processor until it says that it is done.
        return !this.closed;
      }
    },
  );
