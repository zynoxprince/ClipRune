import { describe, expect, it } from "vitest";
import {
  openingAppeal,
  shorten,
  suggestClips,
  tidySentence,
  titleFrom,
} from "@/lib/local-suggestions";
import { spokenSentences } from "@/lib/sentences";
import { interview } from "./fixtures/interview";

const talk = interview();
const standard = { minDuration: 15, maxDuration: 60, count: 5 };
const textOf = ({ start, end }: { start: number; end: number }) =>
  talk.cues
    .filter((cue) => cue.start >= start && cue.end <= end + 0.01)
    .map((cue) => cue.text)
    .join(" ");

describe("finding clips on the device", () => {
  it("finds the stories of an interview and leaves the small talk", () => {
    const clips = suggestClips(talk, standard);
    const openings = clips.map((clip) => textOf(clip));
    for (const story of [
      "How did you get your first ten customers?",
      "The thing nobody tells you about hiring",
      "What would you tell somebody who wants to quit",
      "The biggest mistake I ever made",
    ])
      expect(openings.some((text) => text.startsWith(story))).toBe(true);
    for (const clip of clips)
      expect(textOf(clip)).not.toMatch(/Thanks for having me|links below/);
  });

  it("keeps to the lengths and the number asked for", () => {
    for (const options of [
      standard,
      { minDuration: 10, maxDuration: 25, count: 8 },
      { minDuration: 45, maxDuration: 90, count: 3 },
    ]) {
      const clips = suggestClips(talk, options);
      expect(clips.length).toBeGreaterThan(0);
      expect(clips.length).toBeLessThanOrEqual(options.count);
      for (const { start, end } of clips) {
        expect(start).toBeGreaterThanOrEqual(0);
        expect(end).toBeLessThanOrEqual(talk.duration);
        expect(end - start).toBeGreaterThanOrEqual(options.minDuration - 0.01);
        expect(end - start).toBeLessThanOrEqual(options.maxDuration + 0.16);
      }
    }
  });

  it("starts and stops between captions, never inside one", () => {
    for (const { start, end } of suggestClips(talk, standard))
      for (const cue of talk.cues) {
        expect(start > cue.start + 0.01 && start < cue.end - 0.01).toBe(false);
        expect(end > cue.start + 0.01 && end < cue.end - 0.01).toBe(false);
      }
  });

  it("suggests different moments, best first", () => {
    const clips = suggestClips(talk, { ...standard, minDuration: 10 });
    expect(clips.map((clip) => clip.score)).toEqual(
      clips.map((clip) => clip.score).sort((a, b) => b - a),
    );
    clips.forEach((clip, index) =>
      clips.slice(index + 1).forEach((other) => {
        const shared =
          Math.min(clip.end, other.end) - Math.max(clip.start, other.start);
        expect(shared).toBeLessThan(
          0.2 * Math.min(clip.end - clip.start, other.end - other.start),
        );
      }),
    );
  });

  it("prefers what somebody is looking for", () => {
    const [best] = suggestClips(talk, {
      ...standard,
      focus: "hiring employees and burnout",
    });
    expect(textOf(best)).toContain("first employee");
    expect(best.reason).toContain("looking for");
  });

  it("does not repeat moments that are clips already", () => {
    const taken = suggestClips(talk, standard);
    const more = suggestClips(talk, { ...standard, taken });
    for (const clip of more) {
      const known = taken.reduce(
        (sum, other) =>
          sum +
          Math.max(
            0,
            Math.min(clip.end, other.end) - Math.max(clip.start, other.start),
          ),
        0,
      );
      expect(known).toBeLessThanOrEqual((clip.end - clip.start) / 2);
    }
    const everything = [
      { start: 0, end: talk.duration / 2 },
      { start: talk.duration / 3, end: talk.duration },
    ];
    expect(suggestClips(talk, { ...standard, taken: everything })).toHaveLength(
      0,
    );
  });

  it("reads whole sentences where captions show only a few words", () => {
    const cues = talk.cues.flatMap((cue) => {
      const words = cue.text.split(" ");
      const second = (cue.end - cue.start) / words.length;
      return Array.from(
        { length: Math.ceil(words.length / 5) },
        (_, index) => ({
          ...cue,
          id: `${cue.id}-${index}`,
          text: words.slice(index * 5, index * 5 + 5).join(" "),
          start: cue.start + index * 5 * second,
          end: Math.min(cue.end, cue.start + (index + 1) * 5 * second),
        }),
      );
    });
    expect(cues.length).toBeGreaterThan(talk.cues.length * 1.5);
    const clips = suggestClips({ ...talk, cues }, standard);
    const stories = (found: ReturnType<typeof suggestClips>) =>
      found.map(({ start, title }) => `${start.toFixed(1)} ${title}`).sort();
    expect(stories(clips)).toEqual(stories(suggestClips(talk, standard)));
    for (const { end } of clips)
      expect(cues.filter((cue) => cue.end <= end + 0.01).at(-1)?.text).toMatch(
        /[.?!]$/,
      );
  });

  it("copes with captions that have no punctuation", () => {
    const cues = talk.cues.map((cue) => ({
      ...cue,
      text: cue.text.toLowerCase().replace(/[.,?!]/g, ""),
    }));
    const clips = suggestClips({ ...talk, cues }, standard);
    expect(clips.length).toBeGreaterThan(1);
    for (const clip of clips) expect(clip.title).toMatch(/\S/);
  });

  it("works in other languages from pauses, questions and pace", () => {
    const lines = [
      "Hola a todos y bienvenidos.",
      "¿Cómo conseguiste tus primeros clientes?",
      "Entré en cuarenta tiendas en una semana.",
      "Tres de ellas dijeron que sí.",
      "Y esas tres se lo contaron a sus amigos.",
      "No necesitas un gran lanzamiento.",
      "Necesitas tres personas que te echen de menos.",
      "Así empezó todo.",
    ];
    const cues = lines.map((text, index) => ({
      id: `${index}`,
      start: index * 4,
      end: index * 4 + 3.7,
      text,
    }));
    const [clip] = suggestClips({ cues, duration: 34 }, standard);
    expect(clip.end - clip.start).toBeGreaterThanOrEqual(15);
    expect(clip.title.length).toBeGreaterThan(5);
  });

  it("finds nothing where there is nothing to find", () => {
    expect(suggestClips({ cues: [], duration: 60 }, standard)).toEqual([]);
    expect(
      suggestClips(
        {
          cues: [{ id: "a", start: 0, end: 3, text: "Hello there." }],
          duration: 3,
        },
        standard,
      ),
    ).toEqual([]);
  });

  it("stays quick for the longest transcripts", () => {
    const cues = Array.from({ length: 20_000 }, (_, index) => ({
      ...talk.cues[index % talk.cues.length],
      id: `${index}`,
      start: index * 2,
      end: index * 2 + 1.8,
    }));
    const started = performance.now();
    const clips = suggestClips(
      { cues, duration: 40_000 },
      { minDuration: 45, maxDuration: 180, count: 10 },
    );
    expect(clips).toHaveLength(10);
    expect(performance.now() - started).toBeLessThan(8000);
  });
});

