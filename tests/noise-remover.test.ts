import { describe, expect, it } from "vitest";
import {
  createNoiseRemover,
  measureNoise,
  NOISE_SECONDS,
  type NoiseSettings,
} from "@/lib/noise-remover";
import {
  difference,
  level,
  mixed,
  noise,
  RATE,
  voice,
} from "./fixtures/noisy-voice";

/** Runs a sound through in pieces, and takes the delay out again. */
function remove(
  planes: Float32Array[],
  settings: NoiseSettings,
  { rate = RATE, piece = 128 } = {},
) {
  const remover = createNoiseRemover(rate, settings);
  const longer = planes.map((plane) => {
    const copy = new Float32Array(plane.length + remover.delay);
    copy.set(plane);
    return copy;
  });
  for (let at = 0; at < longer[0].length; at += piece)
    remover.process(longer.map((plane) => plane.subarray(at, at + piece)));
  return longer.map((plane) => plane.subarray(remover.delay));
}
const measured = (sound: Float32Array, rate = RATE) =>
  measureNoise([sound.subarray(0, NOISE_SECONDS * rate)], rate);

const rests: [number, number][] = [
  [0, 0.5],
  [3, 4],
  [7, 8],
];
const clean = voice(8, { rests });
const hiss = noise(8, 0.004);
const noisy = mixed(clean, hiss);

