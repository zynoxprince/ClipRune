import { describe, expect, it } from "vitest";
import { captionGroup, captionWords } from "../src/lib/caption-words";
import {
  clipCues,
  clipLanguages,
  fileLanguage,
  serializeClipSubtitles,
} from "../src/lib/clip-subtitles";
import { outputDuration } from "../src/lib/cuts";
import { readSubtitles, serializeSubtitles } from "../src/lib/transcript";
import type {
  CaptionLanguage,
  Clip,
  Cue,
  Project,
  Word,
} from "../src/lib/types";

const say = (text: string, from: number, step = 0.5): Word[] =>
  text.split(" ").map((word, index) => ({
    text: word,
    start: from + index * step,
    end: from + index * step + step * 0.8,
  }));
const cue = (id: string, start: number, end: number, text: string): Cue => ({
  id,
  start,
  end,
  text,
});
const clip = (changes: Partial<Clip> = {}): Clip => ({
  id: "clip",
  title: "Clip",
  start: 10,
  end: 20,
  ...changes,
});

describe("subtitles for tightened clips", () => {
  const cues = [
    cue("before", 8, 11, "Said before we start"),
    cue("um", 11, 13, "Um, so here we go"),
    cue("later", 16, 18, "After the pause"),
    cue("outside", 25, 27, "Not in this clip"),
  ];
  const words = say("Um, so here we go", 11, 0.4);

  it("writes exactly the same file as before when nothing was cut", () => {
    for (const vtt of [false, true])
      for (const cuts of [undefined, [], [{ start: 1, end: 5, kind: "pause" }]])
        expect(
          serializeClipSubtitles(
            { cues, words },
            clip({ cuts: cuts as Clip["cuts"] }),
            vtt,
          ),
        ).toBe(serializeSubtitles(cues, 10, 20, vtt));
  });

  it("follows the shortened video and drops words nobody hears", () => {
    const tightened = clip({
      cuts: [
        { start: 11, end: 11.38, kind: "filler" },
        { start: 13.1, end: 15.9, kind: "pause" },
      ],
    });
    const result = clipCues({ cues, words }, tightened);
    expect(result.map((entry) => entry.text)).toEqual([
      "Said before we start",
      "So here we go",
      "After the pause",
    ]);
    // 0.38 s and 2.8 s are gone before the last caption, which began 6 s in.
    expect(result[2].start).toBeCloseTo(6 - 0.38 - 2.8, 6);
    expect(result[2].end).toBeCloseTo(8 - 0.38 - 2.8, 6);
    const file = serializeClipSubtitles({ cues, words }, tightened);
    const reread = readSubtitles(file, outputDuration(tightened)).cues;
    expect(reread.map((entry) => entry.text)).toEqual(
      result.map((entry) => entry.text),
    );
    expect(reread.at(-1)!.end).toBeLessThanOrEqual(outputDuration(tightened));
  });

  it("has stars for what nobody gets to hear, with cuts or without", () => {
    const secret = { cues, words, bleepList: ["here"] };
    const texts = (project: Parameters<typeof clipCues>[0], of = clip()) =>
      readSubtitles(serializeClipSubtitles(project, of)).cues.map(
        ({ text }) => text,
      );
    expect(texts(secret)).toEqual([
      "Said before we start",
      "Um, so **** we go",
      "After the pause",
    ]);
    const cuts: Clip["cuts"] = [{ start: 11, end: 11.38, kind: "filler" }];
    expect(texts(secret, clip({ cuts }))[1]).toBe("So **** we go");
    // One clip can have what the others leave out, and the other way around.
    const appearance: Clip["appearance"] = { bleepList: [] };
    expect(texts(secret, clip({ appearance }))[1]).toBe("Um, so here we go");
    expect(
      texts({ cues, words }, clip({ appearance: { bleepList: ["pause"] } })),
    ).toContain("After the *****");
    const vtt = serializeClipSubtitles(secret, clip(), true);
    expect(vtt).toContain("so **** we go");
  });

  it("leaves out captions whose footage was removed completely", () => {
    const result = clipCues(
      { cues, words },
      clip({ cuts: [{ start: 10.9, end: 15.5, kind: "manual" }] }),
    );
    expect(result.map((entry) => entry.id)).toEqual(["before", "later"]);
    expect(result[1].start).toBeCloseTo(6 - 4.6, 6);
  });

  it("keeps speakers and other caption details", () => {
    const [entry] = clipCues(
      { cues: [{ ...cues[2], speaker: 1, keywords: ["pause"] }] },
      clip({ cuts: [{ start: 12, end: 13, kind: "manual" }] }),
    );
    expect(entry).toMatchObject({ speaker: 1, keywords: ["pause"], start: 5 });
  });
});

