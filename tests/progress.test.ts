import { describe, expect, it } from "vitest";
import { inSteps } from "@/lib/progress";

/** What is passed on of these. */
function told(...shares: number[]) {
  const heard: number[] = [];
  const report = inSteps((share) => heard.push(share));
  for (const share of shares) report(share);
  return heard;
}

describe("the progress of long work", () => {
  it("only comes in steps that somebody can see", () => {
    const tiny = Array.from({ length: 100_001 }, (_, i) => i / 100_000);
    const heard = told(...tiny);
    expect(heard.length).toBeGreaterThan(400);
    expect(heard.length).toBeLessThan(510);
    expect([heard[0], heard.at(-1)]).toEqual([0, 1]);
    // Larger ones all count.
    expect(told(0, 0.25, 0.5, 0.75, 1)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it("always says when something begins and when it is done", () => {
    expect(told(0.0001)).toEqual([0.0001]);
    expect(told(0.9995, 0.9999, 1, 1)).toEqual([0.9995, 1]);
  });

  it("follows something that begins again", () => {
    expect(told(0.6, 0, 0.0005, 0.3)).toEqual([0.6, 0, 0.3]);
  });
});
