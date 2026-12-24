import { describe, expect, it } from "vitest";
import {
  inParts,
  isSeenIn,
  leftOf,
  linesOf,
  passagesOf,
  saidIn,
  saidMeanwhile,
  sharedAmong,
  wantedPassages,
  type Said,
} from "../src/lib/translate-captions";
import type { Cue } from "../src/lib/types";

/** Captions right after each other, two seconds each. */
const captions = (...texts: string[]): Cue[] =>
  texts.map((text, at) => ({
    ...{ id: `${at}`, text, start: at * 2, end: at * 2 + 2 },
  }));
const texts = (cues: readonly Cue[]) =>
  passagesOf(cues).map(({ text }) => text);

describe("what a translator gets to see", () => {
  it("is whole sentences", () => {
    const cues = captions(
      ...["The biggest mistake I made", "in my first year was thinking"],
      ...["we needed more money.", "So what did", "we do?", "We sold it all."],
    );
    expect(texts(cues)).toEqual([
      "The biggest mistake I made in my first year was thinking we needed more money.",
      "So what did we do?",
      "We sold it all.",
    ]);
    expect(passagesOf(cues)[1].captions).toEqual([cues[3], cues[4]]);
  });

  it("keeps people and thoughts apart", () => {
    const cues = captions("I think that", "no, wait", "and so on", "it is.");
    cues[1].speaker = 1;
    cues[2] = { ...cues[2], start: 5.7, end: 6 };
    expect(texts(cues)).toEqual([
      ...["I think that", "no, wait", "and so on it is."],
    ]);
    // A silence of 0.8 seconds is a new thought.
    cues[1] = { ...cues[1], speaker: undefined, end: 4 };
    expect(texts(cues)).toEqual(["I think that no, wait", "and so on it is."]);
  });

  it("does not wait forever for the end of a sentence", () => {
    const long = Array.from({ length: 24 }, () => "one two three four five");
    const ends = ["The end.", "Yes.", "Really."];
    const passages = passagesOf(captions(...long, ...ends));
    expect(passages.map(({ captions }) => captions.length)).toEqual([
      8, 8, 8, 1, 1, 1,
    ]);
  });

  it("goes by short silences where captions have no signs", () => {
    const cues = captions("so this is", "what we did", "and then", "it worked");
    cues[1].end = 3.5;
    expect(texts(cues)).toEqual([
      "so this is what we did",
      "and then it worked",
    ]);
    const all = Array.from({ length: 10 }, () => "one two three four five");
    expect(
      passagesOf(captions(...all)).map(({ captions }) => captions.length),
    ).toEqual([4, 4, 2]);
  });

  it("joins them like people write in that language", () => {
    expect(texts(captions("これは", "間違いです。"))).toEqual([
      "これは間違いです。",
    ]);
    expect(texts(captions("Two\nlines", " and  more."))).toEqual([
      "Two lines and more.",
    ]);
  });

  it("leaves out captions that say nothing, whatever order they have", () => {
    const cues = captions("First.", " ", "Last.").reverse();
    expect(texts(cues)).toEqual(["First.", "Last."]);
  });
});

describe("which passages somebody wants", () => {
  const cues = captions("One", "two.", "Three.", "Four", "five.", "Six.");

  it("is every one with a caption that needs it, and clips come first", () => {
    const wanted = (ids: string, clips = [{ start: 6, end: 8 }]) =>
      wantedPassages(cues, clips, ({ id }) => ids.includes(id)).map(
        ({ text }) => text,
      );
    expect(wanted("012345")).toEqual([
      "Four five.",
      "One two.",
      "Three.",
      "Six.",
    ]);
    // A sentence is one thing, even if only a part of it is missing.
    expect(wanted("15")).toEqual(["One two.", "Six."]);
    expect(wanted("")).toEqual([]);
    expect(wanted("05", [])).toEqual(["One two.", "Six."]);
  });

  it("counts what is seen for more than a moment", () => {
    const isSeen = isSeenIn([
      { start: 3.7, end: 6 },
      { start: 10, end: 10.21 },
    ]);
    expect(cues.map(isSeen)).toEqual([false, true, true, false, false, true]);
    expect(isSeenIn([{ start: 3.9, end: 6 }])(cues[1])).toBe(false);
    expect(isSeenIn([])(cues[0])).toBe(false);
    // Half of a short one is enough.
    expect(isSeenIn([{ start: 0, end: 5 }])({ start: 4.9, end: 5.05 })).toBe(
      true,
    );
  });

  it("divides them into parts that others can take at once", () => {
    const passages = passagesOf(cues);
    const sizes = (letters: number) =>
      inParts(passages, letters).map((part) => part.map(({ text }) => text));
    // "One two." and "Three." with a new line each.
    expect(sizes(16)).toEqual([
      ["One two.", "Three."],
      ["Four five.", "Six."],
    ]);
    expect(sizes(15)).toEqual([
      ["One two."],
      ["Three."],
      ["Four five."],
      ["Six."],
    ]);
    expect(sizes(1_000)).toHaveLength(1);
    // One that is too long goes alone, or nothing ever would.
    expect(sizes(3)).toHaveLength(4);
    expect(inParts([], 10)).toEqual([]);
  });

  it("knows what can be said in another language, and what is left of it", () => {
    const [one, two, three, four, five, six] = cues;
    const note = { id: "note", text: "♪ 100 %", start: 12, end: 14 };
    const project = {
      cues: [...cues, note],
      clips: [{ id: "a", title: "A", start: 0, end: 10 }],
    };
    const lines = ({ passages }: Pick<Said, "passages">) =>
      passages.map(({ text }) => text);
    const said = saidIn(project, { onlyClips: true });
    expect(lines(said)).toEqual(["One two.", "Three.", "Four five."]);
    expect(said.captions).toEqual([one, two, three, four, five]);
    // Numbers and notes are the same in every language.
    expect(said.count).toEqual({ all: 6, inClips: 5 });
    const all = saidIn(project, { onlyClips: false });
    expect(lines(all)).toEqual([...lines(said), "Six."]);
    expect(all.captions).toEqual(cues);
    expect(all.count).toEqual(said.count);

    // A sentence goes on after the end of a clip, where nobody needs it.
    const short = saidIn(
      { ...project, clips: [{ ...project.clips[0], end: 2 }] },
      { onlyClips: true },
    );
    expect(lines(short)).toEqual(["One two."]);
    expect(short.captions).toEqual([one]);
    expect(leftOf(short, (cue) => cue !== one)).toEqual({
      ...{ passages: [], captions: [] },
    });
    const left = leftOf(all, (cue) => cue === two || cue === six);
    expect(lines(left)).toEqual(["One two.", "Six."]);
    expect(left.captions).toEqual([two, six]);

    // Clips in which nobody talks do not mean that nothing is wanted.
    const silent = { ...project.clips[0], start: 20, end: 30 };
    const every = saidIn({ ...project, clips: [silent] }, { onlyClips: true });
    expect(every.captions).toEqual(cues);
    expect(every.count.inClips).toBe(0);
  });
});

