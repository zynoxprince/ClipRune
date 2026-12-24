import { describe, expect, it } from "vitest";
import { hiddenIn } from "@/lib/bleep-times";
import { hasHindiLetters } from "@/lib/hindi";
import {
  inLatin,
  latinCaptions,
  latinClip,
  latinScript,
  latinSpeech,
} from "@/lib/latin-captions";
import { projectSchema } from "@/lib/project-schema";
import { compareWithScript } from "@/lib/script-captions";
import { wordsOf } from "@/lib/sentences";
import { createProject, type Clip, type Cue, type Project } from "@/lib/types";
import { wordTimes } from "@/lib/word-times";
import { caption, spoken } from "./helpers/said";

const all = { start: 0, end: 600 };
/** Captions of a few words each, one after the other. */
function captions(...texts: string[]) {
  let start = 0;
  return texts.map((text) => {
    const cue = caption(text, start);
    start += text.split(" ").length / 2;
    return cue;
  });
}
const texts = ({ cues }: { cues: readonly Cue[] }) =>
  cues.map(({ text }) => text);
const written = (...lines: string[]) =>
  texts(latinCaptions({ cues: captions(...lines) }));

const TALK = [
  "नमस्ते दोस्तों, स्वागत है आपका।",
  "क्या आपको पता है कि",
  "न्यूयॉर्क में ५० लाख लोग रहते हैं?",
  "वीडियो को लाइक करो!",
];
function project(changes: Partial<Project> = {}): Project {
  return {
    ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
    cues: captions(...TALK),
    words: spoken(TALK.join(" ")),
    ...changes,
  };
}

describe("captions with Latin letters", () => {
  it("begin sentences with a capital, wherever captions begin", () => {
    expect(written(...TALK)).toEqual([
      "Namaste doston, swagat hai aapka.",
      "Kya aapko pata hai ki",
      "New York mein 50 lakh log rehte hain?",
      "Video ko like karo!",
    ]);
    expect(
      written("हाँ। “वो आया था।” (सच में?) ये देखो।", "5 मिनट में।"),
    ).toEqual([
      "Haan. “Wo aaya tha.” (Sach mein?) Ye dekho.",
      "5 minute mein.",
    ]);
  });

  it("have no capitals where nobody says what a sentence is", () => {
    expect(written("नमस्ते दोस्तों", "आज हम बात", "करेंगे धातु की")).toEqual([
      "namaste doston",
      "aaj hum baat",
      "karenge dhatu ki",
    ]);
  });

  it("go on after three dots, but not when somebody else begins", () => {
    expect(written("रुको...", "फिर क्या हुआ?", "पता नहीं… शायद।")).toEqual([
      "Ruko...",
      "phir kya hua?",
      "Pata nahi… shayad.",
    ]);
    const [first, second, third] = captions("मैं कहता", "हाँ बोलो।", "ठीक है।");
    const cues = [
      { ...first, speaker: 0 },
      { ...second, speaker: 1 },
      { ...third, speaker: 1 },
    ];
    expect(latinCaptions({ cues }).cues).toEqual([
      { ...cues[0], text: "Main kehta" },
      { ...cues[1], text: "Haan bolo." },
      { ...cues[2], text: "Theek hai." },
    ]);
  });

  it("leave alone what is not in Hindi", () => {
    const cues = captions(
      "so, what now?",
      "ये देखो।",
      "and this। too",
      "GST है।",
    );
    const next = latinCaptions({ cues }).cues;
    expect(next[0]).toBe(cues[0]);
    expect(texts({ cues: next })).toEqual([
      "so, what now?",
      "Ye dekho.",
      "And this. Too",
      "GST hai.",
    ]);
    const bengali = captions("আমি বাংলায় বলি।", "ঠিক আছে।");
    expect(latinCaptions({ cues: bengali }).cues).toEqual(bengali);
  });

  it("highlight the same words", () => {
    const [cue] = captions("न्यूयॉर्क में बहुत मज़ा आया।");
    const { cues } = latinCaptions({
      cues: [{ ...cue, keywords: ["न्यूयॉर्क", "मज़ा"], emoji: "🎉" }],
    });
    expect(cues).toEqual([
      {
        ...cue,
        text: "New York mein bahut maza aaya.",
        keywords: ["new", "york", "maza"],
        emoji: "🎉",
      },
    ]);
  });

  it("know when every word is said, as before", () => {
    const before = project();
    const after = { ...before, ...inLatin(before) };
    for (const [at, cue] of before.cues.entries()) {
      const next = after.cues[at];
      const [then, now] = [
        wordTimes(before, cue, wordsOf(cue.text))!,
        wordTimes(after, next, wordsOf(next.text))!,
      ];
      expect(then).toHaveLength(wordsOf(cue.text).length);
      // "New York" is one word in Hindi, and two in the time of that one.
      expect(
        now.filter(([start]) => then.some(([at]) => at === start)),
      ).toEqual(
        now.length === then.length
          ? then
          : [[then[0][0], expect.any(Number)], ...then.slice(1)],
      );
      expect(now[0][0]).toBe(then[0][0]);
      expect(now.at(-1)![1]).toBe(then.at(-1)![1]);
    }
    const [first] = before.words!;
    expect(after.words![0]).toEqual({ ...first, text: "Namaste" });
    expect(after.words!.some(({ text }) => hasHindiLetters(text))).toBe(false);
  });
});

