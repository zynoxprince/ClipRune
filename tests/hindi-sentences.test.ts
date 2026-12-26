import { describe, expect, it } from "vitest";
import { endHindiSentences } from "@/lib/hindi-sentences";

/** Words one after the other. A number is a pause, in seconds. */
function say(...said: (string | number)[]) {
  let time = 0;
  return said.flatMap((part) => {
    if (typeof part === "number") {
      time += part;
      return [];
    }
    return part.split(" ").map((text) => {
      const start = time;
      time += 0.3;
      return { text, start, end: time };
    });
  });
}
const written = (...said: (string | number)[]) =>
  endHindiSentences(say(...said))
    .map(({ text }) => text)
    .join(" ");

describe("sentences in Hindi", () => {
  it("end with their verb, and a pause", () => {
    expect(written("यह मेरा घर है", 0.2, "वह बाजार जाएगा", 0.4, "ठीक")).toBe(
      "यह मेरा घर है। वह बाजार जाएगा। ठीक",
    );
    expect(written("उसे नाम दिया गया", 0.5, "फिर वह चला")).toBe(
      "उसे नाम दिया गया। फिर वह चला",
    );
  });
  it("end when nobody goes on", () => {
    expect(written("हम वहाँ गए थे")).toBe("हम वहाँ गए थे।");
    expect(written("हम वहाँ")).toBe("हम वहाँ");
  });
  it("go on without a pause, or with a word that belongs to them", () => {
    expect(written("मुझे लगता है", 0.5, "कि यह सही है")).toBe(
      "मुझे लगता है कि यह सही है।",
    );
    expect(written("यह वही है", 0.4, "जिसका नाम", 0.6, "राम है")).toBe(
      "यह वही है जिसका नाम राम है।",
    );
    expect(written("वह गया", 0.2, "उसके घर")).toBe("वह गया उसके घर");
    expect(written("वह है यहां")).toBe("वह है यहां");
  });
  it("can be questions", () => {
    expect(written("क्या आप जानते हैं", 0.5, "यह सच है")).toBe(
      "क्या आप जानते हैं? यह सच है।",
    );
    expect(written("तो क्या यह सही है")).toBe("तो क्या यह सही है?");
    expect(written("मुझे पता है", 0.3, "वह क्या है")).toBe(
      "मुझे पता है। वह क्या है।",
    );
  });
  it("keep the times of their words", () => {
    const words = say("यह है", 1, "ठीक");
    expect(endHindiSentences(words)).toEqual([
      words[0],
      { ...words[1], text: "है।" },
      words[2],
    ]);
  });
});
