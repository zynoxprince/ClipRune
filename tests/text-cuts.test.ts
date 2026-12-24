import { describe, expect, it } from "vitest";
import dialogue from "./fixtures/dialogue-words.json";
import {
  keptRanges,
  normalizeCuts,
  outputDuration,
  tightenedCuts,
} from "@/lib/cuts";
import {
  clipText,
  clipWords,
  cutPieces,
  foldRemoved,
  removedPieces,
  restorePieces,
  wordsInCuts,
} from "@/lib/text-cuts";
import type { Clip, Cue, Word } from "@/lib/types";

const words = dialogue as Word[];
const clip: Clip = { id: "a", title: "Habits", start: 0.4, end: 20 };
const spoken = { cues: [], words };
const text = clipText(spoken, clip);
const indexOf = (word: string) =>
  text.pieces.findIndex((piece) => piece.text === word);
const cue = (start: number, end: number, said: string): Cue => ({
  id: `${start}`,
  start,
  end,
  text: said,
});
/** Seconds of a piece that can still be heard. */
const heard = (piece: { start: number; end: number }, of: Clip) =>
  keptRanges(of).reduce(
    (sum, [from, to]) =>
      sum + Math.max(0, Math.min(to, piece.end) - Math.max(from, piece.start)),
    0,
  );

describe("the words of a clip", () => {
  it("lists every word spoken in the clip, each with its own timing", () => {
    expect(text.exact).toBe(true);
    expect(text.pieces[0]).toMatchObject({ text: "So,", start: 0.52 });
    expect(text.pieces.at(-1)!.end).toBeLessThanOrEqual(20.5);
    expect(text.pieces).toHaveLength(
      words.filter((word) => word.start + word.end < 40).length,
    );
  });

  it("shows corrected spelling, but never a translation", () => {
    const corrected = cue(1.8, 2.78, "Welcome back to the Show!");
    expect(
      clipText({ cues: [corrected], words }, clip)
        .pieces.slice(2, 7)
        .map((piece) => piece.text),
    ).toEqual(["Welcome", "back", "to", "the", "Show!"]);
    const translated = cue(1.8, 2.78, "Bienvenidos otra vez al programa.");
    expect(clipText({ cues: [translated], words }, clip)).toEqual(text);
  });

  it("shows whole sentences if not all of its videos have word times", () => {
    const parts = [0, 50].map((start) => ({ name: `${start}.mp4`, start }));
    const cues = [
      cue(1.8, 2.78, "Welcome back to the show!"),
      cue(51, 53, "This one is new."),
    ];
    const both = { ...clip, start: 0, end: 60 };
    const pieces = clipText({ cues, words, parts }, both);
    expect(pieces.exact).toBe(false);
    expect(pieces.pieces.map(({ text }) => text)).toEqual([
      "Welcome back to the show!",
      "This one is new.",
    ]);
    // Each of them alone is shown as exactly as possible.
    expect(clipText({ cues, words, parts }, clip)).toEqual(
      clipText({ cues, words }, clip),
    );
    // A new one without any captions leaves the words of the other as they are.
    expect(clipText({ cues: [], words, parts }, both).exact).toBe(true);
  });

  it("can be listed one by one, whatever is known about each video", () => {
    const cues = [
      cue(1.8, 2.78, "Welcome back to the Show!"),
      cue(51, 53, "This one is new."),
    ];
    const both = { start: 1.8, end: 60 };
    const one = clipWords({ cues, words }, both);
    const [first] = clipText({ cues, words }, clip).pieces.slice(2);
    expect(one[0]).toEqual(first);
    expect(one.slice(0, 5).map(({ text }) => text)).toEqual(
      "Welcome back to the Show!".split(" "),
    );
    const guessed = one.filter(({ estimated }) => estimated);
    expect(guessed.map(({ text }) => text)).toEqual(
      "This one is new.".split(" "),
    );
    expect(guessed[0].start).toBe(51);
    expect(guessed.at(-1)!.end).toBeCloseTo(53);
    // They are told by their middle, like all other parts of a clip.
    const [, middle] = guessed;
    const from = (start: number) =>
      clipWords({ cues, words }, { start, end: 60 });
    expect(from((middle.start + middle.end) / 2)).toHaveLength(3);
    expect(from((middle.start + middle.end) / 2 + 0.01)).toHaveLength(2);
    expect(clipWords({ cues: [] }, both)).toEqual([]);
  });

  it("are listed as they were heard where captions say something else", () => {
    const translated = cue(1.8, 2.78, "Bienvenidos otra vez al programa.");
    const during = { start: 1.8, end: 2.78 };
    expect(clipWords({ cues: [translated], words }, during)).toEqual(
      clipWords({ cues: [], words }, during),
    );
  });

  it("shows a name as one word, even if it was heard as several", () => {
    const said: Word[] = "we um love clip rune and cooper netties"
      .split(" ")
      .map((text, at) => ({ text, start: at, end: at + 0.8, speaker: 1 }));
    const all = { ...clip, start: 0, end: 8 };
    const cues = [
      { ...cue(0, 2.8, "We love"), speaker: 1 },
      { ...cue(3, 4.8, "ClipRune"), speaker: 1 },
      { ...cue(5, 7.8, "and Kubernetes."), speaker: 1 },
    ];
    const { pieces } = clipText({ cues, words: said }, all);
    expect(pieces.map(({ text }) => text)).toEqual([
      "We",
      // Nobody reads this, but everybody hears it.
      "um",
      "love",
      "ClipRune",
      "and",
      "Kubernetes.",
    ]);
    expect(pieces[3]).toEqual({
      ...{ text: "ClipRune", start: 3, end: 4.8, speaker: 1 },
    });
    // A clip that begins in the middle of a name has what is left of it.
    const later = { ...all, start: 4 };
    expect(
      clipText({ cues, words: said }, later).pieces.map(({ text }) => text)[0],
    ).toBe("rune");
  });
});

