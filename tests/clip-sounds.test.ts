import { describe, expect, it } from "vitest";
import {
  addedSounds,
  asOwnSounds,
  clipSounds,
  filmSounds,
  soundsIn,
  sortSounds,
} from "../src/lib/clip-sounds";
import { extentOf, soundKey, soundName } from "../src/lib/effect-sounds";
import type {
  Broll,
  BrollFilm,
  Clip,
  ClipSound,
  Cue,
  Happening,
  Project,
  TextOverlay,
} from "../src/lib/types";

const cue = (start: number, emoji?: string): Cue => ({
  ...{ id: `${start}`, text: "Some words", start, end: start + 2 },
  ...(emoji && { emoji }),
});
const text = (
  start: number,
  changes: Pick<Partial<TextOverlay>, "text" | "animation"> = {},
): TextOverlay => ({
  ...{ id: `text-${start}`, text: "Look", start, end: start + 3 },
  ...{ x: 50, y: 50, size: 8, style: "box", color: "#ffffff" },
  ...changes,
});
const own = (time: number, changes: Partial<ClipSound> = {}): ClipSound => ({
  ...{ id: `own-${time}`, time, sound: "ding" },
  ...changes,
});
type Changes = Partial<Pick<Clip, "cuts" | "speed" | "texts" | "sounds">>;
const clip = (start: number, end: number, changes: Changes = {}) => ({
  start,
  end,
  ...changes,
});
const left = (start: number, end: number) => ({
  kind: "manual" as const,
  start,
  end,
});
/** What is heard when, by the names of the sounds. */
const heard = (
  soundFor: Happening[] | undefined,
  project: Partial<Project>,
  range: ReturnType<typeof clip>,
) =>
  clipSounds({ cues: [], ...project, soundFor }, range).map(
    ({ sound, time }) => [soundKey(sound), Math.round(time * 1000) / 1000],
  );

