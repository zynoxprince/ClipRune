import { describe, expect, it } from "vitest";
import {
  copySound,
  dragSound,
  momentBefore,
  momentNear,
  soundBlocks,
  soundsBetween,
  soundSpans,
  withFile,
  withLength,
} from "../src/lib/sound-edits";
import type { Extent } from "../src/lib/effect-sounds";
import {
  createProject,
  type Clip,
  type ClipSound,
  type Happening,
  type Project,
} from "../src/lib/types";

const clip = (
  start: number,
  end: number,
  changes: Partial<Clip> = {},
): Clip => ({
  ...{ id: `${start}`, title: "Clip", start, end },
  ...changes,
});
const left = (start: number, end: number) => ({
  kind: "manual" as const,
  start,
  end,
});
const sound = (time: number, changes: Partial<ClipSound> = {}): ClipSound => ({
  ...{ id: `sound-${time}`, time, sound: "ding" },
  ...changes,
});
const whoosh = { seconds: 0.9, lead: 0.4 };

describe("the moment of a sound", () => {
  it("is where the playhead is, if that is a part of the clip", () => {
    expect(momentNear(clip(5, 20), 12.34)).toBe(12.34);
    // A pause that is left out is no more than a place in what is heard.
    const tight = clip(5, 20, { cuts: [left(10, 11)] });
    expect(momentNear(tight, 10.5)).toBe(10.5);
  });

  it("is as near as it can be", () => {
    const cut = clip(5, 20, { cuts: [left(10, 15)] });
    expect(momentNear(cut, 2)).toBe(5);
    expect(momentNear(cut, 9.99)).toBe(9.99);
    expect(momentNear(cut, 12)).toBe(15);
    // Playback rests at the end, where nobody would hear it.
    expect(momentNear(cut, 19.9)).toBe(19.9);
    expect(momentNear(cut, 19.97)).toBe(19.5);
    expect(momentNear(cut, 20)).toBe(19.5);
    expect(momentNear(cut, 60)).toBe(19.5);
    expect(momentNear(clip(5, 5.3), 60)).toBe(5);
    expect(momentNear(clip(5, 20, { cuts: [left(5, 20)] }), 9)).toBe(5);
  });
});

describe("a sound on the timeline", () => {
  const soundSpan = (clip: Clip, item: ClipSound, extent: Extent) =>
    soundSpans(clip)(item, extent);

  it("is there from its beginning to its end", () => {
    expect(soundSpan(clip(0, 20), sound(4), whoosh)).toEqual({
      start: 3.6,
      end: 4.5,
    });
    expect(
      soundSpan(clip(0, 20), sound(4, { seconds: 0.6 }), whoosh),
    ).toMatchObject({ end: 4.2 });
  });

  it("takes more of a video that plays faster", () => {
    const span = soundSpan(clip(0, 20, { speed: 2 }), sound(4), whoosh);
    expect(span.start).toBeCloseTo(3.2, 6);
    expect(span.end).toBeCloseTo(5, 6);
  });

  it("goes on after a pause that is left out", () => {
    const tight = clip(0, 20, { cuts: [left(4.2, 5)] });
    const span = soundSpan(tight, sound(4), whoosh);
    expect(span).toEqual({ start: 3.6, end: 5.3 });
  });

  it("stays within its clip, and on its side of a jump", () => {
    expect(soundSpan(clip(4, 4.2), sound(4.1), whoosh)).toEqual({
      start: 4,
      end: 4.2,
    });
    const cut = clip(0, 20, { cuts: [left(4, 10)] });
    const after = soundSpan(cut, sound(10), whoosh);
    expect(after.start).toBe(10);
    expect(after.end).toBeCloseTo(10.5, 6);
    const before = soundSpan(cut, sound(3.9), whoosh);
    expect(before.start).toBeCloseTo(3.5, 6);
    expect(before.end).toBe(4);
  });

  it("can be listened to with what comes before it", () => {
    const tight = clip(2, 20, { cuts: [left(4, 10)] });
    expect(momentBefore(tight, sound(3), whoosh)).toBe(2);
    expect(momentBefore(tight, sound(15), whoosh)).toBeCloseTo(13.6, 6);
    // The end of the moment before, and not what is left out in between.
    expect(momentBefore(tight, sound(10), whoosh)).toBeCloseTo(2.6, 6);
  });

  it("can be dragged to any moment that is heard", () => {
    const cut = clip(2, 20, { cuts: [left(4, 10)] });
    const drag = (to: number) =>
      dragSound(sound(3, { volume: 70 }), "whole", to, cut, whoosh);
    expect(drag(3.5)).toEqual(sound(3, { volume: 70, time: 3.5 }));
    expect(drag(-5).time).toBe(2);
    expect(drag(7).time).toBe(10);
    expect(drag(99).time).toBeCloseTo(19.9, 6);
  });

  it("can end sooner, but not later than it does", () => {
    const applause = { seconds: 3.6, lead: 0 };
    const drag = (to: number, changes: Partial<Clip> = {}) =>
      dragSound(sound(5), "end", to, clip(2, 20, changes), applause).seconds;
    expect(drag(6.2)).toBe(1.2);
    expect(drag(5.01)).toBe(0.1);
    expect(drag(3)).toBe(0.1);
    // As long as it is by itself.
    expect(drag(8.6)).toBeUndefined();
    expect(drag(15)).toBeUndefined();
    expect(drag(7, { speed: 2 })).toBe(1);
    // It has begun before its moment.
    const end = dragSound(sound(5), "end", 5.2, clip(2, 20), whoosh);
    expect(end.seconds).toBeCloseTo(0.6, 6);
  });

  it("can go on if it is one of those that do", () => {
    const clock = { seconds: 3.1, lead: 0, every: 3 };
    const drag = (to: number) =>
      dragSound(sound(5), "end", to, clip(2, 200), clock).seconds;
    expect(drag(6)).toBe(1);
    expect(drag(8.1)).toBeUndefined();
    expect(drag(12.5)).toBe(7.5);
    expect(drag(190)).toBe(60);
    const all = { seconds: 2, lead: 0 };
    expect(withLength(sound(1, { seconds: 1 }), 2, all).seconds).toBe(
      undefined,
    );
    expect(withLength(sound(1), 1.234, all).seconds).toBe(1.23);
  });
});

