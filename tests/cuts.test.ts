import { describe, expect, it } from "vitest";
import words from "./fixtures/dialogue-words.json";
import {
  cutAt,
  cutsOf,
  detectCuts,
  findCuts,
  heardIn,
  knowsFillers,
  knowsPauses,
  JUMP_SECONDS,
  keptRanges,
  keptSeconds,
  momentsOf,
  normalizeCuts,
  outputClock,
  outputDuration,
  outputTimeAt,
  quietCuts,
  removedSeconds,
  retighten,
  sourceClock,
  speedLabel,
  speedOf,
  tightenedCuts,
  withSpeed,
} from "@/lib/cuts";
import { ENGLISH } from "@/lib/idiom";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import type { QuietRange } from "@/lib/quiet";
import type { Clip, Word } from "@/lib/types";

const dialogue = words as Word[];
const range = { start: 0, end: 42 };
const isFiller = ({ text }: Word) => ENGLISH.isFiller(text);

describe("filler and pause detection", () => {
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
    expect(retighten(clip, {})).toEqual(merged);
    const auto = {
      ...clip,
      tighten: { fillers: false, pauses: false, maxPause: 0.55 },
    };
    // Manual cuts survive recomputation; automatic ones are rebuilt.
    expect(
      retighten(
        { ...auto, cuts: [{ kind: "manual", start: 1, end: 2 }, ...merged] },
        { words: [{ text: "hi", start: 0, end: 10 }] },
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

describe("the cuts of a clip", () => {
  const cuts = [
    { kind: "pause" as const, start: 6, end: 7 },
    { kind: "manual" as const, start: 2, end: 3 },
    { kind: "pause" as const, start: 9.5, end: 12 },
  ];

  it("are put in order once, however often a picture asks for them", () => {
    const first = cutsOf({ start: 0, end: 10, cuts });
    expect(first.map(({ start, end }) => [start, end])).toEqual([
      [2, 3],
      [6, 7],
      [9.5, 10],
    ]);
    expect(cutsOf({ start: 0, end: 10, cuts, speed: 2 })).toBe(first);
    // The project's own list stays as it is.
    expect(cuts[0].start).toBe(6);
  });

  it("follow the edges of the clip", () => {
    const whole = cutsOf({ start: 0, end: 20, cuts });
    expect(whole.at(-1)).toMatchObject({ start: 9.5, end: 12 });
    const later = cutsOf({ start: 2.5, end: 20, cuts });
    expect(later[0]).toMatchObject({ start: 2.5, end: 3 });
    const shorter = cutsOf({ start: 2.5, end: 6.5, cuts });
    expect(shorter.map(({ end }) => end)).toEqual([3, 6.5]);
    expect(cutsOf({ start: 0, end: 20, cuts })).toEqual(whole);
    expect(cutsOf({ start: 0, end: 20, cuts: [] })).toEqual([]);
    expect(cutsOf({ start: 0, end: 20 })).toEqual([]);
  });
});

describe("moments of a clip", () => {
  const manual = (start: number, end: number) => ({
    kind: "manual" as const,
    start,
    end,
  });
  const clip = {
    start: 10,
    end: 100,
    cuts: [manual(20, 21), manual(30, 30 + JUMP_SECONDS), manual(40, 90)],
  };

  it("tells jumps to another moment from cuts that only tighten", () => {
    expect(momentsOf(clip)).toEqual([
      { start: 10, end: 30 },
      { start: 32, end: 40 },
      { start: 90, end: 100 },
    ]);
    expect(momentsOf({ start: 1, end: 5 })).toEqual([{ start: 1, end: 5 }]);
  });

  it("knows what is heard, and what lies in between", () => {
    const heard = heardIn(clip);
    expect(heard({ start: 5, end: 11 })).toBe(true);
    // Inside a short cut, but still a part of the moment around it.
    expect(heard({ start: 20.2, end: 20.8 })).toBe(true);
    expect(heard({ start: 45, end: 80 })).toBe(false);
    expect(heard({ start: 40, end: 90 })).toBe(false);
    expect(heard({ start: 39.9, end: 80 })).toBe(true);
    expect(heard({ start: 100, end: 110 })).toBe(false);
  });

  it("translates many times with one clock", () => {
    const clock = outputClock(clip);
    for (const time of [0, 10, 20.5, 25, 31, 32, 60, 90, 95, 100, 120])
      expect(clock(time)).toBe(outputTimeAt(clip, time));
    expect(clock(95)).toBeCloseTo(outputDuration(clip) - 5, 9);
  });

  it("finds what is heard at any time of the finished clip", () => {
    const source = sourceClock(clip);
    for (const time of [10, 19, 21.5, 29, 33, 39, 91, 99.5])
      expect(source(outputTimeAt(clip, time))).toBeCloseTo(time, 9);
    // Right at a cut, the next part has begun.
    expect(source(10)).toBeCloseTo(21, 9);
    expect(source(outputDuration(clip))).toBeCloseTo(100, 9);
    expect(sourceClock({ start: 3, end: 5 })(1.5)).toBeCloseTo(4.5, 9);
  });

  it("does not count pauses that nobody hears", () => {
    const words = [
      { text: "one", start: 10, end: 14 },
      { text: "two", start: 16, end: 39 },
      // All of this is left out, together with its long silences.
      { text: "three", start: 50, end: 51 },
      { text: "four", start: 60, end: 61 },
      { text: "five", start: 91, end: 99.9 },
    ];
    const cuts = tightenedCuts(
      { start: 10, end: 100, cuts: [manual(40, 90)] },
      { words },
      { fillers: true, pauses: true },
    );
    expect(cuts).toEqual([
      { kind: "pause", start: 14.1, end: 15.9 },
      { kind: "manual", start: 39.1, end: 90.9 },
    ]);
  });
});

describe("pauses that were heard instead of read", () => {
  const quiet: QuietRange[] = [
    [0, 1],
    [3, 3.4],
    [5, 6.5],
    [9, 12],
  ];
  const waveform = { peaks: [1], duration: 20, quiet };

  it("shortens long silences and leaves a breath around the speech", () => {
    expect(quietCuts(quiet, { start: 0.5, end: 10 })).toEqual([
      { kind: "pause", start: 0.5, end: 0.88 },
      { kind: "pause", start: 5.1, end: 6.4 },
      { kind: "pause", start: 9.12, end: 10 },
    ]);
    expect(
      quietCuts(quiet, { start: 2, end: 8 }, 0.35).map((cut) => cut.start),
    ).toEqual([3.1, 5.1]);
  });

  it("does not empty a clip in which nobody speaks", () => {
    expect(quietCuts(quiet, { start: 9.5, end: 11 })).toEqual([]);
  });

  it("goes by words where they are known", () => {
    const words = [
      { text: "one", start: 0, end: 4.9 },
      { text: "um", start: 6.6, end: 6.9 },
      { text: "two", start: 7, end: 10 },
    ];
    const options = { fillers: true, pauses: true };
    const clip = { start: 0, end: 10 };
    expect(findCuts({ waveform }, clip, options)).toEqual(
      quietCuts(quiet, clip),
    );
    expect(findCuts({ words, waveform }, clip, options)).toEqual(
      detectCuts(words, clip, options),
    );
    expect(
      findCuts({ waveform }, clip, { fillers: true, pauses: false }),
    ).toEqual([]);
  });

  it("finds them again when a clip's edges move", () => {
    const tighten = { fillers: false, pauses: true, maxPause: 0.55 };
    const own = { kind: "manual" as const, start: 2, end: 2.5 };
    const cuts = retighten(
      { start: 0, end: 8, cuts: [own], tighten },
      { waveform },
    );
    expect(cuts?.map((cut) => cut.kind)).toEqual(["pause", "manual", "pause"]);
    // Nothing is known about this sound yet, so the cuts stay as they were.
    expect(retighten({ start: 0, end: 8, cuts, tighten }, {})).toBe(cuts);
  });

  describe("in a source of several videos", () => {
    const parts = [0, 10, 20].map((start) => ({ name: `${start}.mp4`, start }));
    /** Somebody talks in the first one, with a pause from 4 to 7. */
    const words = [
      { text: "one", start: 0.1, end: 4 },
      { text: "um", start: 7, end: 7.3 },
      { text: "two", start: 7.4, end: 9.9 },
    ];
    const both = { start: 0, end: 19.999 };
    const options = { fillers: true, pauses: true };

    it("never takes one that nobody knows for a pause", () => {
      const cuts = findCuts({ words, parts }, both, options);
      expect(cuts.length).toBeGreaterThan(0);
      for (const { end } of cuts) expect(end).toBeLessThan(8);
      // Without its words, everything after 9.9 would be silence.
      expect(cuts).toEqual(
        detectCuts(words, { start: 0, end: 9.999 }, options),
      );
      expect(
        findCuts({ words, parts }, { start: 10, end: 15 }, options),
      ).toEqual([]);
    });

    it("never takes a voice that came later for a pause", () => {
      const unwritten = [{ start: 4.5, end: 6.5 }];
      const range = { start: 0, end: 9.999 };
      const cuts = findCuts({ words, parts, unwritten }, range, options);
      expect(cuts).toEqual([
        { kind: "pause", start: expect.closeTo(4.12), end: 4.5 },
        { kind: "filler", start: 6.5, end: expect.closeTo(7.33) },
      ]);
      const sound = { words, parts, unwritten };
      expect(knowsFillers(sound, range)).toBe(true);
      expect(knowsPauses(sound, range)).toBe(false);
      expect(knowsPauses(sound, { start: 0, end: 4 })).toBe(true);
      // Somebody has listened to it: there is a pause in the voice, too.
      const quiet: QuietRange[] = [[5, 6]];
      const waveform = { peaks: [1], duration: 30, quiet };
      expect(findCuts({ ...sound, waveform }, range, options)).toContainEqual({
        ...{ kind: "pause", start: expect.closeTo(5.1) },
        end: expect.closeTo(5.9),
      });
    });

    it("listens to those without words", () => {
      const quiet: QuietRange[] = [
        [4, 7],
        [12, 14],
        [18, 19.999],
      ];
      const waveform = { peaks: [1], duration: 30, quiet };
      const cuts = findCuts({ words, parts, waveform }, both, options);
      expect(cuts.filter(({ start }) => start >= 10)).toEqual([
        { kind: "pause", start: 12.1, end: 13.9 },
        { kind: "pause", start: 18.12, end: 19.999 },
      ]);
      const withoutPauses = { fillers: true, pauses: false };
      expect(
        findCuts({ words, parts, waveform }, both, withoutPauses).every(
          ({ end }) => end < 10,
        ),
      ).toBe(true);
    });

    it("keeps one that has no sound at all", () => {
      const quiet: QuietRange[] = [
        [3, 5],
        [9.8, 20.05],
        [24, 26],
      ];
      const waveform = { peaks: [1], duration: 30, quiet };
      const all = { start: 0, end: 30 };
      expect(findCuts({ parts, waveform }, all, options)).toEqual([
        { kind: "pause", start: 3.1, end: 4.9 },
        { kind: "pause", start: 24.1, end: 25.9 },
      ]);
      // At the end of a source, too.
      const last: QuietRange[] = [[20.1, 29.9]];
      expect(
        findCuts(
          { parts, waveform: { peaks: [1], duration: 30, quiet: last } },
          all,
          options,
        ),
      ).toEqual([]);
    });

    it("shortens the silence where two of them meet", () => {
      const quiet: QuietRange[] = [[8, 12]];
      const waveform = { peaks: [1], duration: 30, quiet };
      expect(findCuts({ parts, waveform }, both, options)).toEqual([
        { kind: "pause", start: 8.1, end: 11.9 },
      ]);
    });

    it("says for a clip whether its pauses and fillers can be known", () => {
      const sound = { words, parts };
      expect(knowsPauses(sound, { start: 0, end: 9.999 })).toBe(true);
      expect(knowsPauses(sound, both)).toBe(false);
      expect(knowsPauses(sound)).toBe(false);
      expect(knowsFillers(sound, both)).toBe(true);
      expect(knowsFillers(sound, { start: 10, end: 15 })).toBe(false);
      const waveform = { peaks: [1], duration: 30, quiet: [] };
      expect(knowsPauses({ ...sound, waveform })).toBe(true);
      expect(knowsPauses({ parts })).toBe(false);
      expect(knowsPauses({ words })).toBe(true);
    });

    it("keeps what was found where nobody could find it again", () => {
      const tighten = { ...options, maxPause: 0.55 };
      const old = { kind: "pause" as const, start: 12, end: 14 };
      const clip = { start: 0, end: 18, cuts: [old], tighten };
      const cuts = retighten(clip, { words, parts })!;
      expect(cuts).toEqual([...findCuts({ words, parts }, clip, tighten), old]);
      // Whoever does not want them anymore gets rid of all.
      expect(
        tightenedCuts(
          clip,
          { words, parts },
          { fillers: false, pauses: false },
        ),
      ).toBeUndefined();
      // Neither does it matter what is known about other videos.
      const filler = { kind: "filler" as const, start: 12, end: 12.4 };
      const alone = { start: 11, end: 18, cuts: [filler] };
      const fillers = { ...tighten, pauses: false };
      expect(retighten({ ...alone, tighten: fillers }, { words, parts })).toBe(
        alone.cuts,
      );
      // Once somebody has listened, only what is there counts.
      const waveform = { peaks: [1], duration: 30, quiet: [] };
      expect(
        retighten(clip, { words, parts, waveform })!.every(
          ({ end }) => end < 10,
        ),
      ).toBe(true);
    });
  });

  it("never stores more cuts than a project may hold", () => {
    const many = Array.from(
      { length: PROJECT_LIMITS.cutsPerClip + 50 },
      (_, index): QuietRange => [index * 3 + 1, index * 3 + 2 + index / 1e4],
    );
    const clip = { start: 0, end: many.length * 3 + 1 };
    const cuts = tightenedCuts(
      clip,
      { waveform: { peaks: [1], duration: clip.end, quiet: many } },
      { fillers: false, pauses: true },
    )!;
    expect(cuts).toHaveLength(PROJECT_LIMITS.cutsPerClip);
    // The shortest pauses are the ones that stay in.
    expect(cuts[0].start).toBeGreaterThan(50 * 3);
    // Those of a person come first, and need no room for the pauses in them.
    const own = [
      { kind: "manual" as const, start: 900.2, end: 900.6 },
      { kind: "manual" as const, start: clip.end - 200 * 3, end: clip.end },
    ];
    const together = tightenedCuts(
      { ...clip, cuts: own },
      { waveform: { peaks: [1], duration: clip.end, quiet: many } },
      { fillers: false, pauses: true },
    )!;
    expect(together).toHaveLength(2 + many.length - 200);
    const busy = Array.from({ length: 30 }, (_, index) => ({
      kind: "manual" as const,
      start: index * 3 + 2.4,
      end: index * 3 + 2.7,
    }));
    const full = tightenedCuts(
      { ...clip, cuts: busy },
      { waveform: { peaks: [1], duration: clip.end, quiet: many } },
      { fillers: false, pauses: true },
    )!;
    expect(full).toHaveLength(PROJECT_LIMITS.cutsPerClip);
    expect(full.filter(({ kind }) => kind === "manual")).toEqual(busy);
  });

  it("stays quick for hours of talking", () => {
    const words = Array.from({ length: 100_000 }, (_, index) => ({
      text: index % 20 ? "the" : "um",
      start: index * 0.4,
      end: index * 0.4 + 0.3,
    }));
    const started = performance.now();
    const cuts = detectCuts(
      words,
      { start: 0, end: 40_000 },
      { fillers: true, pauses: true },
    );
    expect(cuts).toHaveLength(5000);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("a clip that plays faster or slower", () => {
  const clip = {
    start: 10,
    end: 30,
    speed: 1.25,
    cuts: [{ start: 15, end: 20, kind: "manual" as const }],
  };
  it("shows as much of the video in less time", () => {
    expect(keptSeconds(clip)).toBe(15);
    expect(removedSeconds(clip)).toBe(5);
    expect(outputDuration(clip)).toBe(12);
    expect(outputDuration({ ...clip, speed: 0.5 })).toBe(30);
    expect(outputDuration({ ...clip, speed: undefined })).toBe(15);
    expect(keptRanges(clip)).toEqual(keptRanges({ ...clip, speed: 1 }));
  });
  it("tells times of the finished clip, and back", () => {
    const at = outputClock(clip);
    expect([10, 12.5, 15, 17, 20, 25, 30].map(at)).toEqual([
      0, 2, 4, 4, 4, 8, 12,
    ]);
    expect(outputTimeAt(clip, 25)).toBe(8);
    const back = sourceClock(clip);
    for (const time of [10, 12.5, 14.9, 20, 25, 29.9])
      expect(back(at(time))).toBeCloseTo(time, 9);
  });
  it("has no speed of its own where that is the usual one", () => {
    const plain: Clip = { id: "one", title: "One", start: 0, end: 5 };
    expect(speedOf(plain)).toBe(1);
    expect(withSpeed(plain, 1.5).speed).toBe(1.5);
    expect(withSpeed({ ...plain, speed: 1.5 }, 1).speed).toBeUndefined();
    expect([0.5, 1, 1.1, 1.25].map(speedLabel)).toEqual([
      "0.5×",
      "1×",
      "1.1×",
      "1.25×",
    ]);
  });
});
