import { afterEach, describe, expect, it, vi } from "vitest";
import { phrasesOf, piecesOf } from "@/lib/word-pieces";

const texts = (text: string, language?: string) =>
  piecesOf(text, language).map((piece) => piece.text);

describe("the pieces of a text", () => {
  it("are its words, with their signs", () => {
    expect(piecesOf("¿Lo harías tú? “Sí”, digo.")).toEqual(
      ["¿Lo", "harías", "tú?", "“Sí”,", "digo."].map((text) => ({
        ...{ text, isApart: true },
      })),
    );
    expect(piecesOf(" ")).toEqual([]);
  });

  it("are found where no spaces are between them", () => {
    expect(texts("这是一个没有空格的字幕。", "zh")).toEqual([
      ...["这", "是", "一个", "没有", "空格", "的", "字幕。"],
    ]);
    expect(texts("ไม่มีช่องว่าง", "th").join("")).toBe("ไม่มีช่องว่าง");
    expect(texts("ไม่มีช่องว่าง", "th").length).toBeGreaterThan(1);
    // Only the first one of a sentence has a space before it.
    expect(piecesOf("ok 「私」は").map(({ isApart }) => isApart)).toEqual([
      ...[true, true, false],
    ]);
  });

  it("open and close what is between them", () => {
    expect(texts("彼は「はい」と言った", "ja")).toContain("「はい」");
    // Nothing follows, or nothing is there but signs.
    expect(texts("私「", "ja")).toEqual(["私「"]);
    expect(texts("！？")).toEqual(["！？"]);
  });

  describe("without a dictionary", () => {
    afterEach(() => void vi.unstubAllGlobals());
    it("are single signs", async () => {
      vi.stubGlobal("Intl", { ...Intl, Segmenter: undefined });
      vi.resetModules();
      const { piecesOf } = await import("@/lib/word-pieces");
      expect(piecesOf("パン屋。").map(({ text }) => text)).toEqual([
        ...["パ", "ン", "屋。"],
      ]);
    });
  });
});

describe("the phrases of a sentence without spaces", () => {
  it.each([
    ["これは私の本です", ["これは", "私の", "本です"]],
    // A sign ends a phrase, whatever comes then.
    ["私は、もう帰る。", ["私は、", "もう", "帰る。"]],
    ["开会了吗？我们的时间", ["开会了吗？", "我们的", "时间"]],
    ["2024年12月", ["2024年", "12月"]],
    ["パン", ["パン"]],
    ["これは最高だよー", ["これは", "最高だよー"]],
    // What is in quotes goes on behind them.
    ["「はい」と言った", ["「はい」と", "言った"]],
    ["《红楼梦》的作者", ["《红楼梦》的", "作者"]],
  ])("%s", (sentence, phrases) => {
    expect(phrasesOf(sentence)).toEqual(phrases);
  });

  it("keep a polite sign with the word behind it", () => {
    for (const sentence of ["私のお花", "皆のご飯", "先生からお電話"])
      for (const phrase of phrasesOf(sentence))
        expect(phrase, sentence).not.toMatch(/^.+[おご]$/u);
    expect(phrasesOf("お").join("")).toBe("お");
  });

  it("never lose or add anything", () => {
    for (const sentence of [
      "もっとお金が必要だと考えたことが、一番の間違いでした。",
      "「すごい！」と言われたパンの話を、ご覧ください",
      "这是我人生中最大的错误，真的没有想到会这样",
      "ฉันไม่เคยคิดเลยว่ามันจะเป็นแบบนี้จริงๆ",
      "well-known",
    ]) {
      const phrases = phrasesOf(sentence);
      expect(phrases.join("")).toBe(sentence);
      for (const phrase of phrases.slice(1))
        expect(phrase).not.toMatch(/^[はがをにでとのへ、。！？」的了吗]/u);
    }
  });
});
