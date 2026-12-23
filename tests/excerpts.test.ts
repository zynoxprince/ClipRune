import { describe, expect, it } from "vitest";
import {
  excerptFrom,
  excerptOf,
  inSource,
  listenedTo,
  partOf,
  saidWithin,
  samplesOf,
  uncaptioned,
  videosIn,
  videosOf,
} from "../src/lib/excerpts";
import type { Cue, Part, Project } from "../src/lib/types";

/** Three videos: of 3, 2.2 and 3.8 seconds. */
const TRIP = {
  parts: [
    { name: "Trip 1.mp4", start: 0 },
    { name: "Trip 2.mp4", start: 3 },
    { name: "Trip 3.mp4", start: 5.2 },
  ] as Part[],
  duration: 9,
};
const cue = (start: number, end: number, more: Partial<Cue> = {}): Cue => ({
  ...{ id: `${start}`, text: `at ${start}`, start, end },
  ...more,
});

describe("some of the videos of a source", () => {
  it("are there as if there were no others", () => {
    expect(excerptOf(TRIP, videosOf(TRIP, [1]))).toMatchObject({
      duration: 2.2,
      parts: [{ start: 0 }],
      stretches: [{ start: 0, end: 2.2, from: { start: 3, end: 5.199 } }],
    });
    // In the order of the source, whoever asks for them.
    expect(excerptOf(TRIP, videosOf(TRIP, [2, 0, 2]))).toMatchObject({
      duration: 6.8,
      parts: [{ start: 0 }, { start: 3 }],
      stretches: [
        { start: 0, end: 2.999, from: { start: 0, end: 2.999 } },
        { start: 3, end: 6.8, from: { start: 5.2, end: 9 } },
      ],
    });
  });

  it("are read in one go if they follow each other", () => {
    const { stretches, parts } = excerptOf(TRIP, videosOf(TRIP, [1, 2]));
    expect(parts).toEqual([{ start: 0 }, { start: 2.2 }]);
    expect(stretches).toEqual([
      { start: 0, end: 6, from: { start: 3, end: 9 } },
    ]);
  });

  it("have what was heard in them where it is in the source", () => {
    const heard = [
      { text: "Hello", start: 0.5, end: 1, speaker: 2 },
      // Up to the end of the first one, and from the start of the next.
      { text: "there", start: 2.5, end: 2.999 },
      { text: "Again", start: 3, end: 3.4 },
      { text: "bye", start: 6, end: 6.8 },
    ];
    expect(inSource(excerptOf(TRIP, videosOf(TRIP, [0, 2])), heard)).toEqual([
      { text: "Hello", start: 0.5, end: 1, speaker: 2 },
      { text: "there", start: 2.5, end: 2.999 },
      { text: "Again", start: 5.2, end: 5.6 },
      { text: "bye", start: 8.2, end: 9 },
    ]);
    // Somebody can seem to begin while the one before is still seen.
    expect(
      inSource(excerptOf(TRIP, videosOf(TRIP, [0, 2])), [
        { start: 2.9, end: 3.6 },
      ]),
    ).toEqual([{ start: 5.2, end: 5.8 }]);
    // It does not go on in a video that was not listened to.
    expect(
      inSource(excerptOf(TRIP, videosOf(TRIP, [1])), [
        { start: 1.9, end: 2.2 },
      ]),
    ).toEqual([{ start: 4.9, end: 5.199 }]);
  });

  it("can be taken out of sound that is there already", () => {
    const samples = Float32Array.from({ length: 90 }, (_, index) => index);
    const excerpt = samplesOf(
      samples,
      excerptOf(TRIP, videosOf(TRIP, [0, 2])),
      10,
    );
    expect([...excerpt]).toEqual([
      ...Array.from({ length: 30 }, (_, index) => index),
      ...Array.from({ length: 38 }, (_, index) => index + 52),
    ]);
    // A sound can be over before its picture is.
    const short = samplesOf(
      samples.subarray(0, 70),
      excerptOf(TRIP, videosOf(TRIP, [2])),
      10,
    );
    expect(short).toHaveLength(38);
    expect([...short.subarray(15, 21)]).toEqual([67, 68, 69, 0, 0, 0]);
    // Times between two samples can make a stretch longer than its excerpt.
    const between = excerptFrom([{ start: 0.14, end: 0.36 }]);
    expect([...samplesOf(samples, between, 10)]).toEqual([1, 2]);
  });
});