describe("caption words after cuts", () => {
  const line = cue("line", 0, 2, "um this uh really works");
  const words = say("um this uh really works", 0, 0.4);
  it("keeps the words and exact timing when there are no cuts", () => {
    expect(captionWords({ words }, line)).toEqual({
      tokens: ["um", "this", "uh", "really", "works"],
      said: ["um", "this", "uh", "really", "works"],
      timings: words.map((word) => [word.start, word.end]),
      trimmed: false,
    });
  });
  it("removes exactly the words whose audio is gone", () => {
    const result = captionWords({ words }, line, [
      { start: 0, end: 0.38, kind: "filler" },
      { start: 0.78, end: 1.18, kind: "filler" },
    ]);
    expect(result.tokens).toEqual(["this", "really", "works"]);
    expect(result.timings).toEqual([
      [words[1].start, words[1].end],
      [words[3].start, words[3].end],
      [words[4].start, words[4].end],
    ]);
  });
  it("never hides a real word by estimated timing alone", () => {
    // The caption was edited, so words no longer line up one to one.
    const edited = { ...line, text: "um this really does work" };
    const result = captionWords({ words }, edited, [
      { start: 0, end: 0.38, kind: "filler" },
      { start: 0.8, end: 1.2, kind: "pause" },
    ]);
    expect(result.tokens).toEqual(["this", "really", "does", "work"]);
    // Rewritten to another length there is no word timing left at all.
    const rewritten = { ...line, text: "um this really does work every time" };
    expect(
      captionWords({ words }, rewritten, [
        { start: 0, end: 0.38, kind: "filler" },
        { start: 0.8, end: 1.2, kind: "pause" },
      ]).tokens,
    ).toEqual(["this", "really", "does", "work", "every", "time"]);
  });
  it("restores the sentence capital after removing its first word", () => {
    const opener = cue("opener", 0, 2, "Um, this really really works");
    expect(
      captionWords({ words }, opener, [{ start: 0, end: 0.38, kind: "filler" }])
        .tokens,
    ).toEqual(["This", "really", "really", "works"]);
  });
});

describe("captions in short bursts", () => {
  const tokens = "one two three four five six seven".split(" ");
  const span = { start: 10, end: 17 };
  it("balances bursts so no word is stranded", () => {
    const shown = tokens.map(
      (_, active) =>
        captionGroup({ tokens, timings: null }, span, active, 3).tokens,
    );
    expect(shown[0]).toEqual(["one", "two", "three"]);
    expect(shown[3]).toEqual(["four", "five"]);
    expect(shown[6]).toEqual(["six", "seven"]);
    // Whatever the limit, every word is on screen exactly while it is spoken.
    for (let limit = 1; limit <= 8; limit++)
      tokens.forEach((token, active) => {
        const group = captionGroup(
          { tokens, timings: null },
          span,
          active,
          limit,
        );
        expect(group.tokens[active - group.from]).toBe(token);
        expect(group.tokens.length).toBeLessThanOrEqual(limit);
      });
  });
  it("reports when each burst appears, for its entrance", () => {
    const words = { tokens, timings: null };
    expect(captionGroup(words, span, 0, 3).start).toBe(10);
    expect(captionGroup(words, span, 4, 3).start).toBeCloseTo(13);
    expect(captionGroup(words, span, 4, 0)).toEqual({
      tokens,
      from: 0,
      start: 10,
    });
  });
});

describe("subtitles for a faster clip", () => {
  it("follow it, with and without cuts", () => {
    const project = {
      cues: [cue("a", 10, 12, "Hello there"), cue("b", 15, 17.5, "Goodbye")],
    };
    const fast = clip({ start: 10, end: 20, speed: 1.25 });
    expect(clipCues(project, fast)).toMatchObject([
      { start: 0, end: 1.6 },
      { start: 4, end: 6 },
    ]);
    const srt = serializeClipSubtitles(project, fast);
    expect(srt).toContain("00:00:00,000 --> 00:00:01,600\nHello there");
    expect(srt).toContain("00:00:04,000 --> 00:00:06,000\nGoodbye");
    const cuts = [{ start: 12.5, end: 15, kind: "manual" as const }];
    expect(serializeClipSubtitles(project, { ...fast, cuts })).toContain(
      "00:00:02,000 --> 00:00:04,000\nGoodbye",
    );
  });
});