describe("what was made from captions", () => {
  const clip: Clip = {
    id: "one",
    title: "धातु के दो टुकड़े कैसे चिपकते हैं",
    headline: "क्या ये सच है? देखो",
    hook: "अंतरिक्ष में क्या होता है",
    ...{ start: 0, end: 20 },
    post: {
      title: "अंतरिक्ष का राज़",
      caption: "क्या आप जानते हैं?\n\nदेखिए पूरी वीडियो।",
      hashtags: ["अंतरिक्ष", "space", "न्यूयॉर्क", "NewYork"],
    },
    texts: [
      {
        ...{ id: "text", start: 1, end: 2, text: "देखो", x: 50, y: 50 },
        ...{ size: 8, style: "box", color: "accent" },
      },
    ],
  };
  it("gets the same letters, except for texts on the picture", () => {
    expect(latinClip(clip)).toEqual({
      ...clip,
      title: "Dhatu ke do tukde kaise chipakte hain",
      headline: "Kya ye sach hai? Dekho",
      hook: "Antariksh mein kya hota hai",
      post: {
        title: "Antariksh ka raaz",
        caption: "Kya aap jante hain?\n\nDekhiye poori video.",
        hashtags: ["antariksh", "space", "NewYork"],
      },
    });
  });
  it("is the very same clip where nothing is in Hindi", () => {
    const english: Clip = { ...clip, ...{ title: "Space", headline: "Look" } };
    const plain = { ...english, hook: undefined, post: undefined };
    expect(latinClip(plain)).toBe(plain);
  });

  it("includes the names of those who talk", () => {
    const speakers = [
      { name: "राहुल शर्मा", color: "#ffffff" },
      {},
      { name: "Anna de Vries" },
    ];
    expect(inLatin(project({ speakers })).speakers).toEqual([
      { name: "Rahul Sharma", color: "#ffffff" },
      {},
      { name: "Anna de Vries" },
    ]);
    expect(inLatin(project())).not.toHaveProperty("speakers");
  });

  it("includes the titles of chapters", () => {
    const chapters = [
      { id: "a", time: 0, title: "घर की चाय" },
      { id: "b", time: 9, title: "Pricing" },
    ];
    expect(inLatin(project({ chapters })).chapters).toEqual([
      { id: "a", time: 0, title: "Ghar ki chai" },
      chapters[1],
    ]);
    expect(inLatin(project())).not.toHaveProperty("chapters");
  });

  it("still fits into a project", () => {
    // Four letters each.
    const long = "छ".repeat(20);
    const cities = `${long} न्यूयॉर्क श्रीलंका न्यूजीलैंड`;
    const before = project({
      clips: [{ ...clip, appearance: { bleepList: ["ट".repeat(60)] } }],
      bleepList: Array.from({ length: 200 }, (_, at) => `शब्द ${at}`),
      cues: captions(`${"छ".repeat(19_999)}।`, cities, ...TALK).map((cue) => ({
        ...cue,
        keywords: [long, "न्यूयॉर्क", "श्रीलंका", "न्यूजीलैंड"],
      })),
      words: spoken(`${"छ".repeat(100)} ${TALK.join(" ")}`),
    });
    expect(projectSchema.safeParse(before).error).toBeUndefined();
    const after = { ...before, ...inLatin(before) };
    expect(projectSchema.safeParse(after).error).toBeUndefined();
    // The first one is too long now, and there is only room for four.
    expect(after.cues[1].keywords).toEqual(["new", "york", "sri", "lanka"]);
    expect(after.cues[2].keywords).toEqual([]);
  });
});

