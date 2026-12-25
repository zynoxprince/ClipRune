import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  direct: vi.fn(),
  cut: vi.fn(),
}));
vi.mock("../src/lib/export-webcodecs", () => ({
  exportWithWebCodecs: state.direct,
  WEBCODECS_MAX_OUTPUT_BYTES: 100 * 1024 * 1024,
}));
vi.mock("../src/lib/cut-pictures", () => ({ cutPictures: state.cut }));
vi.mock("../src/lib/render", () => ({ drawFrame: vi.fn() }));

import { exportClip } from "../src/lib/export";
import { FINDING_PEOPLE } from "../src/lib/export-stages";
import { clearPicture, getPicture } from "../src/lib/picture-registry";
import { drawFrame } from "../src/lib/render";
import { createProject, type Clip, type Project } from "../src/lib/types";

const made = { blob: new Blob(["video"]), extension: "webm" };
const stages: string[] = [];
const { signal } = new AbortController();
const run = (look: Partial<Project>, clip: Partial<Clip> = {}) =>
  exportClip(
    { ...createProject("Talk", 40, "talk.mp4", 320, 180), ...look },
    { id: "clip", title: "Clip", start: 0, end: 10, ...clip },
    "blob:source",
    vi.fn(),
    signal,
    "webm",
    (stage) => stages.push(stage),
    720,
    new Blob(["source"]),
  );

beforeEach(() => {
  vi.clearAllMocks();
  stages.length = 0;
  state.cut.mockResolvedValue("pictures with people");
  state.direct.mockImplementation(async ({ findPeople, renderFrame }) => {
    const found = await findPeople?.("pictures", [0, 1], signal);
    renderFrame({}, {}, 1, 720, 1280, 0.99, found && "somebody");
    return made;
  });
});

describe("exporting a clip with something else behind people", () => {
  it("only looks for them if anything goes by them", async () => {
    await run({});
    expect(state.direct.mock.lastCall![0].findPeople).toBeUndefined();
    expect(vi.mocked(drawFrame).mock.lastCall![7]?.cutout).toBeUndefined();
    expect(stages).not.toContain(FINDING_PEOPLE);
  });

  it("draws them on it, and says what it is doing", async () => {
    expect(await run({ behindPeople: "color" })).toBe(made);
    expect(stages).toContain(FINDING_PEOPLE);
    const [pictures, times, options] = state.cut.mock.lastCall!;
    expect([pictures, times]).toEqual(["pictures", [0, 1]]);
    expect(options).toMatchObject({
      ...{ project: { behindPeople: "color" }, clip: { id: "clip" }, signal },
    });
    expect(vi.mocked(drawFrame).mock.lastCall![7]).toMatchObject({
      ...{ pictureTime: 0.99, cutout: "somebody" },
    });
  });

  it("goes by what this very clip has", async () => {
    const own = { appearance: { behindPeople: "keep" } } as const;
    await run({ behindPeople: "color" }, own);
    expect(state.cut).not.toHaveBeenCalled();
    await run({}, { appearance: { behindPeople: "blur" } });
    expect(state.cut).toHaveBeenCalledOnce();
  });

  it("fails if they cannot be found, and shows nobody's room", async () => {
    state.cut.mockRejectedValue(new Error("Offline."));
    await expect(run({ behindPeople: "color" })).rejects.toThrow("Offline.");
    expect(drawFrame).not.toHaveBeenCalled();
  });

  describe("that is a picture", () => {
    const url = "data:image/jpeg;base64,AAAA";
    const look = { behindPeople: "picture", behindPicture: url } as const;
    afterEach(() => {
      clearPicture(url);
      vi.unstubAllGlobals();
    });

    it("has it ready before the first frame", async () => {
      const picture = { close: vi.fn() };
      vi.stubGlobal("createImageBitmap", async () => picture);
      vi.mocked(drawFrame).mockImplementation(() => {
        expect(getPicture(url)).toBe(picture);
        return {} as never;
      });
      await run(look);
      expect(drawFrame).toHaveBeenCalledOnce();
    });

    it("says so if that cannot be read, before any work is done", async () => {
      vi.stubGlobal("createImageBitmap", async () => {
        throw new Error("no picture");
      });
      await expect(run(look)).rejects.toThrow(
        "Choose its file again under Effects.",
      );
      expect(state.direct).not.toHaveBeenCalled();
    });
  });
});
