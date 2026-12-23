import { describe, expect, it } from "vitest";
import {
  decisionsOf,
  leavesOut,
  shownCaption,
  shownText,
  type Captioned,
} from "@/lib/bleeps";
import { captionWords } from "@/lib/caption-words";
import { wordsOf } from "@/lib/sentences";
import type { Bleep, Project } from "@/lib/types";
import { caption, spoken } from "./helpers/said";

const TEXT = "What the fuck, this shit is damn good";
const words = spoken(TEXT);
const line = caption(TEXT);
/** How the caption is read with some settings. */
const read = (settings: Partial<Project>, text = TEXT) =>
  shownCaption({ words, cues: [line], ...settings }, { ...line, text });
const during = (first: number, last = first, more: Partial<Bleep> = {}) => ({
  ...{ id: `${first}`, start: first / 2, end: last / 2 + 0.4 },
  ...more,
});

describe("captions of what nobody gets to hear", () => {
  it("stay as they are until somebody wants something else", () => {
    expect(leavesOut({})).toBe(false);
    expect(read({})).toBe(TEXT);
    const settings: Partial<Project> = {
      bleep: "keep",
      bleepList: [],
      bleeps: [],
      bleepSound: "silence",
    };
    expect(leavesOut(settings)).toBe(false);
    expect(read(settings)).toBe(TEXT);
  });

  it("have stars for swear words, of which everybody knows the first letter", () => {
    expect(read({ bleep: "strong" })).toBe(
      "What the f***, this s*** is damn good",
    );
    expect(read({ bleep: "all" })).toBe(
      "What the f***, this s*** is d*** good",
    );
  });

  it("say nothing at all about words that somebody has added", () => {
    const bleepList = ["Anna Smith", "Acme"];
    const text = "Anna Smith left Acme's office, said Anna";
    expect(read({ bleepList }, text)).toBe(
      "**** ***** left ****'s office, said Anna",
    );
    // A name can go on in the next caption.
    const [first, second] = [
      caption("I met Anna"),
      caption("Smith there", 1.5),
    ];
    const cues = [first, second];
    expect(cues.map((cue) => shownCaption({ cues, bleepList }, cue))).toEqual([
      "I met ****",
      "***** there",
    ]);
  });

  it("can keep the words that only the sound leaves out", () => {
    expect(read({ bleep: "all", bleepShown: true })).toBe(TEXT);
    expect(shownText({ bleep: "all", bleepShown: true }, "Holy shit")).toBe(
      "Holy shit",
    );
  });

  it("follow what somebody has decided about single words", () => {
    expect(read({ bleeps: [during(3)] })).toBe(
      "What the fuck, **** shit is damn good",
    );
    // Whoever hides a swear word by hand means the same as the list.
    expect(read({ bleeps: [during(2), during(6, 7)] })).toBe(
      "What the f***, this shit is d*** ****",
    );
    expect(read({ bleep: "all", bleeps: [during(4, 4, { off: true })] })).toBe(
      "What the f***, this shit is d*** good",
    );
    // A beep that somebody has moved is still about the same words.
    const moved = during(7, 7, { of: [1.5, 1.9] });
    expect(read({ bleeps: [moved] })).toBe(
      "What the fuck, **** shit is damn ****",
    );
  });

  it("follow a decision where words were corrected", () => {
    const heard = spoken("What the duck this ship is good");
    const text = "What the fuck, this ship is good";
    const settings = { words: heard, bleeps: [during(2)] };
    expect(read(settings, text)).toBe("What the f***, this ship is good");
  });

  it("of a translation only have stars for what a list has, and names", () => {
    const heard = spoken("I saw Anna fucking dance today");
    const german = "Ich habe Anna heute verdammt gut tanzen sehen, scheiße";
    const bleeps = [during(2), during(5)];
    expect(read({ words: heard, bleeps }, german)).toBe(
      "Ich habe **** heute verdammt gut tanzen sehen, scheiße",
    );
    expect(read({ words: heard, bleep: "strong" }, german)).toBe(
      german.replace("scheiße", "s******"),
    );
    // Nobody hides a name that may be heard after all.
    const off = [during(2, 2, { off: true })];
    expect(read({ words: heard, bleeps: off }, german)).toBe(german);
  });

  it("are looked at again as soon as anything changes", () => {
    const cues = [line];
    const project: Captioned = { words, cues };
    expect(shownCaption({ ...project, bleep: "strong" }, line)).toContain(
      "f***",
    );
    expect(shownCaption({ ...project, bleep: "keep" }, line)).toBe(TEXT);
    expect(shownCaption({ ...project, bleepList: ["good"] }, line)).toBe(
      TEXT.replace("good", "****"),
    );
    expect(shownCaption({ ...project, bleeps: [during(0)] }, line)).toBe(
      TEXT.replace("What", "****"),
    );
    const before = caption("son of a", -1.5);
    const bitch = caption("bitch he said", 0);
    expect(
      shownCaption({ cues: [bitch], bleepList: ["of a bitch"] }, bitch),
    ).toBe("bitch he said");
    expect(
      shownCaption({ cues: [before, bitch], bleepList: ["of a bitch"] }, bitch),
    ).toBe("***** he said");
  });

  it("have as many words as before, however they are written", () => {
    const texts = [
      "What the fuck, this shit is good",
      "“Fuck!” — motherfucker … son of a bitch?",
      "f u c k this, sh!t and a$$",
      "这他妈的真好 くそ、だめだ 씨발 진짜",
      "* well * shit * [ __ ] ok",
      "- fuck - - Anna - Smith",
    ];
    const bleepList = ["Anna Smith", "well", "this, sh!t", "真"];
    for (const text of texts)
      for (const bleep of ["keep", "strong", "all"] as const) {
        const cue = caption(text);
        const settings: Captioned = { bleep, bleepList, cues: [cue] };
        const { tokens, said } = captionWords(settings, cue);
        expect(said).toEqual(wordsOf(text));
        expect(tokens, `${bleep}: ${text}`).toHaveLength(said.length);
      }
  });
});

