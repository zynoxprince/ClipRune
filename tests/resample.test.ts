import { describe, expect, it, vi } from "vitest";
import type { AudioReader } from "@/lib/audio-reader";
import { foldToStereo, resampleAudio } from "@/lib/resample";

/** Sound made of a formula, handed over in pieces of any size. */
function reader(
  sampleRate: number,
  seconds: number,
  channels: ((time: number) => number)[],
  pieces: number[] = [4096],
): AudioReader {
  const total = Math.round(seconds * sampleRate);
  return {
    metadata: { sampleRate, numberOfChannels: channels.length },
    async decode(consume, { startTime = 0, endTime = Infinity } = {}) {
      const end = Math.min(total, Math.round(endTime * sampleRate));
      let at = Math.round(startTime * sampleRate);
      for (let turn = 0; at < end; turn++) {
        const frames = Math.min(pieces[turn % pieces.length], end - at);
        await consume({
          startFrame: at,
          sampleRate,
          numberOfChannels: channels.length,
          numberOfFrames: frames,
          planes: channels.map((wave) =>
            Float32Array.from({ length: frames }, (_, index) =>
              wave((at + index) / sampleRate),
            ),
          ),
        });
        at += frames;
      }
    },
  };
}
async function collect(
  source: AudioReader,
  options?: Parameters<AudioReader["decode"]>[1],
) {
  const planes: number[][] = Array.from(
    { length: source.metadata.numberOfChannels },
    () => [],
  );
  let expected: number | undefined;
  await source.decode((chunk) => {
    expect(chunk.sampleRate).toBe(source.metadata.sampleRate);
    expect(chunk.numberOfFrames).toBeLessThanOrEqual(4096);
    expect(chunk.startFrame).toBe(expected ?? chunk.startFrame);
    expected = chunk.startFrame + chunk.numberOfFrames;
    for (const [channel, plane] of chunk.planes.entries()) {
      expect(plane).toHaveLength(chunk.numberOfFrames);
      planes[channel].push(...plane);
    }
  }, options);
  return planes;
}
const tone =
  (frequency: number, level = 0.5) =>
  (time: number) =>
    level * Math.sin(2 * Math.PI * frequency * time);
/** How far, in decibels, the biggest deviation lies below the tone. */
const errorOf = (
  samples: number[],
  rate: number,
  wave: (time: number) => number,
) => {
  const edge = Math.round(rate * 0.01);
  let largest = 0;
  for (let index = edge; index < samples.length - edge; index++)
    largest = Math.max(largest, Math.abs(samples[index] - wave(index / rate)));
  return 20 * Math.log10(largest / 0.5);
};

describe("another sample rate", () => {
  it.each([
    [44100, 48000, 19000],
    [44100, 48000, 440],
    [22050, 48000, 9500],
    [11025, 48000, 4500],
    [32000, 48000, 13500],
    [8000, 48000, 3300],
    [96000, 48000, 19000],
    [88200, 48000, 12000],
    [48000, 44100, 19000],
    // Not a rate anybody chooses, but files like this exist.
    [44056, 48000, 15000],
  ])("keeps a tone from %i to %i Hz as it was", async (from, to, frequency) => {
    const wave = tone(frequency);
    const [samples] = await collect(
      resampleAudio(reader(from, 0.25, [wave]), to),
      { endTime: 0.25 },
    );
    expect(samples).toHaveLength(Math.round(0.25 * to));
    expect(errorOf(samples, to, wave)).toBeLessThan(-60);
  });

  it("removes pitches the new rate cannot hold", async () => {
    // Without a filter this tone would come back as an audible one at 18 kHz.
    const [samples] = await collect(
      resampleAudio(reader(96000, 0.2, [tone(30000)]), 48000),
    );
    expect(errorOf(samples, 48000, () => 0)).toBeLessThan(-80);
  });

  it("does not depend on how the sound arrives", async () => {
    const waves = [tone(300), tone(7000, 0.2)];
    const whole = await collect(
      resampleAudio(reader(44100, 0.3, waves), 48000),
    );
    const pieces = await collect(
      resampleAudio(reader(44100, 0.3, waves, [1, 700, 3, 4096]), 48000),
    );
    expect(pieces).toEqual(whole);
  });

  it("starts and ends where it is asked to", async () => {
    const wave = tone(1000);
    const source = resampleAudio(reader(44100, 3, [wave]), 48000);
    const starts: number[] = [];
    const samples: number[] = [];
    await source.decode(
      (chunk) => {
        starts.push(chunk.startFrame);
        samples.push(...chunk.planes[0]);
      },
      { startTime: 1.5, endTime: 1.75 },
    );
    expect(starts[0]).toBe(72000);
    expect(samples).toHaveLength(12000);
    expect(errorOf(samples, 48000, (time) => wave(time + 1.5))).toBeLessThan(
      -60,
    );
  });

  it("ends with its source unless told otherwise", async () => {
    const { metadata, ...source } = reader(44100, 0.5, [tone(1000)]);
    const decode = vi.fn(source.decode);
    const [samples] = await collect(resampleAudio({ metadata, decode }, 48000));
    expect(samples).toHaveLength(24000);
    // Not every reader knows a range without an end.
    expect(decode.mock.calls[0][1]!.endTime).toBeUndefined();
  });

  it("leaves sound alone that has the right rate already", () => {
    const source = reader(48000, 1, [tone(100)]);
    expect(resampleAudio(source, 48000)).toBe(source);
  });
});

