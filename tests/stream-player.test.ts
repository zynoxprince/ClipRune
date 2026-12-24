import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readerOf, type AudioReader } from "../src/lib/audio-reader";
import { MIX_RATE } from "../src/lib/mix-audio";
import { createStreamPlayer, type Stream } from "../src/lib/stream-player";
import { FakeAudioContext, type FakeTrack } from "./fixtures/fake-audio";

/** Each sample says which moment it belongs to, in seconds. */
const moments = Float32Array.from(
  { length: 40 * MIX_RATE },
  (_, index) => index / MIX_RATE,
);
const streamOf = (samples: Float32Array, changes?: Partial<AudioReader>) => ({
  sound: { ...readerOf([samples], MIX_RATE), ...changes },
  seconds: samples.length / MIX_RATE,
});
/** Pictures do not come at the same moments as pieces of sound. */
const TICK = 1 / 59;

/** A video, and what comes out of the speakers meanwhile. */
async function studio(stream: Stream | undefined = streamOf(moments)) {
  const context = Object.assign(new FakeAudioContext(), { outputLatency: 0 });
  await context.resume();
  context.currentTime = 7;
  const failures: unknown[] = [];
  const player = createStreamPlayer(
    context as unknown as AudioContext,
    (reason) => failures.push(reason),
  );
  player.set(stream);
  const video = { time: 0 };
  const buffers = (track: FakeTrack) => track.buffer as AudioBuffer;
  const lastsUntil = (track: FakeTrack) =>
    Math.min(
      track.stoppedAt ?? Infinity,
      track.begins + buffers(track).length / MIX_RATE - track.startedAt!,
    );
  /** All that is heard now, and how loud: what has left a while ago. */
  const heard = () => {
    const now = context.currentTime - context.outputLatency;
    return context.tracks.flatMap((track) => {
      if (now < track.begins || now >= lastsUntil(track)) return [];
      const at = Math.floor((now - track.begins + track.startedAt!) * MIX_RATE);
      const [gain] = track.targets as Set<(typeof context.gains)[number]>;
      const loud = gain.gain.heard(now) * context.gains[0].gain.heard(now);
      const value = buffers(track).getChannelData(0)[at];
      return loud > 0.01 && value !== undefined ? [{ value, loud }] : [];
    });
  };
  /** Plays for so many seconds, and says what is heard with every picture. */
  const play = async (
    seconds: number,
    each: (index: number) => void = () => {},
  ) => {
    const all: { time: number; heard: ReturnType<typeof heard> }[] = [];
    for (let index = 0; index < Math.round(seconds / TICK); index++) {
      context.currentTime += TICK;
      video.time += TICK;
      await vi.advanceTimersByTimeAsync(1000 * TICK);
      for (const track of context.tracks)
        if (context.currentTime >= lastsUntil(track)) track.onended?.();
      each(index);
      player.follow(video.time);
      all.push({ time: video.time, heard: heard() });
    }
    return all;
  };
  /** Gets there while nothing plays. */
  const cue = async (time: number) => {
    video.time = time;
    player.cue(time);
    await vi.advanceTimersByTimeAsync(100);
  };
  return { context, player, video, failures, heard, play, cue };
}
type Heard = Awaited<ReturnType<Awaited<ReturnType<typeof studio>>["play"]>>;
/** Exactly what is seen is heard, all the time and only once. */
const expectInStep = (all: Heard, within = 0.003) => {
  for (const { time, heard } of all) {
    expect(heard).toHaveLength(1);
    expect(Math.abs(heard[0].value - time)).toBeLessThan(within);
  }
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a sound that is played while it is made", () => {
  it("is heard in step with its video, without a gap", async () => {
    const { play, cue, context } = await studio();
    await cue(2);
    const all = await play(4);
    // It begins at once, only a little softer.
    expectInStep(all.slice(3));
    expect(all[4].heard[0].loud).toBeGreaterThan(0.95);
    // Each piece begins exactly where the one before it ends.
    const { tracks } = context;
    expect(tracks.length).toBeGreaterThan(15);
    for (const [index, track] of tracks.slice(1).entries()) {
      const { begins, startedAt } = tracks[index];
      expect(track.begins).toBeCloseTo(begins - startedAt! + 0.25, 9);
      expect(track.startedAt).toBe(0);
    }
  });

  it("is heard in time with speakers that are late", async () => {
    const { play, cue, context } = await studio();
    context.outputLatency = 0.2;
    await cue(5);
    const all = await play(2);
    expectInStep(all.slice(20));
  });

  it("is only read as far as it is needed soon", async () => {
    let frames = 0;
    const reader = readerOf([moments], MIX_RATE);
    const { play, cue } = await studio(
      streamOf(moments, {
        decode: (consume, options) =>
          reader.decode((chunk) => {
            frames += chunk.numberOfFrames;
            return consume(chunk);
          }, options),
      }),
    );
    await cue(3);
    expect(frames / MIX_RATE).toBeGreaterThan(1.5);
    expect(frames / MIX_RATE).toBeLessThan(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(frames / MIX_RATE).toBeLessThan(2);
    await play(5);
    expect(frames / MIX_RATE).toBeGreaterThan(6.4);
    expect(frames / MIX_RATE).toBeLessThan(7);
  });

  it("goes on in a tab that nobody sees", async () => {
    const { play, cue, context, heard, video } = await studio();
    await cue(1);
    await play(1);
    // No pictures are drawn there, and timers come late.
    for (let second = 0; second < 5; second++) {
      context.currentTime += 1;
      video.time += 1;
      await vi.advanceTimersByTimeAsync(1000);
      expect(heard()[0].value).toBeCloseTo(video.time, 2);
    }
  });

  it("waits for one that comes slowly", async () => {
    const reader = readerOf([moments], MIX_RATE);
    const { play, cue } = await studio(
      streamOf(moments, {
        async decode(consume, options) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          await reader.decode(consume, options);
        },
      }),
    );
    await cue(4);
    const all = await play(2);
    expect(all.slice(0, 25).flatMap(({ heard }) => heard)).toEqual([]);
    expectInStep(all.slice(36));
  });

  it("does not begin before the video really does", async () => {
    const { context, player, play, cue, heard } = await studio();
    await cue(2);
    for (let index = 0; index < 20; index++) {
      context.currentTime += TICK;
      player.follow(2);
      expect(heard()).toEqual([]);
    }
    expectInStep((await play(1)).slice(3));
  });

  it("does not begin before the browser lets anything be heard", async () => {
    const { context, play, cue } = await studio();
    context.state = "suspended";
    await cue(2);
    const before = await play(0.5);
    expect(before.flatMap(({ heard }) => heard)).toEqual([]);
    expect(context.tracks).toEqual([]);
    context.state = "running";
    expectInStep((await play(1)).slice(20));
  });
});

