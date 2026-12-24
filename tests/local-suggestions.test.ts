import { describe, expect, it } from "vitest";
import {
  openingAppeal,
  shorten,
  suggestClips,
  takenMoments,
  titleFrom,
} from "@/lib/local-suggestions";
import { spokenSentences } from "@/lib/sentences";
import type { Clip } from "@/lib/types";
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

  it("finds moments in a clip that is much longer than them", () => {
    const clip = { id: "a", title: "All of it", score: 0 };
    const all = { ...clip, start: 0, end: talk.duration };
    const short = { ...clip, start: 10, end: 60 };
    expect(takenMoments([all, short], standard)).toEqual([
      { start: 10, end: 60 },
    ]);
    // Clips that are found in it are taken then, and not found again.
    const first = suggestClips(talk, {
      ...standard,
      taken: takenMoments([all], standard),
    });
    expect(first).toEqual(suggestClips(talk, standard));
    const found = first.map((range) => ({ ...clip, ...range }));
    expect(takenMoments([all, ...found], standard)).toEqual(
      found.map(({ start, end }) => ({ start, end })),
    );
    // What counts is how long it plays, not where it is.
    const reel: Clip = {
      ...all,
      cuts: [{ start: 20, end: talk.duration - 20, kind: "manual" }],
    };
    expect(takenMoments([reel], standard)).toHaveLength(2);
  });

  it("finds in each of several videos what is in it alone", () => {
    const start = Math.ceil(talk.duration);
    const again = talk.cues.map((cue) => ({
      ...cue,
      id: `again-${cue.id}`,
      start: cue.start + start,
      end: cue.end + start,
    }));
    const both = suggestClips(
      {
        cues: [...talk.cues, ...again],
        duration: start + talk.duration,
        parts: [
          { name: "a.mp4", start: 0 },
          { name: "b.mp4", start },
        ],
      },
      { ...standard, count: 100 },
    );
    const alone = suggestClips(talk, { ...standard, count: 100 });
    expect(alone.length).toBeGreaterThan(2);
    const facts = ({ start, end, title, score }: (typeof both)[0], by = 0) =>
      [(start + by).toFixed(2), (end + by).toFixed(2), title, score].join(" ");
    expect(both.map((clip) => facts(clip)).sort()).toEqual(
      alone.flatMap((clip) => [facts(clip), facts(clip, start)]).sort(),
    );
  });

  it("does not end a thought with the words of the next video", () => {
    const say = (start: number, text: string) => ({
      id: `cue-${start}`,
      start,
      end: start + 6,
      text,
    });
    const cues = [
      say(0, "The biggest mistake I ever made was hiring too fast."),
      say(6, "I had ten people in two months, and then I"),
      say(12, "Nobody tells you how lonely the first year is."),
      say(18, "That is why you should find somebody who did it before."),
    ];
    const parts = [
      { name: "a.mp4", start: 0 },
      { name: "b.mp4", start: 12 },
    ];
    const options = { minDuration: 10, maxDuration: 20, count: 5 };
    const found = suggestClips({ cues, duration: 24, parts }, options);
    expect(found.map(({ start }) => start)).toEqual([12, 0]);
    expect(found[0].reason).toContain("ends on a finished thought");
    // The first video was broken off, and is no better with another behind it.
    const [alone] = suggestClips(
      { cues: cues.slice(0, 2), duration: 12 },
      options,
    );
    expect(alone.reason).not.toMatch(/takeaway|finished/);
    expect(found[1]).toMatchObject({
      reason: alone.reason,
      score: alone.score,
      title: alone.title,
    });
  });

  it("never goes from one video into the next", () => {
    const whole = suggestClips(talk, { ...standard, count: 10 });
    // A joint in the middle of each moment that would be good otherwise.
    const joints = whole
      .map(({ start, end }) => Math.round((start + end) * 500) / 1000)
      .sort((a, b) => a - b);
    const parts = [0, ...joints].map((start) => ({ name: "a.mp4", start }));
    const clips = suggestClips(
      { ...talk, parts },
      { ...standard, minDuration: 10, count: 10 },
    );
    expect(clips.length).toBeGreaterThan(2);
    for (const { start, end } of clips)
      for (const joint of joints)
        expect(end < joint || start >= joint).toBe(true);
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

  it("shortens at the end of a clause or a word", () => {
    expect(shorten("Short enough", 40)).toBe("Short enough");
    expect(
      shorten("Raise your price early, because cheap customers leave", 40),
    ).toBe("Raise your price early");
    // Nothing loose is left at the end, and what just fits is not cut twice.
    for (const [text, limit, rest] of [
      ["We went there again — nobody knows why", 25, "We went there again"],
      [
        "It came from buffers (which are plain text)",
        32,
        "It came from buffers",
      ],
      ["The best part of it is that it works", 20, "The best part of it"],
      ["They call it 'cold', and it is", 22, "They call it 'cold'"],
    ] as const)
      expect(shorten(text, limit)).toBe(rest);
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