describe("sound by another clock", () => {
  /** The place in the sound for a moment of what it is heard with. */
  const clock = { from: 0.4, pace: 1.0008, duration: 3 };
  const at = (time: number) => clock.from + clock.pace * time;

  it.each([44100, 48000, 96000])(
    "goes by as fast as it should, from %i Hz",
    async (rate) => {
      const wave = tone(3000);
      const reading = reader(rate, 3, [wave]);
      const [samples] = await collect(resampleAudio(reading, 48000, clock));
      // It ends when there is nothing left of it.
      expect(samples).toHaveLength(Math.round(((3 - 0.4) / 1.0008) * 48000));
      expect(errorOf(samples, 48000, (time) => wave(at(time)))).toBeLessThan(
        -60,
      );
    },
  );
  it("begins and ends anywhere as if it was read as a whole", async () => {
    const waves = [tone(3000), tone(500)];
    const source = resampleAudio(reader(44100, 3, waves), 48000, clock);
    const whole = await collect(source);
    const starts: number[] = [];
    const part: number[][] = [[], []];
    await source.decode(
      ({ startFrame, planes }) => {
        starts.push(startFrame);
        for (const [side, plane] of planes.entries()) part[side].push(...plane);
      },
      { startTime: 1, endTime: 1.5 },
    );
    expect(starts[0]).toBe(48000);
    // Not even its first and its last sample differ.
    expect(part).toEqual(whole.map((plane) => plane.slice(48000, 72000)));
  });
  it("only reads what it needs", async () => {
    const source = reader(44100, 3, [tone(100)]);
    const read: number[][] = [];
    const decode: AudioReader["decode"] = (consume, options = {}) => {
      read.push([options.startTime!, options.endTime!]);
      return source.decode(consume, options);
    };
    const heard = resampleAudio({ ...source, decode }, 48000, clock);
    const range = { startTime: 1, endTime: 1.5 };
    await collect({ ...heard, decode: (to) => heard.decode(to, range) });
    const [[from, to]] = read;
    expect(from).toBeGreaterThan(at(1) - 0.001);
    expect(from).toBeLessThan(at(1));
    expect(to).toBeGreaterThan(at(1.5) - 0.0001);
    expect(to).toBeLessThan(at(1.5) + 0.001);
  });
  it("never reads beyond the end, not even by a rounding error", async () => {
    // All of its frames take a tiny bit longer than this.
    const duration = 0.10868749999999999;
    const frames = Math.floor(duration * 48000);
    expect(frames / 48000).toBeGreaterThan(duration);
    const { metadata, ...source } = reader(48000, duration, [tone(100)]);
    const decode = vi.fn(source.decode);
    const clock = { from: 0, pace: 1, duration };
    await collect(resampleAudio({ metadata, decode }, 48000, clock));
    expect(decode.mock.calls[0][1]!.endTime).toBe(duration);
  });
  it("is silent before it has begun, and when it is over", async () => {
    const wave = tone(1000);
    const source = resampleAudio(reader(44100, 1, [wave]), 48000, {
      ...{ from: -0.5, pace: 1, duration: 1 },
    });
    const [samples] = await collect({
      ...source,
      decode: (consume) => source.decode(consume, { endTime: 2 }),
    });
    expect(samples).toHaveLength(96000);
    const loudest = (from: number, to: number) =>
      Math.max(...samples.slice(from * 48000, to * 48000).map(Math.abs));
    expect(loudest(0, 0.499)).toBe(0);
    expect(loudest(1.501, 2)).toBe(0);
    const inside = samples.slice(0.51 * 48000, 1.49 * 48000);
    expect(errorOf(inside, 48000, (time) => wave(time + 0.01))).toBeLessThan(
      -60,
    );
    // Nothing is read where there is nothing.
    const decode = () => Promise.reject(new Error("There is nothing."));
    const { metadata } = source;
    const missing = resampleAudio({ metadata, decode }, 48000, {
      ...{ from: 5, pace: 1, duration: 1 },
    });
    const [none] = await collect({
      metadata,
      decode: (consume) => missing.decode(consume, { endTime: 0.5 }),
    });
    expect(none).toEqual(Array(24000).fill(0));
  });
});

describe("surround sound on two speakers", () => {
  const constant = (value: number) => () => value;
  it("mixes the middle and the back into both sides", async () => {
    const [left, right] = await collect(
      foldToStereo(
        reader(48000, 0.01, [0.1, 0.2, 0.3, 0.9, 0.4, 0.05].map(constant)),
      ),
    );
    expect(left[0]).toBeCloseTo(0.1 + Math.SQRT1_2 * 0.7, 5);
    expect(right[0]).toBeCloseTo(0.2 + Math.SQRT1_2 * 0.35, 5);
  });
  it("does not touch mono or stereo", () => {
    const stereo = reader(48000, 1, [constant(0), constant(0)]);
    expect(foldToStereo(stereo)).toBe(stereo);
  });
});
