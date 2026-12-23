import { describe, expect, it } from "vitest";
import { addCaptions, captionsTogether } from "../src/lib/added-captions";
import { videosOf } from "../src/lib/excerpts";
import type { Cue, SpeakerInfo, Word } from "../src/lib/types";

/** Three videos of ten seconds each. */
const TRIP = { parts: [0, 10, 20].map((start) => ({ start })), duration: 30 };
const cue = (start: number, speaker?: number, text = `At ${start}`): Cue => ({
  ...{ id: `${text}-${start}`, text, start, end: start + 2 },
  ...(speaker !== undefined && { speaker }),
});
const word = (start: number, speaker?: number): Word => ({
  ...{ text: "word", start, end: start + 0.5 },
  ...(speaker !== undefined && { speaker }),
});
const who = (said: readonly { start: number; speaker?: number }[] = []) =>
  said.map(({ start, speaker }) => [start, speaker]);
const videos = (...numbers: number[]) => videosOf(TRIP, numbers);
const NAMES: SpeakerInfo[] = [{ name: "Anna" }, { name: "Ben" }];
/** The first and the last video have captions. */
const before = {
  ...TRIP,
  cues: [cue(1, 0), cue(4, 1), cue(22, 1)],
  words: [word(1, 0), word(4, 1)],
  speakers: NAMES,
};

describe("captions for some of the videos", () => {
  it("leave those of the others alone", () => {
    const added = [cue(12, 1), cue(15, 2)];
    const next = addCaptions(before, { cues: added }, videos(1));
    expect(who(next.cues)).toEqual([
      [1, 0],
      [4, 1],
      [12, 1],
      [15, 2],
      [22, 1],
    ]);
    for (const old of before.cues) expect(next.cues).toContain(old);
    expect(next.words).toEqual(before.words);
    expect(next.speakers).toBe(NAMES);
  });

  it("come with their words", () => {
    const words = [word(12, 1), word(12.5, 1)];
    const next = addCaptions(before, { cues: [cue(12, 1)], words }, videos(1));
    expect(next.words).toEqual([...before.words, ...words]);
    // Those of a video that comes sooner are in front of the others.
    const first = [word(0.5, 1), word(2, 0)];
    const later = { ...before, words };
    expect(
      addCaptions(later, { cues: [cue(1)], words: first }, videos(0)).words,
    ).toEqual([...first, ...words]);
    // Where nothing has any, there is nothing to say about them.
    const none = { ...before, words: undefined };
    expect(
      addCaptions(none, { cues: [cue(12)] }, videos(1)),
    ).not.toHaveProperty("words");
  });

  it("take the place of those that these videos have", () => {
    const next = addCaptions(
      before,
      { cues: [cue(2, 0, "New")] },
      videos(0, 1),
    );
    expect(next.cues.map(({ text }) => text)).toEqual(["New", "At 22"]);
    // It is still known when each word was said, and by whom.
    expect(who(next.words)).toEqual([
      [1, 0],
      [4, 1],
    ]);
  });

  it("are said by whoever talked at that time, if they do not know it", () => {
    const next = addCaptions(before, { cues: [cue(1), cue(4)] }, videos(0));
    expect(who(next.cues)).toEqual([
      [1, 0],
      [4, 1],
      [22, 1],
    ]);
    // Nothing else has to be known for that.
    const plain = { ...before, words: undefined };
    expect(
      who(addCaptions(plain, { cues: [cue(1), cue(4)] }, videos(0)).cues),
    ).toEqual([
      [1, 0],
      [4, 1],
      [22, 1],
    ]);
    // Nobody is known in the second one.
    expect(
      who(addCaptions(before, { cues: [cue(12)] }, videos(1)).cues)[2],
    ).toEqual([12, undefined]);
  });
});

