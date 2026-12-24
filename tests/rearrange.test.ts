import { describe, expect, it } from "vitest";
import { projectForClip } from "../src/lib/appearance";
import { keptRanges } from "../src/lib/cuts";
import {
  movedTime,
  placeOf,
  type Arrangement,
  type Moves,
} from "../src/lib/moves";
import { startsOf } from "../src/lib/parts";
import { PROJECT_LIMITS } from "../src/lib/project-limits";
import { projectSchema } from "../src/lib/project-schema";
import {
  clipsWithout,
  rearranged,
  type NewcomersAs,
} from "../src/lib/rearrange";
import {
  createProject,
  type Clip,
  type ClipSound,
  type CropKeyframe,
  type Cut,
  type Project,
  type Scene,
  type SplitKeyframe,
  type TextOverlay,
} from "../src/lib/types";
import { viewsAt } from "../src/lib/views";

const FRAME = { width: 720, height: 1280 };
/** What all of them have become together. Its length is that of its parts. */
const joined = {
  media: { type: "video/mp4", size: 1000 },
  width: 1920,
  height: 1080,
  duration: Infinity,
};

/** Numbers that look random, and are the same every time. */
const dice = (seed: number) => () =>
  (seed = (seed * 16807) % 2147483647) / 2147483647;
type Random = () => number;
const ms = (time: number) => Math.round(time * 1000) / 1000;
const several = <T>(count: number, make: (index: number) => T): T[] =>
  Array.from({ length: count }, (_, index) => make(index));

/** Something of everything that belongs to moments of a video. */
function anyProject(random: Random): Project {
  const between = (from: number, to: number) => from + random() * (to - from);
  const upTo = (most: number) => Math.floor(random() * (most + 1));
  const chance = (share: number) => random() < share;
  const lengths = several(1 + upTo(4), () =>
    chance(0.5) ? ms(between(3, 20)) : between(3, 20),
  );
  const starts = startsOf(lengths);
  const duration = starts[lengths.length - 1] + lengths.at(-1)!;
  const percent = () => Math.round(between(0, 100));
  /** Moves within each video, and jumps from one to the next. */
  const inEach = <T>(point: () => T): (T & { time: number })[] =>
    lengths.flatMap((_, index) => {
      const start = starts[index];
      const end =
        index + 1 < lengths.length ? ms(starts[index + 1] - 0.001) : duration;
      const inside = several(upTo(3), (index) =>
        ms(start + (end - start) * (0.2 * (index + 1) + between(0, 0.15))),
      );
      return [start, ...inside, end].map((time) => ({ ...point(), time }));
    });
  const points = (): CropKeyframe[] =>
    inEach(() => ({ x: percent(), y: percent() }));
  const panels = (): SplitKeyframe[] =>
    inEach(() => {
      const part = () => ({ x: percent(), y: percent() });
      return { parts: chance(0.3) ? [part()] : [part(), part()] };
    });
  const scenes = (split: boolean): Scene[] => {
    const times = several(upTo(6), () => ms(between(0, duration - 0.1)));
    return [...new Set(times)]
      .sort((a, b) => a - b)
      .map((time) => ({
        time,
        ...(chance(0.7) && {
          [split && chance(0.5) ? "closer" : "only"]:
            split && chance(0.5) ? 1 : 0,
          zoom: Math.round(between(60, 300)),
          ...(chance(0.6) && { points: points() }),
        }),
      }));
  };
  const range = (least: number, longest: number) => {
    const start = ms(between(0, duration - least));
    const end = ms(Math.min(duration, start + between(least, longest)));
    return { start, end: Math.max(end, ms(start + least)) };
  };
  const clips = several(1 + upTo(3), (index): Clip => {
    const { start, end } = chance(0.3)
      ? { start: 0, end: duration }
      : range(1, duration);
    const cuts = several(upTo(4), (): Cut => {
      const from = between(start, end);
      return {
        start: from,
        end: Math.min(end, from + between(0.1, (end - start) / 3)),
        kind: chance(0.5) ? "manual" : "pause",
      };
    }).filter((cut) => cut.end > cut.start);
    const texts = several(upTo(3), (index): TextOverlay => {
      const from = between(start, end - 0.5);
      const isWhole = chance(0.3);
      return {
        id: `text ${index}`,
        text: `text ${index}`,
        start: isWhole ? start : from,
        end: isWhole ? end : from + between(0.5, 4),
        x: 50,
        y: 50,
        size: 6,
        style: "box",
        color: "#ffffff",
      };
    });
    const split = chance(0.4);
    return {
      id: `clip ${index}`,
      title: `Clip ${index}`,
      start,
      end,
      ...(cuts.length && { cuts }),
      ...(texts.length && { texts }),
      appearance: {
        ...(split ? { frameMode: "split" as const } : {}),
        ...(chance(0.5) && {
          [split ? "splitKeyframes" : "cropKeyframes"]: split
            ? panels()
            : points(),
        }),
        ...(chance(0.6) && {
          [split ? "splitScenes" : "cropScenes"]: scenes(split),
        }),
      },
    };
  });
  const said = lengths.flatMap((length, part) => {
    const cues: { start: number; end: number; text: string }[] = [];
    for (let time = starts[part]; time < starts[part] + length - 1;) {
      const end = Math.min(starts[part] + length, time + between(0.5, 2));
      cues.push({ start: time, end, text: `${part}: ${cues.length}` });
      time = end + between(0, 0.8);
    }
    return cues;
  });
  return {
    ...createProject("Everything", duration, "all.mp4", 1920, 1080),
    ...(lengths.length > 1 && {
      parts: lengths.map((_, index) => ({
        name: `video ${index}.mp4`,
        start: starts[index],
      })),
    }),
    cues: said.map((cue, index) => ({ ...cue, id: `cue ${index}` })),
    words: said,
    bleeps: several(upTo(3), (index) => {
      const { start, end } = range(0.2, 0.9);
      return {
        ...{ id: `bleep ${index}`, start, end },
        ...(chance(0.5) && {
          of: [start, start + 0.1] as [number, number],
          text: "word",
        }),
      };
    }),
    broll: several(upTo(3), (index) => ({
      ...range(0.5, 5),
      id: `picture ${index}`,
      prompt: `picture ${index}`,
    })),
    ...(chance(0.5) && { cropKeyframes: points() }),
    clips,
  };
}

