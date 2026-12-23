import { describe, expect, it } from "vitest";
import {
  dragHidden,
  hideMoment,
  hideWords,
  moveHidden,
  showHidden,
  showWords,
  wordAt,
} from "@/lib/bleep-edits";
import { hiddenIn, isHidden, type Bleeped } from "@/lib/bleep-times";
import { projectSchema } from "@/lib/project-schema";
import { clipWords } from "@/lib/text-cuts";
import { createProject, type Bleep, type BleepChoice } from "@/lib/types";
import { caption, counted, spoken } from "./helpers/said";

const all = { start: 0, end: 100 };
const TEXT = "what the fuck this shit is damn good";
const heard: Bleeped = { cues: [caption(TEXT)], words: spoken(TEXT) };
const written: Bleeped = { cues: [caption(TEXT)] };
const words = clipWords(heard, all);
/** The words that nobody gets to hear, as one text. */
const left = (project: Bleeped) => {
  const hidden = hiddenIn(project, all);
  return clipWords(project, all)
    .filter((word) => isHidden(word, hidden))
    .map(({ text }) => text)
    .join(" ");
};
const [what, the, fuck, this_, shit] = words;

describe("hiding words", () => {
  it("makes one decision for words that follow each other", () => {
    expect(hideWords(heard, [what, the], counted())).toEqual([
      { id: "new 1", start: 0, end: expect.closeTo(0.9) },
    ]);
    // Those that nobody gets to hear anyway are left alone.
    const bleeps = hideWords(
      { ...heard, bleep: "strong" },
      words.slice(1, 5),
      counted(),
    );
    expect(bleeps).toEqual([
      { id: "new 1", start: 0.5, end: expect.closeTo(0.9) },
      { id: "new 2", start: 1.5, end: 1.9 },
    ]);
    expect(left({ ...heard, bleep: "strong", bleeps })).toBe(
      "the fuck this shit",
    );
    expect(hideWords({ ...heard, bleeps }, [the], counted())).toEqual(bleeps);
  });

  it("remembers the words if nobody knows exactly when they are said", () => {
    const some = clipWords(written, all).slice(1, 3);
    const [bleep] = hideWords(written, some, counted());
    expect(bleep).toMatchObject({ id: "new 1", text: "the fuck" });
    expect(bleep.start).toBe(some[0].start);
    const long = { cues: [caption(Array(90).fill("word").join(" "))] };
    const [endless] = hideWords(long, clipWords(long, all), counted());
    expect(endless).not.toHaveProperty("text");
  });

  it("only takes back an objection where a list has them", () => {
    const off: Bleep = { id: "a", start: 1, end: 1.4, off: true };
    const project: Bleeped = { ...heard, bleep: "strong", bleeps: [off] };
    expect(left(project)).toBe("shit");
    expect(hideWords(project, [fuck], counted())).toEqual([]);
    // The list may have been switched off since then.
    expect(hideWords({ ...project, bleep: "keep" }, [fuck], counted())).toEqual(
      [{ id: "new 1", start: 1, end: 1.4 }],
    );
  });
});