describe("the people in a file with captions", () => {
  const add = (
    cues: Cue[],
    speakers: SpeakerInfo[],
    only = [1],
    known: Parameters<typeof addCaptions>[0] = before,
  ) => addCaptions(known, { cues, speakers }, videos(...only));

  it("are recognized by their names", () => {
    const next = add(
      [cue(11, 0), cue(14, 1), cue(17, 0)],
      [{ name: "BEN" }, { name: "Cem" }],
    );
    expect(who(next.cues).slice(2, 5)).toEqual([
      [11, 1],
      [14, 2],
      [17, 1],
    ]);
    expect(next.speakers).toEqual([...NAMES, { name: "Cem" }]);
  });

  it("are new if nobody says who they are", () => {
    const next = add([cue(11, 0), cue(14, 1)], []);
    expect(who(next.cues).slice(2, 4)).toEqual([
      [11, 2],
      [14, 3],
    ]);
    expect(next.speakers).toEqual(NAMES);
  });

  it("are those who were known to talk then", () => {
    const next = add([cue(1, 7), cue(4, 5)], [], [0]);
    expect(who(next.cues).slice(0, 2)).toEqual([
      [1, 0],
      [4, 1],
    ]);
    // Somebody who had no name yet has one now.
    const nameless = { ...before, speakers: [{}, { name: "Ben" }] };
    const named = add([cue(1, 0)], [{ name: "Dana" }], [0], nameless);
    expect(who(named.cues)[0]).toEqual([1, 0]);
    expect(named.speakers).toEqual([{ name: "Dana" }, { name: "Ben" }]);
  });

  it("are not somebody whom the file has already", () => {
    // Anna says all of it, and so does somebody without a name.
    const next = add([cue(1, 0), cue(1.5, 1)], [{ name: "Anna" }], [0], {
      ...before,
      cues: [cue(1, 0)],
      words: undefined,
    });
    expect(who(next.cues)).toEqual([
      [1, 0],
      [1.5, 2],
    ]);
    // By the time of what they say, both have been taken for each other.
    const other = add([cue(4, 0), cue(1, 1)], [{ name: "Anna" }], [0]);
    expect(who(other.cues).slice(0, 2)).toEqual([
      [1, 2],
      [4, 0],
    ]);
  });

  it("have a number, even if there are too many of them", () => {
    const speakers = Array.from({ length: 100 }, (_, index) => ({
      name: `Guest ${index}`,
    }));
    const next = add([cue(11, 0)], [], [1], { ...before, speakers });
    expect(who(next.cues)[2]).toEqual([11, 99]);
  });

  it("are not those who have another name", () => {
    const next = add([cue(1, 0), cue(4, 1)], [{ name: "Dana" }], [0]);
    expect(who(next.cues).slice(0, 2)).toEqual([
      [1, 2],
      [4, 1],
    ]);
    expect(next.speakers).toEqual([...NAMES, { name: "Dana" }]);
  });
});

describe("captions from several files", () => {
  it("find their places in one source", () => {
    const { cues, speakers } = captionsTogether(TRIP, [
      { part: 2, cues: [cue(1), cue(6)] },
      { part: 0, cues: [cue(3)] },
    ]);
    expect(cues.map(({ start, end }) => [start, end])).toEqual([
      [3, 5],
      [21, 23],
      [26, 28],
    ]);
    // Nobody has a name, and that is known.
    expect(speakers).toEqual([]);
  });

  it("have the same people where they have the same names", () => {
    const files = [
      { part: 0, cues: [cue(1, 0), cue(4, 1)], speakers: NAMES },
      { part: 1, cues: [cue(1, 0), cue(4, 1)], speakers: [{ name: "Ben" }] },
      { part: 2, cues: [cue(1, 0)] },
    ];
    const { cues, speakers } = captionsTogether(TRIP, files);
    expect(who(cues)).toEqual([
      [1, 0],
      [4, 1],
      [11, 1],
      [14, 2],
      [21, 3],
    ]);
    expect(speakers).toEqual(NAMES);
    // Whoever is heard first comes first, whatever order the files are in.
    expect(captionsTogether(TRIP, files.toReversed())).toEqual({
      ...{ cues, speakers },
    });
  });

  it("can be added to a project as they are", () => {
    const together = captionsTogether(TRIP, [{ part: 1, cues: [cue(2, 0)] }]);
    const next = addCaptions(before, together, videos(1));
    // A number that somebody else has already does not make them the same.
    expect(who(next.cues)[2]).toEqual([12, 2]);
  });
});
