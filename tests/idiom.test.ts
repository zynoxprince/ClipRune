import { describe, expect, it } from "vitest";
import { ENGLISH, idiomFor } from "@/lib/idiom";
import { GUESS } from "@/lib/spoken-language";

describe("English", () => {
  it("tells hesitations from words", () => {
    for (const word of [
      "um,",
      "Uh.",
      "Hmm",
      "ERM",
      "umm",
      "uhhh…",
      "mm-",
      "er",
    ])
      expect(ENGLISH.isFiller(word), word).toBe(true);
    for (const word of [
      "like",
      "you",
      "know",
      "umbrella",
      "human",
      "hum",
      "ER",
    ])
      expect(ENGLISH.isFiller(word), word).toBe(false);
    // Screws are measured in it.
    expect(ENGLISH.isFiller("mm", "5")).toBe(false);
    expect(ENGLISH.isFiller("mm,", "five,")).toBe(true);
  });

  it("knows everyday words, also where two of them are one", () => {
    for (const word of [
      "The",
      "you.",
      "I'm",
      "you’ll",
      "don't",
      "Can’t",
      "it's",
    ])
      expect(ENGLISH.isSmall(word), word).toBe(true);
    for (const word of ["Anna's", "Anna'll", "shan", "clips", ""])
      expect(ENGLISH.isSmall(word), word).toBe(false);
  });

  it("drops hesitations and throat-clearing before the point", () => {
    for (const [said, point] of [
      [
        "So, um, honestly, I walked into forty shops.",
        "I walked into forty shops.",
      ],
      ["Right. Now, look, this is it.", "This is it."],
      ["I mean, so what?", "What?"],
      ["um", ""],
      ["So.", "So."],
      // Without a pause, these mean something.
      ["Now you know.", "Now you know."],
      ["Look at this!", "Look at this!"],
      ["Somebody has to do it.", "Somebody has to do it."],
      // What was opened before is closed later.
      ["(but it still works)", "(it still works)"],
      ["“And we did it,” she said.", "“we did it,” she said."],
      ["“Okay,” she said.", "She said."],
      ["Well, “nobody” did.", "“nobody” did."],
    ])
      expect(ENGLISH.tidy(said), said).toBe(point);
  });

  it("is only guessed if a few words do not tell a language", () => {
    const [guessed] = [idiomFor(GUESS), idiomFor(["en"])];
    expect(guessed).not.toBe(ENGLISH);
    expect(idiomFor(["en"])).toBe(ENGLISH);
    expect(idiomFor(GUESS)).toBe(guessed);
    // It is Danish: "I am here."
    expect(guessed.tidy("Jeg er her.")).toBe("Jeg er her.");
    expect(ENGLISH.tidy("That is, er, it.")).toBe("That is, it.");
    // All the rest is known all the same.
    expect(guessed.tidy("So, honestly, I did it.")).toBe("I did it.");
    expect(guessed.isStrong("secret")).toBe(true);
  });
});
