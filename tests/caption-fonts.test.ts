import { describe, expect, it } from "vitest";
import { captionFontFace, neededFonts } from "../src/lib/caption-fonts";
import type { TextOverlay } from "../src/lib/types";

const text = (changes: Partial<TextOverlay>): TextOverlay => ({
  ...{ id: "a", start: 0, end: 2, text: "Hi", x: 50, y: 50, size: 6 },
  ...{ style: "box", color: "accent" },
  ...changes,
});
const cues = [{ id: "cue", start: 1, end: 2, text: "Ça va" }];

describe("the fonts that a clip is drawn with", () => {
  it("are none while everything has the font of the system", () => {
    expect(neededFonts({ cues }, { start: 0, end: 5 })).toEqual([]);
    const texts = [text({}), text({ font: "auto" })];
    expect(
      neededFonts({ cues, captionFont: "auto" }, { start: 0, end: 5, texts }),
    ).toEqual([]);
  });
  it("are those of captions and texts, with all of their letters", () => {
    const texts = [
      text({ text: "Zürich" }),
      text({ text: "Loud", font: "anton" }),
      text({ text: "Voilà", font: "anton" }),
    ];
    const needed = new Map(
      neededFonts(
        { cues, captionFont: "poppins" },
        { start: 0, end: 5, texts },
      ),
    );
    expect([...needed.keys()].sort()).toEqual(["anton", "poppins"]);
    for (const letter of "ÇaçAvZürich")
      expect(needed.get("poppins"), letter).toContain(letter);
    for (const letter of "LoudVoilà")
      expect(needed.get("anton"), letter).toContain(letter);
    expect(captionFontFace("anton")).toBeDefined();
  });
  it("have the letters of names that are shown", () => {
    const speakers = [{ name: "Łucja" }, {}];
    const lettersOf = (captionNames: boolean) =>
      neededFonts({ cues, captionFont: "rubik", captionNames, speakers })[0][1];
    expect(lettersOf(true)).toContain("Ł");
    expect(lettersOf(false)).not.toContain("Ł");
  });
  it("have the letters of every language that captions are there in", () => {
    const [[, letters]] = neededFonts({
      cues: [
        { ...cues[0], translated: { Polish: "Źle", Czech: "Ěřů" } },
        {
          id: "late",
          start: 9,
          end: 10,
          text: "Late",
          translated: { Polish: "Ł" },
        },
      ],
      captionFont: "rubik",
    });
    for (const letter of "ÇŹźŁĚŘŮ") expect(letters, letter).toContain(letter);
    const [[, inClip]] = neededFonts(
      {
        cues: [
          {
            id: "late",
            start: 9,
            end: 10,
            text: "Late",
            translated: { Polish: "Ł" },
          },
        ],
        captionFont: "rubik",
      },
      { start: 0, end: 5 },
    );
    expect(inClip).toBe("");
  });
  it("have the letters of titles and texts in every language", () => {
    const clip = {
      ...{ start: 0, end: 5, headline: "Bread" },
      texts: [text({ id: "one" }), text({ id: "two", font: "anton" })],
      translated: {
        Polish: { headline: "Ź", texts: { one: "Ł", two: "Ą" } },
        Czech: { texts: { two: "Ř" } },
      },
    };
    const needed = new Map(neededFonts({ cues, captionFont: "rubik" }, clip));
    for (const letter of "BreadŹŁ")
      expect(needed.get("rubik"), letter).toContain(letter);
    for (const letter of "HiĄŘ")
      expect(needed.get("anton"), letter).toContain(letter);
    expect(needed.get("anton")).not.toMatch(/undefined|Ł/u);
  });
  it("are known without a clip, too", () => {
    const [[font, letters]] = neededFonts({ cues, captionFont: "rubik" });
    expect(font).toBe("rubik");
    expect(letters).toContain("Ç");
  });
});