describe("sounds by themselves", () => {
  it("are not there unless somebody wants them", () => {
    const busy = clip(0, 20, { cuts: [left(5, 9)], texts: [text(12)] });
    expect(heard(undefined, {}, busy)).toEqual([]);
    expect(heard([], {}, busy)).toEqual([]);
  });

  it("come where a clip leaves for another moment", () => {
    // Shortened pauses are no such place.
    const range = clip(10, 40, { cuts: [left(15, 20), left(25, 25.5)] });
    expect(heard(["jumps"], {}, range)).toEqual([["whoosh", 5]]);
    // Something that slides is quicker.
    expect(heard(["jumps"], { transition: "slide" }, range)).toEqual([
      ["swish", 5],
    ]);
    // Faster clips are there sooner.
    expect(heard(["jumps"], {}, { ...range, speed: 2 })).toEqual([
      ["whoosh", 2.5],
    ]);
  });

  it("come where another video begins", () => {
    const parts = [0, 8].map((start) => ({ name: `${start}.mp4`, start }));
    expect(heard(["jumps"], { parts }, clip(2, 20))).toEqual([["whoosh", 6]]);
    expect(heard(["jumps"], { parts }, clip(9, 20))).toEqual([]);
  });

  it("come while views are on their way", () => {
    const cropScenes = [{ time: 4, zoom: 200 }, { time: 9 }];
    const range = clip(2, 20, { cuts: [left(8, 12)] });
    // What changes in a part that is left out is not on its way.
    expect(heard(["views"], { cropScenes }, range)).toEqual([["swish", 2.25]]);
    expect(heard(["views"], { cropScenes, splitChange: "cut" }, range)).toEqual(
      [["swish", 2]],
    );
    // Nothing changes where a clip begins with a closer look.
    expect(heard(["views"], { cropScenes }, clip(4, 8))).toEqual([]);
    const split = { frameMode: "split" as const, splitScenes: cropScenes };
    expect(heard(["views"], split, clip(2, 8))).toEqual([["swish", 2.25]]);
  });

  it("come with pictures", () => {
    const broll = [3, 12, 30].map((start) => ({
      ...{ id: `${start}`, prompt: "", start, end: start + 2 },
    }));
    expect(heard(["pictures"], { broll }, clip(2, 20))).toEqual([
      ["swish", 1.05],
      ["swish", 10.05],
    ]);
    expect(
      heard(["pictures"], { broll }, clip(2, 20, { cuts: [left(11, 15)] })),
    ).toEqual([["swish", 1.05]]);
  });

  it("come with texts, and as long as somebody writes them", () => {
    const texts = [
      text(3),
      text(7, { animation: "type", text: "Three things".repeat(2) }),
      // Nobody types an emoji.
      text(14, { animation: "type", text: "🔥" }),
    ];
    const range = clip(0, 20, { texts });
    expect(heard(["texts"], {}, range)).toEqual([
      ["pop", 3],
      ["typing", 7],
      ["pop", 14],
    ]);
    const typed = (range: ReturnType<typeof clip>) =>
      clipSounds({ cues: [], soundFor: ["texts"] }, range)[1].seconds;
    expect(typed(range)).toBeCloseTo(1, 5);
    // There is less time for it in a clip that plays faster.
    expect(typed({ ...range, speed: 2 })).toBeCloseTo(0.9, 5);
  });

  it("come with what is really seen, as long as that takes to write", () => {
    const range = {
      ...clip(0, 20, {
        texts: [text(3, { animation: "type" }), text(9, { text: "" })],
      }),
      translated: {
        Spanish: { texts: { "text-3": "Three things".repeat(2) } },
        Hindi: { texts: { "text-9": "रोटी" } },
      },
    };
    const sounds = (captionLanguage?: Project["captionLanguage"]) =>
      clipSounds({ cues: [], soundFor: ["texts"], captionLanguage }, range);
    const [typed, ...others] = sounds();
    // Nobody hears a text that only says something in another language.
    expect(others).toEqual([]);
    expect(sounds("Spanish")).toHaveLength(1);
    expect(sounds("Spanish")[0].seconds).toBeGreaterThan(typed.seconds! * 2);
    expect(sounds("Hindi").map(({ time }) => time)).toEqual([3, 9]);
  });

  it("come with emoji in captions, but not all the time", () => {
    const cues = [cue(1, "🔥"), cue(1.8, "🚀"), cue(3), cue(5, "💡")];
    expect(heard(["emoji"], { cues, captionEmoji: true }, clip(0, 9))).toEqual([
      ["pop", 1],
      ["pop", 5],
    ]);
    expect(heard(["emoji"], { cues }, clip(0, 9))).toEqual([]);
    // What is said in a part that is left out is not seen either.
    expect(
      heard(
        ["emoji"],
        { cues, captionEmoji: true },
        clip(0, 12, { cuts: [left(4, 8)] }),
      ),
    ).toEqual([["pop", 1]]);
    expect(
      heard(
        ["emoji"],
        { cues, captionEmoji: true, captionStyle: "none" },
        clip(0, 9),
      ),
    ).toEqual([]);
  });

  it("are one at a time, and those that matter most", () => {
    const range = clip(0, 30, {
      cuts: [left(5, 10)],
      texts: [text(10.1), text(12)],
    });
    const cues = [cue(12.2, "🔥"), cue(14, "🔥")];
    const project = { cues, captionEmoji: true };
    const all: Happening[] = ["emoji", "texts", "jumps"];
    expect(heard(all, project, range)).toEqual([
      ["whoosh", 5],
      ["pop", 7],
      ["pop", 9],
    ]);
  });

  it("never come in a moment that has just begun", () => {
    const range = clip(5, 20, { texts: [text(3), text(5), text(5.1)] });
    expect(heard(["texts"], {}, range)).toEqual([]);
  });
});

