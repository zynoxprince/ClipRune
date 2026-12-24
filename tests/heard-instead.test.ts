import { describe, expect, it, vi } from "vitest";
import { readerOf, type AudioReader } from "../src/lib/audio-reader";
import { heardInstead, type Separate } from "../src/lib/heard-instead";
import { MIX_RATE } from "../src/lib/mix-audio";
import { readerOfSilence } from "../src/lib/overdub";
import type { Fit } from "../src/lib/sound-fit";
import { pitchAt } from "./helpers/takes";

const frame = (seconds: number) => Math.round(seconds * MIX_RATE);
const tone = (seconds: number, pitch: number, level = 0.1, rate = MIX_RATE) =>
  Float32Array.from(
    { length: Math.round(seconds * rate) },
    (_, index) => level * Math.sin((2 * Math.PI * pitch * index) / rate),
  );
/** What never changes shows every step that something makes. */
const constant = (seconds: number, level: number) =>
  new Float32Array(frame(seconds)).fill(level);
/** The camera hears 440 Hz. */
const camera = (seconds: number, sides = 1) => {
  const plane = tone(seconds, 440);
  return readerOf(Array(sides).fill(plane), MIX_RATE);
};
/** The recorder hears 1,000 Hz. */
const recorder = (
  seconds: number,
  fits: readonly Fit[],
  changes: Partial<Separate> = {},
): Separate => ({
  sound: readerOf([tone(seconds, 1000)], MIX_RATE),
  ...{ duration: seconds, fits, gain: 1 },
  ...changes,
});
const fit = (start: number, end: number, from = 0, pace = 1): Fit => ({
  ...{ start, end, from, pace },
});
async function render(
  reader: AudioReader,
  options?: Parameters<AudioReader["decode"]>[1],
) {
  const planes: number[][] = Array.from(
    { length: reader.metadata.numberOfChannels },
    () => [],
  );
  let next: number | undefined;
  await reader.decode((chunk) => {
    // Nothing is missing, and nothing comes twice.
    expect(chunk.startFrame).toBe(next ?? chunk.startFrame);
    next = chunk.startFrame + chunk.numberOfFrames;
    expect(chunk.planes).toHaveLength(chunk.numberOfChannels);
    for (const [side, plane] of chunk.planes.entries()) {
      expect(plane).toHaveLength(chunk.numberOfFrames);
      planes[side].push(...plane);
    }
  }, options);
  return planes;
}
const loudest = (sound: readonly number[]) =>
  sound.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
const steepest = (sound: readonly number[]) =>
  loudest(sound.map((value, at) => value - sound[Math.max(0, at - 1)]));

