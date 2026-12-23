import { describe, expect, it } from "vitest";
import { topicTags } from "@/lib/topic-tags";
import { createProject, type Clip } from "@/lib/types";

/** The tags for a video of one clip, one caption every four seconds. */
function tags(lines: readonly string[], changes: Partial<Clip> = {}) {
  const project = createProject("p", lines.length * 4, "a.mp4", 1920, 1080);
  project.cues = lines.map((text, index) => ({
    id: `cue-${index}`,
    start: index * 4,
    end: index * 4 + 3.8,
    text,
  }));
  const end = project.duration;
  return topicTags(project, { id: "c", title: "", start: 0, end, ...changes });
}

describe("topic tags", () => {
  it("names things, not actions, adjectives or glue", () => {
    const found = tags([
      "Your pasta water needs a lot more salt than you think.",
      "Save a cup of the water before you drain the pasta.",
      "Take the pan off the heat before you add the eggs.",
      "Otherwise you get scrambled eggs with spaghetti.",
    ]);
    expect(found.slice(0, 3).sort()).toEqual(["eggs", "pasta", "water"]);
    expect(found.length).toBeLessThanOrEqual(5);
  });

  it("writes names as they are written, in one piece", () => {
    const found = tags([
      "Everybody asks me whether AI will replace programmers.",
      "I use Claude and GitHub Copilot every single day.",
      "The bugs are still mine.",
    ]);
    expect(found).toEqual(
      expect.arrayContaining(["GitHubCopilot", "AI", "Claude"]),
    );
    expect(found).not.toContain("GitHub");
    expect(found).not.toContain("copilot");
  });

  it("never tells what nobody gets to hear", () => {
    const lines = [
      "Acme Corp sells the best coffee machines.",
      "We bought a machine from Acme Corp for the bakery.",
      "The fucking machine broke, and Acme did nothing.",
    ];
    const project = createProject("p", 12, "a.mp4", 1920, 1080);
    project.cues = lines.map((text, index) => ({
      ...{ id: `${index}`, start: index * 4, end: index * 4 + 3.8, text },
    }));
    const clip = { id: "c", title: "", start: 0, end: 12 };
    const found = (settings: Partial<typeof project>) =>
      topicTags({ ...project, ...settings }, clip).join(" ");
    expect(found({})).toMatch(/acme/i);
    const hidden = found({ bleepList: ["Acme"], bleep: "all" });
    expect(hidden).not.toBe("");
    expect(hidden).not.toMatch(/acme|f|\*/i);
  });

  it("puts what the title is about first", () => {
    const lines = [
      "The bakery on the corner gave me an answer.",
      "The prices made no sense for a shop.",
    ];
    expect(tags(lines, { title: "Better prices" })[0]).toBe("prices");
    expect(tags(lines, { title: "The bakery" })[0]).toBe("bakery");
  });

  it("is not misled by captions in capitals", () => {
    expect(
      tags([
        "THIS IS HOW I TRAIN FOR A MARATHON",
        "I RUN FOUR TIMES A WEEK",
        "START SLOW AND FINISH THE MARATHON STRONG",
      ]),
    ).toEqual(["marathon"]);
  });

  it("knows the nouns of languages with articles or capitals", () => {
    expect(
      tags([
        "El error más grande que cometí fue no guardar dinero.",
        "Ganaba bien, pero gastaba todo en restaurantes.",
        "En dos años tenía el dinero para mi primer negocio.",
        "Empieza hoy y no toques ese dinero.",
      ])[0],
    ).toBe("dinero");
    const german = tags([
      "Sie nehmen kochendes Wasser und verbrennen das Pulver.",
      "Das Wasser sollte ungefähr neunzig Grad haben.",
      "Eine einfache Waage hilft mehr als eine teure Maschine.",
    ]);
    expect(german[0]).toBe("Wasser");
    for (const word of ["eine", "teure", "nehmen"])
      expect(german).not.toContain(word);
  });

  it("stays silent rather than guess", () => {
    expect(tags(["Okay.", "So, yeah.", "That's what I think."])).toEqual([]);
    expect(tags([])).toEqual([]);
    // Without spaces between words, a whole sentence would become a tag.
    expect(tags(["我们今天聊一聊为什么睡眠比锻炼更重要而且更容易"])).toEqual(
      [],
    );
  });

  it("prefers what sets a clip apart from the rest of a long video", () => {
    const filler = Array.from({ length: 60 }, (_, index) =>
      index % 2 ? "The podcast goes on." : "We love the podcast.",
    );
    const lines = [
      ...filler,
      "The telescope found the podcast a new home.",
      "The telescope is huge.",
      ...filler,
    ];
    expect(tags(lines, { start: 240, end: 248 })[0]).toBe("telescope");
  });
});
