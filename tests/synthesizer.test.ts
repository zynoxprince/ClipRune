import { describe, expect, it } from "vitest";
import { EFFECTS, extentOf } from "../src/lib/effect-sounds";
import { measureLoudness } from "../src/lib/loudness";
import { lasting, MIX_RATE } from "../src/lib/mix-audio";
import { evenGain } from "../src/lib/sound-level";
import { synthesize } from "../src/lib/synthesizer";

const made = new Map(EFFECTS.map(({ id }) => [id, synthesize(id)]));
const peakOf = (planes: readonly Float32Array[]) =>
  planes.reduce(
    (peak, plane) =>
      plane.reduce((peak, value) => Math.max(peak, Math.abs(value)), peak),
    0,
  );
/** The energy of a stretch of a sound. */
const energy = (planes: readonly Float32Array[], from: number, to: number) =>
  planes.reduce(
    (sum, plane) =>
      plane
        .subarray(Math.round(from * MIX_RATE), Math.round(to * MIX_RATE))
        .reduce((sum, value) => sum + value ** 2, sum),
    0,
  );
/** How often a sound crosses zero in a second, which is about its pitch. */
const crossings = (plane: Float32Array, from: number, to: number) => {
  const part = plane.subarray(from * MIX_RATE, to * MIX_RATE);
  let count = 0;
  for (let index = 1; index < part.length; index++)
    if (part[index - 1] < 0 !== part[index] < 0) count++;
  return count / 2 / (to - from);
};

describe.each(EFFECTS)("the sound “$name”", ({ id, seconds, peak }) => {
  const planes = made.get(id)!;

  it("is a sound in stereo, as long as it says", () => {
    expect(planes).toHaveLength(2);
    for (const plane of planes) {
      expect(plane).toHaveLength(Math.round(seconds * MIX_RATE));
      expect(plane.every(Number.isFinite)).toBe(true);
    }
  });

  it("neither distorts nor clicks where it ends", () => {
    expect(peakOf(planes)).toBeGreaterThan(0.25);
    expect(peakOf(planes)).toBeLessThanOrEqual(0.8);
    for (const plane of planes) {
      expect(Math.abs(plane.at(-1)!)).toBeLessThan(0.001);
      const mean = plane.reduce((sum, value) => sum + value) / plane.length;
      expect(Math.abs(mean)).toBeLessThan(0.005);
    }
  });

  it("has its loudest part at its peak", () => {
    const window = 0.12;
    const at = (from: number) => energy(planes, from, from + 2 * window);
    // Some of them lead to it, and others begin there.
    const loudest = Math.max(
      ...[0, 1, 2].map((windows) => at(Math.max(0, peak - windows * window))),
    );
    expect(loudest).toBeGreaterThan(0);
    if (peak > 0)
      for (let from = 0; from + 2 * window <= seconds; from += window)
        expect(at(from)).toBeLessThan(1.2 * loudest);
    // Nobody has to wait for the others.
    else expect(energy(planes, 0, 0.06)).toBeGreaterThan(loudest / 100);
  });
});

