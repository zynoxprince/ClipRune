import { describe, expect, it } from "vitest";
import { MAX_CHUNK_FRAMES, type AudioReader } from "../src/lib/audio-reader";
import { stretchAudio } from "../src/lib/stretch";

const RATE = 48_000;
/** Hands over planes in chunks of these sizes, again and again. */
function reader(planes: Float32Array[], sizes = [4096], rate = RATE) {
  return {
    metadata: { sampleRate: rate, numberOfChannels: planes.length },
    async decode(consume) {
      const total = planes[0].length;
      for (let at = 0, count = 0; at < total; count++) {
        const numberOfFrames = Math.min(
          sizes[count % sizes.length],
          total - at,
        );
        await consume({
          startFrame: at,
          sampleRate: rate,
          numberOfChannels: planes.length,
          numberOfFrames,
          planes: planes.map((plane) => plane.slice(at, at + numberOfFrames)),
        });
        at += numberOfFrames;
      }
    },
  } satisfies AudioReader;
}
/** All that a reader has, checked for gaps and sizes. */
async function hear(source: AudioReader) {
  const { sampleRate, numberOfChannels } = source.metadata;
  const planes = Array.from({ length: numberOfChannels }, () => [] as number[]);
  await source.decode((chunk) => {
    expect(chunk.startFrame).toBe(planes[0].length);
    expect(chunk).toMatchObject({ sampleRate, numberOfChannels });
    expect(chunk.numberOfFrames).toBeGreaterThan(0);
    expect(chunk.numberOfFrames).toBeLessThanOrEqual(MAX_CHUNK_FRAMES);
    for (const [channel, plane] of chunk.planes.entries()) {
      expect(plane).toHaveLength(chunk.numberOfFrames);
      for (const value of plane) planes[channel].push(value);
    }
  });
  return planes;
}
const tone = (seconds: number, frequency: number, rate = RATE) =>
  Float32Array.from(
    { length: Math.round(seconds * rate) },
    (_, at) => 0.5 * Math.sin((2 * Math.PI * frequency * at) / rate),
  );
/** The same noise every time. */
function noise(seconds: number, level: number) {
  let seed = 7;
  return Float32Array.from({ length: seconds * RATE }, () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return level * ((2 * seed) / 2_147_483_647 - 1);
  });
}
/** Something sudden, for two milliseconds. */
function click(wave: Float32Array, time: number) {
  for (let at = 0; at < 96; at++)
    wave[Math.round(time * RATE) + at] += (at % 2 ? -0.8 : 0.8) * (1 - at / 96);
}
function clicksIn(samples: number[]) {
  const found: number[] = [];
  for (let at = 0; at < samples.length; at++)
    if (Math.abs(samples[at]) > 0.4) {
      found.push(at / RATE);
      at += 0.05 * RATE;
    }
  return found;
}
const powerOf = (samples: ArrayLike<number>) =>
  Array.from(samples).reduce((sum, value) => sum + value ** 2, 0) /
  samples.length;
/** Which frequency a tone has, from the places where it passes zero. */
function pitchOf(samples: readonly number[], rate = RATE) {
  const crossings: number[] = [];
  for (let at = 1; at < samples.length; at++)
    if (samples[at - 1] < 0 && samples[at] >= 0)
      crossings.push(at - samples[at] / (samples[at] - samples[at - 1]));
  return ((crossings.length - 1) * rate) / (crossings.at(-1)! - crossings[0]);
}
const loudest = (samples: readonly number[], from: number, to: number) =>
  samples
    .slice(from, to)
    .reduce((most, value) => Math.max(most, Math.abs(value)), 0);