/** Some of its videos in any order, with others between them. */
function anyOrder(project: Project, random: Random): Arrangement {
  const all = [...(project.parts ?? [0]).keys()];
  const shuffled = all
    .map((index) => ({ index, by: random() }))
    .sort((a, b) => a.by - b.by)
    .map(({ index }) => index);
  const some = random() < 0.5 ? all : shuffled;
  const stay = some.slice(0, 1 + Math.floor(random() * some.length));
  const order: Arrangement[number][] = [...stay];
  for (let count = Math.floor(random() * 3); count > 0; count--)
    order.splice(Math.floor(random() * (order.length + 1)), 0, {
      name: `new ${count}.mp4`,
      duration: 2 + random() * 9,
    });
  return order;
}

type Case = {
  /** Finds it again if something is wrong with it. */
  seed: number;
  before: Project;
  after: Project;
  moves: Moves;
  as: NewcomersAs;
};
/** Many projects whose videos have changed places. */
function* cases(count: number): Generator<Case> {
  for (let seed = 1; seed <= count; seed++) {
    const random = dice(seed * 7919);
    for (let round = 0; round < 10; round++) random();
    const before = anyProject(random);
    const order = anyOrder(before, random);
    const as: NewcomersAs =
      random() < 0.3
        ? "nothing"
        : random() < 0.5
          ? "clips"
          : { partOf: before.clips[0].id };
    const { project: after, moves } = rearranged(before, order, joined, as);
    yield { seed, before, after, moves, as };
  }
}
/** Every tenth of a second that a clip shows, and where that is now. */
function* momentsIn(clip: Clip, moves: Moves) {
  for (const [start, end] of keptRanges(clip)) {
    // What is left between two cuts can be too short to be worth keeping.
    if (end - start < 0.5) continue;
    // Scenes begin on whole milliseconds, so none of these is at an edge.
    for (let time = start + 0.0313; time < end - 0.03; time += 0.1) {
      const place = placeOf(moves, time);
      if (!place) continue;
      const { start: from, end: to } = place.from!;
      // The same goes for what is left at the edge of a video.
      const near = Math.min(time, to) - Math.max(from, start);
      const left = Math.min(end, to) - Math.max(from, start);
      // Nothing begins in the millisecond between two videos.
      if (left < 0.5 || near < 0.01 || time > to) continue;
      yield { time, now: movedTime(place, time) };
    }
  }
}
const shows = (clip: Clip, time: number) =>
  keptRanges(clip).some(([start, end]) => time >= start && time <= end);

