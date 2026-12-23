import { describe, expect, it } from "vitest";
import { compareWithNames, withNames } from "@/lib/name-captions";
import type { KnownNames } from "@/lib/names";
import { findMore, noticeCorrection } from "@/lib/noticed-correction";
import type { Cue, Word } from "@/lib/types";

/** One word each half second, which takes 0.4 seconds of it. */
const speak = (text: string): Word[] =>
  text.split(" ").map((word, at) => ({
    text: word,
    start: at / 2,
    end: at / 2 + 0.4,
  }));
/** Captions of six words, or shorter ones where a sentence ends. */
function captions(words: Word[]): Cue[] {
  const cues: Cue[] = [];
  let size = 6;
  for (const { text, start, end } of words) {
    const last = cues.at(-1);
    if (last && size < 6 && !last.text.endsWith(".")) {
      last.text += ` ${text}`;
      last.end = end;
      size++;
    } else {
      cues.push({ id: `cue-${cues.length}`, start, end, text });
      size = 1;
    }
  }
  return cues;
}
const texts = (pieces: readonly { text: string }[] = []) =>
  pieces.map(({ text }) => text);
const NAMES: KnownNames = {
  names: ["ClipRune", "Claude"],
  spellings: [{ said: "win", name: "Nguyen", isName: true }],
};

describe("captions with names", () => {
  it("get those that are in them for sure, at the same time as before", () => {
    const words = speak(
      "today I show you why I love clip room. Clip Room makes clips on the cloud",
    );
    const cues = captions(words);
    expect(texts(cues)).toEqual([
      "today I show you why I",
      "love clip room.",
      "Clip Room makes clips on the",
      "cloud",
    ]);
    const before = structuredClone({ cues, words });
    const found = withNames({ cues, words }, NAMES);
    expect({ cues, words }).toEqual(before);
    expect(texts(found.captions.cues)).toEqual([
      "today I show you why I",
      "love ClipRune.",
      "ClipRune makes clips on the",
      "cloud",
    ]);
    expect(found.captions.cues.map(({ start, end }) => [start, end])).toEqual(
      cues.map(({ start, end }) => [start, end]),
    );
    expect(found.captions.words?.slice(6, 9)).toEqual([
      { text: "love", start: 3, end: 3.4 },
      { text: "ClipRune.", start: 3.5, end: 4.4 },
      { text: "ClipRune", start: 4.5, end: 5.4 },
    ]);
    // Whether the cloud is Claude is for somebody else to decide.
    expect(found).toMatchObject({ names: ["ClipRune"], corrected: 2, open: 1 });
  });

  it("are counted once each, however they were heard", () => {
    const words = speak("clip rune, klip rune and super base");
    const known = { names: ["ClipRune", "Supabase"], spellings: [] };
    const found = withNames({ cues: captions(words), words }, known);
    expect(found).toMatchObject({ names: ["ClipRune"], corrected: 2, open: 1 });
    expect(texts(found.captions.cues)).toEqual([
      "ClipRune, ClipRune and super",
      "base",
    ]);
  });

  it("ask about ordinary words, even if one of them was a name before", () => {
    const words = speak(
      "mister win has a win in the cloud and Jemini rocks. Jemini is right",
    );
    const known: KnownNames = {
      names: ["Nguyen", "Claude", "Gemini"],
      spellings: [
        { said: "win", name: "Nguyen", isName: true },
        { said: "cloud", name: "Claude", isName: true },
        { said: "jemini", name: "Gemini", isName: true },
      ],
    };
    const { captions: found, ...rest } = withNames(
      { cues: captions(words), words },
      known,
    );
    // Nobody writes this with a capital unless it is a name.
    expect(rest).toEqual({ names: ["Gemini"], corrected: 2, open: 2 });
    expect(texts(found.words).join(" ")).toBe(
      "mister win has a win in the cloud and Gemini rocks. Gemini is right",
    );
    // Once somebody looks at them, they are ticked already.
    const { differences } = compareWithNames(found, known);
    expect(
      differences.map(({ key, same, isWord, count }) => ({
        ...{ key, same, isWord, count },
      })),
    ).toEqual([
      { key: "win → nguyen", same: true, isWord: true, count: 2 },
      { key: "cloud → claude", same: true, isWord: true, count: 1 },
    ]);
  });

  it("stay the same objects when there is nothing to correct", () => {
    const words = speak("ClipRune is free");
    const own = { cues: captions(words), words };
    expect(withNames(own, NAMES)).toEqual({
      captions: own,
      names: [],
      corrected: 0,
      open: 0,
    });
    expect(withNames(own, NAMES).captions).toBe(own);
    expect(withNames(own, { names: [], spellings: [] }).captions).toBe(own);
  });

  it("do not ask again what somebody has answered", () => {
    const words = speak("on the cloud and in the cloud");
    const project = { cues: captions(words), words };
    const answer = { said: "cloud", name: "Claude", isName: false };
    const known = { names: ["Claude"], spellings: [answer] };
    expect(withNames(project, known)).toMatchObject({ corrected: 0, open: 0 });
    const { differences, correct } = compareWithNames(project, known);
    expect(differences).toMatchObject([
      {
        key: "cloud → claude",
        said: "cloud",
        written: "Claude",
        name: "Claude",
        same: false,
        isKnown: true,
        count: 2,
        start: 1,
        end: 1.4,
        before: "on the",
        after: "and in the",
      },
    ]);
    // Until they change their mind.
    const decided = new Map([[differences[0].key, true]]);
    expect(texts(correct(decided).cues)).toEqual([
      "on the Claude and in the",
      "Claude",
    ]);
  });
});

