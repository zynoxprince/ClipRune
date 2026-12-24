import { describe, expect, it } from "vitest";
import type { LanguageName } from "../src/lib/languages";
import { shareOut } from "../src/lib/share-out";

const SAID = [
  "The biggest mistake I made",
  "in my first year was thinking",
  "we needed more money.",
];

describe("sharing a translation among captions", () => {
  it("gives every caption about as much of it as it had before", () => {
    expect(
      shareOut(
        "El mayor error que cometí en mi primer año fue pensar que necesitábamos más dinero.",
        SAID,
        "Spanish",
      ),
    ).toEqual([
      "El mayor error que cometí",
      "en mi primer año fue pensar",
      "que necesitábamos más dinero.",
    ]);
  });

  it("goes by how long each caption is", () => {
    const text = "uno dos tres cuatro cinco seis siete ocho nueve diez";
    const shares = shareOut(
      text,
      ["Well", "this one is a whole lot longer than the first one was"],
      "Spanish",
    );
    expect(shares).toEqual([
      "uno",
      "dos tres cuatro cinco seis siete ocho nueve diez",
    ]);
  });

  it("keeps words whole that have signs in them", () => {
    const share = (text: string) =>
      shareOut(text, ["Something", "and more"], "English");
    expect(share("state-of-the-art things")).toEqual([
      ...["state-of-the-art", "things"],
    ]);
    expect(share("cliprune.example/pricing now")).toEqual([
      ...["cliprune.example/pricing", "now"],
    ]);
  });

  it("counts what people see as a letter", () => {
    // A family is a single one, although it is stored as eleven.
    expect(
      shareOut("👨‍👩‍👧‍👦 aaa bbb ccc", ["Ten letter", "Ten letter"], "Spanish"),
    ).toEqual(["👨‍👩‍👧‍👦 aaa", "bbb ccc"]);
  });

  it("prefers to break where a sentence does", () => {
    expect(
      shareOut(
        "Lo intentamos. ¡Funcionó de verdad!",
        ["We tried that again now", "and it worked!"],
        "Spanish",
      ),
    ).toEqual(["Lo intentamos.", "¡Funcionó de verdad!"]);
  });

  it("does not end a caption with a small word", () => {
    const [first] = shareOut(
      "We looked at the house and bought it",
      ["Vimos la casa entonces", "y la compramos luego."],
      "English",
    );
    expect(first).toBe("We looked at the house");
    // One that only makes sense with the next word is the worst of them.
    expect(
      shareOut(
        "The best thing about it is that you never know what the next day brings.",
        ["Lo mejor", "es que nunca sabes"],
        "English",
      ),
    ).toEqual([
      "The best thing about it",
      "is that you never know what the next day brings.",
    ]);
  });

  it("keeps the small words of Hindi with the one before them", () => {
    const shares = shareOut(
      "मेरे पहले साल की सबसे बड़ी गलती यह सोचना थी कि हमें और पैसों की ज़रूरत है।",
      SAID,
      "Hindi",
    );
    expect(shares).toEqual([
      "मेरे पहले साल की सबसे बड़ी",
      "गलती यह सोचना थी कि हमें और",
      "पैसों की ज़रूरत है।",
    ]);
    // They end a caption as well as any other word does.
    expect(
      shareOut(
        "मेरे पहले साल की सबसे बड़ी गलती यह सोचना थी कि हमें और पैसों की ज़रूरत है।",
        ["My first", "year and its mistakes"],
        "Hindi",
      )[0],
    ).toBe("मेरे पहले साल की");
    // Those of Hinglish are known, too.
    expect(
      shareOut(
        "Mere pehle saal ki sabse badi galti yeh sochna thi ki hume aur paison ki zaroorat hai.",
        ["As long", "as this"],
        "Hinglish",
      ),
    ).toEqual([
      "Mere pehle saal ki sabse badi galti",
      "yeh sochna thi ki hume aur paison ki zaroorat hai.",
    ]);
    // "Me" is a small word of its own in English, and "in" in Hinglish.
    const says = (language: LanguageName, text = "aaaa bbbb me cccc dddd") =>
      shareOut(text, ["12345678", "1234567"], language);
    expect(says("Hinglish")).toEqual(["aaaa bbbb me", "cccc dddd"]);
    expect(says("Hinglish", "AAAA BBBB ME CCCC DDDD")).toEqual([
      ...["AAAA BBBB ME", "CCCC DDDD"],
    ]);
    expect(says("English")).toEqual(["aaaa bbbb", "me cccc dddd"]);
  });

  it("divides texts without spaces between their words", () => {
    const text =
      "最初の年に犯した最大の間違いは、もっとお金が必要だと考えたことでした。";
    const shares = shareOut(text, SAID, "Japanese");
    expect(shares.join("")).toBe(text);
    expect(shares[0]).toBe("最初の年に犯した最大の間違いは、");
    for (const share of shares) expect(share).not.toMatch(/^[、。]/u);
    expect(
      shareOut(
        "我第一年犯的最大错误，就是以为我们需要更多的钱。",
        SAID,
        "Chinese",
      ),
    ).toEqual(["我第一年犯的最大错误，", "就是以为我们", "需要更多的钱。"]);
  });

  it("keeps signs with the words they belong to", () => {
    const shares = shareOut(
      "彼は「はい」と言った。",
      ["He said", "yes."],
      "Japanese",
    );
    expect(shares.join("")).toBe("彼は「はい」と言った。");
    for (const share of shares) {
      expect(share).not.toMatch(/「$/u);
      expect(share).not.toMatch(/^」/u);
    }
    // This would be the best place by time, if it were not for the quote.
    expect(
      shareOut("私は毎日「重要」だ", ["I say every", "important"], "Japanese"),
    ).toEqual(["私は毎日", "「重要」だ"]);
    // A sign that belongs to nothing is not lost either.
    expect(shareOut("\u0E4C ดี", ["One", "Two"], "Thai")).toEqual([
      ...["\u0E4C", "ดี"],
    ]);
    // Mixed texts have their spaces where they were.
    expect(
      shareOut("ClipRune は 便利 です", ["ClipRune is handy"], "Japanese"),
    ).toEqual(["ClipRune は 便利 です"]);
    expect(shareOut("「", ["Quote"], "Japanese")).toEqual(["「"]);
    expect(shareOut("はい「", ["Quote"], "Japanese")).toEqual(["はい「"]);
  });

  it("repeats words where there are too few for all captions", () => {
    expect(
      shareOut("Nada más.", ["Nothing", "at", "all", "else."], "Spanish"),
    ).toEqual(["Nada", "Nada", "más.", "más."]);
    expect(shareOut("Nada", ["Nothing", "at all"], "Spanish")).toEqual([
      "Nada",
      "Nada",
    ]);
  });

  it("copes with nothing at all", () => {
    expect(shareOut("  ", ["One", "Two"], "Spanish")).toEqual(["", ""]);
    expect(shareOut("Hola", [], "Spanish")).toEqual([]);
    const shares = shareOut("Hola a todos", ["", ""], "Spanish");
    expect(shares.join(" ")).toBe("Hola a todos");
    expect(shares.every(Boolean)).toBe(true);
  });

  it("never loses or adds a word, and leaves no caption empty", () => {
    let seed = 7;
    const random = (most: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % most;
    };
    const words = ["que", "error,", "mayor", "¿y", "dinero.", "a", "además"];
    for (let round = 0; round < 500; round++) {
      const text = Array.from(
        { length: 1 + random(30) },
        () => words[random(words.length)],
      ).join(" ");
      const captions = Array.from({ length: 1 + random(8) }, () =>
        "x".repeat(random(40)),
      );
      const shares = shareOut(text, captions, "Spanish");
      expect(shares).toHaveLength(captions.length);
      expect(shares.every(Boolean)).toBe(true);
      if (text.split(" ").length >= captions.length)
        expect(shares.join(" ")).toBe(text);
    }
  });
});
