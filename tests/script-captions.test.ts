import { describe, expect, it } from "vitest";
import { spokenWords } from "@/lib/caption-words";
import type { Decided } from "@/lib/correct-captions";
import { captionsFromScript, compareWithScript } from "@/lib/script-captions";
import { wordsOf } from "@/lib/sentences";
import { speechChunksToCues, type SpeechChunk } from "@/lib/transcript";
import type { Cue, Project, Word } from "@/lib/types";

/** One word each half second, which takes 0.4 seconds of it. */
const speak = (text: string, speaker?: number): Word[] =>
  text.split(" ").map((word, at) => ({
    text: word,
    start: at / 2,
    end: at / 2 + 0.4,
    ...(speaker !== undefined && { speaker }),
  }));
/** Captions of these words, cut after some of them. */
const captions = (words: Word[], ...sizes: number[]): Cue[] => {
  let from = 0;
  return sizes.map((size, at) => {
    const own = words.slice(from, (from += size));
    return {
      id: `cue-${at}`,
      start: own[0].start,
      end: own[own.length - 1].end,
      text: own.map(({ text }) => text).join(" "),
      ...(own[0].speaker !== undefined && { speaker: own[0].speaker }),
    };
  });
};
const texts = (pieces: readonly { text: string }[] = []) =>
  pieces.map(({ text }) => text);
const times = (pieces: readonly { start: number; end: number }[] = []) =>
  pieces.map(({ start, end }) => [
    Number(start.toFixed(3)),
    Number(end.toFixed(3)),
  ]);

/** What a script says about captions, and what becomes of them. */
function followScript(
  project: Pick<Project, "cues" | "words">,
  script: string,
  decided?: Decided,
) {
  const { correct, ...found } = compareWithScript(project, script);
  return { ...found, ...correct(decided) };
}

const HEARD = "welcome to clip rune today we cut a podcast into clips";
const SCRIPT = "Welcome to ClipRune! Today, we cut a podcast into clips.";

