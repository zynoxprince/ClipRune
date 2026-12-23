import { describe, expect, it } from "vitest";
import {
  assignSpeaker,
  describeSpeaker,
  endsOfTurns,
  givenName,
  inOtherWords,
  joinSpeakers,
  knownSpeakers,
  longestTurn,
  newSpeaker,
  replaceCaptions,
  sameNames,
  speakerAround,
  speakerColor,
  speakerLabels,
  speakerName,
  speakersIn,
} from "@/lib/speakers";
import type { Cue, SpeakerInfo, Word } from "@/lib/types";

/** Captions of a second each, by those who talk in them. */
const said = (...speakers: (number | undefined)[]): Cue[] =>
  speakers.map((speaker, index) => ({
    id: `cue-${index}`,
    start: index,
    end: index + 1,
    text: `Line ${index}`,
    ...(speaker !== undefined && { speaker }),
  }));
/** Two words for each second. */
const words = (...speakers: (number | undefined)[]): Word[] =>
  speakers.flatMap((speaker, index) =>
    [0, 0.5].map((at) => ({
      text: "word",
      start: index + at,
      end: index + at + 0.4,
      ...(speaker !== undefined && { speaker }),
    })),
  );
const by = (list: readonly { speaker?: number }[] = []) =>
  list.map(({ speaker }) => speaker);
const NAMES: SpeakerInfo[] = [{ name: "Anna" }, { name: "Ben" }];

describe("people who talk", () => {
  it("are those of the captions, and those who have a name", () => {
    const cues = said(2, undefined, 0, 2);
    expect(speakersIn(cues)).toEqual([0, 2]);
    const speakers = [
      {},
      { name: "Ben" },
      {},
      { name: " " },
      { color: "#fff000" },
    ];
    expect(knownSpeakers({ cues, speakers })).toEqual([0, 1, 2]);
  });

  it("are called by their name, or else by their number", () => {
    const project = { speakers: [{ name: "  Anna \n Lee " }, { name: "  " }] };
    expect(speakerName(project, 0)).toBe("Anna Lee");
    expect(speakerName(project, 1)).toBe("Speaker 2");
    expect(speakerName({}, 7)).toBe("Speaker 8");
    expect(givenName(project, 1)).toBe("");
    expect(givenName(project, undefined)).toBe("");
  });

  it("are only named in a text where there are several", () => {
    const alone = speakerLabels(said(0, 0), { speakers: NAMES });
    expect(alone(0)).toBe("");
    const label = speakerLabels(said(0, undefined, 2), { speakers: NAMES });
    expect([label(0), label(2), label(undefined)]).toEqual([
      "Anna",
      "Speaker 3",
      "",
    ]);
  });

  it("get the lowest number that nobody has", () => {
    expect(newSpeaker({ cues: said(0, 2) })).toBe(1);
    expect(newSpeaker({ cues: said(0), words: words(1) })).toBe(2);
    expect(newSpeaker({ cues: [], speakers: [{}, { name: "Ben" }] })).toBe(0);
    expect(newSpeaker({ cues: said(0), speakers: [{}, NAMES[1]] })).toBe(2);
    const everybody = Array.from({ length: 100 }, (_, index) => index);
    expect(newSpeaker({ cues: said(...everybody) })).toBeUndefined();
  });

  it("may be one person if they have one name", () => {
    const named = (...names: (string | undefined)[]) =>
      sameNames({ speakers: names.map((name) => ({ name })) });
    expect(sameNames({})).toBeUndefined();
    expect(named("Anna", "Ben", undefined, "", " ", undefined)).toBeUndefined();
    expect(named("Anna", undefined, "Ben", " anna\n")).toEqual([0, 3]);
    // Those who come first are dealt with first.
    expect(named("Ben", "Anna", "Ben", "Anna")).toEqual([0, 2]);
  });

  it("keep only what is known about them", () => {
    const anna = describeSpeaker(undefined, 1, { name: "Anna" });
    expect(anna).toEqual([{}, { name: "Anna" }]);
    const both = describeSpeaker(anna, 1, { color: "#ffffff" });
    expect(both).toEqual([{}, { name: "Anna", color: "#ffffff" }]);
    expect(describeSpeaker(both, 1, { name: "" })).toEqual([
      {},
      { color: "#ffffff" },
    ]);
    expect(describeSpeaker(anna, 1, { name: "" })).toBeUndefined();
    // Typing goes on after a space.
    expect(describeSpeaker(anna, 1, { name: "Anna " })?.[1].name).toBe("Anna ");
  });
});

