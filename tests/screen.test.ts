import { beforeEach, describe, expect, it, vi } from "vitest";
import { timeOfLook } from "../src/lib/face-scan";
import { screenIn } from "../src/lib/screen";
import { looksOf, type Watched } from "../src/lib/screen-changes";
import {
  findChanges,
  type ScreenInput,
  type SeenScreen,
} from "../src/lib/screen-job";

vi.mock("../src/lib/screen-job", () => ({ findChanges: vi.fn() }));
const find = vi.mocked(findChanges);
type Options = Parameters<typeof findChanges>[1];

/**
 * Every look has another field that changes, with the number of the look. What
 * is different after a jump is the number that comes after both.
 */
const seenIn = (stretch: Watched): SeenScreen => ({
  ...stretch,
  looks: looksOf(stretch).map((look, index) => ({
    time: timeOfLook(look),
    // Nothing is known about the first one of them.
    changed: !index ? [] : stretch.jump ? [stretch.first, look] : [look],
  })),
});
async function look(input: ScreenInput, options: Options) {
  for (const stretch of input.stretches) {
    await Promise.resolve();
    options.signal.throwIfAborted();
    options.onSeen(seenIn(stretch));
  }
}

const video = {
  source: new Blob(["video"]),
  width: 2500,
  height: 900,
  duration: 600,
  cameraAt: 0.64,
};
const signal = new AbortController().signal;
const asked = () => find.mock.calls.flatMap(([{ stretches }]) => stretches);

beforeEach(() => {
  find.mockReset().mockImplementation(look);
});