describe("sounds that come by themselves, one by one", () => {
  const range = clip(5, 40, {
    cuts: [left(10, 20)],
    texts: [text(8), text(30, { animation: "type", text: "Typed words" })],
    speed: 1.5,
  });
  const cropScenes = [{ time: 24, zoom: 200 }];
  const project = { cues: [], cropScenes };
  const soundFor: Happening[] = ["jumps", "views", "texts"];

  it("say what they are for", () => {
    const added = addedSounds({ ...project, soundFor }, range);
    expect(added.map(({ happening }) => happening)).toEqual([
      "texts",
      "jumps",
      "views",
      "texts",
    ]);
    // Those that are hidden by one of somebody's own are not there.
    const taken = { ...range, sounds: [own(20)] };
    expect(
      addedSounds({ ...project, soundFor }, taken).map(
        ({ happening }) => happening,
      ),
    ).toEqual(["texts", "views", "texts"]);
  });

  it("sound the same once they are somebody's own", () => {
    const before = clipSounds({ ...project, soundFor }, range);
    let count = 0;
    const sounds = asOwnSounds(
      addedSounds({ ...project, soundFor }, range),
      range,
      () => `${count++}`,
    );
    expect(sounds.map(({ id }) => id)).toEqual(["0", "1", "2", "3"]);
    // The change of the view is heard in the middle of its way.
    expect(sounds.map(({ time }) => time)).toEqual([8, 20, 24.375, 30]);
    const after = clipSounds(project, { ...range, sounds });
    expect(after).toHaveLength(before.length);
    for (const [index, { time, ...sound }] of after.entries()) {
      const {
        time: was,
        happening,
        ...same
      } = {
        happening: undefined,
        ...before[index],
      };
      expect(sound).toEqual(same);
      expect(happening).toBeDefined();
      expect(time).toBeCloseTo(was, 5);
    }
  });

  it("have nothing to say after the clip", () => {
    // The view changes just before the end, and is on its way when it is over.
    const cropScenes = [{ time: 19.9, zoom: 200 }];
    expect(heard(["views"], { cropScenes }, clip(0, 20))).toEqual([]);
    expect(heard(["views"], { cropScenes }, clip(0, 21))).toHaveLength(1);
  });
});

describe("the names of sounds", () => {
  it("are those of effects and of files", () => {
    const file = { id: "abc", name: "Our jingle" };
    expect(soundName("drumroll")).toBe("Drum roll");
    expect(soundName(file)).toBe("Our jingle");
    expect([soundKey("drumroll"), soundKey(file)]).toEqual(["drumroll", "abc"]);
  });

  it("come with how long they are", () => {
    expect(extentOf("whoosh")).toEqual({ seconds: 0.9, lead: 0.42 });
    const file = { id: "abc", name: "Our jingle" };
    const files = [
      { id: "other", from: 0, to: 9 },
      { id: "abc", from: 0.5, to: 3 },
    ];
    expect(extentOf(file, files)).toEqual({ seconds: 2.5, lead: 0 });
    // One that is not on this device still can be seen and moved.
    expect(extentOf(file)).toEqual({ seconds: 1, lead: 0 });
  });
});

describe("sounds that somebody has put into a clip", () => {
  it("are heard at their moment", () => {
    const range = clip(5, 30, {
      cuts: [left(10, 15)],
      sounds: [own(7), own(12), own(20, { sound: "boom" }), own(40), own(3)],
    });
    expect(heard(undefined, {}, range)).toEqual([
      ["ding", 2],
      ["boom", 10],
    ]);
    expect(soundsIn(range).map(({ time }) => time)).toEqual([7, 20]);
  });

  it("belong to one half only where a clip is split", () => {
    const sounds = [own(10)];
    expect(soundsIn(clip(5, 10, { sounds }))).toEqual([]);
    expect(soundsIn(clip(10, 15, { sounds }))).toEqual(sounds);
  });

  it("have a volume, and keep others away", () => {
    const range = clip(0, 20, {
      sounds: [own(4, { volume: 150 }), own(4.1)],
      texts: [text(2), text(4.2), text(8)],
    });
    const all = clipSounds({ cues: [], soundFor: ["texts"] }, range);
    expect(all.map(({ time, gain }) => [time, gain])).toEqual([
      [2, 1],
      [4, 1.5],
      [4.1, 1],
      [8, 1],
    ]);
  });

  it("can end before they are over", () => {
    const sounds = [own(4, { sound: "applause", seconds: 1.2 }), own(9)];
    const all = clipSounds({ cues: [] }, clip(0, 20, { sounds }));
    expect(all.map(({ seconds }) => seconds)).toEqual([1.2, undefined]);
  });

  it("can be files of their own", () => {
    const file = { id: "abc", name: "Our jingle" };
    const range = clip(0, 20, { sounds: [own(4, { sound: file })] });
    expect(clipSounds({ cues: [] }, range)[0].sound).toBe(file);
    expect(heard(undefined, {}, range)).toEqual([["abc", 4]]);
  });

  it("are in the order in which they are heard", () => {
    const sounds = [own(9), own(2), own(5)];
    expect(sortSounds(sounds)?.map(({ time }) => time)).toEqual([2, 5, 9]);
    expect(sounds[0].time).toBe(9);
    expect(sortSounds([])).toBeUndefined();
  });
});