describe("words that nobody should hear", () => {
  const TEXT = "राहुल ने कहा कि ये चूतिया है और रंडी जैसी बात है भड़वे लंड";
  const heard = project({ cues: captions(TEXT), words: spoken(TEXT) });
  const times = (project: Project) =>
    hiddenIn(project, all).map(({ start, end }) => [start, end]);

  it("are still found", () => {
    const before = { ...heard, bleep: "strong" as const, bleepList: ["राहुल"] };
    const after = { ...before, ...inLatin(before) };
    expect(times(before)).toHaveLength(5);
    expect(times(after)).toEqual(times(before));
    expect(after.bleepList).toEqual(["राहुल", "rahul"]);
    // Also where only one clip has a list of its own.
    const clip = {
      ...{ id: "one", title: "One", start: 0, end: 9 },
      appearance: { bleepList: ["राहुल*", "Acme"] },
    };
    expect(latinClip(clip).appearance).toEqual({
      bleepList: ["राहुल*", "Acme", "rahul*"],
    });
  });

  it("stay the ones that somebody has chosen by hand", () => {
    const { start, end } = heard.words![3];
    const bleeps = [{ id: "ki", start, end, text: "कि" }];
    const before = { ...heard, bleeps };
    const after = { ...before, ...inLatin(before) };
    expect(after.bleeps).toEqual([{ id: "ki", start, end, text: "ki" }]);
    expect(times(before)).toHaveLength(1);
    expect(times(after)).toEqual(times(before));
  });
});

describe("a script in Hindi letters", () => {
  it("can be compared with captions in Latin ones", () => {
    const script =
      "नमस्ते दोस्तों! आज हम\nदिल्ली में हैं।\n\nक्या आपको\nपता है?";
    expect(latinScript(script)).toBe(
      "Namaste doston! Aaj hum\nDelhi mein hain.\n\nKya aapko\npata hai?",
    );
    const cues = captions(
      "namaste doston aaj hum delhi mein hain",
      "kya aapko pata hai",
    );
    const { share, signs, correct } = compareWithScript(
      { cues },
      latinScript(script),
    );
    expect(share).toBe(1);
    expect(signs).toBeGreaterThan(0);
    expect(texts(correct(new Map()))).toEqual([
      "Namaste doston! Aaj hum Delhi mein hain.",
      "Kya aapko pata hai?",
    ]);
  });
});

describe("what a speech model has heard", () => {
  it("can be compared with a script in Latin letters", () => {
    const heard = {
      chunks: [
        { text: "नमस्ते दोस्तों।", timestamp: [0, 1] as [number, number] },
        { text: "Hello", timestamp: [1, null] as [number, null], speaker: 1 },
      ],
      words: spoken("नमस्ते दोस्तों। Hello"),
      language: "hindi",
    };
    expect(latinSpeech(heard)).toEqual({
      chunks: [
        { text: "namaste doston.", timestamp: [0, 1] },
        { text: "Hello", timestamp: [1, null], speaker: 1 },
      ],
      words: spoken("namaste doston. Hello"),
      language: "hindi",
    });
    expect(latinSpeech({ chunks: [] })).toEqual({ chunks: [] });
  });
});
