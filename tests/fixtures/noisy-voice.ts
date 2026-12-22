/** Something like speech, and noise that is the same in every run. */
export const RATE = 48_000;

/** Evenly spread random numbers from -1 to 1. */
export function createDice(seed = 1) {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return (2 * state) / 2_147_483_647 - 1;
  };
}
export const noise = (
  seconds: number,
  level: number,
  { rate = RATE, seed = 1 } = {},
) => {
  const next = createDice(seed);
  return Float32Array.from(
    { length: Math.round(seconds * rate) },
    () => level * next(),
  );
};
/** Three syllables a second, with intonation, and with rests between them. */
export const voice = (
  seconds: number,
  { rate = RATE, rests = [] as [number, number][] } = {},
) => {
  let phase = 0;
  return Float32Array.from({ length: Math.round(seconds * rate) }, (_, at) => {
    const time = at / rate;
    const melody = Math.sin(4 * time) + 0.6 * Math.sin(11 * time);
    phase += (2 * Math.PI * 140 * (1 + 0.15 * melody)) / rate;
    if (rests.some(([from, to]) => time >= from && time < to)) return 0;
    const syllable = Math.max(0, Math.sin(2 * Math.PI * 1.5 * time)) ** 0.5;
    const other = Math.max(0, -Math.sin(2 * Math.PI * 1.5 * time)) ** 0.5;
    let sum = 0;
    for (let tone = 1; tone <= 20; tone++)
      sum +=
        (Math.sin(phase * tone + tone * tone) / tone) *
        (tone % 2 ? syllable : other + 0.3 * syllable);
    return 0.1 * sum;
  });
};
export const mixed = (...sounds: Float32Array[]) =>
  sounds[0].map((value, at) =>
    sounds.slice(1).reduce((sum, sound) => sum + sound[at], value),
  );

/** The level of a stretch of sound in decibels, for times in seconds. */
export function level(
  sound: ArrayLike<number>,
  from: number,
  to: number,
  rate = RATE,
) {
  let energy = 0;
  const start = Math.round(from * rate);
  const end = Math.round(to * rate);
  for (let at = start; at < end; at++) energy += sound[at] ** 2;
  return 10 * Math.log10(energy / (end - start) + 1e-15);
}
export const difference = (one: Float32Array, two: ArrayLike<number>) =>
  one.map((value, at) => value - two[at]);
