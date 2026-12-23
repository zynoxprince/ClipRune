import { describe, expect, it } from "vitest";
import { followFaces } from "../src/lib/face-tracks";
import { speechIn, whoTalks, type Speech } from "../src/lib/speaker-framing";
import type { Word } from "../src/lib/types";
import { looksAt } from "./helpers/people";

const word = (
  text: string,
  start: number,
  end: number,
  speaker?: number,
): Word => ({ text, start, end, ...(speaker !== undefined && { speaker }) });

describe("when somebody starts to speak", () => {
  it("is after a pause, after a sentence and with another voice", () => {
    const words = [
      word("Well", 1, 1.2, 0),
      word("then.", 1.25, 1.5, 0),
      word("So", 1.55, 1.7, 0),
      word("here", 1.75, 2, 0),
      word("we", 2.6, 2.8, 0),
      word("yes", 2.85, 3, 1),
      word("go", 3.05, 3.2, 0),
    ];
    const speech = speechIn({ words, cues: [] }, { start: 0, end: 10 });
    expect(speech.starts).toEqual([1, 1.55, 2.6, 2.85, 3.05]);
    expect(speech.voices).toEqual([
      { speaker: 0, start: 1, end: 2.8 },
      { speaker: 1, start: 2.85, end: 3 },
      { speaker: 0, start: 3.05, end: 3.2 },
    ]);
  });

  it("keeps to the clip, and says nothing about a single voice", () => {
    const words = [
      word("Before.", 1, 2, 0),
      word("Inside.", 3, 4, 0),
      word("After.", 9, 10, 1),
    ];
    expect(speechIn({ words, cues: [] }, { start: 2.5, end: 8 })).toEqual({
      starts: [3],
    });
  });

  it("goes by captions without words, and by silence without captions", () => {
    const cues = [
      { id: "1", text: "One thing.", start: 1, end: 3 },
      { id: "2", text: "and another", start: 3.1, end: 5 },
      { id: "3", text: "that goes on", start: 5.1, end: 7 },
    ];
    const range = { start: 0, end: 10 };
    expect(speechIn({ cues }, range).starts).toEqual([1, 3.1]);
    const waveform = {
      duration: 12,
      peaks: [],
      quiet: [
        [0, 0],
        [2, 2.6],
        [9, 12],
      ] as [number, number][],
    };
    expect(speechIn({ cues: [], waveform }, range)).toEqual({ starts: [2.6] });
    expect(speechIn({ cues: [] }, range)).toEqual({ starts: [] });
  });
});

describe("speech in several videos", () => {
  const parts = [0, 10, 20].map((start) => ({ name: `${start}.mp4`, start }));
  const waveform = {
    duration: 30,
    peaks: [],
    quiet: [
      [4, 5],
      [12, 13],
      [22, 23],
    ] as [number, number][],
  };

  it("is known in another way for each of them", () => {
    const words = [word("Hello", 1, 2, 0), word("there.", 2.1, 3, 0)];
    const cues = [
      { id: "1", text: "Hello there.", start: 1, end: 3, speaker: 0 },
      { id: "2", text: "A new voice.", start: 11, end: 13, speaker: 1 },
      { id: "3", text: "And more.", start: 14, end: 15, speaker: 1 },
    ];
    const range = { start: 0, end: 30 };
    expect(speechIn({ words, cues, parts, waveform }, range)).toEqual({
      starts: [1, 11, 14, 23],
      voices: [
        { speaker: 0, start: 1, end: 3 },
        { speaker: 1, start: 11, end: 13 },
        { speaker: 1, start: 14, end: 15 },
      ],
    });
  });

  it("begins again with each of them", () => {
    const words = [word("Hello", 9.5, 9.95, 0), word("there", 10, 10.5, 0)];
    const range = { start: 0, end: 20 };
    expect(speechIn({ words, cues: [], parts }, range).starts).toEqual([
      9.5, 10,
    ]);
  });
});

describe("whom to show", () => {
  const silent: Speech = { starts: [] };
  /** Who is shown, as the times from which on somebody is. */
  const turns = (
    talking: (time: number) => number,
    speech = silent,
    calm?: number,
  ) => {
    const looks = looksAt(0, 12, (time) =>
      [300, 900, 1_500].map((x, who) => ({ x, talks: talking(time) === who })),
    );
    const shown = whoTalks(followFaces(looks), looks, speech, calm);
    return shown.flatMap((who, index) =>
      who === shown[index - 1] ? [] : [[looks[index].time, who]],
    );
  };

  it("is whoever talks", () => {
    const [first, second, ...more] = turns((time) => (time < 6 ? 0 : 2));
    expect(more).toEqual([]);
    expect(first).toEqual([0, 0]);
    expect(second[1]).toBe(2);
    expect(Math.abs(second[0] - 6)).toBeLessThanOrEqual(0.6);
  });

  it("is not somebody who only says yes", () => {
    expect(turns((time) => (time > 5 && time < 5.7 ? 1 : 0))).toEqual([[0, 0]]);
  });

  it("changes less often in calmer plans", () => {
    const quick = (time: number) => (Math.floor(time / 3) % 2 ? 1 : 0);
    expect(turns(quick)).toHaveLength(4);
    expect(turns(quick, silent, 8)).toHaveLength(1);
  });

  it("goes by a known voice while somebody hides their mouth", () => {
    // Person 1 talks all the time with a hand before their mouth from 6 to 9.
    const looks = looksAt(0, 12, (time) => [
      { x: 300, talks: time < 3 },
      { x: 900, talks: time >= 3 && (time < 6 || time > 9) },
    ]);
    const people = followFaces(looks);
    const voices = [
      { speaker: 7, start: 0, end: 3 },
      { speaker: 4, start: 3, end: 12 },
    ];
    const shown = whoTalks(people, looks, { starts: [0, 3], voices });
    expect(shown.slice(20)).toEqual(looks.slice(20).map(() => 1));
  });

  it("does not stay with somebody who left", () => {
    const looks = looksAt(0, 12, (time) =>
      time < 6 ? [{ x: 300, talks: true }, { x: 900 }] : [{ x: 900 }],
    );
    const shown = whoTalks(followFaces(looks), looks, silent);
    expect(shown[0]).toBe(0);
    expect(shown.at(-1)).toBe(1);
  });

  it("is easy to say for one person, or none", () => {
    const looks = looksAt(0, 1, () => [{ x: 300 }]);
    expect(whoTalks(followFaces(looks), looks, silent)).toEqual(
      looks.map(() => 0),
    );
    expect(whoTalks([], [], silent)).toEqual([]);
  });
});
