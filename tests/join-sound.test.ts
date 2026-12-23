import { describe, expect, it, vi } from "vitest";
import { MAX_CHUNK_FRAMES, type AudioReader } from "../src/lib/audio-reader";
import { joinSound } from "../src/lib/join-sound";
import { MIX_RATE } from "../src/lib/mix-audio";

/** Something that sounds the same all the time, up to its own end. */
function steady(
  levels: number[],
  seconds: number,
  rate = MIX_RATE,
  /** Files are read in pieces, which can go on for longer than needed. */
  more = 0,
): AudioReader {
  return {
    metadata: { sampleRate: rate, numberOfChannels: levels.length },
    async decode(consume, { endTime = seconds } = {}) {
      const frames = Math.round(Math.min(seconds, endTime + more) * rate);
      for (let at = 0; at < frames; at += MAX_CHUNK_FRAMES) {
        const numberOfFrames = Math.min(MAX_CHUNK_FRAMES, frames - at);
        await consume({
          startFrame: at,
          sampleRate: rate,
          numberOfChannels: levels.length,
          numberOfFrames,
          planes: levels.map((level) =>
            new Float32Array(numberOfFrames).fill(level),
          ),
        });
      }
    },
  };
}
async function render(reader: AudioReader) {
  const sides = Array.from(
    { length: reader.metadata.numberOfChannels },
    () => [] as number[],
  );
  let expected = 0;
  await reader.decode(({ startFrame, numberOfFrames, planes }) => {
    // Nothing is missing, and nothing comes twice.
    expect(startFrame).toBe(expected);
    expect(numberOfFrames).toBeLessThanOrEqual(MAX_CHUNK_FRAMES);
    expected += numberOfFrames;
    planes.forEach((plane, side) => sides[side].push(...plane));
  });
  return sides;
}
const frame = (seconds: number) => Math.round(seconds * MIX_RATE);