describe("a recording in the place of a video's own sound", () => {
  it("is heard where it belongs, and nothing else changes", async () => {
    const own = tone(10, 440);
    const separate = [recorder(6, [fit(3, 7, 1.5)], { gain: 2 })];
    const [sound] = await render(
      heardInstead(readerOf([own], MIX_RATE), separate, {
        ...{ left: 0, seconds: 10 },
      }),
    );
    expect(sound).toHaveLength(frame(10));
    expect(pitchAt(sound, 1000, 3.01, 6.99)).toBeCloseTo(0.2, 3);
    expect(pitchAt(sound, 440, 3.01, 6.99)).toBeLessThan(1e-4);
    for (const [from, to] of [
      [0, 2.94],
      [7.06, 10],
    ])
      expect(sound.slice(frame(from), frame(to))).toEqual([
        ...own.subarray(frame(from), frame(to)),
      ]);
    // It is where the recording has it: 1.5 seconds after it began.
    const recorded = tone(6, 1000);
    for (let at = frame(3.01); at < frame(6.99); at += 101)
      expect(sound[at]).toBeCloseTo(2 * recorded[at - frame(1.5)], 4);
  });

  it("leaves as much of the own sound as somebody wants", async () => {
    const separate = [recorder(4, [fit(1, 3)])];
    const left = async (share: number) => {
      const options = { left: share, seconds: 4 };
      const [sound] = await render(heardInstead(camera(4), separate, options));
      expect(pitchAt(sound, 1000, 1.01, 2.99)).toBeCloseTo(0.1, 3);
      expect(pitchAt(sound, 440, 0.1, 0.9)).toBeCloseTo(0.1, 3);
      return pitchAt(sound, 440, 1.01, 2.99);
    };
    expect(await left(0)).toBeLessThan(1e-4);
    expect(await left(0.2)).toBeCloseTo(0.02, 3);
    expect(await left(1)).toBeCloseTo(0.1, 3);
  });

  it("goes by its own clock, whatever its sample rate", async () => {
    // A second of the video takes this long in the recording.
    const pace = 1.0005;
    const recorded = tone(8, 1000, 0.1, 44100);
    const separate = recorder(8, [fit(2.25, 7, 0.75, pace)], {
      sound: readerOf([recorded], 44100),
    });
    const [sound] = await render(
      heardInstead(camera(9), [separate], { left: 0, seconds: 9 }),
    );
    for (let at = frame(2.26); at < frame(6.99); at += 97) {
      const place = 0.75 + (at / MIX_RATE - 2.25) * pace;
      const expected = 0.1 * Math.sin(2 * Math.PI * 1000 * place);
      expect(Math.abs(sound[at] - expected)).toBeLessThan(1e-4);
    }
  });

  it("takes over without a click, and without a hole", async () => {
    const separate = [
      recorder(20, [fit(1, 2, 4), fit(2, 3, 11), fit(4, 5, 3)], {
        sound: readerOf([constant(20, 0.1)], MIX_RATE),
      }),
    ];
    const options = { left: 0, seconds: 6 };
    const both = readerOf([constant(6, 0.1)], MIX_RATE);
    const [same] = await render(heardInstead(both, separate, options));
    // Whatever is heard, it is as loud all the time.
    for (let at = 0; at < same.length; at += 3)
      expect(Math.abs(same[at] - 0.1)).toBeLessThan(1e-6);
    const [heard] = await render(
      heardInstead(readerOfSilence(6), separate, options),
    );
    expect(steepest(heard)).toBeLessThan(0.0003);
    expect(heard[frame(2)]).toBeCloseTo(0.1, 6);
    expect(heard[frame(3.02)]).toBe(0);
    // Nor does the own sound come back for a moment where two of them meet.
    const nothing = recorder(20, [fit(1, 2, 4), fit(2, 3, 11)], {
      sound: readerOf([constant(20, 0)], MIX_RATE),
    });
    const [left] = await render(heardInstead(both, [nothing], options));
    expect(loudest(left.slice(frame(1.01), frame(2.99)))).toBeLessThan(1e-7);
    expect(steepest(left)).toBeLessThan(0.0003);
  });

  it("is there from the first to the last moment", async () => {
    const sound = readerOf([constant(3, 0.1)], MIX_RATE);
    const separate = [recorder(3, [fit(0, 3)], { sound })];
    const [heard] = await render(
      heardInstead(camera(3), separate, { left: 0, seconds: 3 }),
    );
    expect(heard).toHaveLength(frame(3));
    expect(heard[0]).toBeCloseTo(0.1, 6);
    expect(heard.at(-1)).toBeCloseTo(0.1, 6);
    expect(heard.every((value) => value > 0.0999)).toBe(true);
  });

  it("can be several recordings at once", async () => {
    const separate = [
      recorder(5, [fit(0, 4)]),
      recorder(5, [fit(2, 5)], {
        sound: readerOf([tone(5, 2000)], MIX_RATE),
      }),
    ];
    const [sound] = await render(
      heardInstead(camera(5), separate, { left: 0.5, seconds: 5 }),
    );
    expect(pitchAt(sound, 1000, 0.1, 3.9)).toBeCloseTo(0.1, 3);
    expect(pitchAt(sound, 2000, 2.1, 4.9)).toBeCloseTo(0.1, 3);
    expect(pitchAt(sound, 2000, 0.1, 1.9)).toBeLessThan(1e-4);
    // Two of them do not make the video quieter than one.
    expect(pitchAt(sound, 440, 0.1, 1.9)).toBeCloseTo(0.05, 3);
    expect(pitchAt(sound, 440, 2.1, 3.9)).toBeCloseTo(0.05, 3);
  });

  it("is heard on both sides, or on the one where it was recorded", async () => {
    const one = recorder(4, [fit(1, 2)]);
    const [left, right] = await render(
      heardInstead(camera(4, 2), [one], { left: 0, seconds: 4 }),
    );
    expect(pitchAt(left, 1000, 1.1, 1.9)).toBeCloseTo(0.1, 3);
    expect(right).toEqual(left);
    const planes = [tone(4, 1000), tone(4, 2000)];
    const two = { ...one, sound: readerOf(planes, MIX_RATE) };
    const sides = await render(
      heardInstead(camera(4), [two], { left: 0, seconds: 4 }),
    );
    expect(sides).toHaveLength(2);
    expect(pitchAt(sides[0], 1000, 1.1, 1.9)).toBeCloseTo(0.1, 3);
    expect(pitchAt(sides[1], 2000, 1.1, 1.9)).toBeCloseTo(0.1, 3);
    expect(pitchAt(sides[1], 1000, 1.1, 1.9)).toBeLessThan(1e-4);
    expect(pitchAt(sides[1], 440, 2.1, 3.9)).toBeCloseTo(0.1, 3);
  });

  it("never gets too loud for a file", async () => {
    const separate = [recorder(4, [fit(1, 3)], { gain: 14 })];
    const [sound] = await render(
      heardInstead(camera(4), separate, { left: 1, seconds: 4 }),
    );
    expect(loudest(sound)).toBeLessThan(0.845);
    expect(loudest(sound)).toBeGreaterThan(0.8);
  });

  it("can be heard from any moment on", async () => {
    const separate = [
      recorder(30, [fit(2, 6, 4, 1.0002), fit(6, 9, 20, 1.0002)]),
    ];
    const reader = heardInstead(camera(10, 2), separate, {
      ...{ left: 0.2, seconds: 10 },
    });
    const whole = await render(reader);
    const part = await render(reader, { startTime: 5.5, endTime: 6.5 });
    expect(part[0]).toHaveLength(frame(1));
    for (const [side, plane] of part.entries())
      for (let at = 0; at < plane.length; at += 11)
        expect(Math.abs(plane[at] - whole[side][frame(5.5) + at])).toBeLessThan(
          1e-6,
        );
  });
});

