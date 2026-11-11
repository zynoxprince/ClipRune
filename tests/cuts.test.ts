import { describe, expect, it } from "vitest";
import words from "./fixtures/dialogue-words.json";
import {
  cutAt,
  detectCuts,
  isFiller,
  keptRanges,
  normalizeCuts,
  outputDuration,
  removedSeconds,
  retighten,
} from "@/lib/cuts";
import type { Word } from "@/lib/types";

const dialogue = words as Word[];
const range = { start: 0, end: 42 };

describe("filler and pause detection", () => {
  it("recognizes hesitations but not real words", () => {
    expect(
      ["um,", "Uh.", "Hmm", "ERM"].every((t) => isFiller({ text: t })),
    ).toBe(true);
    expect(
      ["like", "you", "know", "umbrella", "human"].some((t) =>
        isFiller({ text: t }),
      ),
    ).toBe(false);
  });

  it("removes each real um/uh in the Scribe conversation", () => {
    const cuts = detectCuts(dialogue, range, { fillers: true, pauses: false });
    expect(cuts).toHaveLength(7);
    expect(cuts.every((cut) => cut.kind === "filler")).toBe(true);
    // Each filler is fully inside a cut, which also removes its surrounding gap.
    for (const filler of dialogue.filter(isFiller))
      expect(
        cuts.some((c) => c.start <= filler.start && c.end >= filler.end),
      ).toBe(true);
    // Without pause shortening, fillers leave a short natural breath.
    const spoken = dialogue.filter((word) => !isFiller(word));
    for (const cut of cuts) {
      const before = [...spoken].reverse().find((w) => w.end <= cut.start);
      const after = spoken.find((w) => w.start >= cut.end);
      if (before && after)
        expect(after.start - before.end - (cut.end - cut.start)).toBeLessThan(
          0.3,
        );
    }
  });

  it("never clips a spoken word, with or without pause shortening", () => {
    const spoken = dialogue.filter((word) => !isFiller(word));
    for (const options of [
      { fillers: true, pauses: false },
      { fillers: false, pauses: true },
      { fillers: true, pauses: true },
    ]) {
      for (const cut of detectCuts(dialogue, range, options))
        for (const word of spoken)
          expect(
            cut.end <= word.start + 1e-6 || cut.start >= word.end - 1e-6,
          ).toBe(true);
    }
  });

  it("shortens long pauses but leaves a natural breath", () => {
    const cuts = detectCuts(dialogue, range, {
      fillers: false,
      pauses: true,
      maxPause: 0.55,
    });
    expect(cuts.length).toBeGreaterThan(3);
    const clip = { ...range, cuts };
    expect(removedSeconds(clip)).toBeGreaterThan(3);
    expect(outputDuration(clip)).toBeCloseTo(42 - removedSeconds(clip), 6);
    // Every remaining gap between words stays audible but short.
    const spoken = dialogue;
    for (let i = 1; i < spoken.length; i++) {
      const a = spoken[i - 1].end;
      const b = spoken[i].start;
      const cut = cuts
        .filter((c) => c.start >= a - 1e-6 && c.end <= b + 1e-6)
        .reduce((n, c) => n + (c.end - c.start), 0);
      expect(b - a - cut).toBeLessThan(0.6);
    }
  });

  it("combines fillers and pauses into non-overlapping sorted ranges", () => {
    const cuts = detectCuts(dialogue, range, { fillers: true, pauses: true });
    for (let i = 1; i < cuts.length; i++)
      expect(cuts[i].start).toBeGreaterThanOrEqual(cuts[i - 1].end);
    expect(cuts.some((c) => c.kind === "filler")).toBe(true);
  });

  it("trims long leading and trailing silence inside the clip", () => {
    const cuts = detectCuts(
      [{ text: "hello", start: 3, end: 3.5 }],
      { start: 0, end: 7 },
      { fillers: false, pauses: true },
    );
    expect(cuts).toEqual([
      { kind: "pause", start: 0, end: 2.88 },
      { kind: "pause", start: 3.62, end: 7 },
    ]);
  });
});

describe("cut ranges", () => {
  it("normalizes: clamps, merges overlaps, drops slivers", () => {
    const cuts = normalizeCuts(
      [
        { kind: "manual", start: 9, end: 20 },
        { kind: "filler", start: 1, end: 1.04 },
        { kind: "filler", start: 4, end: 5 },
        { kind: "pause", start: 4.5, end: 6 },
      ],
      { start: 2, end: 10 },
    );
    expect(cuts).toEqual([
      { kind: "filler", start: 4, end: 6 },
      { kind: "manual", start: 9, end: 10 },
    ]);
  });

  it("keeps merged automatic cuts automatic, so toggling off removes them", () => {
    const merged = normalizeCuts(
      [
        { kind: "filler", start: 4, end: 5 },
        { kind: "pause", start: 4.9, end: 6 },
      ],
      { start: 0, end: 10 },
    );
    expect(merged).toEqual([{ kind: "filler", start: 4, end: 6 }]);
    const clip = { start: 0, end: 10, cuts: merged, tighten: undefined };
    expect(retighten(clip, [])).toEqual(merged);
    const auto = {
      ...clip,
      tighten: { fillers: false, pauses: false, maxPause: 0.55 },
    };
    // Manual cuts survive recomputation; automatic ones are rebuilt.
    expect(
      retighten(
        { ...auto, cuts: [{ kind: "manual", start: 1, end: 2 }, ...merged] },
        [{ text: "hi", start: 0, end: 10 }],
      ),
    ).toEqual([{ kind: "manual", start: 1, end: 2 }]);
  });

  it("derives kept ranges, durations and playback skips", () => {
    const clip = {
      start: 10,
      end: 20,
      cuts: [
        { kind: "filler" as const, start: 12, end: 13 },
        { kind: "pause" as const, start: 16, end: 18 },
      ],
    };
    expect(keptRanges(clip)).toEqual([
      [10, 12],
      [13, 16],
      [18, 20],
    ]);
    expect(removedSeconds(clip)).toBe(3);
    expect(outputDuration(clip)).toBe(7);
    expect(cutAt(clip, 12.5)).toMatchObject({ end: 13 });
    expect(cutAt(clip, 13)).toBeUndefined();
    expect(keptRanges({ start: 0, end: 5 })).toEqual([[0, 5]]);
  });
});