describe("captions in the words of a script", () => {
  it("keep their times, and words that become one share theirs", () => {
    const words = speak(HEARD);
    const cues = captions(words, 5, 3, 3);
    const before = structuredClone({ cues, words });
    const found = followScript({ cues, words }, SCRIPT);
    expect(texts(found.cues)).toEqual([
      "Welcome to ClipRune! Today,",
      "we cut a",
      "podcast into clips.",
    ]);
    expect(times(found.cues)).toEqual(times(cues));
    expect(found.cues.map(({ id }) => id)).toEqual(["cue-0", "cue-1", "cue-2"]);
    // What does not change stays the very same object.
    expect(found.cues[1]).toBe(cues[1]);
    expect(found.words?.slice(1, 4)).toEqual([
      words[1],
      { text: "ClipRune!", start: 1, end: 1.9 },
      { text: "Today,", start: 2, end: 2.4 },
    ]);
    expect(found.words).toHaveLength(10);
    expect(found.differences).toMatchObject([
      {
        key: "clip rune → cliprune",
        said: "clip rune",
        written: "ClipRune",
        same: true,
        count: 1,
        start: 1,
        end: 1.9,
        before: "welcome to",
        after: "today we cut",
      },
    ]);
    // These are "Welcome", "Today," and "clips."
    expect(found.signs).toBe(3);
    expect(found.share).toBe(1);
    expect({ cues, words }).toEqual(before);
  });
  it("get a word that was cut in two, along with its time", () => {
    const words = speak(HEARD);
    const cues = captions(words, 3, 5, 3);
    const project = { cues, words };
    const found = followScript(project, SCRIPT);
    expect(texts(found.cues)).toEqual([
      "Welcome to ClipRune!",
      "Today, we cut a",
      "podcast into clips.",
    ]);
    // The first one stays until the whole word was said.
    expect(times(found.cues)).toEqual([
      [0, 1.9],
      [2, 3.9],
      [4, 5.4],
    ]);
    // Each word lights up when it is said, as before.
    for (const cue of found.cues)
      expect(
        texts(spokenWords(found, cue, wordsOf(cue.text)) ?? []).join(" "),
      ).toBe(cue.text);
  });
  it("are estimated where nobody knows the time of single words", () => {
    const cues = captions(speak(HEARD), 3, 5, 3);
    const found = followScript({ cues }, SCRIPT);
    expect(texts(found.cues)).toEqual([
      "Welcome to ClipRune!",
      "Today, we cut a",
      "podcast into clips.",
    ]);
    // "rune" is 4 of the 15 letters that are said from 1.5 to 3.9.
    const end = Number((1.5 + (2.4 * 4) / 15).toFixed(3));
    expect(times(found.cues)).toEqual([
      [0, end],
      [end, 3.9],
      [4, 5.4],
    ]);
    expect(found).not.toHaveProperty("words");
  });
  it("take the place of others that have nothing left to say", () => {
    const words = speak(HEARD);
    const cues = captions(words, ...words.map(() => 1));
    const found = followScript({ cues, words }, SCRIPT);
    expect(texts(found.cues).slice(0, 4)).toEqual([
      "Welcome",
      "to",
      "ClipRune!",
      "Today,",
    ]);
    expect(found.cues).toHaveLength(10);
    expect(times(found.cues.slice(2, 4))).toEqual([
      [1, 1.9],
      [2, 2.4],
    ]);
    expect(texts(found.words)).toEqual(texts(found.cues));
  });
  it("can have more words than were heard", () => {
    const words = speak("so this waveform shows how loud it is");
    const cues = captions(words, 8);
    const found = followScript(
      { cues, words },
      "So this wave form shows how loud it is.",
    );
    expect(texts(found.cues)).toEqual([
      "So this wave form shows how loud it is.",
    ]);
    expect(found.words?.slice(2, 4)).toEqual([
      { text: "wave", start: 1, end: 1.2 },
      { text: "form", start: 1.2, end: 1.4 },
    ]);
    expect(
      spokenWords(found, found.cues[0], wordsOf(found.cues[0].text)),
    ).toHaveLength(9);
  });
  it("keep their lines, colors of speakers and stressed words", () => {
    const words = speak(HEARD, 1);
    const [first, second] = captions(words, 5, 6);
    const cues: Cue[] = [
      {
        ...first,
        text: "welcome to\nclip rune  today",
        keywords: ["clip", "rune", "today"],
        emoji: "🎬",
      },
      { ...second, keywords: ["podcast"] },
    ];
    const found = followScript({ cues, words }, SCRIPT);
    expect(found.cues[0]).toEqual({
      ...cues[0],
      text: "Welcome to\nClipRune!  Today,",
      keywords: ["cliprune", "today"],
    });
    expect(found.cues[1].keywords).toEqual(["podcast"]);
    expect(found.words?.every(({ speaker }) => speaker === 1)).toBe(true);
    // A line begins with the next word if its first one has gone.
    const split = { ...first, text: "welcome to clip\nrune today" };
    expect(followScript({ cues: [split, second] }, SCRIPT).cues[0].text).toBe(
      "Welcome to ClipRune!\nToday,",
    );
  });
  it("never join what two people say", () => {
    const words = speak(HEARD).map((word, at) => ({
      ...word,
      speaker: at < 3 ? 0 : 1,
    }));
    const cues = captions(words, 3, 5, 3);
    const found = followScript({ cues, words }, SCRIPT);
    expect(texts(found.cues)).toEqual([
      "Welcome to clip",
      "rune Today, we cut a",
      "podcast into clips.",
    ]);
    expect(found.words).toHaveLength(words.length);
    expect(times(found.cues)).toEqual(times(cues));
  });
  it("say what somebody decided about the differences", () => {
    const words = speak(
      "today I teach you how to use clip rune and then I teach you more about clip rune",
    );
    const cues = captions(words, 9, 9);
    const script =
      "Today I show you how to use ClipRune, and then I show you more about ClipRune.";
    const found = followScript({ cues, words }, script);
    expect(texts(found.cues)).toEqual([
      "Today I teach you how to use ClipRune,",
      "and then I teach you more about ClipRune.",
    ]);
    expect(
      found.differences.map(({ said, written, same, start, count }) => [
        `${said} → ${written}`,
        same,
        start,
        count,
      ]),
    ).toEqual([
      ["teach → show", false, 1, 2],
      ["clip rune → ClipRune", true, 3.5, 2],
    ]);
    expect(found.share).toBeCloseTo(16 / 18);
    const [teach, clip] = found.differences.map(({ key }) => key);
    const other = followScript(
      { cues, words },
      script,
      new Map([
        [teach, true],
        [clip, false],
      ]),
    );
    expect(texts(other.cues)).toEqual([
      "Today I show you how to use clip rune,",
      "and then I show you more about clip rune.",
    ]);
    expect(texts(other.words)).toEqual(
      other.cues.flatMap(({ text }) => text.split(" ")),
    );
    // What can be decided stays the same.
    expect(other.differences).toEqual(found.differences);
    // Other words that are left alone still get the signs of the script.
    const heard = captions(speak("so I love it and you do as well"), 9);
    const { signs, cues: signed } = followScript(
      { cues: heard },
      "So I like it, and you do as well.",
    );
    expect(texts(signed)).toEqual(["So I love it, and you do as well."]);
    expect(signs).toBe(3);
  });
  it("are the same everywhere once a word was recognized", () => {
    const words = speak(
      "we made it with clique rune for you. Clique rune is free for everybody",
    );
    const script =
      "We made it with ClipRune for you. ClipRune is free for everybody.";
    // With a capital, it takes more to be a misheard name than without.
    const { differences, cues } = followScript(
      { cues: captions(words, 8, 6), words },
      script,
    );
    expect(
      differences.map(({ key, same, count }) => [key, same, count]),
    ).toEqual([["clique rune → cliprune", true, 2]]);
    expect(texts(cues)).toEqual([
      "We made it with ClipRune for you.",
      "ClipRune is free for everybody.",
    ]);
    const chunks = words.map(({ text, start, end }): SpeechChunk => ({
      text,
      timestamp: [start, end],
    }));
    expect(
      captionsFromScript({ chunks }, script, { duration: 60 })?.corrected,
    ).toBe(2);
  });
  it("end with the video that they are in", () => {
    const words = speak("welcome to clip rune today we cut a long video");
    const chunks = words.map(({ text, start, end }): SpeechChunk => ({
      text: ` ${text}`,
      timestamp: [start, end],
    }));
    const captionsIn = (parts?: Project["parts"]) =>
      captionsFromScript(
        { chunks },
        "Welcome to ClipRune! Today we cut a long video.",
        { parts, duration: 60 },
      )?.cues.map(({ start, end, text }) => [start, end, text]);
    expect(captionsIn()).toEqual([
      [0, 1.9, "Welcome to ClipRune!"],
      [2, 4.9, "Today we cut a long video."],
    ]);
    expect(
      captionsIn([
        { name: "a.mp4", start: 0 },
        { name: "b.mp4", start: 3 },
      ]),
    ).toEqual([
      [0, 1.9, "Welcome to ClipRune!"],
      [2, 2.9, "Today we"],
      [3, 4.9, "cut a long video."],
    ]);
  });
  it("show what is around a difference", () => {
    const words = speak("clip rune is what I use and I do love it all");
    const { differences } = compareWithScript(
      { cues: captions(words, 6, 6), words },
      "ClipRune is what I use, and I do like it all.",
    );
    expect(
      differences.map(({ before, said, after }) => [before, said, after]),
    ).toEqual([
      ["", "Clip rune", "is what I"],
      ["and I do", "love", "it all"],
    ]);
  });
  it("find their words again after somebody has corrected them by hand", () => {
    const words = speak(HEARD);
    const [first, ...rest] = captions(words, 5, 6);
    const cues = [{ ...first, text: "Welcome to ClipRune! Today," }, ...rest];
    const heardIn = (words: Word[]) =>
      texts(spokenWords({ words }, cues[0], wordsOf(cues[0].text)) ?? []);
    expect(heardIn(words)).toEqual(["welcome", "to", "clip rune", "today"]);
    const found = followScript({ cues, words }, SCRIPT);
    expect(found.cues[0]).toBe(cues[0]);
    expect(heardIn(found.words!)).toEqual([
      "Welcome",
      "to",
      "ClipRune!",
      "Today,",
    ]);
  });
  it("do not have to be in order, and can be empty", () => {
    const words = speak(HEARD);
    const [a, b, c] = captions(words, 5, 3, 3);
    const empty = { id: "empty", start: 3.92, end: 3.98, text: " " };
    const found = followScript({ cues: [c, empty, a, b], words }, SCRIPT);
    expect(texts(found.cues)).toEqual([
      "Welcome to ClipRune! Today,",
      "we cut a",
      " ",
      "podcast into clips.",
    ]);
    expect(followScript({ cues: [] }, SCRIPT)).toEqual({
      cues: [],
      differences: [],
      signs: 0,
      share: 0,
    });
  });
  it("stay as they are if nobody read this text", () => {
    const words = speak(HEARD);
    const cues = captions(words, 5, 6);
    const found = followScript(
      { cues, words },
      "The weather is nice, so I go to the park with my dog.",
    );
    expect(found.cues).toEqual(cues);
    expect(found.words).toEqual(words);
    expect(found.differences).toEqual([]);
    expect(found.signs).toBe(0);
    expect(found.share).toBe(0);
  });
});