describe("colors of people", () => {
  const ACCENTS = ["#d4f77d", "#ffffff", "#ffd166", "#f9a8d4", "#ef4444"];
  const everybody = (
    project: { accent: string; speakers?: SpeakerInfo[] },
    count = 6,
  ) =>
    Array.from({ length: count }, (_, speaker) =>
      speakerColor(project, speaker),
    );

  it("are the accent for the first one and different ones for the others", () => {
    for (const accent of ACCENTS) {
      const colors = everybody({ accent });
      expect(colors[0]).toBe(accent);
      expect(new Set(colors).size).toBe(6);
    }
  });

  it("can be chosen, and are then nobody else's", () => {
    const accent = "#d4f77d";
    const violet = everybody({ accent })[1];
    const speakers = [{}, {}, { color: violet.toUpperCase() }];
    const colors = everybody({ accent, speakers });
    expect(colors[2]).toBe(violet);
    expect(new Set(colors).size).toBe(6);
    // Somebody wants the accent, so the first one gets something else.
    const taken = everybody({ accent, speakers: [{}, { color: accent }] });
    expect(taken[1]).toBe(accent);
    expect(new Set(taken).size).toBe(6);
    // Whoever takes the color that they had changes nobody else's.
    const same = everybody({ accent, speakers: [{}, { color: violet }] });
    expect(same).toEqual(everybody({ accent }));
  });

  it("do not run out", () => {
    const colors = everybody({ accent: "#d4f77d" }, 100);
    expect(colors.every((color) => /^#[0-9a-f]{6}$/.test(color))).toBe(true);
    expect(new Set(colors.slice(0, 8)).size).toBe(8);
    // Even then, two who follow each other look different.
    for (let index = 1; index < colors.length; index++)
      expect(colors[index]).not.toBe(colors[index - 1]);
  });
});

describe("saying who talks", () => {
  it("goes for captions that follow each other, and for their words", () => {
    const spoken = { cues: said(0, 0, 1, 0), words: words(0, 0, 1, 0) };
    const next = assignSpeaker(spoken, 1, 3, 4);
    expect(by(next.cues)).toEqual([0, 4, 4, 0]);
    expect(by(next.words)).toEqual([0, 0, 4, 4, 4, 4, 0, 0]);
    // Nothing else is touched.
    expect(next.cues![0]).toBe(spoken.cues[0]);
    expect(next.words![0]).toBe(spoken.words[0]);
    expect(by(spoken.cues)).toEqual([0, 0, 1, 0]);
    const nobody = assignSpeaker(spoken, 0, 1, undefined);
    expect(nobody.cues![0]).not.toHaveProperty("speaker");
    expect(nobody.words![0]).not.toHaveProperty("speaker");
    expect(assignSpeaker({ cues: said(0) }, 0, 1, 1)).not.toHaveProperty(
      "words",
    );
    // Words are not timed as exactly as captions begin and end.
    const early = { text: "And", start: 0.95, end: 1.3 };
    const late = { text: "then", start: 1.9, end: 2.4 };
    const timed = { cues: said(0, 0, 0), words: [early, late] };
    expect(by(assignSpeaker(timed, 1, 2, 1).words)).toEqual([1, undefined]);
  });

  it("stays when the same is said in other words", () => {
    const spanish = said(3, undefined, 0).map((cue) => ({
      ...cue,
      text: "Hola",
    }));
    const next = inOtherWords(said(1, 0, undefined), spanish);
    expect(by(next)).toEqual([1, 0, undefined]);
    expect(next.every(({ text }) => text === "Hola")).toBe(true);
    expect(next[2]).not.toHaveProperty("speaker");
  });

  it("counts until somebody else talks", () => {
    expect(endsOfTurns(said(0, 0, 1, undefined, undefined, 0))).toEqual([
      2, 2, 3, 5, 5, 6,
    ]);
    expect(endsOfTurns([])).toEqual([]);
  });

  it("goes on in a new caption if nobody else can be meant", () => {
    const cues = said(0, 0, 1, undefined);
    expect(speakerAround(cues, 0.5)).toBe(0);
    // Somebody else may have begun already, or nobody knows who.
    expect(speakerAround(cues, 1.5)).toBeUndefined();
    expect(speakerAround(cues, 2.5)).toBeUndefined();
    // Before everything and after it, there is only one neighbour.
    const later = said(1, 0).map((cue) => ({ ...cue, start: cue.start + 5 }));
    expect(speakerAround(later, 2)).toBe(1);
    expect(speakerAround(later, 9)).toBe(0);
    expect(speakerAround([], 0)).toBeUndefined();
  });

  it("finds the longest stretch of a voice", () => {
    const cues = said(1, 0, 0, 1, 1, 1, 0);
    expect(longestTurn(cues, 1)).toEqual({ start: 3, end: 6 });
    expect(longestTurn(cues, 0)).toEqual({ start: 1, end: 3 });
    expect(longestTurn(cues, 5)).toBeUndefined();
  });

  it("makes one person of two", () => {
    const spoken = {
      cues: said(0, 1, 2),
      words: words(0, 1, 2),
      speakers: [{ name: "Anna" }, {}, { name: "Ana", color: "#ffffff" }],
    };
    const joined = joinSpeakers(spoken, 2, 0);
    expect(by(joined.cues)).toEqual([0, 1, 0]);
    expect(by(joined.words)).toEqual([0, 0, 1, 1, 0, 0]);
    expect(joined.speakers).toEqual([{ name: "Anna", color: "#ffffff" }]);
    // A name is not lost with the number that had it.
    expect(joinSpeakers(spoken, 0, 1).speakers).toEqual([
      {},
      { name: "Anna" },
      { name: "Ana", color: "#ffffff" },
    ]);
  });
});

describe("new captions for the same recording", () => {
  /** The same moments, but cut into captions in another way. */
  const recut = (speakers: (number | undefined)[], step = 0.8): Cue[] =>
    said(...speakers).map((cue, index) => ({
      ...cue,
      id: `new-${index}`,
      start: index * step,
      end: (index + 1) * step,
    }));

  it("keep who talks if they do not know it", () => {
    const before = { cues: said(0, 0, 1, 1), speakers: NAMES };
    const next = replaceCaptions(before, {
      cues: recut(Array(5).fill(undefined)),
    });
    expect(by(next.cues)).toEqual([0, 0, 1, 1, 1]);
    expect(next.cues.map(({ id }) => id)).toEqual([
      "new-0",
      "new-1",
      "new-2",
      "new-3",
      "new-4",
    ]);
    expect(next.speakers).toBe(NAMES);
    expect(next).not.toHaveProperty("words");
  });

  it("can learn it from the words that were recognized", () => {
    const before = { cues: said(undefined, undefined), words: words(1, 0) };
    const next = replaceCaptions(before, { cues: said(undefined, undefined) });
    expect(by(next.cues)).toEqual([1, 0]);
    expect(next.words).toEqual(before.words);
    expect(next).not.toHaveProperty("speakers");
  });

  it("tell it to new words, too", () => {
    const before = { cues: said(0, 1), speakers: NAMES };
    const next = replaceCaptions(before, {
      cues: said(undefined, undefined),
      words: words(undefined, undefined),
    });
    expect(by(next.words)).toEqual([0, 0, 1, 1]);
  });

  it("bring names along", () => {
    const next = replaceCaptions(
      { cues: said(undefined), words: words(1, 0) },
      { cues: said(0, 1), speakers: NAMES },
    );
    expect(by(next.cues)).toEqual([0, 1]);
    expect(next.speakers).toBe(NAMES);
    // The words were numbered in another way.
    expect(by(next.words)).toEqual([0, 0, 1, 1]);
  });

  it("find the people again who have a name", () => {
    const before = {
      cues: said(0, 1, 1, 2, 2, 2),
      speakers: [{ name: "Anna" }, { color: "#ffffff" }, { name: "Cem" }],
    };
    // Another service hears somebody else first, and one person more.
    const next = replaceCaptions(before, {
      cues: recut([3, 0, 0, 1, 1, 1, 2, 2], 0.75),
      words: words(3, 0, 0, 1, 1, 1),
      speakers: [{}, {}, {}, { name: "Anna Lee" }],
    });
    // Two of them say what Cem said, so only one can be Cem.
    expect(by(next.cues)).toEqual([0, 1, 1, 2, 2, 2, 3, 3]);
    expect(by(next.words)).toEqual([0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2]);
    expect(next.speakers).toEqual([
      { name: "Anna Lee" },
      { color: "#ffffff" },
      { name: "Cem" },
    ]);
  });

  it("do not give a name to somebody who was not there", () => {
    const next = replaceCaptions(
      { cues: said(0, undefined), speakers: [{ name: "Anna" }] },
      { cues: [{ ...said(0)[0], start: 1, end: 2 }] },
    );
    expect(by(next.cues)).toEqual([1]);
    expect(next.speakers).toEqual([{ name: "Anna" }]);
    // Nor one number to all who are new.
    const several = replaceCaptions(
      { cues: said(0), speakers: [{ name: "Anna" }] },
      { cues: said(2, 1, 0, 1) },
    );
    expect(by(several.cues)).toEqual([0, 2, 1, 2]);
  });

  it("have a number for everybody, even if there are too many", () => {
    const speakers = Array.from({ length: 100 }, (_, index) => ({
      name: `Guest ${index}`,
    }));
    const next = replaceCaptions(
      { cues: said(0), speakers },
      { cues: said(undefined, 4) },
    );
    expect(by(next.cues)).toEqual([undefined, 99]);
    expect(next.speakers).toBe(speakers);
  });

  it("are the same if nobody is known at all", () => {
    const captions = { cues: said(undefined), words: words(undefined) };
    expect(replaceCaptions({ cues: said(undefined) }, captions)).toEqual(
      captions,
    );
  });

  it("are found among many, whatever their order", () => {
    const cues = said(...Array.from({ length: 20_000 }, (_, i) => i % 2));
    const plain = said(...cues.map(() => undefined)).reverse();
    const next = replaceCaptions({ cues, speakers: NAMES }, { cues: plain });
    expect(by([...next.cues].reverse())).toEqual(by(cues));
  }, 5_000);
});