describe("sound at another speed", () => {
  it("is left alone at the speed that it has", () => {
    const source = reader([tone(0.1, 200)]);
    expect(stretchAudio(source, 1)).toBe(source);
  });
  it.each([0.5, 0.75, 0.9, 1.1, 1.25, 1.5, 2])(
    "takes its time, but keeps its pitch and loudness at %s×",
    async (speed) => {
      const [heard] = await hear(stretchAudio(reader([tone(2, 220)]), speed));
      expect(heard).toHaveLength(Math.round((2 * RATE) / speed));
      // Its very end fades into the silence behind it.
      const body = heard.slice(0, -3000);
      expect(pitchOf(body)).toBeCloseTo(220, 0);
      for (let at = 0; at + 480 < body.length; at += 480)
        expect(Math.abs(loudest(body, at, at + 480) - 0.5)).toBeLessThan(0.02);
    },
  );
  it("does not depend on how the sound arrives", async () => {
    const voice = tone(1, 130).map(
      (value, at) => value * (0.6 + 0.4 * Math.sin(at / 3000)),
    );
    const whole = await hear(stretchAudio(reader([voice]), 1.25));
    for (const sizes of [[1024], [1, 4096, 77], [333, 2000]])
      expect(await hear(stretchAudio(reader([voice], sizes), 1.25))).toEqual(
        whole,
      );
  });
  it.each([
    ["silence", 0],
    ["noise", 0.1],
  ])("puts every sound where the picture has it, in %s", async (_, level) => {
    // Clicks that no part may lose, repeat or move by more than a glance.
    const clicks = noise(20, level);
    const times = Array.from(
      { length: 60 },
      (_, index) => 0.5 + index * 0.31 + ((index * 7) % 5) * 0.013,
    );
    for (const time of times) click(clicks, time);
    for (const speed of [0.75, 1.25, 1.5, 2]) {
      const [heard] = await hear(stretchAudio(reader([clicks]), speed));
      const found = clicksIn(heard);
      expect(found).toHaveLength(times.length);
      for (const [index, time] of times.entries())
        expect(Math.abs(found[index] * speed - time)).toBeLessThan(0.05);
    }
  });
  it("does not let noise breathe where pieces have little in common", async () => {
    const rush = noise(4, 0.5);
    for (const speed of [0.75, 1.5, 2]) {
      const [heard] = await hear(stretchAudio(reader([rush]), speed));
      const decibels = 10 * Math.log10(powerOf(heard) / powerOf(rush));
      expect(Math.abs(decibels)).toBeLessThan(0.12);
    }
  });
  it("keeps both sides together, also when they are opposites", async () => {
    const left = tone(1, 330);
    const right = left.map((value) => -value);
    const [one, two] = await hear(stretchAudio(reader([left, right]), 1.5));
    expect(one).toHaveLength(RATE / 1.5);
    // Together they are silence, but the pieces of each still have to fit.
    for (let at = 0; at + 480 < RATE / 1.5 - 3000; at += 480)
      expect(Math.abs(loudest(one, at, at + 480) - 0.5)).toBeLessThan(0.02);
    for (let at = 0; at < one.length; at++)
      expect(Math.abs(one[at] + two[at])).toBeLessThan(1e-6);
    expect(pitchOf(one.slice(0, -3000))).toBeCloseTo(330, 0);
  });
  it("copes with silence, and with less than a step of sound", async () => {
    const [silence] = await hear(
      stretchAudio(reader([new Float32Array(RATE)]), 1.25),
    );
    expect(silence).toHaveLength(RATE / 1.25);
    expect(silence.every((value) => value === 0)).toBe(true);
    for (const frames of [1, 2, 100, 479, 481, 5000]) {
      const [short] = await hear(
        stretchAudio(reader([new Float32Array(frames).fill(0.25)]), 1.25),
      );
      expect(short).toHaveLength(Math.round(frames / 1.25));
      expect(short[0] ?? 0.25).toBeCloseTo(0.25, 5);
    }
  });
  it("works at other sample rates", async () => {
    const [heard] = await hear(
      stretchAudio(reader([tone(1, 200, 16_000)], [4096], 16_000), 1.25),
    );
    expect(heard).toHaveLength(12_800);
    expect(pitchOf(heard.slice(0, -1000), 16_000)).toBeCloseTo(200, 0);
  });
});
