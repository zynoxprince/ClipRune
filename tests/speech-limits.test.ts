import { afterEach, describe, expect, it, vi } from "vitest";
import { fitsInMemory, speechSizeProblem } from "@/lib/speech-limits";
import {
  createTimeEstimate,
  describeProgress,
  describeTimeLeft,
  followShare,
  withTimeLeft,
} from "@/lib/time-left";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("how much can be transcribed", () => {
  const short = { duration: 1200, bytes: 100 * 1024 * 1024 };
  const podcast = { duration: 3 * 3600, bytes: 3e9 };

  it("streams hours of video where the browser can decode in pieces", () => {
    vi.stubGlobal("AudioDecoder", class {});
    expect(speechSizeProblem(podcast)).toBeUndefined();
    for (const size of [
      { ...podcast, duration: 4 * 3600 + 1 },
      { ...podcast, bytes: 9e9 },
    ])
      expect(speechSizeProblem(size)).toContain("4 hours and 8 GB");
    // Only what somebody wants to have of it counts.
    const day = { duration: 20 * 3600, bytes: 7e9 };
    expect(speechSizeProblem(day)).toContain("4 hours and 8 GB");
    expect(speechSizeProblem(day, 3 * 3600)).toBeUndefined();
    expect(speechSizeProblem(day, 5 * 3600)).toContain("4 hours and 8 GB");
  });

  it("asks for a newer browser where all sound has to fit into memory", () => {
    expect(fitsInMemory(short)).toBe(true);
    expect(speechSizeProblem(short)).toBeUndefined();
    for (const size of [
      { ...short, duration: 1201 },
      { ...short, bytes: short.bytes + 1 },
      podcast,
    ]) {
      expect(fitsInMemory(size)).toBe(false);
      expect(speechSizeProblem(size)).toContain("20 minutes and 100 MiB");
      // All of it has to be read there, however little is wanted.
      expect(speechSizeProblem(size, 60)).toContain("20 minutes and 100 MiB");
    }
  });
});

describe("time left", () => {
  it("is as rough as the estimate", () => {
    expect(describeTimeLeft(3)).toBe("less than a minute left");
    expect(describeTimeLeft(70)).toBe("about 1 min left");
    expect(describeTimeLeft(12.4 * 60)).toBe("about 12 min left");
    expect(describeTimeLeft(89 * 60)).toBe("about 89 min left");
    expect(describeTimeLeft(104 * 60)).toBe("about 1 h 45 min left");
    expect(describeTimeLeft(121 * 60)).toBe("about 2 h left");
  });

  it("follows how much is done once that says something", () => {
    let now = 5000;
    const atOnce = followShare(() => now);
    const left = followShare(() => now);
    now += 2000;
    expect(atOnce(0.5)).toBeUndefined();
    now += 18_000;
    expect(left(0)).toBeUndefined();
    expect(left(0.02)).toBeUndefined();
    expect(left(Number.NaN)).toBeUndefined();
    expect(left(0.1)).toBe("about 3 min left");
    expect(left(0.5)).toBe("less than a minute left");
    expect(left(1)).toBeUndefined();
  });

  it("is told anew when a job has to begin in another way", () => {
    let now = 0;
    const left = followShare(() => now);
    now += 60_000;
    expect(left(0.5)).toBe("about 1 min left");
    expect(left(0)).toBeUndefined();
    now += 2000;
    expect(left(0.1)).toBeUndefined();
    now += 28_000;
    expect(left(0.1)).toBe("about 5 min left");
  });

  it("stands next to how much is done", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const report = vi.fn();
    const tell = withTimeLeft(report);
    tell(0);
    expect(report).toHaveBeenLastCalledWith({ share: 0, left: undefined });
    vi.advanceTimersByTime(20_000);
    tell(0.1);
    const progress = { share: 0.1, left: "about 3 min left" };
    expect(report).toHaveBeenLastCalledWith(progress);
    expect(describeProgress(progress)).toBe("10% · about 3 min left");
    expect(describeProgress({ share: 0.426 })).toBe("43%");
  });

  it("waits for a steady pace and follows a changing one", () => {
    const estimate = createTimeEstimate(100);
    let now = 0;
    const step = (seconds: number) => estimate.step((now += seconds * 1000));
    // The first steps are slow: something is still warming up.
    expect(step(60)).toBeUndefined();
    expect(step(30)).toBeUndefined();
    expect(step(6)).toBe("about 10 min left");
    for (let count = 0; count < 20; count++) step(6);
    expect(step(6)).toBe("about 8 min left");
    // The computer got busy with something else.
    for (let count = 0; count < 9; count++) step(12);
    expect(step(12)).toBe("about 13 min left");
    for (let count = 0; count < 65; count++) step(1);
    expect(step(1)).toBeUndefined();
  });
});
