import { describe, expect, it } from "vitest";
import { cornerRoom, swapViews } from "../src/lib/reframe";
import { createProject, type Project } from "../src/lib/types";
import { placeNames, viewNames } from "../src/lib/view-names";
import { recorded } from "./helpers/two-pictures";

const talk = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Two people", 60, "talk.mp4", 1920, 1080),
  frameMode: "split",
  ...changes,
});
const names = (project: Project) => viewNames(project).map(({ name }) => name);

describe("the names of both views", () => {
  it("say where they are", () => {
    expect(names(talk())).toEqual(["Top", "Bottom"]);
    expect(names(talk({ aspect: "1:1" }))).toEqual(["Top", "Bottom"]);
    expect(names(talk({ aspect: "16:9" }))).toEqual(["Left", "Right"]);
    const corner = talk(cornerRoom({}));
    expect(names(corner)).toEqual(["Large view", "Small view"]);
    expect(names(swapViews({ ...corner, splitX: 10 }))).toEqual([
      "Large view",
      "Small view",
    ]);
    expect(names(talk({ splitShape: 0, splitShape2: "frame" }))).toEqual([
      "Small view",
      "Large view",
    ]);
  });

  it("say what they show, if it is known", () => {
    const tutorial = recorded();
    expect(names(tutorial)).toEqual(["Screen", "Camera"]);
    expect(names(swapViews(tutorial))).toEqual(["Camera", "Screen"]);
    // Where they are is still of interest, to somebody who arranges them.
    expect(placeNames(tutorial).map(({ name }) => name)).toEqual([
      "Top",
      "Bottom",
    ]);
  });

  it("tell two views of the same picture apart", () => {
    expect(names(recorded({ splitX: 75, splitX2: 80 }))).toEqual([
      "Top",
      "Bottom",
    ]);
  });

  it("fit into a sentence", () => {
    const phrases = [talk(), talk({ aspect: "16:9" }), recorded()].flatMap(
      (project) => viewNames(project).map(({ phrase }) => phrase),
    );
    expect(phrases).toEqual([
      ...["the top view", "the bottom view"],
      ...["the left view", "the right view"],
      ...["the screen", "the camera"],
    ]);
  });
});