describe("a correction made by hand", () => {
  it.each([
    [
      "we use clip room today",
      "we use ClipRune today",
      "clip room",
      "ClipRune",
    ],
    [
      "cooper netties, right?",
      "Kubernetes, right?",
      "cooper netties",
      "Kubernetes",
    ],
    ["ask mister win about it", "ask mister Nguyen about it", "win", "Nguyen"],
    ["anna kowalski", "Anna Kowalski", "anna kowalski", "Anna Kowalski"],
    ["it is on youtube", "it is on YouTube!", "youtube", "YouTube"],
    ["my sequel is a database", "MySQL is a database", "my sequel", "MySQL"],
    ["the web 3 thing", "the Web3 thing", "web 3", "Web3"],
    ["about next js", "about Next.js", "next js", "Next.js"],
    ["Jemini rocks", "GEMINI rocks", "Jemini", "GEMINI"],
  ])("“%s” to “%s” is about a name", (before, after, said, name) => {
    expect(noticeCorrection(before, after)).toEqual({
      said,
      name,
      isTerm: true,
    });
  });
  it("can be about any other word that sounds the same", () => {
    // In this video it is a name, and in the next one it may be a word.
    expect(noticeCorrection("it is on notion.", "it is on Notion!")).toEqual({
      said: "notion",
      name: "Notion",
      isTerm: false,
    });
    // With a capital on both, this can be a name or not.
    expect(noticeCorrection("Clawed is good", "Claude is good")).toMatchObject({
      isTerm: false,
    });
    expect(noticeCorrection("my web site", "my website")).toMatchObject({
      said: "web site",
      name: "website",
    });
    expect(
      noticeCorrection("it will effect everybody", "it will affect everybody"),
    ).toEqual({
      said: "effect",
      name: "affect",
      isTerm: false,
    });
  });
  it.each([
    ["the signs", "hello there everybody", "Hello there, everybody!"],
    ["everyday words", "it is over there now", "it is over their now"],
    [
      "small words that are names elsewhere",
      "it has been here",
      "it has Ben here",
    ],
    ["a wording", "this is a big thing", "this is a huge thing"],
    ["somebody else", "ask my friend about it", "ask Kowalski about it"],
    ["more words", "we cut videos", "we cut long videos"],
    ["fewer words", "we cut um videos", "we cut videos"],
    ["nothing", "we cut videos", "we cut videos"],
    ["all of it", "we cut videos", ""],
    [
      "a whole sentence",
      "clip room is a very good tool",
      "ClipRune makes the best clips ever",
    ],
    ["the day", "see you on Sunday", "see you on Monday"],
    ["the number", "we have 15 clips", "we have 50 clips"],
    ["where a sentence begins", "then today is fine", "Then today is fine"],
  ])("is something else when it changes %s", (_, before, after) => {
    expect(noticeCorrection(before, after)).toBeUndefined();
  });

  it("can be made everywhere else", () => {
    const words = speak(
      "the clique room is new. In clip room and in clip run you cut clips",
    );
    const cues = captions(words);
    const noticed = noticeCorrection(cues[0].text, "the ClipRune is new.")!;
    expect(noticed).toMatchObject({ said: "clique room", name: "ClipRune" });
    cues[0] = { ...cues[0], text: "the ClipRune is new." };
    // Only the caption knows about it so far, not the words behind it.
    const { count, correct } = findMore({ cues, words }, noticed);
    expect(count).toBe(2);
    const corrected = correct();
    expect(texts(corrected.cues)).toEqual([
      "the ClipRune is new.",
      "In ClipRune and in ClipRune",
      "you cut clips",
    ]);
    expect(texts(corrected.words).join(" ")).toBe(
      "the ClipRune is new. In ClipRune and in ClipRune you cut clips",
    );
  });
});
