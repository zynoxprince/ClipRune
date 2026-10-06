import { describe, expect, it } from "vitest";
import { resolveTranscriptSelection } from "../src/lib/transcript-selection";
import type { Cue } from "../src/lib/types";

const cues: Cue[] = Array.from({ length: 120 }, (_, i) => ({
  id: `cue-${i}`,
  start: i * 2,
  end: i * 2 + 1.5,
  text: `Caption ${i + 1}`,
}));

describe("transcript clip selection", () => {
  it("includes the complete range across search results and caption pages", () => {
    const range = resolveTranscriptSelection(
      cues,
      { startId: "cue-2", endId: "cue-103" },
      240,
    );
    expect(range).toMatchObject({ start: 4, end: 207.5, title: "Caption 3" });
    expect(range?.cues).toHaveLength(102);
    expect(range?.cues[50].id).toBe("cue-52");
  });

  it("normalizes reversed boundaries and uses chronological cue order", () => {
    const reversed = resolveTranscriptSelection(
      [...cues].reverse(),
      { startId: "cue-5", endId: "cue-1" },
      240,
    );
    expect(reversed).toMatchObject({
      startId: "cue-1",
      endId: "cue-5",
      start: 2,
      end: 11.5,
    });
    expect(reversed?.cues.map((cue) => cue.id)).toEqual([
      "cue-1",
      "cue-2",
      "cue-3",
      "cue-4",
      "cue-5",
    ]);
    expect(cues[0].id).toBe("cue-0");
  });

  it("allows a single-caption clip and reflects edits to its timing and text", () => {
    const changed = [
      { ...cues[0], start: 1, end: 3.5, text: "Updated opening" },
    ];
    expect(
      resolveTranscriptSelection(
        changed,
        { startId: "cue-0", endId: "cue-0" },
        240,
      ),
    ).toMatchObject({
      start: 1,
      end: 3.5,
      title: "Updated opening",
      cues: changed,
    });
  });

  it("invalidates a deleted boundary without silently selecting another cue", () => {
    const selection = { startId: "cue-1", endId: "cue-4" };
    expect(
      resolveTranscriptSelection(
        cues.filter((cue) => cue.id !== "cue-1"),
        selection,
        240,
      ),
    ).toBeNull();
    expect(
      resolveTranscriptSelection(
        cues.filter((cue) => cue.id !== "cue-4"),
        selection,
        240,
      ),
    ).toBeNull();
    expect(
      resolveTranscriptSelection(
        cues.filter((cue) => cue.id !== "cue-2"),
        selection,
        240,
      )?.cues,
    ).toHaveLength(3);
  });

  it("requires both boundaries and valid source duration", () => {
    expect(
      resolveTranscriptSelection(cues, { startId: "cue-1", endId: null }, 240),
    ).toBeNull();
    expect(
      resolveTranscriptSelection(cues, { startId: null, endId: "cue-1" }, 240),
    ).toBeNull();
    expect(
      resolveTranscriptSelection(
        cues,
        { startId: "cue-1", endId: "cue-4" },
        NaN,
      ),
    ).toBeNull();
  });

  it("includes overlapping captions to their end and clamps to the source", () => {
    const overlapping = [
      { ...cues[0], end: 10 },
      { ...cues[1], end: 3 },
      { ...cues[2], end: 5 },
    ];
    expect(
      resolveTranscriptSelection(
        overlapping,
        { startId: "cue-0", endId: "cue-2" },
        8,
      ),
    ).toMatchObject({ start: 0, end: 8 });
    expect(
      resolveTranscriptSelection(
        cues,
        { startId: "cue-100", endId: "cue-110" },
        100,
      ),
    ).toBeNull();
  });

  it("builds readable short Unicode titles with an empty-text fallback", () => {
    const single = (text: string) =>
      resolveTranscriptSelection(
        [{ ...cues[0], text }],
        { startId: "cue-0", endId: "cue-0" },
        240,
      )?.title;
    expect(single("  One\n two   three  ")).toBe("One two three");
    expect(single(" ")).toBe("Transcript clip");
    expect(single("😀".repeat(100))).toBe("😀".repeat(79) + "…");
  });
});
