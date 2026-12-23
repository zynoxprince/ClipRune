import { describe, expect, it } from "vitest";
import { knownVoices, turnsIn } from "../src/lib/known-voices";
import type { SpeechChunk } from "../src/lib/transcript";
import type { Cue, Word } from "../src/lib/types";

/** Somebody who talks from one second to another, in words of half a second. */
const talk = (speaker: number, start: number, end: number): Word[] =>
  Array.from({ length: Math.round((end - start) * 2) }, (_, index) => ({
    ...{ text: "word", speaker, start: start + index / 2 },
    end: start + index / 2 + 0.5,
  }));
const caption = (speaker: number, start: number, end: number): Cue => ({
  ...{ id: `${start}`, text: "Some words", speaker, start, end },
});
/** Which moments of the source are heard of each of them. */
function heard(project: Parameters<typeof knownVoices>[0]) {
  const { excerpt, turns } = knownVoices(project)!;
  return [...turns].map(([speaker, own]) => [
    speaker,
    own.map(({ start, end }) => {
      const at = excerpt.stretches.find((stretch) => stretch.start === start)!;
      expect(end).toBeCloseTo(at.end, 9);
      return [at.from.start, at.from.end];
    }),
  ]);
}

describe("where people can be heard who are known", () => {
  it("is nowhere if there is nobody", () => {
    expect(knownVoices({ cues: [] })).toBeUndefined();
    const cues = [{ id: "a", text: "Hi", start: 0, end: 4 }];
    expect(knownVoices({ cues })).toBeUndefined();
  });

  it("is where one of them talks alone", () => {
    const words = [...talk(0, 0, 4), ...talk(1, 3, 8), ...talk(0, 9, 12)];
    const cues = [caption(0, 0, 4), caption(1, 4, 8), caption(0, 9, 12)];
    expect(heard({ words, cues })).toEqual([
      [
        0,
        [
          [0, 3],
          [9, 12],
        ],
      ],
      [1, [[4, 8]]],
    ]);
  });

  it("is where captions are, if nothing is known about words", () => {
    const cues = [caption(3, 1, 4), caption(3, 4.1, 6), caption(1, 7, 9)];
    expect(heard({ cues })).toEqual([
      [1, [[7, 9]]],
      [3, [[1, 6]]],
    ]);
    // Each video knows as much as it does.
    const parts = [0, 20].map((start) => ({ name: `${start}.mp4`, start }));
    const words = talk(1, 22, 26);
    const mixed = [...cues, caption(1, 22, 26)];
    expect(heard({ parts, words, cues: mixed })[0]).toEqual([
      1,
      [
        [7, 9],
        [22, 26],
      ],
    ]);
  });

  it("is not in a single word, nor all the time in one place", () => {
    const words = [
      ...talk(0, 0, 25),
      ...talk(1, 26, 26.5).map((word) => ({ ...word, end: 26.4 })),
      ...talk(0, 30, 38),
      ...talk(0, 40, 49),
      ...talk(0, 60, 66),
    ];
    const cues = [caption(0, 0, 25), caption(1, 26, 26.4)];
    expect(heard({ words, cues })).toEqual([
      [
        0,
        [
          // Half a minute is enough, and longer turns are better.
          [0, 10],
          [30, 38],
          [40, 49],
          [60, 63],
        ],
      ],
      [1, []],
    ]);
  });

  it("counts whoever only has a name", () => {
    const { turns } = knownVoices({
      cues: [caption(0, 0, 5)],
      speakers: [{}, { name: "Ben" }],
    })!;
    expect([...turns.keys()]).toEqual([0, 1]);
    expect(turns.get(1)).toEqual([]);
  });

  it("is never more than can be heard at once", () => {
    const people = Array.from({ length: 60 }, (_, speaker) => speaker);
    const words = people.flatMap((speaker) =>
      [0, 1, 2, 3].flatMap((round) => {
        const start = (round * 60 + speaker) * 12;
        return talk(speaker, start, start + 11);
      }),
    );
    const cues = people.map((speaker) =>
      caption(speaker, speaker * 12, speaker * 12 + 11),
    );
    const { excerpt, turns } = knownVoices({ words, cues })!;
    expect(turns.size).toBe(60);
    expect(excerpt.duration).toBeCloseTo(600, 6);
    for (const own of turns.values())
      expect(
        own.reduce((sum, { start, end }) => sum + end - start, 0),
      ).toBeCloseTo(10, 6);
  });
});

describe("moments in which one person talks", () => {
  /** Everybody by their number, and when they talk alone. */
  const alone = (...words: [speaker: number, start: number, end: number][]) => {
    const chunks = words.map(([speaker, start, end]): SpeechChunk => ({
      ...{ text: "w", speaker, timestamp: [start, end] },
    }));
    return Object.fromEntries(
      [...turnsIn(chunks, 0)].map(([speaker, turns]) => [
        speaker,
        turns.map(({ start, end }) => [start, end]),
      ]),
    );
  };

  it("are not interrupted by words without any length", () => {
    expect(alone([0, 0, 1], [1, 0.5, 0.5])).toEqual({ 0: [[0, 1]], 1: [] });
  });

  it("do not go on over words of somebody else", () => {
    expect(alone([0, 0, 1], [0, 1, 1.1], [1, 1.05, 1.1], [0, 1.15, 2])).toEqual(
      {
        0: [
          [0, 1],
          [1.15, 2],
        ],
        1: [],
      },
    );
  });

  it("last as long as the longest word that has begun", () => {
    expect(alone([0, 0, 2], [0, 0.5, 1])).toEqual({ 0: [[0, 2]] });
    // Whoever begins before that is not alone.
    expect(alone([0, 0, 2], [0, 0.5, 1], [1, 1.5, 2.5])).toEqual({
      0: [[0.5, 1]],
      1: [],
    });
  });
});

it("prefers the longest turns, whenever they are", () => {
  const short = Array.from({ length: 30 }, (_, index) =>
    talk(0, index * 3, index * 3 + 1),
  ).flat();
  const long = [100, 120, 140].flatMap((start) => talk(0, start, start + 10));
  expect(
    heard({ words: [...short, ...long], cues: [caption(0, 0, 1)] }),
  ).toEqual([
    [
      0,
      [
        [100, 110],
        [120, 130],
        [140, 150],
      ],
    ],
  ]);
});

it("listens only to moments in which one person talks", () => {
  const word = (speaker: number | undefined, start: number, end: number) =>
    ({ text: "w", timestamp: [start, end], speaker }) as SpeechChunk;
  const turns = turnsIn(
    [
      word(4, 100, 100.4),
      word(4, 100.5, 101),
      // Ben talks over what Anna says, and she over one of his words.
      word(4, 101.1, 103),
      word(1, 101.5, 101.8),
      word(1, 102, 102.3),
      word(4, 103.5, 104),
      word(1, 104, 104.5),
      word(undefined, 104.5, 105),
      word(1, 104.6, 105.2),
      { text: "w", timestamp: [106, null], speaker: 7 },
    ],
    90,
  );
  expect([...turns.keys()]).toEqual([4, 1, 7]);
  const rounded = [...turns.values()].map((ranges) =>
    ranges.map(({ start, end }) => [start, end].map((x) => +x.toFixed(3))),
  );
  expect(rounded).toEqual([
    [
      [10, 11],
      [13.5, 14],
    ],
    [[14, 15.2]],
    [],
  ]);
});