describe("removing noise", () => {
  it.each([
    ["as good as all of it", 0.06, 24.4],
    ["some of it", 0.25, 12],
  ])("takes %s, and leaves the voice alone", (_, least, less) => {
    const [heard] = remove([noisy], { least, noise: measured(noisy) });
    for (const [from, to] of [
      [0.05, 0.4],
      [3.3, 3.95],
      [7.3, 7.95],
    ])
      expect(level(noisy, from, to) - level(heard, from, to)).toBeCloseTo(
        less,
        0,
      );
    for (const [from, to] of [
      [0.5, 3],
      [4, 7],
    ]) {
      expect(
        Math.abs(level(heard, from, to) - level(clean, from, to)),
      ).toBeLessThan(0.1);
      // It is the same voice, not just as loud.
      const wrong = difference(heard, clean);
      expect(level(wrong, from, to)).toBeLessThan(level(clean, from, to) - 27);
    }
  });

  it("also takes hum, which is made of single tones", () => {
    const hum = Float32Array.from(clean, (_, at) =>
      [50, 100, 150, 250].reduce(
        (sum, pitch) =>
          sum + 0.01 * Math.sin((2 * Math.PI * pitch * at) / RATE),
        0,
      ),
    );
    const sound = mixed(clean, hum, noise(8, 0.0005));
    const [heard] = remove([sound], { least: 0.06, noise: measured(sound) });
    expect(level(sound, 3.3, 3.95) - level(heard, 3.3, 3.95)).toBeGreaterThan(
      22,
    );
    expect(Math.abs(level(heard, 4, 7) - level(clean, 4, 7))).toBeLessThan(0.3);
  });

  it("changes nothing in a recording without noise", () => {
    const [heard] = remove([clean], { least: 0.06, noise: measured(clean) });
    const wrong = difference(heard, clean);
    expect(level(wrong, 0, 8)).toBeLessThan(level(clean, 0, 8) - 30);
    expect(level(heard, 3.1, 3.9)).toBeLessThan(-120);
  });

  it("keeps the first word of a clip that starts within it", () => {
    const start = Math.round(0.6 * RATE);
    const sound = noisy.slice(start);
    const [heard] = remove([sound], { least: 0.06, noise: measured(sound) });
    const word = clean.slice(start);
    expect(Math.abs(level(heard, 0, 0.05) - level(word, 0, 0.05))).toBeLessThan(
      0.5,
    );
    expect(level(sound, 2.6, 3.3) - level(heard, 2.6, 3.3)).toBeGreaterThan(22);
  });

  it("listens for two seconds where nobody measured, and then begins", () => {
    const [heard] = remove([noisy], { least: 0.06 });
    expect(level(difference(heard, noisy), 0.1, 1.9)).toBeLessThan(-120);
    expect(level(noisy, 3.3, 3.95) - level(heard, 3.3, 3.95)).toBeGreaterThan(
      22,
    );
  });

  it("remembers the noise while a recording is muted or stands still", () => {
    const sound = noisy.slice();
    sound.fill(0, 4 * RATE, 7 * RATE);
    const [heard] = remove([sound], { least: 0.06, noise: measured(sound) });
    expect(level(sound, 7.05, 7.3) - level(heard, 7.05, 7.3)).toBeGreaterThan(
      20,
    );
  });

  it("gets used to noise that starts later", () => {
    const fan = noise(8, 0.01, { seed: 5 }).fill(0, 0, 2 * RATE);
    const sound = mixed(clean, noise(8, 0.001), fan);
    const [heard] = remove([sound], { least: 0.06, noise: measured(sound) });
    expect(level(sound, 7.4, 7.9) - level(heard, 7.4, 7.9)).toBeGreaterThan(20);
  });

  it("treats both sides alike, and keeps them apart", () => {
    const right = noise(8, 0.004, { seed: 9 });
    const planes = [noisy, right];
    const settings = {
      least: 0.06,
      noise: measureNoise(
        planes.map((plane) => plane.subarray(0, NOISE_SECONDS * RATE)),
        RATE,
      ),
    };
    const heard = remove(planes, settings);
    expect(Math.abs(level(heard[0], 4, 7) - level(clean, 4, 7))).toBeLessThan(
      0.1,
    );
    // The voice does not leak to the side where it is not heard.
    expect(level(heard[1], 4, 7)).toBeLessThan(level(right, 4, 7) + 0.1);
    for (const [side, plane] of planes.entries())
      expect(
        level(plane, 3.3, 3.95) - level(heard[side], 3.3, 3.95),
      ).toBeGreaterThan(22);
  });

  it.each([44_100, 96_000, 24_000])(
    "uses what was measured at another rate: %i Hz",
    (rate) => {
      // As a browser would play it: with the same noise at every pitch.
      const played = mixed(
        voice(5, { rate, rests }),
        noise(5, 0.004 * Math.sqrt(rate / RATE), { rate }),
      );
      const [heard] = remove(
        [played],
        { least: 0.06, noise: measured(noisy) },
        { rate },
      );
      for (const [from, to] of [
        [0.05, 0.4],
        [3.3, 3.95],
      ])
        expect(
          level(played, from, to, rate) - level(heard, from, to, rate),
        ).toBeGreaterThan(22);
    },
  );

  it("gives the same result for pieces of any length", () => {
    const settings = { least: 0.06, noise: measured(noisy) };
    const [expected] = remove([noisy], settings);
    for (const piece of [777, 4096, noisy.length * 2]) {
      const [heard] = remove([noisy], settings, { piece });
      expect(heard.every((value, at) => value === expected[at])).toBe(true);
    }
  });

  it("recovers from a file with broken samples", () => {
    const sound = noisy.slice();
    sound[RATE] = NaN;
    sound[2 * RATE] = Infinity;
    const [heard] = remove([sound], { least: 0.06, noise: measured(sound) });
    expect(heard.every(Number.isFinite)).toBe(true);
    expect(level(sound, 3.3, 3.95) - level(heard, 3.3, 3.95)).toBeGreaterThan(
      22,
    );
  });

  it("can change its mind while it runs", () => {
    const remover = createNoiseRemover(RATE, {
      least: 1,
      noise: measured(noisy),
    });
    const sound = hiss.slice();
    for (let at = 0; at < sound.length; at += 128) {
      if (at === 4 * RATE) remover.set({ least: 0.06 });
      remover.process([sound.subarray(at, at + 128)]);
    }
    expect(level(sound, 1, 4)).toBeCloseTo(level(hiss, 1, 4), 1);
    expect(level(hiss, 5, 8) - level(sound, 5, 8)).toBeGreaterThan(22);
  });

  it("finds no noise in silence, or in next to no sound", () => {
    expect(measureNoise([new Float32Array(RATE)], RATE)).toBeUndefined();
    expect(measureNoise([new Float32Array(9)], RATE)).toBeUndefined();
  });
});