describe("generated sounds", () => {
  const plane = (id: (typeof EFFECTS)[number]["id"]) => made.get(id)![0];

  it("have the pitches that people know them by", () => {
    // A bubble goes up, and what falls goes down.
    expect(crossings(plane("pop"), 0.05, 0.1)).toBeGreaterThan(
      1.3 * crossings(plane("pop"), 0, 0.01),
    );
    expect(crossings(plane("boom"), 0.6, 1)).toBeLessThan(60);
    // Right is a step up, and wrong is one down.
    expect(crossings(plane("correct"), 0.02, 0.11)).toBeCloseTo(1046.5, -2);
    expect(crossings(plane("correct"), 0.3, 0.5)).toBeCloseTo(1568, -2);
    expect(crossings(plane("ding"), 0.8, 1)).toBeCloseTo(1568, -2);
  });

  it("can go on in the same rhythm, if they are of that kind", () => {
    /** When a sound gets loud, in seconds. A heart that beats twice counts once. */
    const beats = (plane: Float32Array) => {
      const size = 0.01 * MIX_RATE;
      const levels = Array.from({ length: plane.length / size }, (_, index) =>
        Math.max(...plane.subarray(index * size, (index + 1) * size)),
      );
      const loud = 0.45 * Math.max(...levels);
      return levels.flatMap((level, index) =>
        level > loud &&
        !levels
          .slice(Math.max(0, index - 15), index)
          .some((before) => before > loud)
          ? [index * 0.01]
          : [],
      );
    };
    for (const [id, pace] of [
      ["clock", 0.5],
      ["heartbeat", 0.86],
    ] as const) {
      const sound = { planes: made.get(id)!, ...extentOf(id) };
      const [plane] = lasting(sound, 8).planes;
      expect(plane).toHaveLength(8 * MIX_RATE);
      const all = beats(plane);
      expect(all).toHaveLength(Math.ceil(8 / pace));
      for (const [index, time] of all.entries())
        expect(Math.abs(time - index * pace)).toBeLessThan(0.02);
    }
  });
  it("are the same every time, whatever chance decides in them", () => {
    for (const id of ["glitch", "typing", "swish"] as const)
      for (const [side, again] of synthesize(id).entries())
        expect(
          again.every((value, at) => value === made.get(id)![side][at]),
          id,
        ).toBe(true);
  });

  it("are heard on both sides, and move from the left to the right", () => {
    const [left, right] = made.get("whoosh")!;
    const sides = (from: number, to: number) =>
      energy([right], from, to) / energy([left], from, to);
    expect(sides(0.1, 0.3)).toBeLessThan(0.8);
    expect(sides(0.55, 0.8)).toBeGreaterThan(1.25);
  });

  it("are about as loud as a voice, or as loud as their peaks allow", () => {
    for (const { id, seconds } of EFFECTS) {
      if (seconds < 0.8) continue;
      const loudness = measureLoudness(made.get(id)!, MIX_RATE)!;
      expect(loudness, id).toBeLessThan(-13.9);
      expect(loudness, id).toBeGreaterThan(-26);
    }
  });
});

describe("the beep", () => {
  const planes = synthesize("beep");
  const { seconds, every } = extentOf("beep");
  it("is one clear tone on both sides", () => {
    for (const plane of planes) {
      expect(plane).toHaveLength(Math.round(seconds * MIX_RATE));
      expect(crossings(plane, 0.1, 0.9)).toBeCloseTo(1000, -1);
    }
    expect(peakOf(planes)).toBeCloseTo(1, 3);
    // Its gain in a mix is what it is below a voice of the usual loudness.
    expect(measureLoudness([...planes], MIX_RATE)).toBeCloseTo(0, 0);
  });

  it("goes on for as long as it has to, without a seam", () => {
    const sound = { planes: [...planes], lead: 0, every };
    const [plane] = lasting(sound, 3.2).planes;
    expect(plane).toHaveLength(3.2 * MIX_RATE);
    // Every one of its waves is as high as all others.
    for (let from = 480; from < 3.18 * MIX_RATE; from += 48) {
      const wave = plane.subarray(from, from + 48);
      expect(Math.max(...wave)).toBeCloseTo(1, 3);
      expect(Math.min(...wave)).toBeCloseTo(-1, 3);
    }
    expect(Math.abs(plane[0])).toBeLessThan(0.001);
    expect(Math.abs(plane.at(-1)!)).toBeLessThan(0.01);
  });

  it("is not a sound that somebody can choose", () => {
    expect(EFFECTS.map(({ id }) => id as string)).not.toContain("beep");
    // Nobody can ask for one that there is not, either.
    // @ts-expect-error There is no such sound.
    expect(() => synthesize("vuvuzela")).toThrow();
  });
});

describe("the level of a sound", () => {
  const tone = (level: number, seconds: number) =>
    Float32Array.from(
      { length: seconds * MIX_RATE },
      (_, at) => level * Math.sin((2 * Math.PI * 1000 * at) / MIX_RATE),
    );
  it("makes quiet ones louder and loud ones quieter", () => {
    const quiet = evenGain([tone(0.05, 1)]);
    expect(quiet).toBeGreaterThan(3.5);
    expect(evenGain([tone(0.5, 1)])).toBeCloseTo(quiet / 10, 2);
    expect(evenGain([tone(0.5, 1)], 6)).toBeCloseTo(quiet / 10 / 1.995, 2);
  });

  it("never goes beyond what a file can hold", () => {
    // A single click has next to no loudness.
    const click = new Float32Array(2000);
    click[100] = 0.5;
    expect(evenGain([click]) * 0.5).toBeCloseTo(10 ** (-2 / 20), 5);
    expect(evenGain([new Float32Array(2000)])).toBe(0);
  });

  it("counts a short sound like a part of a longer one", () => {
    const short = evenGain([tone(0.1, 0.2)]);
    expect(short).toBeGreaterThan(evenGain([tone(0.1, 1)]));
    expect(short * 0.1).toBeLessThan(0.8);
  });
});