describe("showing words", () => {
  it("objects to what a list has, and forgets what somebody has chosen", () => {
    const project: Bleeped = { ...heard, bleep: "strong" };
    const bleeps = showWords(project, [fuck], counted());
    expect(bleeps).toEqual([{ id: "new 1", start: 1, end: 1.4, off: true }]);
    expect(left({ ...project, bleeps })).toBe("shit");
    const own = hideWords(project, [this_], counted());
    expect(showWords({ ...project, bleeps: own }, [this_], counted())).toEqual(
      [],
    );
    // It is in both: once by hand, and then in the list as well.
    const both = hideWords(heard, [shit], counted());
    const now = { ...project, bleeps: both };
    const shown = showWords(now, [shit], counted());
    expect(left({ ...now, bleeps: shown })).toBe("fuck");
  });

  it("leaves everything else as it was decided", () => {
    const own = hideWords(heard, [what, the], counted());
    const [bleep] = showWords({ ...heard, bleeps: own }, [shit], counted());
    expect(bleep).toBe(own[0]);
    // Somebody may want to have the list again.
    const off: Bleep = { id: "a", start: 1, end: 1.4, off: true };
    const project = { ...heard, bleeps: [off] };
    expect(showWords(project, [fuck], counted())).toEqual([off]);
  });

  it("leaves the others of a decision hidden, on both sides", () => {
    const bleeps = hideWords(heard, words.slice(0, 5), counted());
    const project = { ...heard, bleeps };
    const next = showWords(project, words.slice(2, 4), counted());
    expect(next).toEqual([
      { id: "new 1", start: 0, end: expect.closeTo(0.9) },
      { id: "new 1", start: 2, end: 2.4 },
    ]);
    expect(left({ ...heard, bleeps: next })).toBe("what the shit");
  });

  it("leaves an edge where somebody has moved it", () => {
    const moved = (start: number, end: number): Bleeped => ({
      ...heard,
      bleeps: [{ id: "a", start, end, of: [0.5, 1.4] }],
    });
    // It begins earlier than "the" and ends within "fuck".
    const project = moved(0.45, 1.2);
    expect(left(project)).toBe("the fuck");
    expect(showWords(project, [fuck], counted())).toEqual([
      {
        ...{ id: "a", start: 0.45, end: expect.closeTo(0.9) },
        of: [0.5, expect.closeTo(0.9)],
      },
    ]);
    expect(showWords(project, [the], counted())).toEqual([
      { id: "a", start: 1, end: 1.2, of: [1, 1.4] },
    ]);
    // All of it is somewhere else, which says nothing about one word of it.
    expect(showWords(moved(0.41, 0.45), [the], counted())).toEqual([
      { id: "a", start: 1, end: 1.4 },
    ]);
  });

  it("means all of a phrase that a list has", () => {
    const said = "you son of a bitch";
    const project: Bleeped = {
      ...{ cues: [caption(said)], words: spoken(said), bleep: "strong" },
      bleepList: ["son of a"],
    };
    const [, son] = clipWords(project, all);
    const bleeps = showWords(project, [son], counted());
    expect(left({ ...project, bleeps })).toBe("bitch");
  });
});

describe("changing what is hidden where it is seen", () => {
  it("shows all words that are hidden there", () => {
    const own = hideWords(heard, words.slice(0, 2), counted());
    const project: Bleeped = { ...heard, bleep: "strong", bleeps: own };
    const [first, second] = hiddenIn(project, all);
    expect(showHidden(project, first, counted())).toEqual([]);
    const bleeps = showHidden(project, second, counted());
    expect(left({ ...project, bleeps })).toBe("what the shit");
  });

  it("forgets a moment about which nobody knows anything", () => {
    const silent: Bleeped = { cues: [] };
    const bleeps = hideMoment(silent, all, 5, counted());
    expect(bleeps).toEqual([{ id: "new 1", start: 5, end: 5.4, of: [5, 5.4] }]);
    const project = { ...silent, bleeps };
    const [moment] = hiddenIn(project, all);
    expect(showHidden(project, moment, counted())).toEqual([]);
    const near = hideMoment(silent, { start: 0, end: 5.2 }, 5, counted());
    expect(near[0]).toMatchObject({ start: expect.closeTo(4.8), end: 5.2 });
  });

  it("moves an edge, and still means the same words", () => {
    const project: Bleeped = { ...heard, bleep: "strong" };
    const [item] = hiddenIn(project, all);
    const range = { start: 0.9, end: 1.6 };
    const bleeps = moveHidden(project, item, range, counted());
    expect(bleeps).toEqual([{ id: "new 1", ...range, of: [1, 1.4] }]);
    const moved = { ...project, bleeps };
    expect(left(moved)).toBe("fuck shit");
    // It is still one, which is the same as before when it is moved again.
    const [again, other, ...none] = hiddenIn(moved, all);
    expect([other.text, none.length]).toEqual(["shit", 0]);
    expect(
      moveHidden(moved, again, { start: 0.8, end: 1.6 }, counted()),
    ).toEqual([{ id: "new 1", start: 0.8, end: 1.6, of: [1, 1.4] }]);
    // Where that is an estimate, it can be found again.
    const guessed: Bleeped = { ...written, bleep: "strong" };
    const [guess] = hiddenIn(guessed, all);
    expect(moveHidden(guessed, guess, range, counted())[0].text).toBe("fuck");
  });

  it("never begins before the video does", () => {
    const project: Bleeped = {
      ...{ cues: [caption("fuck this")], words: spoken("fuck this") },
      bleep: "strong",
    };
    const [item] = hiddenIn(project, all);
    // A word is left out a little earlier than it is said.
    const range = { start: -0.05, end: 0.6 };
    const [bleep] = moveHidden(project, item, range, counted());
    expect(bleep).toMatchObject({ start: 0, end: 0.6 });
    const saved = {
      ...createProject("A", 9, "a.mp4", 10, 10),
      bleeps: [bleep],
    };
    expect(projectSchema.safeParse(saved).error).toBeUndefined();
  });
});