/** What is seen where in the frame, as numbers. */
const seenAt = (styled: Project, time: number) =>
  viewsAt(styled, time, FRAME).flatMap(({ place, focus, zoom }) => [
    ...[place.x, place.y, place.width, place.height],
    ...[focus.x, focus.y, zoom],
  ]);

const COUNT = 250;
type Range = { start: number; end: number };
const middle = ({ start, end }: Range) => (start + end) / 2;
const isAt = (time: number) => (item: Range) =>
  time >= item.start && time < item.end;
const overlap = (a: Range, b: Range) =>
  Math.min(a.end, b.end) - Math.max(a.start, b.start);
const has = (id: string) => (item: { id: string }) => item.id === id;

describe("a project whose videos have changed places", () => {
  it("is a project that can be saved", () => {
    for (const { before, after } of cases(COUNT)) {
      expect(projectSchema.safeParse(before).error).toBeUndefined();
      expect(projectSchema.safeParse(after).error).toBeUndefined();
    }
  });

  it("says what was said, where that is seen now", () => {
    for (const { before, after, moves } of cases(COUNT)) {
      const stays = before.cues.filter((cue) => placeOf(moves, middle(cue)));
      expect(after.cues).toHaveLength(stays.length);
      expect(after.words).toHaveLength(stays.length);
      for (const { id, start, end, text } of stays)
        for (const share of [0.1, 0.5, 0.9]) {
          const time = start + share * (end - start);
          const now = movedTime(placeOf(moves, time)!, time);
          expect(after.cues.filter(isAt(now))).toEqual([
            expect.objectContaining({ id, text }),
          ]);
          expect(after.words!.filter(isAt(now))).toEqual([
            expect.objectContaining({ text }),
          ]);
        }
      // Nobody has said anything yet in what is new.
      for (const place of moves.places)
        if (!place.from)
          expect(after.cues.some((cue) => overlap(cue, place) > 0)).toBe(false);
      for (const list of [after.cues, after.words!, after.broll ?? []])
        for (const [index, { start }] of list.entries())
          expect(start).toBeGreaterThanOrEqual(list[index - 1]?.start ?? 0);
    }
  });

  it("still leaves out what nobody gets to hear", () => {
    let count = 0;
    for (const { before, after, moves } of cases(COUNT)) {
      for (const bleep of before.bleeps ?? []) {
        const now = after.bleeps?.find(has(bleep.id));
        const place = placeOf(moves, middle(bleep));
        if (!place) {
          expect(now).toBeUndefined();
          continue;
        }
        const { start: from, end: to } = place.from!;
        if (bleep.start < from || bleep.end > to) continue;
        const at = (time: number) => expect.closeTo(movedTime(place, time), 5);
        expect(now).toEqual({
          ...bleep,
          ...{ start: at(bleep.start), end: at(bleep.end) },
          ...(bleep.of && { of: bleep.of.map(at) }),
        });
        count++;
      }
    }
    expect(count).toBeGreaterThan(COUNT);
  });

  it("has pictures and texts over what they were made for", () => {
    let count = 0;
    for (const { before, after, moves } of cases(COUNT)) {
      for (const picture of before.broll ?? []) {
        const now = after.broll?.find(has(picture.id));
        const whole = moves.places.find(
          ({ from }) =>
            from && picture.start >= from.start && picture.end <= from.end,
        );
        if (!whole) continue;
        expect(now).toEqual({
          ...picture,
          start: expect.closeTo(movedTime(whole, picture.start), 5),
          end: expect.closeTo(movedTime(whole, picture.end), 5),
        });
        count++;
      }
      for (const clip of before.clips)
        for (const text of clip.texts ?? []) {
          const now = after.clips.find(has(clip.id));
          const shown = now?.texts?.find(has(text.id));
          if (text.start <= clip.start && text.end >= clip.end) {
            if (now)
              expect(shown).toMatchObject({ start: now.start, end: now.end });
            continue;
          }
          const whole = moves.places.find(
            ({ from }) =>
              from && text.start >= from.start && text.end <= from.end,
          );
          if (!whole || !now) continue;
          expect(shown).toEqual({
            ...text,
            start: expect.closeTo(movedTime(whole, text.start), 5),
            end: expect.closeTo(movedTime(whole, text.end), 5),
          });
          count++;
        }
    }
    expect(count).toBeGreaterThan(COUNT);
  });

  it("shows nothing in its clips that was not there before", () => {
    for (const { seed, before, after, moves, as } of cases(COUNT)) {
      const fresh = after.clips.filter(({ id }) => !before.clips.some(has(id)));
      const added = moves.places.filter(({ from }) => !from);
      expect(fresh.map(({ start, end }) => ({ start, end }))).toEqual(
        as === "clips" ? added : [],
      );
      for (const clip of before.clips) {
        const now = after.clips.find(has(clip.id));
        if (!now) continue;
        const allowed = typeof as === "object" && as.partOf === clip.id;
        for (const [start, end] of keptRanges(now))
          for (const place of moves.places) {
            const [first, last] = [
              Math.max(start, place.start),
              Math.min(end, place.end),
            ];
            // A cut can be too short to be worth it, once a part of it is gone.
            if (last - first < 0.1) continue;
            if (!place.from) {
              expect(allowed).toBe(true);
              continue;
            }
            for (let time = first + 0.09; time < last - 0.09; time += 0.1) {
              const old = time - place.start + place.from.start;
              const what = `${seed}, ${clip.id} at ${time}`;
              expect(shows(clip, old), what).toBe(true);
            }
          }
        if (allowed)
          for (const { start, end } of added)
            for (let time = start + 0.01; time < end; time += 0.1)
              expect(shows(now, time)).toBe(true);
      }
    }
  });

  it("shows in each clip what it has shown before, looking the same", () => {
    let count = 0;
    for (const { seed, before, after, moves } of cases(COUNT))
      for (const clip of before.clips) {
        const now = after.clips.find(has(clip.id));
        const [was, is] = [
          projectForClip(before, clip),
          projectForClip(after, now),
        ];
        for (const moment of momentsIn(clip, moves)) {
          expect(now, clip.title).toBeDefined();
          expect(shows(now!, moment.now)).toBe(true);
          const [a, b] = [seenAt(was, moment.time), seenAt(is, moment.now)];
          expect(b).toHaveLength(a.length);
          // The end of a video can come a millisecond sooner than it did.
          const apart = a.map((value, index) => Math.abs(value - b[index]));
          const what = `${seed}, ${clip.id} at ${moment.time}`;
          expect(Math.max(...apart), what).toBeLessThan(0.5);
          count++;
        }
      }
    expect(count).toBeGreaterThan(5000);
  });
});

