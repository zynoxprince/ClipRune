import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readerOf, type AudioReader } from "../src/lib/audio-reader";
import { withOtherSound, type SourceFacts } from "../src/lib/other-sound";

const { joinSources, readSourceFile } = vi.hoisted(() => ({
  joinSources: vi.fn(),
  readSourceFile: vi.fn(),
}));
vi.mock("../src/lib/join-sources", () => ({ joinSources }));
vi.mock("../src/lib/source-file", () => ({ readSourceFile }));

const VIDEO: SourceFacts = {
  ...{ fileName: "talk.mp4", duration: 60 },
  ...{ width: 1920, height: 1080 },
};
const MEDIA = new Blob(["before"]);
const WRITTEN = new Blob(["with a better sound"]);
type Prepare = Parameters<typeof withOtherSound>[2]["prepare"];
const work = ({
  project = VIDEO,
  controller = new AbortController(),
  prepare,
}: {
  project?: SourceFacts;
  controller?: AbortController;
  prepare?: Prepare;
} = {}) => {
  const change = vi.fn<Awaited<ReturnType<Prepare>>>();
  const onProgress = vi.fn();
  const { signal } = controller;
  return {
    ...{ onProgress, change },
    done: withOtherSound(project, MEDIA, {
      ...{ what: "a better sound", signal, onProgress },
      prepare: prepare ?? (async () => change),
    }),
  };
};
beforeEach(() => {
  joinSources.mockResolvedValue(WRITTEN);
  readSourceFile.mockImplementation(async (media: Blob) => ({ media }));
});
afterEach(() => void vi.resetAllMocks());

describe("a video with another sound", () => {
  it("is the same video in a new file", async () => {
    const { done, onProgress, change } = work();
    expect(await done).toBe(WRITTEN);
    const [sources, options] = joinSources.mock.lastCall!;
    const { duration, width, height } = VIDEO;
    expect(sources).toEqual([
      { name: "talk.mp4", media: MEDIA, duration, width, height },
    ]);
    // Its frame keeps the shape in which somebody has framed it.
    expect(options.like).toEqual({ width, height });
    options.onProgress(0.5);
    expect(onProgress).toHaveBeenCalledWith(0.5);
    const [before, after]: AudioReader[] = [0.1, 0.2].map((value) =>
      readerOf([Float32Array.of(value)], 48_000),
    );
    change.mockReturnValue(after);
    expect(options.change(before, 60)).toBe(after);
    expect(change).toHaveBeenLastCalledWith(before, 60);
    // Some videos have no sound at all.
    expect(options.change(undefined, 60)).toBe(after);
    let frames = 0;
    await change.mock.lastCall![0].decode(({ numberOfFrames, planes }) => {
      expect(planes[0].every((value) => value === 0)).toBe(true);
      frames += numberOfFrames;
    });
    expect(frames).toBe(60 * 48_000);
  });

  it("is only used if it plays", async () => {
    const reason = new Error("Cannot play");
    readSourceFile.mockRejectedValueOnce(reason);
    await expect(work().done).rejects.toMatchObject({
      message: expect.stringContaining("put a better sound into this video."),
      cause: reason,
    });
    expect(readSourceFile).toHaveBeenCalledWith(WRITTEN);
    joinSources.mockRejectedValueOnce(reason);
    const project = { ...VIDEO, audioOnly: true as const };
    await expect(work({ project }).done).rejects.toMatchObject({
      message: expect.stringContaining("a better sound into this recording."),
      cause: reason,
    });
  });

  it("is not begun without everything that it needs", async () => {
    const reason = new Error("Cannot read it");
    const prepare = () => Promise.reject(reason);
    await expect(work({ prepare }).done).rejects.toMatchObject({
      cause: reason,
    });
    expect(joinSources).not.toHaveBeenCalled();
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
  });
});
