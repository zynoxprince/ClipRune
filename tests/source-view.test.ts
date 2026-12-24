import { describe, expect, it } from "vitest";
import { frameFor, sourceView } from "../src/lib/source-view";
import { createProject, type Project } from "../src/lib/types";

const project: Project = {
  ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
  cues: [{ id: "a", start: 0, end: 2, text: "Hello" }],
  clips: [{ id: "one", title: "One", start: 0, end: 20 }],
  broll: [{ id: "b", start: 1, end: 3, prompt: "A beach" }],
  ...{ frameMode: "fill", cropX: 20, brightness: 20 },
};

describe("the picture of a source", () => {
  it("has a frame in which most of it can be seen", () => {
    const sizes = [
      ...[
        [1920, 1080],
        [1080, 1920],
        [1080, 1350],
      ],
      ...[
        [1000, 1000],
        [1280, 1024],
        [4096, 1716],
      ],
      // As a part of its frame, more of it is seen than in a square.
      [1360, 1000],
    ].map(([width, height]) => frameFor({ width, height }));
    expect(sizes).toEqual([
      ...["16:9", "9:16", "4:5"],
      ...["1:1", "1:1", "16:9", "16:9"],
    ]);
  });

  it("is seen as a whole, without what somebody has put on it", () => {
    const seen = sourceView(project);
    expect(seen).toMatchObject({
      ...{ duration: 60, width: 1920, height: 1080 },
      ...{ aspect: "16:9", frameMode: "fit", cropX: 50 },
      ...{ cues: [], clips: [] },
    });
    expect(seen.broll).toBeUndefined();
    expect(seen.brightness).toBeUndefined();
  });

  it("is the card of a sound, as it looks in this project", () => {
    const { cues, clips, broll, ...card } = sourceView({
      ...project,
      ...{
        audioOnly: true,
        artwork: "data:image/jpeg;base64,",
        accent: "#fff",
      },
    });
    expect({ cues, clips, broll }).toEqual({ cues: [], clips: [] });
    expect(card).toMatchObject({
      ...{ id: project.id, audioOnly: true, aspect: "9:16" },
      ...{ artwork: "data:image/jpeg;base64,", accent: "#fff" },
    });
  });
});
