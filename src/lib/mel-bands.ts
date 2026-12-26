/** The rate that speech models hear at. */
const RATE = 16000;
/** They look at a sound every 10 ms. */
const HOP = RATE / 100;

/** How much higher tones have to be to sound evenly higher. */
type Scale = {
  toMel: (hz: number) => number;
  toHz: (mel: number) => number;
  /** Wide bands are not louder than narrow ones. */
  isLevelled: boolean;
};
/** Even steps up to 1 kHz, and growing ones from there on. */
const GROWTH = Math.log(6.4) / 27;
const SLANEY: Scale = {
  toMel: (hz) =>
    hz < 1000 ? (3 * hz) / 200 : 15 + Math.log(hz / 1000) / GROWTH,
  toHz: (mel) =>
    mel < 15 ? (200 * mel) / 3 : 1000 * Math.exp(GROWTH * (mel - 15)),
  isLevelled: true,
};
const HTK: Scale = {
  toMel: (hz) => 2595 * Math.log10(1 + hz / 700),
  toHz: (mel) => 700 * (10 ** (mel / 2595) - 1),
  isLevelled: false,
};

/** What a speech model was trained to see of a sound. */
export type SoundView = {
  bands: number;
  /** Samples that are looked at together. */
  window: Float64Array;
  /** The same, and nothing around them, for a finer look: 2ⁿ or 5 × 2ⁿ. */
  size: number;
  /** Whether the first look is at the beginning, with nothing before it. */
  isCentred: boolean;
  /** Lifts high tones, which are quieter in speech. */
  preemphasis: number;
  scale: Scale;
  /** The logarithm of how loud a band is, also of silence. */
  loudness: (power: number) => number;
  /** Whether each band is compared with what it is like in all of the sound. */
  isRelative: boolean;
};
/** Fades in and out, over so many samples in all. */
const hann = (length: number, steps: number) =>
  Float64Array.from(
    { length },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / steps),
  );
export const COHERE_VIEW: SoundView = {
  bands: 128,
  window: hann(400, 399),
  size: 512,
  isCentred: true,
  preemphasis: 0.97,
  scale: SLANEY,
  loudness: (power) => Math.log(power + 2 ** -24),
  isRelative: true,
};
export const GIGAAM_VIEW: SoundView = {
  bands: 64,
  window: hann(320, 320),
  size: 320,
  isCentred: false,
  preemphasis: 0,
  scale: HTK,
  loudness: (power) => Math.log(Math.min(1e9, Math.max(1e-9, power))),
  isRelative: false,
};

/** Tells how loud every tone in some samples is. */
function createSpectrum(size: number) {
  const parts = size % 5 ? 1 : 5;
  const length = size / parts;
  const [cos, sin] = [Math.cos, Math.sin].map((wave) =>
    Float64Array.from({ length: size }, (_, i) =>
      wave((-2 * Math.PI * i) / size),
    ),
  );
  const levels = Math.log2(length);
  const reversed = Array.from({ length }, (_, index) => {
    let other = 0;
    for (let bit = 0; bit < levels; bit++)
      if (index & (1 << bit)) other |= 1 << (levels - 1 - bit);
    return other;
  });
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  /** The usual fast way, in place, for one part of them. */
  const transform = (from: number) => {
    for (let span = 2; span <= length; span *= 2)
      for (let start = from; start < from + length; start += span)
        for (let k = 0; k < span / 2; k++) {
          const [a, b] = [start + k, start + k + span / 2];
          const turn = (k * size) / span;
          const x = re[b] * cos[turn] - im[b] * sin[turn];
          const y = re[b] * sin[turn] + im[b] * cos[turn];
          re[b] = re[a] - x;
          im[b] = im[a] - y;
          re[a] += x;
          im[a] += y;
        }
  };
  return (samples: Float64Array, power: Float64Array) => {
    im.fill(0);
    for (let part = 0; part < parts; part++) {
      for (let i = 0; i < length; i++)
        re[part * length + reversed[i]] = samples[part + i * parts];
      transform(part * length);
    }
    for (let tone = 0; tone < power.length; tone++) {
      let x = 0;
      let y = 0;
      for (let part = 0; part < parts; part++) {
        const at = part * length + (tone % length);
        const turn = (part * tone) % size;
        x += re[at] * cos[turn] - im[at] * sin[turn];
        y += re[at] * sin[turn] + im[at] * cos[turn];
      }
      power[tone] = x * x + y * y;
    }
  };
}

type Band = { first: number; weights: Float64Array };
/** Which tones are in each band, and how much they count there. */
function bandsOf({ bands, size, scale }: SoundView): Band[] {
  const top = scale.toMel(RATE / 2);
  const edgeOf = (band: number) => scale.toHz((top * band) / (bands + 1));
  return Array.from({ length: bands }, (_, band) => {
    const [low, middle, high] = [band, band + 1, band + 2].map(edgeOf);
    const level = scale.isLevelled ? 2 / (high - low) : 1;
    const weights: number[] = [];
    let first = 0;
    for (let tone = 0; tone <= size / 2; tone++) {
      const hz = (tone * RATE) / size;
      const slope = Math.min(
        (hz - low) / (middle - low),
        (high - hz) / (high - middle),
      );
      if (slope <= 0) continue;
      if (!weights.length) first = tone;
      weights.push(slope * level);
    }
    return { first, weights: Float64Array.from(weights) };
  });
}

export type MelBands = {
  /** Band after band, moment after moment. */
  data: Float32Array;
  frames: number;
};
/** Prepares sounds for a model, just like the tools it was trained with. */
export function createMelBands(view: SoundView) {
  const { bands, window, size, isCentred, preemphasis, loudness } = view;
  const bank = bandsOf(view);
  const spectrum = createSpectrum(size);
  const seen = new Float64Array(size);
  const power = new Float64Array(size / 2 + 1);
  const margin = (size - window.length) / 2;
  return (samples: Float32Array): MelBands => {
    const frames = isCentred
      ? Math.floor(samples.length / HOP)
      : Math.max(0, Math.floor((samples.length - window.length) / HOP) + 1);
    const data = new Float32Array(frames * bands);
    for (let frame = 0; frame < frames; frame++) {
      const start = frame * HOP - (isCentred ? window.length / 2 : 0);
      for (let i = 0; i < window.length; i++) {
        const at = start + i;
        const sample = samples[at] ?? 0;
        const before = at > 0 ? (samples[at - 1] ?? 0) : 0;
        seen[margin + i] =
          at < 0 || at >= samples.length
            ? 0
            : (sample - preemphasis * before) * window[i];
      }
      spectrum(seen, power);
      bank.forEach(({ first, weights }, band) => {
        let sum = 0;
        for (let i = 0; i < weights.length; i++)
          sum += weights[i] * power[first + i];
        data[frame * bands + band] = loudness(sum);
      });
    }
    if (view.isRelative && frames > 1)
      for (let band = 0; band < bands; band++) compare(data, band, bands);
    return { data, frames };
  };
}

/** Keeps a band finite that never changes. */
const LEAST_SPREAD = 1e-5;
/** How far a band is from its usual loudness, compared with how much it changes. */
function compare(data: Float32Array, band: number, bands: number) {
  const frames = data.length / bands;
  let mean = 0;
  for (let at = band; at < data.length; at += bands) mean += data[at] / frames;
  let squares = 0;
  for (let at = band; at < data.length; at += bands)
    squares += (data[at] - mean) ** 2;
  const spread = Math.sqrt(squares / (frames - 1)) + LEAST_SPREAD;
  for (let at = band; at < data.length; at += bands)
    data[at] = (data[at] - mean) / spread;
}
