import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioReader } from "../src/lib/audio-reader";
import type { Joining } from "../src/lib/join-sources";
import type { Overdub } from "../src/lib/overdub";
import { overdubSource } from "../src/lib/overdub-source";

const { joinSources, readSourceFile, talkOver, readerOfSilence } = vi.hoisted(
  () => ({
    joinSources: vi.fn(),
    readSourceFile: vi.fn(),
    talkOver: vi.fn(),
    readerOfSilence: vi.fn(),
  }),
);
vi.mock("../src/lib/join-sources", () => ({ joinSources }));
vi.mock("../src/lib/source-file", () => ({ readSourceFile }));
vi.mock("../src/lib/overdub", () => ({ talkOver, readerOfSilence }));

const SOURCE: Joining = {
  ...{ name: "talk.mp4", media: new Blob(["before"]), duration: 60 },
  ...{ width: 1920, height: 1080 },
};
const OVERDUB = { speed: 1 } as Overdub;
const WRITTEN = new Blob(["with a voice"]);
const work = (controller = new AbortController()) => {
  const onProgress = vi.fn();
  const { signal } = controller;
  return {
    ...{ onProgress, controller },
    done: overdubSource(SOURCE, OVERDUB, { signal, onProgress }),
  };
};
beforeEach(() => {
  joinSources.mockResolvedValue(WRITTEN);
  readSourceFile.mockImplementation(async (media: Blob) => ({ media }));
});
afterEach(() => void vi.resetAllMocks());

describe("a video with a voice over it", () => {
  it("is the same video with another sound", async () => {
    const { done, onProgress } = work();
    expect(await done).toBe(WRITTEN);
    const [sources, options] = joinSources.mock.lastCall!;
    expect(sources).toEqual([SOURCE]);
    // Its frame keeps the shape in which somebody has framed it.
    expect(options.like).toEqual({ width: 1920, height: 1080 });
    options.onProgress(0.5);
    expect(onProgress).toHaveBeenCalledWith(0.5);
    const [sound, mixed, silence] = [{}, {}, {}] as AudioReader[];
    talkOver.mockReturnValue(mixed);
    expect(options.change(sound, 60)).toBe(mixed);
    expect(talkOver).toHaveBeenCalledWith(sound, OVERDUB);
    // Some videos have no sound at all.
    readerOfSilence.mockReturnValue(silence);
    expect(options.change(undefined, 60)).toBe(mixed);
    expect(readerOfSilence).toHaveBeenCalledWith(60);
    expect(talkOver.mock.lastCall![0]).toBe(silence);
  });

  it("is only used if it plays", async () => {
    const reason = new Error("Cannot play");
    readSourceFile.mockRejectedValueOnce(reason);
    await expect(work().done).rejects.toMatchObject({
      message: expect.stringContaining("could not put your voice into"),
      cause: reason,
    });
    expect(readSourceFile).toHaveBeenCalledWith(WRITTEN);
    joinSources.mockRejectedValueOnce(reason);
    await expect(work().done).rejects.toMatchObject({ cause: reason });
  });

  it("can be called off at any time", async () => {
    const aborted = expect.objectContaining({ name: "AbortError" });
    const controller = new AbortController();
    joinSources.mockImplementationOnce(async () => {
      controller.abort();
      throw new Error("Whatever came of that");
    });
    await expect(work(controller).done).rejects.toEqual(aborted);
    const other = new AbortController();
    readSourceFile.mockImplementationOnce(async (media: Blob) => {
      other.abort();
      return { media };
    });
    await expect(work(other).done).rejects.toEqual(aborted);
  });
});