describe("sounds of a part of a clip", () => {
  it("are those that begin in it", () => {
    const sounds = [sound(2), sound(5), sound(9)];
    expect(soundsBetween(sounds, { start: 2, end: 5 })).toEqual([sound(2)]);
    expect(soundsBetween(sounds, { start: 5, end: 20 })).toEqual([
      sound(5),
      sound(9),
    ]);
    expect(soundsBetween(sounds, { start: 6, end: 8 })).toBeUndefined();
  });
});

describe("sounds as the timeline shows them", () => {
  const project = (soundFor: Happening[]): Project => ({
    ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
    soundFor,
  });
  const own = sound(3, { id: "own", sound: { id: "file", name: "Gong" } });
  const cut = clip(2, 20, { cuts: [left(6, 10)], sounds: [own] });

  it("are there from when to when they are heard", () => {
    const files = [{ id: "file", from: 0.5, to: 2 }];
    expect(soundBlocks(cut, files)).toEqual([
      { id: "own", item: own, start: 3, end: 4.5 },
    ]);
    // Of a file that nobody knows, the moment is known.
    expect(soundBlocks(cut, [])[0].start).toBe(3);
  });

  it("tell those apart that nobody has put there", () => {
    const [first, second, ...others] = soundBlocks(cut, [], project(["jumps"]));
    expect(first).not.toHaveProperty("byItself");
    expect(second).toMatchObject({
      byItself: true,
      item: { sound: "whoosh", time: 10 },
      // It belongs to what comes next.
      start: 10,
    });
    expect(others).toEqual([]);
    expect(second.id).not.toBe(first.id);
    // It keeps its name, so that it is not drawn anew all the time.
    expect(soundBlocks(cut, [], project(["jumps"]))[1].id).toBe(second.id);
    expect(soundBlocks(cut, [], project([]))).toHaveLength(1);
  });
});

describe("a file that is chosen again", () => {
  const lost = { id: "file", name: "Gong" };
  const clips = [
    clip(0, 10, { sounds: [sound(1), sound(2, { sound: lost })] }),
    clip(10, 20),
  ];

  it("gives its name to all that use it", () => {
    const next = withFile(clips, { id: "file", name: "Bell" });
    expect(next[0].sounds!.map(({ sound }) => sound)).toEqual([
      "ding",
      { id: "file", name: "Bell" },
    ]);
    expect(next[0].sounds![1].time).toBe(2);
    expect(next[1]).toEqual(clips[1]);
    expect(next[1]).not.toHaveProperty("sounds");
  });

  it("changes nothing where that is the same", () => {
    expect(withFile(clips, lost)).toBe(clips);
    expect(withFile(clips, { id: "another", name: "Bell" })).toBe(clips);
  });
});

describe("one sound for every clip", () => {
  let ids = 0;
  const copy = (item: ClipSound, clips: Clip[], most = 200) => {
    const all = [clip(0, 10, { sounds: [item] }), ...clips];
    return copySound(item, all[0], all, most, () => `new-${ids++}`);
  };

  it("is as far from the beginning of each", () => {
    const { clips, count } = copy(sound(1, { volume: 50 }), [
      clip(20, 40),
      clip(50, 70, { speed: 2 }),
    ]);
    expect(count).toBe(2);
    expect(clips.map(({ sounds }) => sounds![0].time)).toEqual([1, 21, 52]);
    expect(clips[1].sounds![0]).toMatchObject({ sound: "ding", volume: 50 });
    expect(new Set(clips.map(({ sounds }) => sounds![0].id)).size).toBe(3);
  });

  it("is as far from the end where that is nearer", () => {
    const { clips } = copy(sound(9), [
      clip(20, 40),
      clip(50, 70, { cuts: [left(60, 69.5)] }),
    ]);
    expect(clips[1].sounds![0].time).toBe(39);
    // A second before its end, that clip is still in its first part.
    expect(clips[2].sounds![0].time).toBeCloseTo(59.5, 6);
  });

  it("leaves clips alone that have it, are full, or are too short", () => {
    const has = clip(20, 40, { sounds: [sound(21.05)] });
    const other = clip(50, 70, { sounds: [sound(55, { sound: "boom" })] });
    const short = clip(80, 80.9);
    const { clips, count } = copy(sound(1), [has, other, short]);
    expect(count).toBe(1);
    expect(clips[1]).toBe(has);
    // It is where it belongs among the others.
    expect(clips[2].sounds!.map(({ sound }) => sound)).toEqual([
      "ding",
      "boom",
    ]);
    expect(clips[3]).toBe(short);
    expect(copy(sound(1), [other], 1).count).toBe(0);
    // Nor does one that comes from the end begin before a clip.
    expect(copy(sound(6), [clip(20, 23)]).count).toBe(0);
  });
});