describe("subtitles in other languages", () => {
  const project = {
    cues: [
      {
        ...cue("a", 10, 12, "Um, so here we go"),
        translated: { Spanish: "Pues aquí vamos", French: "Alors on y va" },
      },
      cue("b", 12, 14, "Only in English"),
    ],
    words: say("Um, so here we go", 10, 0.4),
  };
  const textsIn = (file: string) =>
    file
      .trim()
      .split("\n\n")
      .map((entry) => entry.split("\n").slice(2));

  it("say what is seen in the video", () => {
    const file = (changes: Partial<Project>) =>
      textsIn(serializeClipSubtitles({ ...project, ...changes }, clip()));
    expect(file({})).toEqual([["Um, so here we go"], ["Only in English"]]);
    expect(file({ captionSecond: "Spanish" })).toEqual([
      ["Um, so here we go", "Pues aquí vamos"],
      ["Only in English"],
    ]);
    expect(
      file({ captionLanguage: "Spanish", captionSecond: "original" }),
    ).toEqual([["Pues aquí vamos", "Um, so here we go"], ["Only in English"]]);
    expect(file({ captionLanguage: "French" })).toEqual([
      ["Alors on y va"],
      ["Only in English"],
    ]);
  });

  it("go by a clip's own settings", () => {
    const own = clip({ appearance: { captionSecond: "French" } });
    expect(textsIn(serializeClipSubtitles(project, own))[0]).toEqual([
      ...["Um, so here we go", "Alors on y va"],
    ]);
    expect(
      clipCues(project, clip({ appearance: { captionLanguage: "Spanish" } })),
    ).toMatchObject([
      { text: "Pues aquí vamos", start: 0, end: 2 },
      { text: "Only in English", start: 2, end: 4 },
    ]);
    // Everything that reads the words of a clip only wants the large ones.
    expect(clipCues(project, own)[0].text).toBe("Um, so here we go");
  });

  it("can be in any one language, whatever is seen", () => {
    const both = { ...project, captionSecond: "Spanish" as const };
    const file = (language: CaptionLanguage) =>
      textsIn(serializeClipSubtitles(both, clip(), true, language).slice(6));
    expect(file("original")).toEqual([
      ...[["Um, so here we go"], ["Only in English"]],
    ]);
    expect(file("Spanish")).toEqual([["Pues aquí vamos"], ["Only in English"]]);
    expect(file("French")).toEqual([["Alors on y va"], ["Only in English"]]);
    expect(file("German")).toEqual(file("original"));
  });

  it("are offered in every language that a clip has", () => {
    expect(clipLanguages(project, clip())).toEqual([
      ...["original", "French", "Spanish"],
    ]);
    // Nobody has to choose where there is only one.
    expect(clipLanguages(project, clip({ start: 12 }))).toEqual([]);
    expect(clipLanguages({ cues: [project.cues[1]] }, clip())).toEqual([]);
  });

  it("have names that tell them apart", () => {
    const said = (text: string, translated: Cue["translated"]) => ({
      cues: [{ ...cue("a", 0, 2, text), translated }],
    });
    const english = "This is what we have been talking about with all of you";
    const talk = said(english, { Spanish: "Hola" });
    expect(fileLanguage(talk, "Spanish")).toBe("es");
    expect(fileLanguage(talk, "Chinese (Traditional)")).toBe("zh-Hant");
    expect(fileLanguage(talk, "original")).toBe("en");
    // Two files with the same name would be one.
    expect(fileLanguage(said(english, { English: "Hi" }), "original")).toBe(
      "original",
    );
    expect(fileLanguage(said("Hmm", undefined), "original")).toBe("original");
    // A title in English has files of its own.
    const clips = [clip({ translated: { English: { headline: "Hi" } } })];
    expect(fileLanguage({ ...talk, clips }, "original")).toBe("original");
  });

  it("keep all of a translation where only words of the original are cut", () => {
    const cuts = [{ start: 10, end: 10.35, kind: "filler" as const }];
    expect(
      textsIn(
        serializeClipSubtitles(
          { ...project, captionSecond: "Spanish" },
          clip({ cuts }),
        ),
      )[0],
    ).toEqual(["So here we go", "Pues aquí vamos"]);
  });

  it("have stars in both languages, for whatever a list has", () => {
    const list = { ...project, bleepList: ["vamos", "here"] };
    expect(
      textsIn(
        serializeClipSubtitles({ ...list, captionSecond: "Spanish" }, clip()),
      )[0],
    ).toEqual(["Um, so **** we go", "Pues aquí *****"]);
  });
});