describe("new captions for a recording that was read from a script", () => {
  const chunksOf = (words: Word[]): SpeechChunk[] =>
    words.map(({ text, start, end, speaker }) => ({
      text,
      timestamp: [start, end],
      ...(speaker !== undefined && { speaker }),
    }));
  const heard =
    "welcome to clip rune it cuts a podcast into short clips and it is free for all of you";
  const script =
    "Welcome to ClipRune! It cuts a podcast into short clips. And it is free for all of you.";

  it("end where the sentences of the script end", () => {
    const words = speak(heard, 2);
    const chunks = chunksOf(words);
    // Without the script, there is nothing to go by but the number of words.
    expect(texts(speechChunksToCues(chunks, 20))).toEqual([
      "welcome to clip rune it cuts",
      "a podcast into short clips and",
      "it is free for all of",
      "you",
    ]);
    const found = captionsFromScript({ chunks, words }, script, {
      duration: 20,
    })!;
    expect(texts(found.cues)).toEqual([
      "Welcome to ClipRune!",
      "It cuts a podcast into short",
      "clips.",
      "And it is free for all",
      "of you.",
    ]);
    expect(found.corrected).toBe(1);
    expect(found.cues.every(({ speaker }) => speaker === 2)).toBe(true);
    expect(found.words).toHaveLength(words.length - 1);
    expect(found.words?.[2]).toEqual({
      text: "ClipRune!",
      start: 1,
      end: 1.9,
      speaker: 2,
    });
    for (const cue of found.cues)
      expect(
        texts(spokenWords(found, cue, wordsOf(cue.text)) ?? []).join(" "),
      ).toBe(cue.text);
  });
  it("work for models that only know when a sentence was said", () => {
    const chunks: SpeechChunk[] = [
      { text: " welcome to clip", timestamp: [0, 2] },
      {
        text: " rune it cuts a podcast into short clips",
        timestamp: [2, null],
      },
      { text: " and it is free for all of you", timestamp: [8, null] },
    ];
    const found = captionsFromScript({ chunks }, script, { duration: 12 })!;
    expect(texts(found.cues)).toEqual([
      "Welcome to ClipRune!",
      "It cuts a podcast",
      "into short clips.",
      "And it is free for all",
      "of you.",
    ]);
    expect(found).not.toHaveProperty("words");
    const all = times(found.cues).flat();
    expect(all).toEqual([...all].sort((a, b) => a - b));
    expect(all[0]).toBe(0);
    expect(all.at(-1)).toBe(12);
    // The first word of the second chunk is said before that one begins now.
    expect(found.cues[0].end).toBeGreaterThan(2);
    expect(found.cues[1].start).toBeCloseTo(found.cues[0].end);
  });
  it("leave everything as it was heard if nobody read the script", () => {
    const words = speak("this is about the weather of today and nothing else");
    expect(
      captionsFromScript({ chunks: chunksOf(words), words }, script, {
        duration: 20,
      }),
    ).toBeNull();
    expect(
      captionsFromScript({ chunks: [] }, script, { duration: 20 }),
    ).toBeNull();
    expect(
      captionsFromScript({ chunks: chunksOf(words), words }, "", {
        duration: 20,
      }),
    ).toBeNull();
  });
  it("keep other words than those in the script", () => {
    const words = speak(heard.replace("cuts", "turns").replace("all", "each"));
    const found = captionsFromScript(
      { chunks: chunksOf(words), words },
      script,
      { duration: 20 },
    )!;
    expect(texts(found.cues).join(" ")).toBe(
      "Welcome to ClipRune! It turns a podcast into short clips. And it is free for each of you.",
    );
    expect(found.corrected).toBe(1);
  });
});
