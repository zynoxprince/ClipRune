import { SOUND_RATE } from "../../src/lib/waveform";
import { createDice } from "./noisy-voice";

/**
 * Something that begins and ends like talk, in every run the same: syllables of
 * all kinds, with short and long rests between them, at `SOUND_RATE`.
 */
export function talk(seconds: number, seed = 1): Float32Array {
  // Dice with seeds next to each other would roll nearly the same.
  const dice = createDice(1 + (Math.imul(seed, 0x9e3779b1) >>> 1));
  const between = (least: number, most: number) =>
    least + ((dice() + 1) / 2) * (most - least);
  const sound = new Float32Array(Math.round(seconds * SOUND_RATE));
  for (let time = between(0, 0.3); time < seconds;) {
    const length = between(0.09, 0.28);
    const pitch = between(100, 230);
    const level = between(0.03, 0.12);
    // Where a mouth lets most of a voice through
    const formants = [
      between(300, 800),
      between(900, 2300),
      between(2500, 3600),
    ];
    const hiss = between(-0.4, 0.8);
    const tones = Array.from({ length: 30 }, (_, index) => {
      const frequency = pitch * (index + 1);
      const loud = formants.reduce(
        (sum, formant) => sum + 1 / (1 + ((frequency - formant) / 150) ** 2),
        0.02,
      );
      // Each value of a sine follows from the two before.
      const step = (2 * Math.PI * frequency) / SOUND_RATE;
      return { loud, turn: 2 * Math.cos(step), last: -Math.sin(step), now: 0 };
    });
    const first = Math.round(time * SOUND_RATE);
    const frames = Math.round(length * SOUND_RATE);
    for (let at = 0; at < frames && first + at < sound.length; at++) {
      const since = at / SOUND_RATE;
      const rise = Math.min(1, since / 0.012);
      const fall = Math.min(1, (length - since) / 0.05);
      let value = 0;
      for (const tone of tones) {
        value += tone.loud * tone.now;
        const next = tone.turn * tone.now - tone.last;
        tone.last = tone.now;
        tone.now = next;
      }
      if (hiss > 0 && since < 0.05) value += 2 * hiss * dice();
      sound[first + at] += level * rise * fall * value;
    }
    const rest = dice();
    time += length;
    time += rest > 0.8 ? between(0.4, 1.4) : rest > 0 ? between(0, 0.12) : 0;
  }
  return sound;
}

/** The same in a room, for a microphone that is far away from it. */
export function fromAfar(
  sound: Float32Array,
  { noise = 0.004, seed = 5 } = {},
): Float32Array {
  const dice = createDice(seed);
  const echoes = Array.from({ length: 24 }, (_, index) => {
    const seconds = 0.004 + index * 0.011 + 0.004 * dice();
    return {
      frames: Math.round(seconds * SOUND_RATE),
      level: 0.5 * dice() * Math.exp(-seconds / 0.09),
    };
  });
  let low = 0;
  return sound.map((value, at) => {
    let heard = value;
    for (const { frames, level } of echoes)
      heard += level * (sound[at - frames] ?? 0);
    // It hears high frequencies worse than low ones.
    low += 0.45 * (heard - low);
    return 0.4 * low + noise * dice();
  });
}

/** The same by another clock, from some moment on. */
export function byClock(
  sound: Float32Array,
  {
    from = 0,
    pace = 1,
    seconds,
  }: { from?: number; pace?: number; seconds: number },
): Float32Array {
  return Float32Array.from(
    { length: Math.round(seconds * SOUND_RATE) },
    (_, index) => {
      // So many seconds of this recording take `pace` times as long as others.
      const place = from * SOUND_RATE + index / pace;
      const before = Math.floor(place);
      const share = place - before;
      return (
        (sound[before] ?? 0) * (1 - share) + (sound[before + 1] ?? 0) * share
      );
    },
  );
}

/** Several sounds, one after the other. */
export function inARow(...sounds: Float32Array[]): Float32Array {
  const all = new Float32Array(
    sounds.reduce((length, sound) => length + sound.length, 0),
  );
  let at = 0;
  for (const sound of sounds) {
    all.set(sound, at);
    at += sound.length;
  }
  return all;
}
/** What lies between two moments of a sound. */
export const between = (sound: Float32Array, from: number, to: number) =>
  sound.slice(Math.round(from * SOUND_RATE), Math.round(to * SOUND_RATE));
