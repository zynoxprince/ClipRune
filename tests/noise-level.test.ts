import { describe, expect, it } from "vitest";
import { noiseBelowVoice } from "@/lib/noise-level";
import type { Waveform } from "@/lib/waveform";

const clip = (start: number, end: number, cuts: [number, number][] = []) => ({
  start,
  end,
  cuts: cuts.map(([start, end]) => ({ start, end, kind: "manual" as const })),
});
/** Two minutes of a voice at -20, with pauses that are as loud as given. */
function heard(...pauses: [start: number, end: number, level: number][]) {
  const loudness = new Array<number>(600).fill(20);
  for (const [start, end, level] of pauses)
    loudness.fill(-level, Math.round(start * 5), Math.round(end * 5));
  const quiet = pauses.map(([start, end]): [number, number] => [start, end]);
  return { peaks: [1], duration: 120, loudness, quiet } satisfies Waveform;
}

describe("how audible noise is", () => {
  it("compares pauses with the voice of a clip", () => {
    const waveform = heard([10, 11, -50], [15, 16, -50]);
    expect(noiseBelowVoice(waveform, clip(5, 20))).toBeCloseTo(30, 0);
  });

  it("goes by the pauses close by if a clip has none", () => {
    const waveform = heard([30, 31, -45], [100, 104, -80]);
    expect(noiseBelowVoice(waveform, clip(0, 10))).toBeCloseTo(25, 0);
    expect(noiseBelowVoice(waveform, clip(75, 85))).toBeCloseTo(60, 0);
    // Another room, or another hour.
    expect(noiseBelowVoice(heard([100, 104, -40]), clip(0, 10))).toBe(
      undefined,
    );
  });

  it("knows how loud the voice is that stays in the clip", () => {
    const waveform = heard([10, 12, -50]);
    waveform.loudness.fill(14, 15 * 5, 20 * 5);
    expect(noiseBelowVoice(waveform, clip(5, 20, [[15, 20]]))).toBeCloseTo(
      30,
      0,
    );
    expect(noiseBelowVoice(waveform, clip(5, 20, [[5, 15]]))).toBeCloseTo(
      36,
      0,
    );
  });

  it("does not take the edge of a pause, or silence, for noise", () => {
    const waveform = heard([10, 11, -50]);
    waveform.quiet = [[9.9, 11.1]];
    expect(noiseBelowVoice(waveform, clip(5, 20))).toBeCloseTo(30, 0);
    // Half of the pauses are muted: the other half says how it sounds.
    expect(
      noiseBelowVoice(heard([10, 11, -100], [15, 16, -50]), clip(5, 20)),
    ).toBeCloseTo(30, 0);
    expect(
      noiseBelowVoice(heard([10, 11, -100], [15, 16, -100]), clip(5, 20)),
    ).toBeGreaterThan(75);
  });

  it("does not take words that fade into a muted pause for noise", () => {
    const waveform = heard([10, 11.4, -100], [15, 16, -100]);
    // As measured where a tone ends: a little of it is in the first window.
    waveform.loudness[50] = 45;
    waveform.loudness[75] = 45;
    waveform.loudness[79] = 79;
    expect(noiseBelowVoice(waveform, clip(5, 20))).toBeGreaterThan(75);
  });

  it("hears noise under an echo that fades", () => {
    const waveform = heard([10, 11, -52], [15, 16, -52]);
    for (const first of [50, 75]) waveform.loudness[first] = 38;
    expect(noiseBelowVoice(waveform, clip(5, 20))).toBeCloseTo(32, 0);
  });

  it("does not guess", () => {
    expect(noiseBelowVoice(undefined, clip(0, 10))).toBeUndefined();
    expect(
      noiseBelowVoice({ peaks: [1], duration: 120 }, clip(0, 10)),
    ).toBeUndefined();
    // Nobody pauses, or hardly.
    expect(noiseBelowVoice(heard(), clip(0, 10))).toBeUndefined();
    expect(noiseBelowVoice(heard([5, 5.4, -50]), clip(0, 10))).toBeUndefined();
    // Everything is cut, or nothing is audible.
    expect(
      noiseBelowVoice(heard([5, 6, -50]), clip(0, 10, [[0, 10]])),
    ).toBeUndefined();
    expect(noiseBelowVoice(heard([0, 120, -100]), clip(0, 10))).toBeUndefined();
  });
});
