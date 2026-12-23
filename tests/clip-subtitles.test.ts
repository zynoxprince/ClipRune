import { describe, expect, it } from "vitest";
import { captionGroup, captionWords } from "../src/lib/caption-words";
import { clipCues, serializeClipSubtitles } from "../src/lib/clip-subtitles";
import { outputDuration } from "../src/lib/cuts";
import { readSubtitles, serializeSubtitles } from "../src/lib/transcript";
import type { Clip, Cue, Word } from "../src/lib/types";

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
