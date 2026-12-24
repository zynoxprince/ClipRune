import { describe, expect, it } from "vitest";
import { vocabularyOf } from "@/lib/vocabulary";
import { captionsOf } from "./helpers/lines";

const vocabulary = (text: string) => vocabularyOf(captionsOf(text).cues);

describe("the words of a video", () => {
  it("are looked at once for the same captions", () => {
    const { cues } = captionsOf("The bakery opens at six.");
    expect(vocabularyOf(cues)).toBe(vocabularyOf(cues));
    expect(vocabularyOf([...cues])).not.toBe(vocabularyOf(cues));
  });

  it("tell what their capital letters mean", () => {
    expect(vocabulary("We went to see Anna in the old town.").capitals).toBe(
      "names",
    );
    expect(
      vocabulary("Der Bäcker bringt das Brot am Morgen in die Stadt.").capitals,
    ).toBe("nouns");
    expect(vocabulary("WE WENT TO SEE ANNA IN THE TOWN").capitals).toBe(
      "nothing",
    );
  });

  it("have topics that are used like the names of things", () => {
    const { topicOf } = vocabulary(`
      The bakery opens at six, and the bakery closes at noon.
      We walk to the bakery slowly, and slowly we get there.
      Anna works there with Anna Smith.`);
    expect(topicOf("bakery", 3)).toMatchObject({
      text: "bakery",
      isName: false,
      isPair: false,
      named: 1,
      count: 3,
    });
    expect(topicOf("anna", 2)).toMatchObject({ text: "Anna", isName: true });
    expect(topicOf("slowly", 2)).toBeUndefined();
    expect(topicOf("train", 1)).toBeUndefined();
  });

  it("have names of two words", () => {
    const { keysIn, topicOf } = vocabulary(`
      I use GitHub Copilot every day.
      My boss does not like GitHub Copilot at all.`);
    const pair = keysIn("Ask GitHub Copilot.").find((key) => key.includes(" "));
    expect(pair).toBe("github copilot");
    expect(topicOf(pair!, 2)).toMatchObject({
      text: "GitHubCopilot",
      isPair: true,
      isName: true,
    });
  });

  it("know in how many stretches they are said", () => {
    const { cues } = captionsOf(
      `
      The bakery opens at six.
      ---
      The bakery is closed.
      ---
      Nobody is here.`,
      { pause: 50 },
    );
    const { topicOf, windows } = vocabularyOf(cues);
    expect(windows).toBe(3);
    expect(topicOf("bakery", 2)?.windows).toBe(2);
  });
});
