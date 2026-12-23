import { describe, expect, it } from "vitest";
import { wordsOf } from "@/lib/sentences";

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
