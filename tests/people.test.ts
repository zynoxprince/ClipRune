import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findFaces } from "../src/lib/face-framing-job";
import type { FaceFramingInput } from "../src/lib/face-framing-protocol";
import {
  looksIn,
  timeOfLook,
  type SeenStretch,
  type Stretch,
} from "../src/lib/face-scan";
import { peopleIn } from "../src/lib/people";

vi.mock("../src/lib/face-framing-job", () => ({ findFaces: vi.fn() }));
const find = vi.mocked(findFaces);
type Options = Parameters<typeof findFaces>[1];

/** Everybody sees one look per number, and a cut at 12.3 seconds. */
const seenIn = (stretch: Stretch): SeenStretch => ({
  ...stretch,
  looks: Array.from({ length: looksIn([stretch]) }, (_, at) => ({
    time: timeOfLook(stretch.first + at),
    faces: [],
  })),
  cuts:
    timeOfLook(stretch.first) < 12.3 && timeOfLook(stretch.last) >= 12.3
      ? [12.3]
      : [],
});
async function look(input: FaceFramingInput, options: Options) {
  const total = looksIn(input.stretches);
  let done = 0;
  options.onProgress?.({ stage: "loading", done, total });
  for (const stretch of input.stretches) {
    await Promise.resolve();
    options.signal.throwIfAborted();
    options.onSeen(seenIn(stretch));
    done += looksIn([stretch]);
    options.onProgress?.({ stage: "looking", done, total });
  }
}

const video = {
  source: new Blob(["video"]),
  width: 1920,
  height: 1080,
  duration: 600,
};
const signal = new AbortController().signal;
/** Which looks were asked for, whatever pieces they came in. */
const asked = () =>
  find.mock.calls.flatMap(([{ stretches }]) => stretches.map((part) => part));

beforeEach(() => {
  find.mockReset().mockImplementation(look);
  vi.stubGlobal("navigator", { hardwareConcurrency: 4 });
});
afterEach(() => vi.unstubAllGlobals());

describe("the people in a video", () => {
  it("are looked for once, and remembered", async () => {
    const people = peopleIn(video);
    const range = { start: 10, end: 20 };
    expect(people.knows([range])).toBe(false);
    expect(people.knows([])).toBe(true);
    const onProgress = vi.fn();
    await people.look([range], { signal, onProgress });
    expect(find).toHaveBeenCalledExactlyOnceWith(
      {
        source: video.source,
        width: 1920,
        height: 1080,
        stretches: [{ first: 50, last: 100 }],
      },
      expect.anything(),
    );
    expect(onProgress).toHaveBeenLastCalledWith({
      stage: "looking",
      done: 51,
      total: 51,
    });
    expect(people.knows([range])).toBe(true);
    expect(people.knows([{ start: 12, end: 18 }])).toBe(true);
    expect(people.knows([{ start: 12, end: 20.5 }])).toBe(false);
    const [sight] = people.sights([{ start: 12, end: 13 }]);
    expect(sight.cuts).toEqual([12.3]);
    expect(sight.looks.map(({ time }) => time)).toEqual([
      12, 12.2, 12.4, 12.6, 12.8, 13,
    ]);
    await people.look([range], { signal });
    expect(find).toHaveBeenCalledOnce();
  });

  it("are only looked for where nobody has looked before", async () => {
    const people = peopleIn(video);
    await people.look([{ start: 10, end: 20 }], { signal });
    find.mockClear();
    // A longer clip, and another one that is inside of it.
    const ranges = [
      { start: 8, end: 22 },
      { start: 9, end: 11 },
    ];
    await people.look(ranges, { signal });
    expect(asked()).toEqual([
      { first: 40, last: 50 },
      { first: 100, last: 110 },
    ]);
    expect(people.knows(ranges)).toBe(true);
  });

  it("stay known when a search is stopped halfway", async () => {
    const people = peopleIn(video);
    const controller = new AbortController();
    find.mockImplementationOnce(async (input, options) => {
      options.onSeen(seenIn(input.stretches[0]));
      controller.abort();
      throw controller.signal.reason;
    });
    await expect(
      people.look([{ start: 0, end: 90 }], { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    // Nobody asked for another try.
    expect(find).toHaveBeenCalledOnce();
    expect(people.knows([{ start: 0, end: 30 }])).toBe(true);
    find.mockClear();
    await people.look([{ start: 0, end: 90 }], { signal });
    expect(asked()).toEqual([
      { first: 150, last: 300 },
      { first: 300, last: 450 },
    ]);
  });

  it("are looked for by several workers where that is worth it", async () => {
    vi.stubGlobal("navigator", { hardwareConcurrency: 12 });
    const people = peopleIn(video);
    const onProgress = vi.fn();
    await people.look([{ start: 0, end: 300 }], { signal, onProgress });
    expect(find).toHaveBeenCalledTimes(3);
    const shares = find.mock.calls.map(([{ stretches }]) => stretches.length);
    expect(shares).toEqual([4, 3, 3]);
    expect(people.knows([{ start: 0, end: 300 }])).toBe(true);
    const steps = onProgress.mock.calls.map(([progress]) => progress);
    // Pieces share a look with the next one.
    expect(steps.at(-1)).toEqual({
      stage: "looking",
      done: 1_510,
      total: 1_510,
    });
    expect(steps.every(({ total }) => total === 1_510)).toBe(true);
    for (const [index, { done }] of steps.entries())
      if (index) expect(done).toBeGreaterThanOrEqual(steps[index - 1].done);

    find.mockClear();
    await people.look([{ start: 400, end: 410 }], { signal });
    expect(find).toHaveBeenCalledOnce();
  });

  it("are looked for by one worker if several are too many", async () => {
    vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
    const signals: AbortSignal[] = [];
    find
      .mockImplementationOnce(async (input, options) => {
        signals.push(options.signal);
        options.onSeen(seenIn(input.stretches[0]));
        // Until somebody stops it.
        await new Promise((_, reject) =>
          options.signal.addEventListener("abort", () =>
            reject(options.signal.reason),
          ),
        );
      })
      .mockImplementationOnce(async () => {
        throw new Error("Out of memory.");
      });
    const people = peopleIn(video);
    await people.look([{ start: 0, end: 120 }], { signal });
    expect(signals[0].aborted).toBe(true);
    expect(find).toHaveBeenCalledTimes(3);
    // What the first one has seen does not have to be looked at again.
    expect(find.mock.calls[2][0].stretches[0]).toEqual({
      first: 150,
      last: 300,
    });
    expect(people.knows([{ start: 0, end: 120 }])).toBe(true);
  });

  it("stay unknown when one worker alone cannot do it either", async () => {
    find.mockRejectedValue(new Error("No pictures."));
    const people = peopleIn(video);
    const range = { start: 0, end: 60 };
    await expect(people.look([range], { signal })).rejects.toThrow(
      "No pictures.",
    );
    expect(find).toHaveBeenCalledOnce();
    expect(people.knows([range])).toBe(false);
    expect(people.sights([range])[0].looks).toEqual([]);
  });
});