describe("what happens on a screen", () => {
  it("is looked at once, and remembered", async () => {
    const screen = screenIn(video);
    const clip = [{ start: 10, end: 12 }];
    expect(screen.knows([clip])).toBe(false);
    expect(screen.knows([])).toBe(true);
    expect(screen.changes(clip)).toEqual([]);
    const onProgress = vi.fn();
    await screen.look([clip], { signal, onProgress });
    expect(find).toHaveBeenCalledExactlyOnceWith(
      {
        source: video.source,
        width: 2500,
        height: 900,
        screen: 1600,
        stretches: [{ first: 50, last: 60 }],
      },
      expect.objectContaining({ signal, onProgress }),
    );
    expect(screen.knows([clip])).toBe(true);
    expect(screen.knows([[{ start: 10.5, end: 11 }]])).toBe(true);
    expect(screen.knows([[{ start: 10.5, end: 13 }]])).toBe(false);
    expect(screen.changes([{ start: 11, end: 11.5 }])).toEqual([
      { time: 11, changed: [55] },
      { time: 11.2, changed: [56] },
      { time: 11.4, changed: [57] },
    ]);
    await screen.look([clip], { signal });
    expect(find).toHaveBeenCalledOnce();
  });

  it("can be everywhere in a video without a camera", async () => {
    const screen = screenIn({ ...video, cameraAt: undefined });
    await screen.look([[{ start: 0, end: 1 }]], { signal });
    expect(find.mock.lastCall?.[0]).toMatchObject({
      ...{ width: 2500, screen: 2500 },
    });
  });

  it("does not get lost between two pieces", async () => {
    const screen = screenIn(video);
    const clip = [{ start: 0, end: 90 }];
    await screen.look([clip], { signal });
    expect(asked()).toEqual([
      { first: 0, last: 300 },
      { first: 300, last: 450 },
    ]);
    const changes = screen.changes(clip);
    expect(changes).toHaveLength(451);
    // The second piece knows nothing about its first look.
    expect(changes[300]).toEqual({ time: 60, changed: [300] });
    // Neither does an earlier one that is looked at later on.
    const other = screenIn(video);
    await other.look([[{ start: 10, end: 20 }]], { signal });
    await other.look([[{ start: 5, end: 30 }]], { signal });
    const all = other.changes([{ start: 5, end: 30 }]);
    expect(all).toHaveLength(126);
    expect(all.slice(1).every(({ changed }) => changed.length === 1)).toBe(
      true,
    );
  });

  it("is compared before and after a part that is left out", async () => {
    const screen = screenIn(video);
    const parts = [
      { start: 1, end: 2.1 },
      { start: 7.9, end: 9 },
      { start: 20, end: 21 },
    ];
    await screen.look([parts], { signal });
    expect(asked()).toEqual([
      { first: 5, last: 11 },
      { first: 39, last: 45 },
      { first: 100, last: 105 },
      { first: 10, last: 40, jump: true },
      { first: 45, last: 100, jump: true },
    ]);
    const changes = screen.changes(parts);
    expect(changes.find(({ time }) => time === 8)!.changed).toEqual([10, 40]);
    expect(changes.find(({ time }) => time === 20)!.changed).toEqual([45, 100]);
    expect(changes.find(({ time }) => time === 8.2)!.changed).toEqual([41]);
    // For another clip, the same moment is not after a jump.
    expect(screen.changes([parts[2]])[0].changed).toEqual([]);
    expect(screen.changes([{ start: 8, end: 9 }])[0].changed).toEqual([40]);
    expect(screen.knows([parts])).toBe(true);
    // A new cut is all that is left to look at, even if the rest is known.
    find.mockClear();
    const others = [parts[0], parts[2]];
    expect(screen.knows([others])).toBe(false);
    await screen.look([others, parts, others], { signal });
    expect(asked()).toEqual([{ first: 10, last: 100, jump: true }]);
    expect(screen.changes(others)[6]).toEqual({ time: 20, changed: [10, 100] });
  });

  it("is not compared between two clips", async () => {
    const screen = screenIn(video);
    const clips = [[{ start: 0, end: 1 }], [{ start: 5, end: 6 }]];
    await screen.look(clips, { signal });
    expect(asked()).toEqual([
      { first: 0, last: 5 },
      { first: 25, last: 30 },
    ]);
  });

  it("has nothing to do with a part that is too short to see it", async () => {
    const screen = screenIn(video);
    const parts = [
      { start: 0, end: 1 },
      { start: 5.05, end: 5.15 },
      { start: 9, end: 10 },
    ];
    await screen.look([parts], { signal });
    expect(asked().filter(({ jump }) => jump)).toEqual([
      { first: 5, last: 45, jump: true },
    ]);
    const changes = screen.changes(parts);
    expect(changes).toHaveLength(12);
    expect(changes[6]).toEqual({ time: 9, changed: [5, 45] });
  });

  it("stays known when somebody stops it halfway", async () => {
    const screen = screenIn(video);
    const controller = new AbortController();
    find.mockImplementationOnce(async (input, options) => {
      options.onSeen(seenIn(input.stretches[0]));
      controller.abort();
      throw controller.signal.reason;
    });
    const clip = [{ start: 0, end: 90 }];
    await expect(
      screen.look([clip], { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(screen.knows([[{ start: 0, end: 60 }]])).toBe(true);
    find.mockClear();
    await screen.look([clip], { signal });
    expect(asked()).toEqual([{ first: 300, last: 450 }]);
  });

  it("can have pictures that nobody can read", async () => {
    const screen = screenIn(video);
    find.mockImplementationOnce(async ({ stretches }, { onSeen }) => {
      for (const stretch of stretches)
        onSeen({ ...stretch, looks: seenIn(stretch).looks.slice(1) });
    });
    const parts = [
      { start: 0, end: 1 },
      { start: 5, end: 6 },
    ];
    await screen.look([parts], { signal });
    expect(screen.knows([parts])).toBe(true);
    expect(screen.changes(parts).map(({ time }) => time)).toEqual([
      0.2, 0.4, 0.6, 0.8, 1, 5.2, 5.4, 5.6, 5.8, 6,
    ]);
  });

  it("ends with the video", async () => {
    const screen = screenIn({ ...video, duration: 10.5 });
    await screen.look([[{ start: 9, end: 10.5 }]], { signal });
    expect(asked()).toEqual([{ first: 45, last: 52 }]);
  });
});