describe("dragging what is left out", () => {
  const clip = { start: 2, end: 9 };
  const item = { start: 4, end: 5 };
  it("moves one edge, but not over the other one", () => {
    expect(dragHidden(item, "start", 4.4, clip)).toEqual({
      start: 4.4,
      end: 5,
    });
    expect(dragHidden(item, "start", 6, clip)).toEqual({ start: 4.95, end: 5 });
    expect(dragHidden(item, "end", 4.4, clip)).toEqual({ start: 4, end: 4.4 });
    expect(dragHidden(item, "end", 3, clip)).toEqual({ start: 4, end: 4.05 });
  });

  it("stays inside the clip, as long as it was", () => {
    expect(dragHidden(item, "start", 0, clip)).toEqual({ start: 2, end: 5 });
    expect(dragHidden(item, "end", 12, clip)).toEqual({ start: 4, end: 9 });
    expect(dragHidden(item, "whole", 6, clip)).toEqual({ start: 6, end: 7 });
    expect(dragHidden(item, "whole", 0, clip)).toEqual({ start: 2, end: 3 });
    expect(dragHidden(item, "whole", 12, clip)).toEqual({ start: 8, end: 9 });
  });
});

describe("the word at some time", () => {
  it("is the one that is said, or the nearest one", () => {
    const at = (time: number, clip = { start: 0, end: 20 }) =>
      wordAt(heard, clip, time)?.text;
    expect(at(1.2)).toBe("fuck");
    expect(at(1.42)).toBe("fuck");
    expect(at(1.48)).toBe("this");
    expect(at(4.4)).toBe("good");
    expect(at(5)).toBeUndefined();
    expect(at(1.2, { start: 1.45, end: 20 })).toBe("this");
    expect(wordAt({ cues: [] }, all, 1)).toBeUndefined();
  });
});

describe("any of these in any order", () => {
  /** A generator that always gives the same numbers. */
  const dice = (seed: number) => () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const VOCABULARY = ["fuck", "damn", "Anna", "one", "two", "three", "shit"];
  it("changes the chosen words, and no others", () => {
    let changed = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const random = dice(seed * 9176);
      const pick = <T>(list: readonly T[]) =>
        list[Math.floor(random() * list.length)];
      const text = Array.from({ length: 14 }, () => pick(VOCABULARY)).join(" ");
      const newId = counted();
      let project: Bleeped = {
        cues: [
          caption(text.split(" ").slice(0, 6).join(" ")),
          caption(text.split(" ").slice(6).join(" "), 3),
        ],
        ...(random() < 0.5 && { words: spoken(text) }),
        bleep: pick<BleepChoice>(["keep", "strong", "all"]),
        bleepList: pick([undefined, ["Anna"]]),
      };
      const words = clipWords(project, all);
      const state = () => {
        const hidden = hiddenIn(project, all);
        return words.map((word) => isHidden(word, hidden));
      };
      for (let step = 0; step < 8; step++) {
        const from = Math.floor(random() * words.length);
        const to = from + 1 + Math.floor(random() * 4);
        const chosen = words.slice(from, to);
        const before = state();
        const hides = random() < 0.5;
        const change = hides ? hideWords : showWords;
        const bleeps = change(project, chosen, newId);
        project = { ...project, bleeps };
        const wanted = before.map((is, index) =>
          index >= from && index < to ? hides : is,
        );
        expect(state(), `${seed}, ${step}: ${text}`).toEqual(wanted);
        changed += Number(wanted.join() !== before.join());
        expect(new Set(bleeps.map(({ id }) => id)).size).toBe(bleeps.length);
      }
      const { bleeps } = project;
      const saved = { ...createProject("A", 100, "a.mp4", 10, 10), bleeps };
      expect(projectSchema.safeParse(saved).error).toBeUndefined();
    }
    expect(changed).toBeGreaterThan(400);
  });
});
