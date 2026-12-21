import { describe, expect, it } from "vitest";
import {
  CLIP_LENGTHS,
  DEFAULT_FINDER,
  finderPlace,
  lengthProblem,
  parseFinder,
  serializeFinder,
} from "@/lib/clip-finder";
import {
  speechModelProblem,
  workingSpeechModel,
} from "@/lib/transcription-choice";

describe("clip finder options", () => {
  it("remembers choices for the next video, but not the search", () => {
    const options = {
      ...DEFAULT_FINDER,
      place: "device" as const,
      minDuration: 10,
      maxDuration: 30,
      focus: "something private",
      finish: { template: "bold", keywords: true, tighten: true, title: false },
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

  it("looks on the device until there is a key or a choice", () => {
    expect(finderPlace({}, false)).toBe("device");
    expect(finderPlace({}, true)).toBe("ai");
    expect(finderPlace({ place: "device" }, true)).toBe("device");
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

describe("choosing a speech model", () => {
  const short = { duration: 60, bytes: 1e6 };
  const long = { duration: 3 * 3600, bytes: 2e9 };

  it("prefers the chosen model where it works", () => {
    expect(workingSpeechModel("scribe-v2", short, true)).toBe("scribe-v2");
    expect(workingSpeechModel("base", short, true)).toBe("base");
  });

  it("listens on the device without a key", () => {
    expect(speechModelProblem("scribe-v2", short, false)).toBe("key");
    expect(workingSpeechModel("scribe-v2", short, false)).toBe("tiny");
  });

  it("keeps the choice when nothing works, so that the reason can be shown", () => {
    const endless = { duration: 9 * 3600, bytes: 1e6 };
    expect(workingSpeechModel("scribe-v2", endless, true)).toBe("scribe-v2");
    expect(speechModelProblem("scribe-v2", endless, true)).toBe("size");
    expect(speechModelProblem("scribe-v2", long, true)).toBeUndefined();
  });
});
