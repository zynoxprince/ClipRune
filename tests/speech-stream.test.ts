import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioReader } from "../src/lib/audio-reader";
import { framesToRead } from "../src/lib/audio-stretches";
import {
  excerptFrom,
  excerptOf,
  videosOf,
  samplesOf,
  type Excerpt,
} from "../src/lib/excerpts";
import { streamSpeech16k } from "../src/lib/speech-stream";
import { dice } from "./helpers/voices";

const state = vi.hoisted(() => ({ open: vi.fn(), dispose: vi.fn() }));
vi.mock("../src/lib/open-sound", async (original) => ({
  ...(await original<typeof import("../src/lib/open-sound")>()),
  openSound: state.open,
}));

/** So slow that every moment of it sounds different from those around it. */
const soundAt = (time: number) => Math.sin(time * 2 * Math.PI * 3) / 2;
/** A file with that sound, which also goes on after its end, as many do. */
function recording(
  sampleRate: number,
  duration: number,
  channels = 2,
  /** Reads what it could leave out as well. */
  isThorough = false,
) {
  const asked: Parameters<AudioReader["decode"]>[1][] = [];
  let read = 0;
  const reader: AudioReader = {
    metadata: { sampleRate, numberOfChannels: channels },
    async decode(consume, options = {}) {
      asked.push(options);
      const { startTime = 0, endTime = duration, skip = [] } = options;
      const range = [startTime, endTime].map((time) =>
        Math.round(time * sampleRate),
      ) as [number, number];
      range[1] += 900;
      const left = isThorough ? [] : skip;
      for (const [first, last] of framesToRead(range, left, sampleRate))
        for (let at = first; at < last; at += 4096) {
          const frames = Math.min(4096, last - at);
          const sound = Float32Array.from({ length: frames }, (_, index) =>
            soundAt((at + index) / sampleRate),
          );
          read += frames;
          // One side is louder, and both together are the sound.
          const planes = Array.from({ length: channels }, (_, side) =>
            sound.map((value) =>
              channels === 1 ? value : value * (side ? 0.5 : 1.5),
            ),
          );
          await consume({
            planes,
            startFrame: at,
            numberOfFrames: frames,
            numberOfChannels: channels,
            sampleRate,
          } as Parameters<typeof consume>[0]);
        }
    },
  };
  state.open.mockResolvedValue({
    kind: "native",
    reader,
    dispose: state.dispose,
  });
  return { asked, seconds: () => read / sampleRate };
}
async function hear(
  duration: number,
  excerpt?: Pick<Excerpt, "duration" | "stretches">,
) {
  const heard = new Float32Array(
    Math.round((excerpt?.duration ?? duration) * 16_000),
  );
  let next = 0;
  await streamSpeech16k(new Blob(["film"]), {
    duration,
    excerpt,
    signal: new AbortController().signal,
    onChunk(samples, startFrame) {
      expect(startFrame).toBe(next);
      heard.set(samples, startFrame);
      next += samples.length;
    },
  });
  expect(next).toBe(heard.length);
  return heard;
}
/** The most that an excerpt is off, but not right where two stretches meet. */
function mistake(
  heard: Float32Array,
  { stretches }: Pick<Excerpt, "stretches">,
) {
  let most = 0;
  for (const { start, end, from } of stretches)
    for (
      let at = Math.ceil((start + 0.006) * 16_000);
      at < (end - 0.006) * 16_000;
      at++
    ) {
      const time = at / 16_000 - start + from.start;
      most = Math.max(most, Math.abs(heard[at] - soundAt(time)));
    }
  return most;
}

const TRIP = { parts: [0, 3, 5.2].map((start) => ({ start })), duration: 9 };

describe("listening to a file", () => {
  beforeEach(() => vi.clearAllMocks());

  it("hears all of it, and nothing after its end", async () => {
    const { asked } = recording(48_000, 4);
    const heard = await hear(4);
    const all = { start: 0, end: 4 };
    expect(mistake(heard, { stretches: [{ ...all, from: all }] })).toBeLessThan(
      0.002,
    );
    expect(asked).toEqual([{ startTime: 0, endTime: 4, skip: [] }]);
    expect(state.dispose).toHaveBeenCalledOnce();
  });

  it.each([16_000, 44_100, 48_000])(
    "hears only some of its videos, one right after the other, at %i Hz",
    async (rate) => {
      for (const wanted of [[0], [1], [2], [0, 1], [1, 2], [0, 2]]) {
        const { asked, seconds } = recording(rate, 9, rate > 16_000 ? 2 : 1);
        const excerpt = excerptOf(TRIP, videosOf(TRIP, wanted));
        const heard = await hear(9, excerpt);
        // A sixteenth of a millisecond would make 0.0006.
        expect(mistake(heard, excerpt), wanted.join()).toBeLessThan(0.002);
        expect(asked).toHaveLength(1);
        expect(seconds()).toBeLessThan(excerpt.duration + 0.1);
      }
    },
  );

  it("does not trip over stretches that are short, or touch each other", async () => {
    const random = dice(7);
    for (const rate of [44_100, 48_000]) {
      const ranges: { start: number; end: number }[] = [];
      let at = 0;
      while (at < 55) {
        const start = at + (random() < 0.3 ? 0 : random() * 0.7);
        at = start + 0.02 + random() * 0.6;
        ranges.push({ start, end: at });
      }
      recording(rate, 60);
      const excerpt = excerptFrom(ranges);
      const heard = await hear(60, excerpt);
      expect(mistake(heard, excerpt)).toBeLessThan(0.002);
    }
  });

  it("takes no more than that from a reader that leaves out nothing", async () => {
    recording(48_000, 9, 2, true);
    const excerpt = excerptOf(TRIP, videosOf(TRIP, [0, 2]));
    expect(mistake(await hear(9, excerpt), excerpt)).toBeLessThan(0.002);
  });

  it("hears the same as somebody who takes it from all of the sound", async () => {
    recording(16_000, 9, 1);
    const all = await hear(9);
    for (const wanted of [[1], [0, 2]]) {
      const excerpt = excerptOf(TRIP, videosOf(TRIP, wanted));
      recording(16_000, 9, 1);
      expect(await hear(9, excerpt)).toEqual(samplesOf(all, excerpt, 16_000));
    }
  });
});
