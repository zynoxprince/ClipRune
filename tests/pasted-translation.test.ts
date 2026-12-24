import { describe, expect, it } from "vitest";
import { readTranslation } from "@/lib/pasted-translation";
import { passagesOf } from "@/lib/translate-captions";
import type { Cue } from "@/lib/types";

const cue = (id: string, start: number, end: number, text: string): Cue => ({
  ...{ id, start, end, text },
});
const cues = [
  cue("a", 0, 2, "We open at nine"),
  cue("b", 2, 4, "and close at noon."),
  cue("c", 4, 6, "Come early!"),
  cue("d", 6, 8, "Bye."),
];
const copied = passagesOf(cues).slice(0, 2);
const read = (text: string) =>
  readTranslation(text, { copied, cues, language: "Spanish" });
const found = (text: string) => [...(read(text).found?.texts ?? [])];

describe("a translation from somewhere else", () => {
  it("fits if it has a line for every line that was copied", () => {
    const pasted =
      "Abrimos a las nueve y cerramos al mediodía.\n\n¡Ven pronto!\n";
    const { message, isWrong, found: result } = read(pasted);
    expect(message).toBe("2 lines, as many as you copied.");
    expect(isWrong).toBeFalsy();
    expect([...result!.texts]).toEqual([
      ["a", "Abrimos a las nueve"],
      ["b", "y cerramos al mediodía."],
      ["c", "¡Ven pronto!"],
    ]);
    // Only these are done now, also if there are more.
    expect(result!.captions.map(({ id }) => id)).toEqual(["a", "b", "c"]);
  });

  it("says how many lines are missing or too many", () => {
    for (const [pasted, count] of [
      ["Abrimos a las nueve y cerramos al mediodía.", "1"],
      ["Uno.\nDos.\nTres.", "3"],
    ]) {
      expect(read(pasted), pasted).toEqual({
        message: `You copied 2 lines, and this has ${count}. Every sentence needs a line of its own.`,
        isWrong: true,
      });
    }
    expect(
      readTranslation("Uno.\nDos.", {
        ...{ cues, language: "Spanish", copied: copied.slice(1) },
      }).message,
    ).toContain("You copied 1 line, and this has 2.");
  });

  it("waits while there is nothing, or only what was copied", () => {
    for (const pasted of ["", " \n\n"]) {
      const { found: result, isWrong, message } = read(pasted);
      expect([result, isWrong], JSON.stringify(pasted)).toEqual([
        ...[undefined, undefined],
      ]);
      expect(message).toContain("Every sentence has a line of its own.");
    }
    const same = read("We open at nine and close at noon.\r\nCome early!");
    expect(same.found).toBeUndefined();
    expect(same.isWrong).toBeFalsy();
    expect(same.message).toContain("This is what you copied.");
    // One sentence can be the same in both languages.
    expect(found("Abrimos a las nueve.\nCome early!")).toContainEqual([
      ...["c", "Come early!"],
    ]);
  });

  it("goes by the time of subtitles, for any caption of the project", () => {
    const srt =
      "1\n00:00:00,000 --> 00:00:03,900\nAbrimos a las nueve y cerramos al mediodía.\n\n2\n00:00:06,000 --> 00:00:08,000\nAdiós.\n";
    const { message, found: result } = read(srt);
    expect(message).toBe("These subtitles have a text for 3 captions.");
    expect([...result!.texts]).toEqual([
      ["a", "Abrimos a las nueve"],
      ["b", "y cerramos al mediodía."],
      ["d", "Adiós."],
    ]);
    expect(result!.captions.map(({ id }) => id)).toEqual(["a", "b", "d"]);
    expect(read(srt.slice(srt.indexOf("2\n00"))).message).toBe(
      "These subtitles have a text for 1 caption.",
    );
  });

  it("says why subtitles do not help", () => {
    const late = read("1\n00:01:00,000 --> 00:01:02,000\nTarde.\n");
    expect(late.found).toBeUndefined();
    expect(late.isWrong).toBe(true);
    expect(late.message).toContain("at the same time as your captions");
    const endless = "1\n00:00:00,000 --> 00:00:02,000\n" + "a".repeat(30_000);
    const refused = read(endless);
    expect(refused.found).toBeUndefined();
    expect(refused.isWrong).toBe(true);
    expect(refused.message).not.toBe("");
  });
});
