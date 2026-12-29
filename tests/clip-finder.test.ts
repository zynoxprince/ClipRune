import { describe, expect, it } from "vitest";
import {
  CLIP_LENGTHS,
  DEFAULT_FINDER,
  finderPlace,
  isShort,
  lengthProblem,
  parseFinder,
  serializeFinder,
} from "@/lib/clip-finder";
import { NO_FINISH } from "@/lib/finish-clips";

describe("clip finder options", () => {
  it("remembers choices for the next video, but not the search", () => {
    const options = {
      ...DEFAULT_FINDER,
      place: "device" as const,
      minDuration: 10,
      maxDuration: 30,
      focus: "something private",
      faces: false,
      views: false,
      finish: {
        template: "bold",
        keywords: true,
        tighten: true,
        title: false,
        post: true,
        loudness: true,
        noise: true,
      },
    };
    const saved = serializeFinder(options);
    expect(saved).not.toContain("private");
    expect(parseFinder(saved)).toEqual({ ...options, focus: "" });
  });

  it("falls back to the defaults for missing or damaged choices", () => {
    const { focus: _focus, ...plain } = DEFAULT_FINDER;
    void _focus;
    for (const saved of [
      null,
      "",
      "{",
      "[]",
      JSON.stringify({ ...plain, minDuration: 90, maxDuration: 20 }),
      JSON.stringify({ ...plain, count: 7 }),
      JSON.stringify({ ...plain, place: "elsewhere" }),
    ])
      expect(parseFinder(saved)).toEqual(DEFAULT_FINDER);
    expect(parseFinder(JSON.stringify(plain))).toEqual(DEFAULT_FINDER);
  });

  it("reads choices from before there were posts and sound tools", () => {
    const finish = { keywords: true, tighten: false, title: true };
    const older = { ...DEFAULT_FINDER, faces: undefined, views: undefined };
    const options = parseFinder(JSON.stringify({ ...older, finish }));
    expect(options.finish).toEqual({ ...NO_FINISH, ...finish });
    // New clips follow what happens until somebody decides otherwise.
    expect(options.faces).toBe(true);
    expect(options.views).toBe(true);
  });

  it("looks on the device until there is a key or a choice", () => {
    expect(finderPlace({}, false)).toBe("device");
    expect(finderPlace({}, true)).toBe("ai");
    expect(finderPlace({ place: "device" }, true)).toBe("device");
  });

  it("takes a video of up to three minutes for a clip already", () => {
    expect(isShort({ duration: 12 })).toBe(true);
    expect(isShort({ duration: 180 })).toBe(true);
    expect(isShort({ duration: 180.1 })).toBe(false);
  });

  it("explains lengths that cannot work", () => {
    for (const length of CLIP_LENGTHS)
      expect(lengthProblem(length, 3600)).toBeUndefined();
    const problem = (minDuration: number, maxDuration: number) =>
      lengthProblem({ minDuration, maxDuration }, 40);
    expect(problem(4, 30)).toContain("5 to 120");
    expect(problem(10.5, 30)).toContain("whole seconds");
    expect(problem(NaN, 30)).toContain("whole seconds");
    expect(problem(50, 30)).toContain("longer than the maximum");
    expect(problem(45, 90)).toContain("only 40 seconds");
  });
});