describe("spoken sentences", () => {
  it("splits at sentence ends, also in other scripts", () => {
    expect(spokenSentences("One. Two? Three!")).toEqual([
      "One.",
      "Two?",
      "Three!",
    ]);
    expect(spokenSentences("今日は。元気ですか？")).toEqual([
      "今日は。",
      "元気ですか？",
    ]);
  });

  it("drops hesitations and throat-clearing before the point", () => {
    expect(tidySentence("So, um, honestly, I walked into forty shops.")).toBe(
      "I walked into forty shops.",
    );
    expect(tidySentence("um")).toBe("");
    expect(tidySentence("So.")).not.toBe("undefined");
  });

  it("shortens at the end of a clause or a word", () => {
    expect(shorten("Short enough", 40)).toBe("Short enough");
    expect(
      shorten("Raise your price early, because cheap customers leave", 40),
    ).toBe("Raise your price early");
    const cut = shorten("Extraordinarily complicated explanations", 30);
    expect(cut).toBe("Extraordinarily complicated…");
    expect(Array.from(shorten("🎉".repeat(50), 10)).length).toBe(10);
  });

  it("likes questions and claims more than pleasantries", () => {
    const value = (text: string) => openingAppeal(text).value;
    expect(value("What is the biggest mistake founders make?")).toBeGreaterThan(
      value("It was okay, I guess."),
    );
    expect(value("Nobody tells you this about money.")).toBeGreaterThan(
      value("Thanks for having me."),
    );
  });

  it("makes a title from the strongest thought", () => {
    expect(
      titleFrom(["It was okay.", "The biggest mistake was the price."]),
    ).toBe("The biggest mistake was the price");
    expect(titleFrom([])).toBe("");
  });
});
