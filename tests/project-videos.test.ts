import { describe, expect, it } from "vitest";
import type { Arrangement } from "../src/lib/moves";
import {
  describeChange,
  describeLoss,
  nameStretches,
  nameVideos,
} from "../src/lib/project-videos";
import { rearranged, type NewcomersAs } from "../src/lib/rearrange";
import { createProject, type Project } from "../src/lib/types";

const project: Project = {
  ...createProject("Two days", 20, "two days.mp4", 1920, 1080),
  parts: [
    { name: "a.mp4", start: 0 },
    { name: "b.mp4", start: 10 },
  ],
  cues: [{ id: "said", start: 1, end: 3, text: "Good morning" }],
  clips: [
    { id: "first", title: "Morning", start: 0, end: 9 },
    { id: "second", title: "Evening", start: 10, end: 19 },
    { id: "all", title: "Both", start: 0, end: 20 },
  ],
};
const file = {
  media: { type: "video/mp4", size: 1000 },
  duration: Infinity,
  width: 1920,
  height: 1080,
};
const fresh = (name: string, duration = 5) => ({ name, duration });
const after = (
  order: Arrangement,
  as: NewcomersAs,
  before: Project = project,
) =>
  describeChange(
    before,
    rearranged(before, order, file, as).project,
    order,
    as,
  );

describe("what has been done with the videos of a project", () => {
  it("says what became of new ones", () => {
    const one: Arrangement = [0, 1, fresh("c.mp4")];
    const two: Arrangement = [fresh("c.mp4"), 0, 1, fresh("d.mp4")];
    expect(after(one, "nothing")).toBe("Added one video.");
    expect(after(two, "nothing")).toBe("Added 2 videos.");
    expect(after(one, "clips")).toBe(
      "Added one video, with a clip of its own.",
    );
    expect(after(two, "clips")).toBe(
      "Added 2 videos, with a clip for each of them.",
    );
    expect(after(one, { partOf: "second" })).toBe(
      "Added one video to “Evening”.",
    );
  });

  it("promises no clips that are not there", () => {
    const long = fresh("lecture.mp4", 3600);
    expect(after([0, 1, long], "clips")).toBe("Added one video.");
    expect(after([0, 1, long, fresh("c.mp4")], "clips")).toBe(
      "Added 2 videos.",
    );
  });

  it("says what else has changed", () => {
    expect(after([1], "nothing")).toBe("Left out one video.");
    expect(after([1, 0], "nothing")).toBe(
      "Your videos are in another order now.",
    );
    // A new one is what somebody came for.
    expect(after([1, fresh("c.mp4")], "nothing")).toBe("Added one video.");
  });

  it("calls a recording what it is", () => {
    const podcast = { ...project, audioOnly: true };
    expect(after([1, 0], "nothing", podcast)).toBe(
      "Your recordings are in another order now.",
    );
    expect(after([0, 1, fresh("c.mp3")], "clips", podcast)).toBe(
      "Added one recording, with a clip of its own.",
    );
  });
});

it("says which videos are meant, or how many", () => {
  const parts = ["Trip 1.mp4", "Trip 2.mp4", "Night.mov"].map((name, at) => ({
    ...{ name, start: at * 10 },
  }));
  expect(nameVideos({ parts }, [2])).toBe("“Night”");
  expect(nameVideos({ parts }, [0, 2])).toBe("“Trip 1” and “Night”");
  expect(nameVideos({ parts }, [0, 1, 2])).toBe("3 videos");
  const podcast = { parts, audioOnly: true as const };
  expect(nameVideos(podcast, [0, 1, 2])).toBe("3 recordings");
});

describe("some stretches of a source", () => {
  const voice = { start: 2, end: 4 };
  const [first, second] = [
    { start: 0, end: 9.999 },
    { start: 10, end: 20 },
  ];

  it("are called like the videos that they are", () => {
    expect(nameStretches(project, [second])).toEqual({
      ...{ names: "“b”", subject: "“b” has" },
      ...{ isOne: true, hasVoice: false },
    });
    expect(nameStretches(project, [first, second])).toEqual({
      ...{ names: "“a” and “b”", subject: "“a” and “b” have" },
      ...{ isOne: false, hasVoice: false },
    });
  });
  it("are a voice-over if they are only some of a video", () => {
    const alone = {
      ...{ names: "your voice-over", subject: "Your voice-over has" },
      ...{ isOne: true, hasVoice: true },
    };
    expect(nameStretches({ duration: 20 }, [voice])).toEqual(alone);
    // However many pieces it has, it is the same one.
    const later = { start: 6, end: 7 };
    expect(nameStretches(project, [voice, later])).toEqual(alone);
    expect(nameStretches(project, [voice, second])).toEqual({
      names: "“b” and your voice-over",
      subject: "“b” and your voice-over have",
      ...{ isOne: false, hasVoice: true },
    });
  });
});

describe("what goes away with a video", () => {
  it("is what belongs to nothing else", () => {
    expect(describeLoss(project, [1])).toBe(
      "What you leave out takes its captions and one clip with it.",
    );
    expect(describeLoss(project, [0])).toBe(
      "What you leave out takes one clip with it.",
    );
    const { clips } = project;
    expect(
      describeLoss(
        { ...project, clips: [...clips, { ...clips[0], id: "again" }] },
        [1],
      ),
    ).toBe("What you leave out takes its captions and 2 clips with it.");
    expect(describeLoss({ ...project, clips: [] }, [1])).toBe(
      "What you leave out takes its captions with it.",
    );
    // A caption that is mostly in what stays, stays.
    const cues = [{ id: "over", start: 9.8, end: 11, text: "Good evening" }];
    expect(describeLoss({ ...project, cues, clips: [] }, [1])).toBe("");
    expect(describeLoss({ ...project, cues, clips: [] }, [0])).toBe(
      "What you leave out takes its captions with it.",
    );
  });

  it("is nothing as long as all of them are there", () => {
    expect(describeLoss(project, [1, 0])).toBe("");
    expect(describeLoss(project, [1, fresh("c.mp4"), 0])).toBe("");
    expect(describeLoss({ ...project, cues: [], clips: [] }, [1])).toBe("");
  });
});