describe("a video that does not simply go on", () => {
  it("is followed wherever it goes", async () => {
    const { play, cue, video } = await studio();
    await cue(3);
    await play(1);
    for (const time of [20, 6]) {
      video.time = time;
      const all = await play(1);
      // Nothing of what was there before is heard for longer than a moment.
      for (const { time, heard } of all.slice(3))
        for (const { value } of heard)
          expect(Math.abs(value - time)).toBeLessThan(0.003);
      expectInStep(all.slice(8));
    }
  });

  it("gets its sound back in step, without a gap", async () => {
    const { play, cue, video } = await studio();
    await cue(3);
    await play(1);
    // It had to wait for a picture.
    video.time -= 0.08;
    const all = await play(3);
    for (const { heard } of all) expect(heard.length).toBeGreaterThan(0);
    expect(all[0].heard[0].value - all[0].time).toBeCloseTo(0.08, 2);
    expectInStep(all.slice(90));
  });

  it("is left alone if its clock is only a bit unsteady", async () => {
    const { play, cue, video, context } = await studio();
    await cue(3);
    await play(1);
    const [before] = context.gains.slice(-1);
    for (const off of [0.03, -0.05, 0.02, 0.04, -0.03, -0.01]) {
      video.time += off;
      await play(0.1);
      video.time -= off;
      await play(0.1);
    }
    expect(context.gains.at(-1)).toBe(before);
  });
});