describe("some videos in another order", () => {
  /** Two videos of ten seconds, with something in each of them. */
  const said = (id: string, start: number, text: string) => ({
    id,
    start,
    end: start + 2,
    text,
  });
  const project: Project = {
    ...createProject("Trip", 20, "trip.mp4", 1920, 1080),
    parts: [
      { name: "Trip 1.mp4", start: 0 },
      { name: "Trip 2.mp4", start: 10 },
    ],
    cues: [said("one", 1, "First"), said("two", 12, "Second")],
    clips: [
      { id: "a", title: "A", start: 0, end: 9 },
      { id: "b", title: "B", start: 11, end: 19 },
    ],
  };
  const fresh = (name: string, duration = 5) => ({ name, duration });
  const text = (id: string, start: number, end: number): TextOverlay => ({
    ...{ id, text: id, start, end, x: 50, y: 50 },
    ...{ size: 6, style: "box", color: "#ffffff" },
  });
  const made = (
    order: Arrangement,
    as?: NewcomersAs,
    before: Project = project,
    source = joined,
  ) => rearranged(before, order, source, as).project;
  const namesIn = ({ parts }: Project) => parts?.map(({ name }) => name);

  it("is called after what it is made of now", () => {
    const more = made([1, fresh("Trip 3.mp4"), 0]);
    expect(more.fileName).toBe("Trip.mp4");
    expect(more.parts).toEqual([
      { name: "Trip 2.mp4", start: 0 },
      { name: "Trip 3.mp4", start: 10 },
      { name: "Trip 1.mp4", start: 15 },
    ]);
    const media = { type: "video/webm", size: 1000 };
    expect(
      made([1, 0], "nothing", project, { ...joined, media }).fileName,
    ).toBe("Trip.webm");
    // The name of a project is somebody's own.
    expect(more.name).toBe("Trip");
  });

  it("still knows that no other file has the voice of somebody", () => {
    const spoken: Project = {
      ...{ ...project, fileName: "Trip with voice-over.mp4" },
      voiceOver: { bytes: 500 },
    };
    const more = made([1, fresh("Trip 3.mp4"), 0], "nothing", spoken);
    expect(more.fileName).toBe("Trip with voice-over.mp4");
    expect(more.voiceOver).toEqual({ bytes: joined.media.size });
    // Its parts are called like the files that they are from.
    const one = { ...spoken, parts: undefined };
    const two = made([0, fresh("Beach.mp4")], "nothing", one);
    expect(namesIn(two)).toEqual(["Trip.mp4", "Beach.mp4"]);
    expect(two.fileName).toBe("Trip and 1 more with voice-over.mp4");
    // Even alone, it is not the file that it once was.
    const [first] = project.parts!;
    const alone = made([0], "nothing", spoken);
    expect(alone.parts).toBeUndefined();
    expect(alone.fileName).toBe(
      first.name.replace(".mp4", " with voice-over.mp4"),
    );
    expect(made([1, 0])).not.toHaveProperty("voiceOver");
    // The same goes for the sound of another recording.
    const separateSound = { bytes: 500 };
    const heard = made([1, 0], "nothing", { ...spoken, separateSound });
    const bytes = joined.media.size;
    expect(heard).toMatchObject({
      fileName: "Trip with separate sound and voice-over.mp4",
      ...{ separateSound: { bytes }, voiceOver: { bytes } },
    });
  });

  it("still knows in which of them nobody talks", () => {
    const [first, second] = project.parts!;
    const parts = [first, { ...second, speechless: true as const }];
    const next = made([1, fresh("New.mp4"), 0], "nothing", {
      ...project,
      parts,
    });
    expect(next.parts!.map(({ speechless }) => speechless)).toEqual([
      true,
      undefined,
      undefined,
    ]);
    expect(next.parts![1]).not.toHaveProperty("speechless");
  });

  it("has its chapters where these are now, and one for each new video", () => {
    const chapters = [
      { id: "hello", time: 0, title: "Hello" },
      { id: "rent", time: 5, title: "The rent" },
    ];
    const added = { ...fresh("Bike tour.mp4", 8), title: "Our bikes" };
    const order = [added, 1, 0, fresh("IMG_2041.MOV")];
    const next = made(order, "nothing", { ...project, chapters });
    expect(next.chapters?.map(({ time, title }) => [time, title])).toEqual([
      [0, "Our bikes"],
      [8, "The rent"],
      [18, "Hello"],
      [23, "The rent"],
      [28, ""],
    ]);
    expect(projectSchema.safeParse(next).success).toBe(true);
    // Nobody has asked for chapters there.
    expect(made(order)).not.toHaveProperty("chapters");
  });

  it("takes over the chapters that a new video brings", () => {
    const stream = {
      ...fresh("Stream.mp4", 60),
      chapters: [
        { time: 0, title: "Start" },
        { time: 30, title: "The boss fight" },
      ],
    };
    const shown = ({ chapters }: Project) =>
      chapters?.map(({ time, title }) => [time, title]);
    const chapters = [{ id: "all", time: 0, title: "The whole trip" }];
    const next = made([1, stream, 0], "nothing", { ...project, chapters });
    expect(shown(next)).toEqual([
      [0, "The whole trip"],
      [10, "Start"],
      [40, "The boss fight"],
      [70, "The whole trip"],
    ]);
    // What was there before needs some then, too.
    expect(shown(made([1, stream, 0]))).toEqual([
      [0, "Trip 2"],
      [10, "Start"],
      [40, "The boss fight"],
      [70, "Trip 1"],
    ]);
    const single = { ...project, parts: undefined, fileName: "Beach day.mp4" };
    expect(shown(made([0, stream], "nothing", single))).toEqual([
      [0, "Beach day"],
      [20, "Start"],
      [50, "The boss fight"],
    ]);
  });

  it("still knows which voices nobody has written down yet", () => {
    const before: Project = {
      ...project,
      unwritten: [
        { start: 2, end: 4 },
        { start: 8, end: 12 },
      ],
    };
    const next = made([1, fresh("New.mp4"), 0], "nothing", before);
    expect(next.unwritten).toEqual([
      { start: 0, end: 2 },
      { start: 17, end: 19 },
      { start: 23, end: 25 },
    ]);
    expect(made([1], "nothing", before).unwritten).toEqual([
      { start: 0, end: 2 },
    ]);
    const first = { ...before, unwritten: [{ start: 2, end: 4 }] };
    expect(made([1], "nothing", first).unwritten).toBeUndefined();
    expect(made([1, 0])).not.toHaveProperty("unwritten");
  });

  it("is a video like any other if only one of them is left", () => {
    const left = made([1]);
    expect(left).toMatchObject({ fileName: "Trip 2.mp4", duration: 10 });
    expect(left.parts).toBeUndefined();
    expect(left.cues).toEqual([said("two", 2, "Second")]);
    expect(left.clips).toEqual([{ id: "b", title: "B", start: 1, end: 9 }]);
  });

  it("begins with one video, and has parts from then on", () => {
    const single = { ...project, parts: undefined };
    expect(namesIn(made([0, fresh("Outro.mp4")], "nothing", single))).toEqual([
      "trip.mp4",
      "Outro.mp4",
    ]);
  });

  it("lists its clips in the order in which they are seen", () => {
    const ids = (project: Project) => project.clips.map(({ id }) => id);
    expect(ids(made([1, 0]))).toEqual(["b", "a"]);
    // Somebody or something has sorted these by something else.
    const [a, b] = project.clips;
    expect(ids(made([1, 0], "nothing", { ...project, clips: [b, a] }))).toEqual(
      ["b", "a"],
    );
    expect(ids(made([0, 1], "nothing", { ...project, clips: [b, a] }))).toEqual(
      ["b", "a"],
    );
  });

  it("calls new clips like their file, if that says something", () => {
    const { clips } = made(
      [
        0,
        1,
        fresh("At the harbor.mp4"),
        fresh("IMG_0412.MOV"),
        { ...fresh("x.mp4"), title: "Its own title" },
      ],
      "clips",
    );
    expect(clips.map(({ title }) => title)).toEqual([
      "A",
      "B",
      "At the harbor",
      "Clip 4",
      "Its own title",
    ]);
    expect(new Set(clips.map(({ id }) => id)).size).toBe(5);
  });

  it("knows which clips nothing would be left of", () => {
    const ids = (order: Arrangement) =>
      clipsWithout(project, order).map(({ id }) => id);
    expect(ids([1, 0])).toEqual([]);
    expect(ids([1])).toEqual(["a"]);
    expect(ids([fresh("x.mp4"), 0])).toEqual(["b"]);
  });

  it("takes along what AI has found, which was paid for", () => {
    const run = { createdAt: 1, model: "a model", status: "complete" as const };
    const before: Project = {
      ...project,
      analyses: [
        {
          ...run,
          ...{ minDuration: 5, maxDuration: 30, count: 3, focus: "" },
          id: "found",
          clips: [
            { id: "x", title: "X", start: 2, end: 8 },
            { id: "y", title: "Y", start: 12, end: 18 },
          ],
        },
      ],
      translations: [
        {
          ...run,
          id: "german",
          language: "German",
          source: project.cues,
          translated: [
            { id: "one", text: "Erstens" },
            { id: "two", text: "Zweitens" },
          ],
        },
      ],
    };
    const swapped = made([1, 0], "nothing", before);
    expect(swapped.analyses![0].clips).toEqual([
      { id: "x", title: "X", start: 12, end: 18 },
      { id: "y", title: "Y", start: 2, end: 8 },
    ]);
    expect(swapped.translations![0].source).toEqual(swapped.cues);
    const left = made([1], "nothing", before);
    expect(left.analyses![0]).toMatchObject({
      id: "found",
      clips: [{ id: "y", start: 2, end: 8 }],
    });
    expect(left.translations![0]).toMatchObject({
      source: [{ id: "two", start: 2 }],
      translated: [{ id: "two", text: "Zweitens" }],
    });
    // A translation of nothing helps nobody.
    const other = { ...before, cues: [before.cues[0]] };
    other.translations = [
      {
        ...before.translations![0],
        source: [before.cues[0]],
        translated: [{ id: "one", text: "Erstens" }],
      },
    ];
    expect(made([1], "nothing", other).translations).toEqual([]);
  });

  it("is a recorded screen as long as there is nothing else in it", () => {
    const screen = { ...project, screenOnly: true };
    const also = "Screen Recording 2026-12-21 at 09.30.00.mp4";
    expect(made([1, 0], "nothing", screen).screenOnly).toBe(true);
    expect(made([0, 1, fresh(also)], "nothing", screen).screenOnly).toBe(true);
    expect(
      made([0, 1, fresh("Me.mp4")], "nothing", screen).screenOnly,
    ).toBeUndefined();
    expect("screenOnly" in made([0, 1, fresh(also)])).toBe(false);
  });

  it("keeps the size of a picture that stands for a sound", () => {
    const podcast = { ...project, audioOnly: true, width: 1400, height: 1400 };
    expect(made([1, 0], "nothing", podcast)).toMatchObject({
      width: 1400,
      height: 1400,
    });
    const larger = { ...joined, width: 2560, height: 1440 };
    expect(made([1, 0], "nothing", project, larger)).toMatchObject({
      width: 2560,
      height: 1440,
    });
  });

  it("forgets a sound wave that shows another order", () => {
    const waveform = { peaks: [0.1, 0.2], duration: 20 };
    const heard = { ...project, waveform };
    expect(made([1, 0], "nothing", heard).waveform).toBeUndefined();
  });

  it("keeps a caption with the video that most of it is in", () => {
    const over = { ...said("over", 9.5, "Over"), end: 11 };
    const cues = [over, said("two", 12, "Second")];
    expect(made([1], "nothing", { ...project, cues }).cues).toEqual([
      { ...over, start: 0, end: 1 },
      said("two", 2, "Second"),
    ]);
    expect(made([0], "nothing", { ...project, cues }).cues).toEqual([]);
  });

  it("does not touch what stays where it is", () => {
    const words = [{ text: "First", start: 1.23456789, end: 2 }];
    const before = { ...project, words };
    const { cues, words: after } = made([0, 1, fresh("x.mp4")], "clips", {
      ...before,
    });
    expect(cues).toBe(project.cues);
    expect(after).toBe(words);
  });

  it("keeps words that take no time, but no captions that would not", () => {
    const word = { text: "a", start: 12, end: 12 };
    const words = [word, { text: "bit", start: 12, end: 13 }];
    expect(made([1, 0], "nothing", { ...project, words }).words).toEqual([
      { ...word, start: 2, end: 2 },
      { ...words[1], start: 2, end: 3 },
    ]);
    // The finished file can be a tiny bit shorter than what went into it.
    const last = { ...said("last", 19.99, "End"), end: 20 };
    const shorter = { ...joined, duration: 19.98 };
    const { cues, clips, duration } = made(
      [0, 1],
      "nothing",
      {
        ...project,
        cues: [...project.cues, last],
        clips: [
          {
            ...{ id: "c", title: "C", start: 11, end: 20 },
            texts: [text("a", 19.99, 20), text("b", 12, 13)],
          },
        ],
      },
      shorter,
    );
    expect(duration).toBe(19.98);
    expect(cues).toEqual(project.cues);
    expect(clips[0].end).toBe(19.98);
    expect(clips[0].texts!.map(({ id }) => id)).toEqual(["b"]);
  });

  it("shows a picture where most of it was, unless it would only flicker", () => {
    const over = (start: number, end: number, order: Arrangement) =>
      made(order, "nothing", {
        ...project,
        broll: [{ id: "p", prompt: "", start, end }],
      }).broll?.map(({ start, end }) => [start, end]);
    expect(over(9, 12, [1, 0])).toEqual([[0, 2]]);
    expect(over(8, 11, [1, 0])).toEqual([[18, 20]]);
    expect(over(9.7, 12, [0])).toBeUndefined();
    // Something this short has never been seen for longer.
    expect(over(9.5, 10.3, [0])).toEqual([[9.5, 10]]);
    expect(over(9.8, 10.2, [0])).toEqual([[9.8, 10]]);
  });

  it("cuts out what comes in between, but not what belongs to the clip", () => {
    const clips = [{ id: "c", title: "C", start: 0, end: 20 }];
    const both = { ...project, clips };
    const order = [0, fresh("x.mp4"), 1];
    expect(made(order, "nothing", both).clips).toEqual([
      {
        ...clips[0],
        end: 25,
        cuts: [{ start: 9.999, end: 15, kind: "manual" }],
      },
    ]);
    expect(made(order, { partOf: "c" }, both).clips).toEqual([
      { ...clips[0], end: 25 },
    ]);
  });

  it("begins and ends a clip with something that it shows", () => {
    // It has left out where the one video ends and the other one begins.
    const cuts = [{ start: 9, end: 11, kind: "manual" as const }];
    const clips = [{ id: "c", title: "C", start: 0, end: 20, cuts }];
    expect(made([1, 0], "nothing", { ...project, clips }).clips).toEqual([
      { id: "c", title: "C", start: 1, end: 19 },
    ]);
  });

  it("aims a clip like before, and new parts of it as usual", () => {
    const cropKeyframes = [{ time: 12, x: 80, y: 40 }];
    const appearance = { cropX: 20, cropY: 30, cropKeyframes };
    const clip = { id: "c", title: "C", start: 11, end: 20, appearance };
    const before = { ...project, clips: [clip] };
    const track = (order: Arrangement, as?: NewcomersAs) =>
      made(order, as, before).clips[0].appearance!.cropKeyframes;
    expect(track([1, fresh("x.mp4")], { partOf: "c" })).toEqual([
      { time: 2, x: 80, y: 40 },
      { time: 9.999, x: 80, y: 40 },
      { time: 10, x: 20, y: 30 },
    ]);
    // Nobody sees what the clip does not show.
    expect(track([1, fresh("x.mp4")])).toEqual([{ time: 2, x: 80, y: 40 }]);
  });

  describe("with texts", () => {
    const clip = { id: "c", title: "C", start: 0, end: 20 };
    const texts = (
      order: Arrangement,
      own: TextOverlay[],
      as?: NewcomersAs,
      range = clip,
    ) =>
      made(order, as, {
        ...project,
        clips: [{ ...range, texts: own }],
      }).clips[0].texts!.map(({ id, start, end }) => [id, start, end]);

    it("shows them where most of them was, and in their order", () => {
      const own = [text("one", 2, 4), text("over", 9, 12), text("two", 14, 16)];
      expect(texts([1, 0], own)).toEqual([
        ["over", 0, 2],
        ["two", 4, 6],
        ["one", 12, 14],
      ]);
    });

    it("goes by what was seen of them", () => {
      const own = [text("long", 7, 12)];
      const shorter = { ...clip, start: 2, end: 9 };
      expect(texts([1, 0], own, "nothing", shorter)).toEqual([
        ["long", 17, 19],
      ]);
    });

    it("leaves no translations behind of those that are gone", () => {
      const own = [text("one", 2, 4), text("two", 14, 16)];
      const translated: Clip["translated"] = {
        Spanish: { headline: "Título", texts: { one: "Uno", two: "Dos" } },
        French: { texts: { two: "Deux" } },
      };
      const [left] = made([0], undefined, {
        ...project,
        clips: [{ ...clip, texts: own, translated }],
      }).clips;
      expect(left.texts?.map(({ id }) => id)).toEqual(["one"]);
      expect(left.translated).toEqual({
        Spanish: { headline: "Título", texts: { one: "Uno" } },
      });
    });

    it("goes on with them behind what nobody sees", () => {
      const order = [0, fresh("x.mp4"), 1];
      const own = [text("over", 8, 12)];
      expect(texts(order, own)).toEqual([["over", 8, 17]]);
      // Here, everybody would see it over the new video.
      expect(texts(order, own, { partOf: "c" })).toEqual([["over", 15, 17]]);
    });
  });

  it("has every sound at what it was put to", () => {
    const sounds = [1, 10, 19].map((time): ClipSound => ({
      ...{ id: `${time}`, time, sound: "ding", volume: 50 },
    }));
    const clip = { id: "c", title: "C", start: 0, end: 20, sounds };
    const timesIn = (order: Arrangement, clips: Clip[] = [clip]) =>
      made(order, "nothing", { ...project, clips }).clips.map(({ sounds }) =>
        sounds?.map(({ id, time }) => [id, time]),
      );
    expect(timesIn([1, 0])).toEqual([
      [
        ["10", 0],
        ["19", 9],
        ["1", 11],
      ],
    ]);
    expect(timesIn([fresh("x.mp4"), 0, 1])).toEqual([
      [
        ["1", 6],
        ["10", 15],
        ["19", 24],
      ],
    ]);
    // Those of a video that is left out go with it.
    expect(timesIn([1])).toEqual([
      [
        ["10", 0],
        ["19", 9],
      ],
    ]);
    const first = [{ ...clip, sounds: sounds.slice(0, 1) }];
    expect(timesIn([1], first)).toEqual([undefined]);
  });

  it("has room for names and titles that are very long", () => {
    const name = `${"long ".repeat(100)}.mp4`;
    const { parts, clips } = made([0, fresh(name)], "clips");
    expect(parts![1].name).toHaveLength(PROJECT_LIMITS.fileNameCharacters);
    expect(clips.at(-1)!.title).toHaveLength(
      PROJECT_LIMITS.clipTitleCharacters,
    );
  });

  it("lets a clip go of which only a flicker would be left", () => {
    const clips = [{ id: "c", title: "C", start: 9.85, end: 15 }];
    expect(made([0], "nothing", { ...project, clips }).clips).toEqual([]);
    expect(clipsWithout({ ...project, clips }, [0])).toEqual(clips);
    expect(made([1], "nothing", { ...project, clips }).clips).toEqual([
      { id: "c", title: "C", start: 0, end: 5 },
    ]);
  });
});
