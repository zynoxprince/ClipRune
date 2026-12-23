import { describe, expect, it } from "vitest";
import { compare } from "@/lib/correct-captions";
import type { Reading } from "@/lib/follow-script";
import type { Cue, Word } from "@/lib/types";

/** Finds "win", which is a name for sure after "mister". */
const findNguyen = (texts: readonly string[]) =>
  texts.flatMap((text, from): Reading[] =>
    text === "win"
      ? [
          {
            ...{ from, to: from + 1, opening: "", closing: "" },
            ...{ said: "win", written: "Nguyen" },
            same: texts[from - 1] === "mister",
          },
        ]
      : [],
  );
const speak = (text: string): Word[] =>
  text.split(" ").map((word, at) => ({ text: word, start: at, end: at + 0.8 }));
const caption = (text: string): Cue[] => [
  { id: "one", start: 0, end: text.split(" ").length - 0.2, text },
];
const texts = (pieces: readonly { text: string }[] = []) =>
  pieces.map(({ text }) => text).join(" ");

describe("something that is written in another way", () => {
  it("is so everywhere, once it is sure in one place", () => {
    const text = "a win for mister win";
    const { differences, correct } = compare(
      { cues: caption(text), words: speak(text) },
      findNguyen,
    );
    expect(differences).toMatchObject([
      { said: "win", same: true, count: 2, start: 1, end: 1.8, before: "a" },
    ]);
    expect(texts(correct().cues)).toBe("a Nguyen for mister Nguyen");
    const none = new Map([[differences[0].key, false]]);
    expect(texts(correct(none).cues)).toBe(text);
    expect(texts(correct(none).words)).toBe(text);
  });

  it("is the same in captions and in the words behind them", () => {
    // Somebody has corrected the captions, but not what a model has heard.
    const project = {
      cues: caption("so mister win is here"),
      words: speak("so mist her win is here"),
    };
    const corrected = compare(project, findNguyen).correct();
    expect(texts(corrected.cues)).toBe("so mister Nguyen is here");
    expect(texts(corrected.words)).toBe("so mist her Nguyen is here");
    // The other way round, nobody has seen it in the captions.
    const other = compare(
      {
        cues: caption("so mist her win is here"),
        words: speak("so mister win is here"),
      },
      findNguyen,
    );
    expect(other.differences).toMatchObject([{ same: false }]);
    expect(texts(other.correct().words)).toBe("so mister win is here");
  });
});
