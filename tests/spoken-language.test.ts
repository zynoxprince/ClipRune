import { describe, expect, it } from "vitest";
import { folded, languagesOf } from "@/lib/spoken-language";

describe("a text to compare", () => {
  it("has every letter in its place", () => {
    const text = "İstanbul ÉTÉ Straße Ёлка ﬁn 😀 𝐀 “O’Brien” Ñandú Ångström";
    expect(folded(text)).toHaveLength(text.length);
    expect(folded(text)).toContain("ete straße елка");
    expect(folded("Coño, Möse, café")).toBe("coño, möse, cafe");
  });
});
describe("the language of a transcript", () => {
  const of = (text: string) => languagesOf(text.split(" "));
  it("shows in its most common words", () => {
    expect(of("this is the first time that you have it")).toEqual(["en"]);
    expect(of("das ist nicht so einfach und ich weiß es")).toEqual(["de"]);
    expect(of("mais c'est pas grave, on est dans la rue")).toEqual(["fr"]);
    expect(of("eso es lo que hay, pero muy bien")).toEqual(["es"]);
    expect(of("non sono qui, ma questo è per te")).toEqual(["it"]);
    expect(of("ik heb het niet, maar dat is goed")).toEqual(["nl"]);
    expect(of("nie wiem, co to jest i jak")).toEqual(["pl"]);
    expect(of("मुझे नहीं पता")).toEqual(["en"]);
    expect(languagesOf([])).toEqual(["en"]);
  });
  it("can be two of them", () => {
    const text =
      "this is what you get when they know it das ist nicht so einfach und ich weiß es";
    expect(of(text)).toEqual(["en", "de"]);
  });
  it("needs only some of a long one", () => {
    const text = Array.from({ length: 20_000 }, (_, at) =>
      at % 4 ? "word" : "und",
    );
    expect(languagesOf(text)).toEqual(["de"]);
  });
});
