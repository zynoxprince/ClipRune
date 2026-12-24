import { beforeEach, describe, expect, it, vi } from "vitest";

const readSourceFile = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/source-file", () => ({ readSourceFile }));

import { readFilm } from "../src/lib/film-file";

const chosen = new File(["waves"], "waves.mp4", { type: "video/mp4" });
const size = { width: 640, height: 360 };
beforeEach(() => {
  readSourceFile.mockReset();
  readSourceFile.mockResolvedValue({ media: chosen, duration: 12.5, ...size });
});

describe("a video that is shown over another one", () => {
  it("is kept as it is, or as somebody can find every moment in it", async () => {
    expect(await readFilm(chosen)).toEqual({
      blob: chosen,
      film: { seconds: 12.5 },
    });
    const media = new Blob(["the same with a list of its pictures"]);
    readSourceFile.mockResolvedValue({ media, duration: 8, ...size });
    expect((await readFilm(chosen)).blob).toBe(media);
  });

  it("has to have a picture", async () => {
    readSourceFile.mockResolvedValue({
      ...{ media: chosen, duration: 12, audioOnly: true, ...size },
    });
    await expect(readFilm(chosen)).rejects.toThrow(
      "There is no picture in “waves.mp4”.",
    );
  });

  it("is not longer or bigger than a project can have it", async () => {
    readSourceFile.mockResolvedValue({
      ...{ media: chosen, duration: 90_000, ...size },
    });
    await expect(readFilm(chosen)).rejects.toThrow("up to 24 hours");
    readSourceFile.mockClear();
    const big = Object.defineProperty(new File([], "big.mp4"), "size", {
      value: 1024 ** 3 + 1,
    });
    await expect(readFilm(big)).rejects.toThrow("up to 1 GB");
    expect(readSourceFile).not.toHaveBeenCalled();
  });
});