describe("cutting words", () => {
  it("takes out exactly the chosen words and clips no others", () => {
    for (let from = 0; from < text.pieces.length; from += 3)
      for (const to of [from, from + 1, from + 4]) {
        if (to >= text.pieces.length) continue;
        const cuts = cutPieces(clip, text, from, to)!;
        const removed = removedPieces(text, { ...clip, cuts });
        expect(removed).toEqual(
          text.pieces.map((_, index) => index >= from && index <= to),
        );
        text.pieces.forEach((piece, index) => {
          if (!removed[index])
            expect(heard(piece, { ...clip, cuts })).toBeCloseTo(
              Math.min(piece.end, clip.end) - piece.start,
              6,
            );
        });
      }
  });

  it("joins neighbouring cuts without leaving a stray breath", () => {
    const first = indexOf("way");
    const once = { ...clip, cuts: cutPieces(clip, text, first, first)! };
    const twice = cutPieces(once, text, first + 1, first + 2)!;
    expect(twice).toHaveLength(1);
    expect(wordsInCuts(text, twice)).toEqual(["way too big,"]);
  });

  it("tells what every single cut takes out", () => {
    const at = (word: string, seconds = 0.2) => {
      const { start, end } = text.pieces[indexOf(word)];
      const middle = (start + end) / 2;
      return { start: middle - seconds / 2, end: middle + seconds / 2 };
    };
    const [so, way, big] = [at("So,"), at("way"), at("big,")];
    const quiet = { start: big.end, end: big.end + 0.01 };
    const both = { start: way.start, end: big.end };
    expect(wordsInCuts(text, [so, both, quiet])).toEqual([
      ...["So,", "way too big,", ""],
    ]);
    // A word belongs to what holds its middle, and to nothing else.
    const middle = (way.start + way.end) / 2;
    expect(
      wordsInCuts(text, [
        { start: way.start, end: middle },
        { start: middle, end: way.end },
      ]),
    ).toEqual(["", "way"]);
    expect(wordsInCuts(text, [])).toEqual([]);
  });

  it("keeps long silent stretches, where something may be happening", () => {
    const quiet: Word[] = [
      { text: "Watch", start: 1, end: 1.4 },
      { text: "this", start: 8, end: 8.3 },
      { text: "trick.", start: 8.4, end: 9 },
    ];
    const show = { ...clip, start: 0, end: 12 };
    const said = clipText({ cues: [], words: quiet }, show);
    const [cut] = cutPieces(show, said, 1, 1)!;
    expect(cut.start).toBeGreaterThan(7.9);
    expect(cut.end).toBeLessThanOrEqual(8.4);
  });

  it("refuses to leave nothing", () => {
    expect(cutPieces(clip, text, 0, text.pieces.length - 1)).toBeNull();
  });
});

describe("bringing words back", () => {
  it("undoes a cut completely when its neighbours are there", () => {
    const from = indexOf("start");
    const cuts = cutPieces(clip, text, from, from + 2)!;
    expect(
      restorePieces({ ...clip, cuts }, text, from, from + 2, spoken).cuts,
    ).toBeUndefined();
  });

  it("brings back one word from the middle of a longer cut", () => {
    for (let from = 0; from + 8 < text.pieces.length; from += 2) {
      const cuts = cutPieces(clip, text, from, from + 8)!;
      const changes = restorePieces(
        { ...clip, cuts },
        text,
        from + 4,
        from + 4,
        spoken,
      );
      const removed = removedPieces(text, { ...clip, ...changes });
      expect(removed[from + 4]).toBe(false);
      expect(removed.filter(Boolean).length).toBeGreaterThanOrEqual(7);
      expect(
        heard(text.pieces[from + 4], { ...clip, ...changes }),
      ).toBeGreaterThan(0.03);
    }
  });

  it("leaves automatic cuts elsewhere alone", () => {
    const tighten = { fillers: true, pauses: true, maxPause: 0.55 };
    const tight = { ...clip, tighten };
    const cuts = tightenedCuts(tight, spoken, tighten)!;
    const um = indexOf("um,");
    const changes = restorePieces({ ...tight, cuts }, text, um, um, spoken);
    // Looking for fillers again would only remove this one again.
    expect(changes.tighten).toBeUndefined();
    const removed = removedPieces(text, { ...clip, ...changes });
    expect(removed[um]).toBe(false);
    expect(removed[indexOf("uh,")]).toBe(true);
  });

  it("finds pauses again after a word returns", () => {
    const tighten = { fillers: false, pauses: true, maxPause: 0.55 };
    const from = indexOf("sticks.");
    const own = cutPieces(clip, text, from, from)!;
    const tight = { ...clip, tighten, cuts: own };
    const all = { ...tight, cuts: tightenedCuts(tight, spoken, tighten) };
    const changes = restorePieces(all, text, from, from, spoken);
    expect(changes.tighten).toEqual(tighten);
    expect(changes.cuts).toEqual(
      tightenedCuts({ ...clip, cuts: undefined }, spoken, tighten),
    );
  });
});

