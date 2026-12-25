import { beforeEach, describe, expect, it, vi } from "vitest";
import type { readSourceFile as Read } from "../src/lib/source-file";

const readSourceFile = vi.hoisted(() => vi.fn<typeof Read>());
vi.mock("../src/lib/source-file", () => ({ readSourceFile }));

import { readFilm } from "../src/lib/film-file";

const chosen = new File(["waves"], "waves.mp4", { type: "video/mp4" });
const found = { media: chosen, duration: 12.5, width: 640, height: 360 };
const converting = {
  signal: new AbortController().signal,
  onProgress: vi.fn(),
};
/** What somebody has chosen turns out to be this. */
const is = (changes: Partial<typeof found & { audioOnly: true }>) =>
  readSourceFile.mockImplementation(async (_, converting) => {
    const source = { ...found, ...changes };
    converting?.check?.(source.duration);
    return source as Awaited<ReturnType<typeof Read>>;
  });
const read = (file = chosen) => readFilm(file, converting);
beforeEach(() => {
  readSourceFile.mockReset();
  is({});
});

describe("a video that is shown over another one", () => {
  it("is kept as it is, or as somebody can find every moment in it", async () => {
    expect(await read()).toEqual({ blob: chosen, film: { seconds: 12.5 } });
    const media = new File(["the same with a list of its pictures"], "it");
    is({ media, duration: 8 });
    expect(await read()).toEqual({ blob: media, film: { seconds: 8 } });
  });

  it("is converted if this browser cannot read it", async () => {
    await read();
    expect(readSourceFile).toHaveBeenCalledExactlyOnceWith(
      chosen,
      expect.objectContaining(converting),
    );
  });

  it("has to have a picture", async () => {
    is({ audioOnly: true });
    await expect(read()).rejects.toThrow("There is no picture in “waves.mp4”.");
  });

  it("is not longer or bigger than a project can have it", async () => {
    is({ duration: 86_400 });
    await expect(read()).resolves.toBeDefined();
    is({ duration: 86_401 });
    await expect(read()).rejects.toThrow("Choose a video of up to 24 hours.");
    readSourceFile.mockClear();
    const big = Object.defineProperty(new File([], "big.mp4"), "size", {
      value: 1024 ** 3 + 1,
    });
    await expect(read(big)).rejects.toThrow("up to 1 GB");
    expect(readSourceFile).not.toHaveBeenCalled();
  });
});
