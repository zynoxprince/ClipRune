import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readerOf, type AudioReader } from "../src/lib/audio-reader";
import type { Joining } from "../src/lib/join-sources";
import { MIX_RATE } from "../src/lib/mix-audio";
import {
  createSounds,
  separateSource,
  type SeparateFile,
} from "../src/lib/separate-source";
import { wavOf } from "./helpers/wav";

const { joinSources, readSourceFile, opened } = vi.hoisted(() => ({
  joinSources: vi.fn(),
  readSourceFile: vi.fn(),
  opened: { count: 0, closed: 0 },
}));
vi.mock("../src/lib/join-sources", () => ({ joinSources }));
vi.mock("../src/lib/source-file", () => ({ readSourceFile }));
vi.mock("../src/lib/open-sound", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../src/lib/open-sound")>();
  return {
    ...original,
    openSound: async (...args: Parameters<typeof original.openSound>) => {
      const sound = await original.openSound(...args);
      opened.count++;
      let isOpen = true;
      const dispose = () => {
        if (isOpen) opened.closed++;
        isOpen = false;
        sound.dispose();
      };
      return { ...sound, dispose };
    },
  };
});

const steady = (seconds: number, value: number) =>
  new Float32Array(seconds * MIX_RATE).fill(value);
const SOURCE: Joining = {
  ...{ name: "talk.mp4", media: new Blob(["before"]), duration: 3 },
  ...{ width: 1920, height: 1080 },
};
/** One side of it is silent. It is heard in the second second of the video. */
const recorder: SeparateFile = {
  media: wavOf([steady(5, 0.4), steady(5, 0)], MIX_RATE),
  ...{ duration: 5, isMono: false, gain: 0.5 },
  fits: [{ start: 1, end: 2, from: 3, pace: 1 }],
};
const WRITTEN = new Blob(["with a better sound"]);
/** What is heard at some moments, on each side. */
async function heardIn(sound: AudioReader, ...moments: number[]) {
  const sides = Array.from(
    { length: sound.metadata.numberOfChannels },
    () => new Float32Array(5 * MIX_RATE),
  );
  await sound.decode(({ startFrame, planes }) => {
    for (const [side, plane] of planes.entries())
      sides[side].set(plane, startFrame);
  });
  return moments.map((time) =>
    sides.map((side) => Math.round(side[time * MIX_RATE] * 1000) / 1000),
  );
}
const work = ({
  files = [recorder],
  source = SOURCE,
  controller = new AbortController(),
} = {}) => {
  const onProgress = vi.fn();
  const { signal } = controller;
  return {
    onProgress,
    done: separateSource(source, files, { left: 0.5, signal, onProgress }),
  };
};
type JoinSources = typeof import("../src/lib/join-sources").joinSources;
const change = () => {
  const [, options] = joinSources.mock.lastCall as Parameters<JoinSources>;
  return options.change!;
};
beforeEach(() => {
  opened.count = opened.closed = 0;
  joinSources.mockResolvedValue(WRITTEN);
  readSourceFile.mockImplementation(async (media: Blob) => ({ media }));
});
afterEach(() => void vi.resetAllMocks());

describe("a video with the sound of a recorder", () => {
  it("is the same video, and only sounds different", async () => {
    let mixed: number[][] = [];
    let silent: number[][] = [];
    joinSources.mockImplementationOnce(async () => {
      const own = readerOf([steady(3, 0.1)], MIX_RATE);
      mixed = await heardIn(change()(own, 3)!, 0.5, 1.5, 2.5);
      // Some videos have no sound at all.
      silent = await heardIn(change()(undefined, 3)!, 0.5, 1.5, 2.5);
      return WRITTEN;
    });
    const { done, onProgress } = work();
    expect(await done).toBe(WRITTEN);
    // Half of its own sound is left where the recorder is heard.
    expect(mixed).toEqual([
      [0.1, 0.1],
      [0.25, 0.05],
      [0.1, 0.1],
    ]);
    expect(silent).toEqual([
      [0, 0],
      [0.2, 0],
      [0, 0],
    ]);
    const [sources, options] = joinSources.mock.lastCall!;
    expect(sources).toEqual([SOURCE]);
    // Its frame keeps the shape in which somebody has framed it.
    expect(options.like).toEqual({ width: 1920, height: 1080 });
    options.onProgress(0.5);
    expect(onProgress).toHaveBeenCalledWith(0.5);
    // Everything that was open is closed again.
    expect(opened.count).toBeGreaterThan(0);
    expect(opened.closed).toBe(opened.count);
  });

  it("has it on both sides, if somebody wants that", async () => {
    const { open, close } = createSounds(new AbortController().signal);
    const both = { ...recorder, isMono: true, gain: 2 };
    const separate = await open([recorder, both]);
    // It is one file, whatever somebody wants to hear of it.
    expect(opened.count).toBe(1);
    expect(separate).toMatchObject([
      { duration: 5, gain: 0.5, fits: recorder.fits },
      { duration: 5, gain: 2, fits: recorder.fits },
    ]);
    const heard = await Promise.all(
      separate.map(({ sound }) => heardIn(sound, 0.5)),
    );
    expect(heard).toEqual([[[0.4, 0]], [[0.2]]]);
    const [again] = await open([{ ...recorder, gain: 3 }]);
    expect(again.gain).toBe(3);
    close();
    await Promise.resolve();
    for (const { sound } of [again, ...separate])
      await expect(heardIn(sound, 0.5)).rejects.toThrow("closed");
    expect(opened.closed).toBe(opened.count);
  });

  it("is only used if it plays", async () => {
    const reason = new Error("Cannot play");
    readSourceFile.mockRejectedValueOnce(reason);
    await expect(work().done).rejects.toMatchObject({
      message: expect.stringContaining("the new sound into this video."),
      cause: reason,
    });
    expect(readSourceFile).toHaveBeenCalledWith(WRITTEN);
    joinSources.mockRejectedValueOnce(reason);
    const source = { ...SOURCE, audioOnly: true as const };
    await expect(work({ source }).done).rejects.toMatchObject({
      message: expect.stringContaining("the new sound into this recording."),
      cause: reason,
    });
    expect(opened.closed).toBe(opened.count);
  });

  it("leaves nothing open if one of several files cannot be read", async () => {
    const broken = { ...recorder, media: new Blob(["?"]) };
    await expect(work({ files: [recorder, broken] }).done).rejects.toThrow(
      "could not put the new sound",
    );
    expect(joinSources).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(opened).toEqual({ count: 1, closed: 1 }));
  });

  it("can be called off at any time", async () => {
    const aborted = expect.objectContaining({ name: "AbortError" });
    const controller = new AbortController();
    joinSources.mockImplementationOnce(async () => {
      controller.abort();
      throw new Error("Whatever came of that");
    });
    await expect(work({ controller }).done).rejects.toEqual(aborted);
    const other = new AbortController();
    readSourceFile.mockImplementationOnce(async (media: Blob) => {
      other.abort();
      return { media };
    });
    await expect(work({ controller: other }).done).rejects.toEqual(aborted);
    expect(opened.closed).toBe(opened.count);
  });
});