describe("long stretches that are left out", () => {
  /** Kept and removed pieces in turn, starting with kept ones. */
  const pieces = (...counts: number[]) =>
    counts.flatMap((count, run) => Array<boolean>(count).fill(run % 2 === 1));
  const range = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, index) => from + index);

  it("shows everything while little is cut", () => {
    const removed = pieces(20, 59, 20);
    const { visible, folded } = foldRemoved(removed, true);
    expect(visible).toEqual(range(0, removed.length));
    expect(folded.size).toBe(0);
    // Kept text is never hidden, however long it is.
    expect(foldRemoved(pieces(5000), true).visible).toHaveLength(5000);
  });

  it("folds the middle of a long cut, and can show it again", () => {
    const removed = pieces(10, 500, 10, 80, 10);
    const { visible, folded } = foldRemoved(removed, true);
    expect(visible).toEqual([
      ...range(0, 22),
      ...range(498, 532),
      ...range(588, 610),
    ]);
    expect([...folded]).toEqual([
      [498, 476],
      [588, 56],
    ]);
    const opened = foldRemoved(removed, true, [497]);
    expect(opened.visible.slice(0, 532)).toEqual(range(0, 532));
    expect([...opened.folded.keys()]).toEqual([588]);
  });

  it("folds sentences earlier than words", () => {
    const { visible, folded } = foldRemoved(pieces(1, 10, 1), false);
    expect(visible).toEqual([0, 1, 2, 9, 10, 11]);
    expect([...folded]).toEqual([[9, 6]]);
    expect(foldRemoved(pieces(1, 9, 1), false).folded.size).toBe(0);
  });

  it("stays quick for hours of text", () => {
    const removed = pieces(200, 90_000, 200);
    const started = performance.now();
    expect(foldRemoved(removed, true).visible).toHaveLength(424);
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe("clips without word timing", () => {
  const cues = [
    cue(0.5, 2, "People think you"),
    cue(2, 3.1, "need a launch."),
    cue(3.3, 6, "You need three people."),
    cue(6.2, 8, "That is how it started."),
  ];
  const story = { ...clip, start: 0, end: 9 };
  /** Nobody speaks here, whatever the captions say. */
  const waveform = {
    peaks: [1],
    duration: 9,
    quiet: [
      [2.8, 3.5],
      [4.4, 5],
      [5.8, 6.4],
    ] as [number, number][],
  };

  it("offers whole sentences, with edges where the speech is", () => {
    const said = clipText({ cues, waveform }, story);
    expect(said.exact).toBe(false);
    expect(said.pieces.map(({ text }) => text)).toEqual([
      "People think you need a launch.",
      "You need three people.",
      "That is how it started.",
    ]);
    expect(said.pieces[1]).toMatchObject({ start: 3.5, end: 5.8 });
  });

  it("cuts a sentence and brings it back", () => {
    const said = clipText({ cues, waveform }, story);
    const cuts = cutPieces(story, said, 1, 1)!;
    expect(cuts).toEqual([
      {
        kind: "manual",
        start: expect.closeTo(2.87),
        end: expect.closeTo(6.33),
      },
    ]);
    const shorter = { ...story, cuts };
    expect(removedPieces(said, shorter)).toEqual([false, true, false]);
    expect(outputDuration(shorter)).toBeCloseTo(9 - 3.46);
    expect(
      restorePieces(shorter, said, 1, 1, { cues, waveform }).cuts,
    ).toBeUndefined();
  });

  it("does not mistake a shortened pause for a missing sentence", () => {
    const said = clipText({ cues, waveform }, story);
    const cuts = normalizeCuts(
      [{ kind: "pause", start: 3.6, end: 5.7 }],
      story,
    );
    expect(removedPieces(said, { ...story, cuts })).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("takes captions as they are when nobody punctuated them", () => {
    const plain = cues.map((entry) => ({
      ...entry,
      text: entry.text.replace(".", ""),
    }));
    expect(clipText({ cues: plain }, story).pieces).toHaveLength(4);
    expect(clipText({ cues: [] }, story).pieces).toEqual([]);
  });
});
