import { describe, expect, it } from "vitest";
import { lastSaid, wordsOf } from "@/lib/sentences";

describe("the words of a text", () => {
  it.each([
    ["Hello there, world!", ["Hello", "there,", "world!"]],
    ["  two\n words ", ["two", "words"]],
    ["", []],
    ["   ", []],
  ])("in %j are %j", (text, words) => {
    expect(wordsOf(text)).toEqual(words);
  });
  it("does not count signs that stand on their own", () => {
    expect(wordsOf("wait – what")).toEqual(["wait –", "what"]);
    expect(wordsOf("50 % mehr")).toEqual(["50 %", "mehr"]);
    expect(wordsOf("Bonjour à tous !")).toEqual(["Bonjour", "à", "tous !"]);
    expect(wordsOf("vraiment ? ! Oui")).toEqual(["vraiment ? !", "Oui"]);
    expect(wordsOf("Il dit « bonjour » et part")).toEqual([
      "Il",
      "dit",
      "« bonjour »",
      "et",
      "part",
    ]);
  });
  it("gives a dash to whoever answers", () => {
    expect(wordsOf("- Hi. - Hello.")).toEqual(["- Hi.", "- Hello."]);
    expect(wordsOf("Hi, - no")).toEqual(["Hi, -", "no"]);
  });
  it("never loses anything", () => {
    for (const text of ["?!", "…", "« »", "- -", "♪ music ♪", "a & b", "🔥 !"])
      expect(wordsOf(text).join(" ")).toBe(text);
    expect(wordsOf("rock & roll 🔥")).toHaveLength(4);
  });
});

describe("the end of what was said", () => {
  const said = (...texts: string[]) => texts.map((text) => ({ text }));
  it("is all of it as long as there is room", () => {
    expect(lastSaid([], 20)).toBe("");
    expect(lastSaid(said(" So", " it", " begins."), 20)).toBe("So it begins.");
  });
  it("leaves out what was said before", () => {
    const words = "One two three four five six seven eight".split(" ");
    expect(lastSaid(said(...words), 12)).toBe("… six seven eight");
    // Speech models that hear whole sentences say more at once.
    const sentence = "Nobody tells you this about coffee, and it is the water.";
    expect(lastSaid(said("Before.", sentence), 20)).toBe("… it is the water.");
  });
  it("needs no spaces to do so", () => {
    expect(lastSaid(said("水", "が", "大事", "です。"), 4)).toBe(
      "… 大事です。",
    );
    expect(lastSaid(said("𠮷".repeat(30)), 5)).toBe(`… ${"𠮷".repeat(5)}`);
  });
});
