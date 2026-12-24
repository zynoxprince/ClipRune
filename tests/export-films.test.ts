import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  direct: vi.fn(),
  record: vi.fn(),
  open: vi.fn(),
  still: vi.fn(),
}));
vi.mock("../src/lib/export-webcodecs", () => ({
  exportWithWebCodecs: state.direct,
  WEBCODECS_MAX_OUTPUT_BYTES: 100 * 1024 * 1024,
}));
vi.mock("../src/lib/record-clip", () => ({ recordClip: state.record }));
vi.mock("../src/lib/exact-films", () => ({ openExactFilms: state.open }));
vi.mock("../src/lib/broll-store", () => ({
  followBrollImages: () => ({ at: state.still, release: vi.fn() }),
}));
vi.mock("../src/lib/render", () => ({ drawFrame: vi.fn() }));

import { exportClip } from "../src/lib/export";
import { drawFrame } from "../src/lib/render";
import { createProject, type Broll, type Clip } from "../src/lib/types";

const film: Broll = {
  ...{ id: "film", start: 1, end: 3, prompt: "Waves" },
  film: { seconds: 9 },
};
const later: Broll = { ...film, id: "later", start: 30, end: 34 };
const picture: Broll = { id: "p", start: 4, end: 6, prompt: "Beach" };
const made = { blob: new Blob(["video"]), extension: "webm" };
/** What was asked for, and what was drawn. */
let steps: string[];
const films = {
  at: vi.fn(async (time: number) => void steps.push(`at ${time}`)),
  picture: vi.fn(),
  close: vi.fn(async () => void steps.push("close")),
};

beforeEach(() => {
  vi.clearAllMocks();
  steps = [];
  state.open.mockResolvedValue(films);
  state.record.mockResolvedValue(new Blob(["recorded"]));
  vi.mocked(drawFrame).mockImplementation((...[, , , time]) => {
    steps.push(`draw ${time}`);
    return {};
  });
  state.direct.mockImplementation(async ({ prepareFrame, renderFrame }) => {
    for (const time of [0, 1.5]) {
      await prepareFrame(time);
      renderFrame({}, {}, time, 720, 1280, time - 0.01);
    }
    return made;
  });
});

const stages: string[] = [];
function run(broll: Broll[], clip: Partial<Clip> = {}) {
  stages.length = 0;
  return exportClip(
    { ...createProject("Talk", 40, "talk.mp4", 320, 180), broll },
    { id: "clip", title: "Clip", start: 0, end: 10, ...clip },
    "blob:source",
    vi.fn(),
    new AbortController().signal,
    "webm",
    (stage) => stages.push(stage),
    720,
    new Blob(["source"]),
  );
}

describe("videos over a clip in its file", () => {
  it("are at the moment of every picture, until the last one is made", async () => {
    expect(await run([film, picture, later])).toBe(made);
    expect(steps).toEqual(["at 0", "draw 0", "at 1.5", "draw 1.5", "close"]);
    expect(vi.mocked(drawFrame).mock.lastCall!.at(-1)).toEqual({
      pictureTime: 1.49,
      films: films.picture,
    });
    const [{ projectId, items, clip, times }] = state.open.mock.lastCall!;
    expect(projectId).toEqual(expect.any(String));
    // What is not seen is not opened.
    expect(items).toEqual([film, picture]);
    expect(clip).toMatchObject({ start: 0, end: 10 });
    expect(times).toHaveLength(300);
    expect(times[45]).toBeCloseTo(1.5);
    // Only pictures are decoded before their turn.
    expect(state.still.mock.calls).toEqual([
      [[picture], 0],
      [[picture], 1.5],
    ]);
  });

  it("are read for exactly the pictures that the file will have", async () => {
    const cuts: Clip["cuts"] = [{ start: 2, end: 5, kind: "manual" }];
    await run([film], { cuts, speed: 2 });
    const [{ times }] = state.open.mock.lastCall!;
    expect(times).toHaveLength(105);
    expect(times[29]).toBeCloseTo(29 / 15);
    expect(times[30]).toBeCloseTo(5);
    expect(times.at(-1)).toBeCloseTo(10 - 1 / 15);
  });

  it("are recorded where this browser cannot read them like that", async () => {
    state.open.mockResolvedValue(null);
    await run([film]);
    expect(state.direct).not.toHaveBeenCalled();
    expect(state.record).toHaveBeenCalledOnce();
    expect(stages).toContain("Using compatibility recording");
  });

  it("are closed when something goes wrong", async () => {
    state.direct.mockRejectedValue(new Error("Full."));
    await expect(run([film])).rejects.toThrow("Full.");
    expect(steps).toEqual(["close"]);
  });

  it("take no time where there are none", async () => {
    await run([picture, later]);
    expect(state.open).not.toHaveBeenCalled();
    expect(steps).toEqual(["draw 0", "draw 1.5"]);
    expect(vi.mocked(drawFrame).mock.lastCall!.at(-1)).toEqual({
      pictureTime: 1.49,
      films: undefined,
    });
  });
});