describe("stretches of a source", () => {
  it("follow each other without a pause", () => {
    const { duration, stretches } = excerptFrom([
      { start: 1, end: 2.5 },
      { start: 2.5, end: 3 },
      { start: 7, end: 8 },
    ]);
    expect(duration).toBe(3);
    expect(stretches.map(({ start, end }) => [start, end])).toEqual([
      [0, 1.5],
      [1.5, 2],
      [2, 3],
    ]);
    expect(stretches[2].from).toEqual({ start: 7, end: 8 });
  });

  it("can be none at all", () => {
    expect(excerptFrom([])).toEqual({ duration: 0, stretches: [] });
  });
});

describe("some stretches that are no whole videos", () => {
  const stretches = [
    { start: 1, end: 2 },
    { start: 2.5, end: 4.25 },
    { start: 8, end: 9 },
  ];

  it("are heard one after the other", () => {
    const excerpt = excerptOf(TRIP, stretches);
    // Nothing that is said goes on in another video.
    expect(excerpt.parts).toEqual(
      [0, 1, 1.5, 2.75].map((start) => ({ start })),
    );
    expect(excerpt.duration).toBeCloseTo(3.75);
    const read = excerpt.stretches.map(({ start, end, from }) =>
      [start, end, from.start, from.end].map((time) => time.toFixed(2)),
    );
    expect(read).toEqual([
      ["0.00", "1.00", "1.00", "2.00"],
      // From one video into the next one, in one go.
      ["1.00", "2.75", "2.50", "4.25"],
      ["2.75", "3.75", "8.00", "9.00"],
    ]);
  });

  it("have what was heard in them where it is in the source", () => {
    const heard = [
      { start: 0.5, end: 0.9 },
      { start: 1.2, end: 1.4 },
      { start: 2, end: 2.5 },
      { start: 3, end: 3.75 },
    ];
    const placed = inSource(excerptOf(TRIP, stretches), heard);
    expect(placed.map(({ start, end }) => [start, end])).toEqual([
      [1.5, 1.9],
      [2.7, 2.9],
      [3.5, 4],
      [8.25, 9],
    ]);
  });

  it("can be a part of a single video", () => {
    const { duration, parts, stretches } = excerptOf({ duration: 9 }, [
      { start: 0, end: 1.5 },
      { start: 7, end: 9 },
    ]);
    expect(duration).toBeCloseTo(3.5);
    expect(parts).toEqual([{ start: 0 }, { start: 1.5 }]);
    expect(stretches.map(({ from }) => from.start)).toEqual([0, 7]);
    const all = excerptOf({ duration: 9 }, [{ start: 0, end: 9 }]);
    expect(all).toMatchObject({ duration: 9, parts: [{ start: 0 }] });
  });

  it("are not divided where a video ends anyway", () => {
    // Numbers that are stored are not always exactly the same.
    const { parts } = excerptOf(TRIP, [{ start: 3.0004, end: 5.1995 }]);
    expect(parts).toHaveLength(1);
  });

  it("know what belongs to them", () => {
    const isInside = saidWithin(stretches);
    const at = (time: number) => ({ start: time - 0.2, end: time + 0.2 });
    expect([1, 1.9, 2.1, 2.4, 2.6, 4.3, 8, 9].map(at).map(isInside)).toEqual([
      ...[true, true, false, false, true, false, true, true],
    ]);
    // A video ends a moment before the next one, and nothing is between them.
    expect(saidWithin(videosOf(TRIP, [0]))(at(2.9995))).toBe(true);
    expect(saidWithin(videosOf(TRIP, [0]))(at(3))).toBe(false);
  });
});