describe("another sound", () => {
  const other = streamOf(moments.map((value) => -value));

  it("takes over without a gap", async () => {
    const { play, cue, player } = await studio();
    await cue(3);
    await play(1);
    player.set(other);
    const all = await play(1.5);
    const isOther = all.map(({ heard }) =>
      heard.some(({ value }) => value < 0),
    );
    const from = isOther.indexOf(true);
    expect(from).toBeGreaterThan(10);
    expect(from).toBeLessThan(30);
    expectInStep(all.slice(0, from));
    expectInStep(
      all.slice(from + 3).map(({ time, heard }) => ({
        time,
        heard: heard.map(({ value, loud }) => ({ value: -value, loud })),
      })),
    );
    for (const { heard } of all) expect(heard.length).toBeGreaterThan(0);
  });

  it("is ready where the one before was, if nothing plays", async () => {
    const { play, cue, player, context } = await studio();
    await cue(3);
    player.set(other);
    await vi.advanceTimersByTimeAsync(100);
    const [{ heard }] = (await play(0.1)).slice(-1);
    expect(heard).toHaveLength(1);
    expect(heard[0].value).toBeCloseTo(-3.1, 2);
    // Only the last one of several is.
    const decode = vi.fn(other.sound.decode);
    player.set({ ...other, sound: { ...other.sound, decode } });
    player.set(streamOf(moments));
    const all = await play(1);
    expectInStep(all.slice(40));
    // None at all is silence.
    player.set(undefined);
    context.currentTime += 0.1;
    expect((await play(0.5)).flatMap(({ heard }) => heard)).toEqual([]);
  });

  it("can be muted, and heard again", async () => {
    const { play, cue, player } = await studio();
    await cue(3);
    await play(0.5);
    player.mute(true);
    const muted = await play(0.5);
    expect(muted.slice(3).flatMap(({ heard }) => heard)).toEqual([]);
    player.mute(false);
    expectInStep((await play(0.5)).slice(3));
  });
});

describe("a sound that ends", () => {
  /** Counts how often it is open. */
  const counted = () => {
    const reader = readerOf([moments], MIX_RATE);
    const count = { open: 0, all: 0 };
    const stream = streamOf(moments, {
      async decode(consume, options) {
        count.open++;
        count.all++;
        try {
          await reader.decode(consume, options);
        } finally {
          count.open--;
        }
      },
    });
    return { stream, count };
  };

  it("lets go of everything when the video stops", async () => {
    const { stream, count } = counted();
    const { play, cue, player, context, failures } = await studio(stream);
    await cue(3);
    await play(1);
    expect(count.open).toBe(1);
    player.pause();
    await vi.advanceTimersByTimeAsync(0);
    expect(count.open).toBe(0);
    const { currentTime, tracks } = context;
    for (const track of tracks)
      expect(track.stoppedAt ?? track.begins).toBeLessThan(currentTime + 0.05);
    context.currentTime += 1;
    for (const track of tracks) track.onended?.();
    const [output, ...gains] = context.gains;
    for (const gain of gains) expect(gain.targets.size).toBe(0);
    expect(output.targets.size).toBe(1);
    // It can go on again.
    await cue(5);
    expectInStep((await play(0.5)).slice(3));
    player.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(count.open).toBe(0);
    expect(output.targets.size).toBe(0);
    expect(failures).toEqual([]);
  });

  it("is not opened again for the same place, or at its end", async () => {
    const { stream, count } = counted();
    const { play, cue, failures } = await studio(stream);
    await cue(3);
    await cue(3);
    expect(count.all).toBe(1);
    await cue(38.5);
    expect(count.all).toBe(2);
    const all = await play(2.5);
    expectInStep(all.slice(3, 85));
    // The video goes on for longer than its sound.
    expect(all.slice(93).flatMap(({ heard }) => heard)).toEqual([]);
    expect(count).toEqual({ open: 0, all: 2 });
    await cue(40);
    await play(0.2);
    expect(count.all).toBe(2);
    expect(failures).toEqual([]);
  });

  it("says why it cannot be heard, but only to those who listen", async () => {
    const problem = new Error("This file is broken.");
    const broken = streamOf(moments, {
      async decode() {
        await new Promise((resolve) => setTimeout(resolve, 200));
        throw problem;
      },
    });
    const { cue, player, failures } = await studio(broken);
    await cue(3);
    player.pause();
    await vi.advanceTimersByTimeAsync(500);
    expect(failures).toEqual([]);
    await cue(4);
    await vi.advanceTimersByTimeAsync(500);
    expect(failures).toEqual([problem]);
  });
});
