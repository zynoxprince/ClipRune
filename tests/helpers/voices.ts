/** Somebody made of a throat that hums, and a mouth of a certain size. */
export type Person = {
  /** Of the hum, in Hz. */
  pitch: number;
  /** Larger mouths sound darker. */
  mouth: number;
  /** How breathy they are, from 0 to 1. */
  breath: number;
};
export const ANNA: Person = { pitch: 205, mouth: 0.86, breath: 0.25 };
export const BEN: Person = { pitch: 118, mouth: 1.05, breath: 0.1 };
export const CEM: Person = { pitch: 96, mouth: 1.17, breath: 0.45 };

const RATE = 16_000;
/** Where the mouth resonates for the vowels in "far", "see", "you", "bed", "go". */
const VOWELS = [
  [730, 1090, 2440],
  [270, 2290, 3010],
  [300, 870, 2240],
  [530, 1840, 2480],
  [570, 840, 2410],
];

/** Numbers between 0 and 1 that are the same in every run. */
export function dice(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** Lets somebody babble from one second to another, over what is there. */
export function babble(
  samples: Float32Array,
  { pitch, mouth, breath }: Person,
  start: number,
  end: number,
  random: () => number,
) {
  const last = Math.min(samples.length, Math.round(end * RATE));
  // Each resonance remembers its last two values.
  const memory = [0, 0, 0].map(() => [0, 0]);
  let hum = 0;
  let next = 0;
  let vowel = VOWELS[0];
  let loudness = 1;
  let tune = 1;
  for (let at = Math.round(start * RATE); at < last; at++) {
    if (at >= next) {
      // About six syllables in a second.
      next = at + Math.round((0.11 + 0.1 * random()) * RATE);
      vowel = VOWELS[Math.floor(random() * VOWELS.length)];
      loudness = 0.4 + 0.6 * random();
      tune = 0.88 + 0.24 * random();
    }
    hum += (pitch * tune) / RATE;
    const pulse = hum >= 1 ? 1 : 0;
    hum -= pulse;
    let sound = pulse * 8 * (1 - breath) + (random() - 0.5) * breath;
    memory.forEach((past, index) => {
      const frequency = vowel[index] / mouth;
      const width = 0.988 - 0.012 * index;
      const value =
        sound +
        2 * width * Math.cos((2 * Math.PI * frequency) / RATE) * past[0] -
        width * width * past[1];
      past[1] = past[0];
      past[0] = value;
      sound = value * 0.12;
    });
    samples[at] += sound * loudness;
  }
}

/** A quiet room in which people talk one after the other. */
export function conversation(
  seconds: number,
  turns: readonly { who: Person; start: number; end: number }[],
  seed = 1,
): Float32Array {
  const random = dice(seed);
  const samples = Float32Array.from(
    { length: Math.round(seconds * RATE) },
    () => (random() - 0.5) * 0.002,
  );
  for (const { who, start, end } of turns)
    babble(samples, who, start, end, random);
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  return samples.map((sample) => (sample / peak) * 0.5);
}