describe("what waits for captions", () => {
  const waiting = (project: Partial<Project> & Pick<Project, "cues">) =>
    videosIn(TRIP, uncaptioned({ ...TRIP, ...project }));

  it("are videos next to those that have some", () => {
    expect(uncaptioned({ ...TRIP, cues: [cue(0, 1)] })).toEqual(
      videosOf(TRIP, [1, 2]),
    );
    expect(waiting({ cues: [cue(3.5, 4), cue(6, 7)] })).toEqual([0]);
    // Whatever begins in one and goes on in the next belongs to one of them.
    expect(waiting({ cues: [cue(2.9, 4), cue(6, 7)] })).toEqual([0]);
    expect(waiting({ cues: [1, 4, 8].map((at) => cue(at, at + 1)) })).toEqual(
      [],
    );
  });

  it("is nothing special where nothing has any, or in a single video", () => {
    expect(uncaptioned({ ...TRIP, cues: [] })).toEqual([]);
    expect(uncaptioned({ duration: 9, cues: [cue(0, 1)] })).toEqual([]);
    const unwritten = [{ start: 2, end: 3 }];
    expect(uncaptioned({ duration: 9, cues: [], unwritten })).toEqual([]);
  });

  it("is no video in which nobody talks", () => {
    const { parts } = TRIP;
    const known = [
      parts[0],
      { ...parts[1], speechless: true as const },
      parts[2],
    ];
    expect(waiting({ parts: known, cues: [cue(0, 1)] })).toEqual([2]);
    // Or if there is nothing to hear at all.
    const waveform = {
      ...{ peaks: [], duration: 9 },
      quiet: [[5.1, 9] as [number, number]],
    };
    expect(waiting({ cues: [cue(0, 1)], waveform })).toEqual([1]);
  });

  it("is a voice that came later than the captions", () => {
    const cues = [cue(0, 1), cue(6, 7)];
    const unwritten = [
      { start: 1.5, end: 2.5 },
      { start: 7.5, end: 8 },
    ];
    expect(uncaptioned({ duration: 9, cues, unwritten })).toEqual(unwritten);
    // A video without any is there as a whole, with everything in it.
    const trip = { ...TRIP, cues, unwritten: [{ start: 2, end: 6.5 }] };
    expect(uncaptioned(trip)).toEqual([
      { start: 2, end: 2.999 },
      ...videosOf(TRIP, [1]),
      // Somebody has said something there before, and is still heard.
    ]);
    // Somebody has written it down by hand.
    const written = [...cues, cue(1.6, 2.4)];
    expect(uncaptioned({ duration: 9, cues: written, unwritten })).toEqual([
      unwritten[1],
    ]);
  });
});

describe("what somebody has listened to", () => {
  const [first, second, third] = TRIP.parts;
  const silent: Part = { ...second, speechless: true };

  it("has no speech in the videos that got no captions", () => {
    const heard = { ...TRIP, cues: [cue(0, 1), cue(6, 7)] };
    expect(listenedTo(heard).parts).toEqual([first, silent, third]);
    // Only what is known now: nobody has listened to the first one again.
    const none = { ...TRIP, cues: [] };
    expect(listenedTo(none, videosOf(TRIP, [1])).parts).toEqual([
      ...[first, silent, third],
    ]);
    // Some of a video says nothing about the rest of it.
    expect(listenedTo(none, [{ start: 3, end: 5 }]).parts).toEqual(TRIP.parts);
    // Somebody does talk in it after all.
    const parts = [first, silent, third];
    const talks = { ...TRIP, parts, cues: [cue(4, 5)] };
    expect(listenedTo(talks, videosOf(TRIP, [1])).parts).toEqual(TRIP.parts);
    const last = { ...TRIP, parts, cues: [cue(0, 1)] };
    expect(listenedTo(last, videosOf(TRIP, [2])).parts).toEqual([
      ...[first, silent, { ...third, speechless: true }],
    ]);
    expect(listenedTo({ duration: 9, cues: [] }).parts).toBeUndefined();
  });

  it("does not wait for captions anymore", () => {
    const unwritten = [
      { start: 1, end: 2 },
      { start: 6, end: 8 },
    ];
    const project = { ...TRIP, cues: [], unwritten };
    expect(listenedTo(project).unwritten).toBeUndefined();
    expect(listenedTo(project, [unwritten[1]]).unwritten).toEqual([
      unwritten[0],
    ]);
    expect(listenedTo(project, videosOf(TRIP, [1])).unwritten).toEqual(
      unwritten,
    );
    expect(listenedTo(project, videosOf(TRIP, [0, 2]))).toMatchObject({
      unwritten: undefined,
    });
  });
});

it("tells in which video something is by its middle", () => {
  const part = partOf(TRIP);
  expect(
    [
      [0, 1],
      [2, 3.5],
      [2.9, 4],
      [5, 9],
      [8.9, 9],
    ].map(([start, end]) => part({ start, end })),
  ).toEqual([0, 0, 1, 2, 2]);
});