describe("the sound of several videos", () => {
  it("begins with each of them, and never clicks in between", async () => {
    const joined = joinSound([
      { duration: 0.5, sound: steady([0.8, 0.8], 0.5) },
      { duration: 0.25, sound: steady([-0.4, 0.4], 0.25) },
    ])!;
    expect(joined.metadata).toEqual({
      sampleRate: MIX_RATE,
      numberOfChannels: 2,
    });
    const [left, right] = await render(joined);
    expect(left).toHaveLength(frame(0.75));
    // From the first to the last moment, apart from 4 ms at both ends.
    expect(left[frame(0.005)]).toBeCloseTo(0.8, 6);
    expect(left[frame(0.495)]).toBeCloseTo(0.8, 6);
    expect(left[frame(0.505)]).toBeCloseTo(-0.4, 6);
    expect(right[frame(0.505)]).toBeCloseTo(0.4, 6);
    for (const edge of [0, frame(0.5) - 1, frame(0.5), frame(0.75) - 1])
      expect(Math.abs(left[edge])).toBeLessThan(0.01);
    const jumps = left.slice(1).map((value, at) => Math.abs(value - left[at]));
    expect(Math.max(...jumps)).toBeLessThan(0.01);
  });

  it("is quiet where a video has no sound, or less than pictures", async () => {
    const joined = joinSound([
      { duration: 0.2 },
      { duration: 0.3, sound: steady([0.5], 0.1) },
      { duration: 0.1, sound: steady([0.5], 0.1) },
    ])!;
    const [only] = await render(joined);
    expect(only).toHaveLength(frame(0.6));
    const loudest = (from: number, to: number) =>
      Math.max(...only.slice(frame(from), frame(to)).map(Math.abs));
    expect(loudest(0, 0.2)).toBe(0);
    expect(loudest(0.2, 0.3)).toBeCloseTo(0.5, 6);
    expect(loudest(0.301, 0.5)).toBe(0);
    expect(loudest(0.5, 0.6)).toBeCloseTo(0.5, 6);
  });

  it("stays with its pictures if there is more of it", async () => {
    const joined = joinSound([
      { duration: 0.1, sound: steady([0.5], 5, MIX_RATE, 0.3) },
      { duration: 0.1, sound: steady([-0.5], 5, MIX_RATE, 0.3) },
    ])!;
    const [only] = await render(joined);
    expect(only).toHaveLength(frame(0.2));
    expect(only[frame(0.09)]).toBeCloseTo(0.5, 6);
    expect(only[frame(0.11)]).toBeCloseTo(-0.5, 6);
  });

  it("takes stretches of one recording, in any order", async () => {
    // It gets louder all the time, so that every moment can be told.
    const rate = 24_000;
    const asked: unknown[] = [];
    const rising: AudioReader = {
      metadata: { sampleRate: rate, numberOfChannels: 1 },
      async decode(consume, { startTime = 0, endTime = 1 } = {}) {
        asked.push([startTime, endTime]);
        const [first, last] = [startTime, endTime].map((time) =>
          Math.round(time * rate),
        );
        for (let at = first; at < last; at += MAX_CHUNK_FRAMES) {
          const numberOfFrames = Math.min(MAX_CHUNK_FRAMES, last - at);
          await consume({
            startFrame: at - first,
            sampleRate: rate,
            numberOfChannels: 1,
            numberOfFrames,
            planes: [
              Float32Array.from(
                { length: numberOfFrames },
                (_, index) => (at + index) / rate,
              ),
            ],
          });
        }
      },
    };
    const joined = joinSound([
      { duration: 0.3, from: 0.5, sound: rising },
      { duration: 0.2, sound: steady([0.5], 0.2) },
      // Its sound is over a little sooner than its pictures.
      { duration: 0.2, from: 0.9, until: 1, sound: rising },
    ])!;
    const [only] = await render(joined);
    expect(asked).toEqual([
      [0.5, 0.8],
      [0.9, 1],
    ]);
    expect(only).toHaveLength(frame(0.7));
    expect(only[frame(0.01)]).toBeCloseTo(0.51, 3);
    expect(only[frame(0.29)]).toBeCloseTo(0.79, 3);
    expect(only[frame(0.4)]).toBeCloseTo(0.5, 3);
    expect(only[frame(0.51)]).toBeCloseTo(0.91, 3);
    expect(only[frame(0.59)]).toBeCloseTo(0.99, 3);
    expect(only[frame(0.65)]).toBe(0);
  });

  it("plays one microphone on both sides if another video has two", async () => {
    const joined = joinSound([
      { duration: 0.1, sound: steady([0.5], 0.1) },
      { duration: 0.1, sound: steady([0.1, 0.2], 0.1) },
    ])!;
    const [left, right] = await render(joined);
    expect(left[frame(0.05)]).toBeCloseTo(0.5, 6);
    expect(right[frame(0.05)]).toBeCloseTo(0.5, 6);
    expect(left[frame(0.15)]).toBeCloseTo(0.1, 6);
    expect(right[frame(0.15)]).toBeCloseTo(0.2, 6);
    // What is turned down on one side is not turned down again on the other.
    for (const side of [left, right])
      expect(side[96]).toBeCloseTo((0.5 * 96.5) / 192, 6);
  });

  it("turns both ends down of what is over in a moment", async () => {
    const short = { duration: 0.05, sound: steady([0.5], 0.05) };
    const [only] = await render(joinSound([short, short])!);
    expect(only).toHaveLength(frame(0.1));
    for (const start of [0, frame(0.05)]) {
      const part = only.slice(start, start + frame(0.05));
      expect(part[0]).toBeLessThan(0.01);
      expect(part[96]).toBeCloseTo((0.5 * 96.5) / 192, 6);
      expect(part.slice(192, -192).every((value) => value === 0.5)).toBe(true);
      expect(part.at(-97)).toBeCloseTo((0.5 * 96.5) / 192, 6);
      expect(part.at(-1)).toBeLessThan(0.01);
    }
  });

  it("does not drift where recordings have other rates", async () => {
    const joined = joinSound([
      { duration: 1, sound: steady([0.5], 1, 44_100) },
      { duration: 1, sound: steady([0.5], 1, 22_050) },
      { duration: 1, sound: steady([0.5], 1, 48_000) },
    ])!;
    const [only] = await render(joined);
    expect(only).toHaveLength(frame(3));
    for (const middle of [0.5, 1.5, 2.5])
      expect(only[frame(middle)]).toBeCloseTo(0.5, 3);
  });

  it("asks no recording for more than its video needs", async () => {
    const sound = steady([0.5], 9);
    const decode = vi.spyOn(sound, "decode");
    await render(joinSound([{ duration: 0.25, sound }])!);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(decode.mock.calls[0][1]).toMatchObject({ endTime: 0.25 });
  });

  it("is nothing at all if no video has any", () => {
    expect(joinSound([{ duration: 1 }, { duration: 2 }])).toBeUndefined();
  });
});