describe("titles and other texts", () => {
  it("have stars for what a list has, and nothing else", () => {
    const project = { cues: [line], bleeps: [during(2)] };
    expect(shownText(project, "What the fuck")).toBe("What the fuck");
    expect(
      shownText(
        { ...project, bleep: "strong", bleepList: ["Acme"] },
        "Fuck Acme!",
      ),
    ).toBe("F*** ****!");
    expect(shownText({ bleep: "strong" }, "")).toBe("");
  });
});

describe("a decision about words that nobody has heard one by one", () => {
  const cues = [caption("we all know that fucking thing is late", 0)];
  /** The same decision, by all that is known. */
  const place = (project: Partial<Captioned>, bleep: Partial<Bleep>) => {
    const bleeps = [{ id: "a", start: 1.6, end: 2.1, ...bleep }];
    return decisionsOf({ cues, bleeps, ...project })[0];
  };
  it("follows them when more is known about when they are said", () => {
    const first = place({}, { text: "fucking" });
    expect(first.start).toBeCloseTo(1.6, 1);
    // Nothing is said in the first two seconds after all.
    const waveform = { peaks: [], duration: 4, quiet: [[0, 2]] } as never;
    const later = place({ waveform }, { text: "fucking" });
    expect(later.start).toBeGreaterThan(2.7);
    expect(later.end).toBeLessThan(3.5);
    // Then somebody hears every word by itself.
    const words = spoken("we all know that fucking thing is late", 0.5);
    expect(place({ words }, { text: "fucking" })).toEqual({
      ...{ id: "a", start: 2.5, end: 2.9, text: "fucking" },
    });
  });

  it("means the nearest one of several, and stays if there is none", () => {
    const words = spoken("damn it this damn thing and this damn door");
    const damn = (start: number) =>
      place({ words }, { start, end: start + 0.4, text: "damn" }).start;
    expect([0.2, 1.2, 3.1].map(damn)).toEqual([0, 1.5, 3.5]);
    expect(damn(9)).toBe(9);
    expect(place({ words }, { text: "this damn" }).start).toBe(1);
    expect(place({ words }, { text: "darn" }).start).toBe(1.6);
    // Whatever is known exactly stays where it is.
    const exact = { id: "a", start: 1.4, end: 1.8 };
    const bleeps = [exact];
    expect(decisionsOf({ words, cues, bleeps })).toBe(bleeps);
  });

  it("keeps the edges that somebody has moved", () => {
    const words = spoken("we all know that fucking thing is late", 0.5);
    const moved = {
      text: "fucking",
      start: 1,
      end: 3,
      of: [1.6, 2] as [number, number],
    };
    expect(place({ words }, moved)).toEqual({
      ...{ id: "a", text: "fucking", start: 1, end: 3, of: [2.5, 2.9] },
    });
  });
});