describe("the recordings that are read for it", () => {
  /** Counts how many of them are read at the same time. */
  const watched = (seconds: number) => {
    const { metadata, decode } = readerOf([tone(seconds, 1000)], MIX_RATE);
    const seen = { open: 0, most: 0, ranges: [] as number[][] };
    const sound: AudioReader = {
      metadata,
      async decode(consume, options = {}) {
        seen.most = Math.max(seen.most, ++seen.open);
        seen.ranges.push([options.startTime!, options.endTime!]);
        try {
          return await decode(consume, options);
        } finally {
          seen.open--;
        }
      },
    };
    return { seen, sound };
  };

  it("are only open where they are needed", async () => {
    const { seen, sound } = watched(60);
    // Two of them meet right between two pieces of the video's own sound.
    const joint = (24 * 4096) / MIX_RATE;
    const fits = [fit(1, joint, 30), fit(joint, 3, 40), fit(5, 6, 10)];
    const separate = [recorder(60, fits, { sound })];
    const options = { left: 0, seconds: 8 };
    await render(heardInstead(camera(8), separate, options));
    expect(seen).toMatchObject({ open: 0, most: 2 });
    expect(seen.ranges.map(([from]) => Math.round(from))).toEqual([30, 40, 10]);
    for (const [from, to] of seen.ranges) expect(to - from).toBeLessThan(1.07);
  });

  it("are closed if nobody wants to hear the rest", async () => {
    const { seen, sound } = watched(60);
    const separate = [recorder(60, [fit(1, 7, 30)], { sound })];
    const reader = heardInstead(camera(8), separate, { left: 0, seconds: 8 });
    const enough = new Error("Enough");
    const consume = vi.fn(({ startFrame }: { startFrame: number }) => {
      if (startFrame > frame(2)) throw enough;
    });
    await expect(reader.decode(consume)).rejects.toBe(enough);
    expect(seen.most).toBe(1);
    expect(seen.open).toBe(0);
    // The same goes for those that end after all that somebody asks for.
    await render(reader, { startTime: 0, endTime: 3 });
    expect(seen.open).toBe(0);
  });

  it("say what is wrong with them", async () => {
    const problem = new Error("Broken");
    const { metadata } = readerOf([tone(1, 1000)], MIX_RATE);
    const sound = { metadata, decode: () => Promise.reject(problem) };
    const separate = [recorder(60, [fit(1, 7, 30)], { sound })];
    await expect(
      render(heardInstead(camera(8), separate, { left: 0, seconds: 8 })),
    ).rejects.toBe(problem);
  });

  it("may be none at all", async () => {
    const own = tone(1, 440);
    const [sound] = await render(
      heardInstead(readerOf([own], MIX_RATE), [], { left: 0, seconds: 1 }),
    );
    expect(sound).toEqual([...own]);
  });
});