describe("the own sound of videos over a clip", () => {
  const film = (
    start: number,
    end: number,
    changes: Partial<BrollFilm> = {},
    id = "film",
  ): Broll => ({
    ...{ id, start, end, prompt: "Bakery", own: true },
    film: { seconds: 12, volume: 50, ...changes },
  });
  const only = [film(4, 9)];

  it("is only there if somebody wants to hear it", () => {
    const picture = { id: "a", start: 1, end: 3, prompt: "Bread", own: true };
    const silent = film(4, 9, { volume: undefined });
    expect(filmSounds({ broll: [picture, silent] }, clip(0, 20))).toEqual([]);
    expect(
      filmSounds({ broll: [film(4, 9, { volume: 0 })] }, clip(0, 20)),
    ).toEqual([]);
    expect(filmSounds({}, clip(0, 20))).toEqual([]);
    expect(filmSounds({ broll: only }, clip(0, 20))).toEqual([
      {
        sound: {
          ...{ id: "film", name: "Bakery" },
          film: { from: 0, until: 12, seconds: 5 },
        },
        time: 4,
        gain: 0.25,
      },
    ]);
    const loud = film(4, 9, { volume: 100, from: 2.5 });
    expect(filmSounds({ broll: [loud] }, clip(0, 20))).toMatchObject([
      { sound: { film: { from: 2.5, until: 12 } }, gain: 1 },
    ]);
    // It is not one of the sounds that can be changed one by one.
    expect(clipSounds({ cues: [], broll: only }, clip(0, 20))).toEqual([]);
  });

  it("goes on through cuts and other speeds, like its picture", () => {
    const at = (range: ReturnType<typeof clip>) =>
      filmSounds({ broll: only }, range).map(({ sound, time }) => [
        time,
        sound.film.seconds,
      ]);
    expect(at(clip(1, 20, { cuts: [left(2, 3), left(5, 6)] }))).toEqual([
      [2, 4],
    ]);
    expect(at(clip(2, 20, { speed: 2 }))).toEqual([[1, 2.5]]);
    // It begins with a clip that begins later, and ends with it.
    expect(at(clip(6, 8))).toEqual([[0, 2]]);
    // Nobody hears it where nobody sees it.
    expect(at(clip(9, 20))).toEqual([]);
    expect(at(clip(0, 20, { cuts: [left(3, 10)] }))).toEqual([]);
    expect(at(clip(0, 20, { cuts: [left(4.01, 10)] }))).toEqual([]);
  });

  it("stays the same wherever somebody moves it", () => {
    const keys = [0, 0.1, 0.7, 1 / 3, 12.345].map((moved) => {
      const item = film(4.2 + moved, 9.3 + moved);
      const [{ sound }] = filmSounds({ broll: [item] }, clip(0.3, 40));
      return soundKey(sound);
    });
    expect(new Set(keys).size).toBe(1);
    // It is another one where something else is heard.
    const other = (item: Broll) =>
      soundKey(filmSounds({ broll: [item] }, clip(0.3, 40))[0].sound);
    expect(other(film(4.2, 9.4))).not.toBe(keys[0]);
    expect(other(film(4.2, 9.3, { from: 1 }))).not.toBe(keys[0]);
    expect(other(film(4.2, 9.3, {}, "other"))).not.toBe(keys[0]);
    // How loud it is changes nothing about what has to be loaded.
    expect(other(film(4.2, 9.3, { volume: 10 }))).toBe(keys[0]);
    expect(soundName(filmSounds({ broll: only }, clip(0, 20))[0].sound)).toBe(
      "Bakery",
    );
  });

  it("is over after five minutes, or it would not fit into memory", () => {
    const long = film(10, 1000, { seconds: 2000 });
    const [{ sound }] = filmSounds({ broll: [long] }, clip(0, 1200));
    expect(sound.film.seconds).toBe(300);
  });
});