describe("what captions get back", () => {
  it("is their share of each passage", () => {
    const passages = passagesOf(
      captions("The biggest mistake", "was the money.", "Why?"),
    );
    expect([
      ...sharedAmong(
        passages,
        ["El mayor error fue el dinero.", "¿Por qué?"],
        "Spanish",
      ),
    ]).toEqual([
      ["0", "El mayor error"],
      ["1", "fue el dinero."],
      ["2", "¿Por qué?"],
    ]);
  });

  it("is only what is there already", () => {
    const passages = passagesOf(captions("One.", "Two.", "Three."));
    expect([...sharedAmong(passages, ["Uno.", " "], "Spanish")]).toEqual([
      ["0", "Uno."],
    ]);
  });

  it("reads lines, however they were pasted", () => {
    expect(linesOf("Uno.\r\n\r\n  Dos. \nTres.\r")).toEqual([
      ...["Uno.", "Dos.", "Tres."],
    ]);
    expect(linesOf(" \n ")).toEqual([]);
  });
});

describe("a subtitle file in another language", () => {
  const at = (start: number, end: number, text: string): Cue => ({
    ...{ id: `${start}`, start, end, text },
  });
  const own = [
    at(0, 2, "The biggest mistake"),
    at(2, 4, "was the money."),
    at(4, 6, "Why?"),
    at(6, 8, "Because."),
  ];
  const said = (...others: Cue[]) =>
    Object.fromEntries(saidMeanwhile(own, others, "Spanish"));

  it("says the same at the same time", () => {
    expect(
      said(
        at(0, 2, "El mayor error"),
        at(2, 4, "fue el dinero."),
        at(6, 8, "Porque."),
      ),
    ).toEqual({ 0: "El mayor error", 2: "fue el dinero.", 6: "Porque." });
  });

  it("may have been divided in another way", () => {
    // One for two of ours…
    expect(
      said(at(0, 4, "El mayor error fue el dinero."), at(4, 6, "¿Por qué?")),
    ).toEqual({ 0: "El mayor error", 2: "fue el dinero.", 4: "¿Por qué?" });
    // …and two for one of ours.
    expect(said(at(4, 5, "¿Por"), at(5, 6, "qué?"))).toEqual({
      4: "¿Por qué?",
    });
  });

  it("can be a little early or late", () => {
    expect(
      said(at(0.4, 2.4, "El mayor error"), at(2.4, 4.4, "fue el dinero.")),
    ).toEqual({ 0: "El mayor error", 2: "fue el dinero." });
  });

  it("does not have to say everything, or in the right order", () => {
    expect(said()).toEqual({});
    expect(said(at(20, 22, "Más tarde"))).toEqual({});
    expect(said(at(3.5, 4.4, "¿Eh?"))).toEqual({ 2: "¿Eh?" });
    expect(said(at(6, 8, "Porque."), at(0, 2, "El mayor error"))).toEqual({
      ...{ 0: "El mayor error", 6: "Porque." },
    });
    expect(
      Object.fromEntries(
        saidMeanwhile(
          own.toReversed(),
          [at(0, 2, "El mayor error"), at(6, 8, "Porque.")],
          "Spanish",
        ),
      ),
    ).toEqual({ 0: "El mayor error", 6: "Porque." });
    expect(said(at(0, 2, " "))).toEqual({});
  });

  it("goes through long ones quickly", () => {
    const many = (text: string) =>
      Array.from({ length: 20_000 }, (_, index) => at(index, index + 1, text));
    const began = performance.now();
    expect(saidMeanwhile(many("One"), many("Uno"), "Spanish").size).toBe(
      20_000,
    );
    expect(performance.now() - began).toBeLessThan(4_000);
  });
});
