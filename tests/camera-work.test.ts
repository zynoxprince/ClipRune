import { describe, expect, it } from "vitest";
import {
  describeOutcome,
  describeWork,
  type CameraWork,
} from "../src/lib/camera-work";

const nothing: CameraWork = {
  ...{ faces: 0, followed: 0, split: 0, switched: 0 },
  ...{ alone: 0, zoomed: 0, restless: 0 },
};
const asked = { changed: false, asked: true };
const done = { changed: true, asked: true };

describe("what has changed in some clips", () => {
  it.each<[Parameters<typeof describeWork>[0], string]>([
    [
      { followed: 1, switched: 0, zoomed: 0 },
      "One clip keeps people in the picture now.",
    ],
    [
      { followed: 3, switched: 0, zoomed: 0 },
      "3 clips keep people in the picture now.",
    ],
    [
      { followed: 0, switched: 1, zoomed: 0 },
      "One clip switches between its views now.",
    ],
    [
      { followed: 0, switched: 0, zoomed: 1 },
      "One clip zooms in where something happens now.",
    ],
    [
      { followed: 0, switched: 0, zoomed: 4 },
      "4 clips zoom in where something happens now.",
    ],
    [
      { followed: 1, switched: 1, zoomed: 0 },
      "One clip keeps people in the picture and switches between its views now.",
    ],
    [
      { followed: 2, switched: 2, zoomed: 0 },
      "2 clips keep people in the picture and switch between their views now.",
    ],
    [
      { followed: 1, switched: 0, zoomed: 1 },
      "One clip keeps people in the picture and zooms in where something happens now.",
    ],
    [
      { followed: 2, switched: 1, zoomed: 0 },
      "2 clips keep people in the picture now, and one switches between its views.",
    ],
    [
      { followed: 1, switched: 0, zoomed: 3 },
      "One clip keeps people in the picture now, and 3 zoom in where something happens.",
    ],
    // One clip never does both of these.
    [
      { followed: 0, switched: 1, zoomed: 1 },
      "One clip switches between its views now, and one zooms in where something happens.",
    ],
    [
      { followed: 2, switched: 1, zoomed: 1 },
      "2 clips keep people in the picture now, one switches between its views, and one zooms in where something happens.",
    ],
  ])("%o", (work, said) => {
    expect(describeWork(work)).toBe(said);
  });
});

describe("what there is to say about it", () => {
  it.each<[string, Partial<CameraWork>, string]>([
    [
      "clips without anybody",
      { faces: 3, followed: 1 },
      "One clip keeps people in the picture now. Nobody was found in the others.",
    ],
    [
      "views that stay",
      { split: 3, switched: 2 },
      "2 clips switch between their views now. Nothing calls for another view in the others.",
    ],
    [
      "screens on which nothing happens",
      { alone: 2, zoomed: 1 },
      "One clip zooms in where something happens now. Nothing calls for a closer look in the others.",
    ],
  ])("tells whoever asked about %s, too", (_, work, said) => {
    expect(describeOutcome({ ...nothing, ...work }, done)).toBe(said);
    const [main] = said.split(/(?<=now\.)/);
    expect(
      describeOutcome({ ...nothing, ...work }, { changed: true, asked: false }),
    ).toBe(main);
  });

  it.each<[string, Partial<CameraWork>, string]>([
    [
      "both views",
      { split: 1 },
      "Nothing calls for another view anymore. Both are seen all the time.",
    ],
    [
      "one view",
      { alone: 1 },
      "Nothing calls for a closer look anymore. It is seen as usual all the time.",
    ],
  ])("says when an earlier plan is gone, with %s", (_, work, said) => {
    for (const asked of [true, false])
      expect(
        describeOutcome({ ...nothing, ...work }, { changed: true, asked }),
      ).toBe(said);
  });

  it.each<[Partial<CameraWork>, string]>([
    [
      { faces: 2 },
      "Nobody was found in these clips. Their crop stays as it is.",
    ],
    [
      { faces: 2, followed: 2 },
      "These clips keep people in the picture already.",
    ],
    [
      { split: 1 },
      "Nothing in this clip calls for another view. It stays as it is.",
    ],
    [
      { split: 2 },
      "Nothing in these clips calls for another view. They stay as they are.",
    ],
    [
      { split: 1, switched: 1 },
      "This clip switches between its views like that already.",
    ],
    [
      { split: 3, switched: 2 },
      "These clips switch between their views like that already. Nothing calls for another view in the others.",
    ],
    [
      { alone: 1 },
      "Nothing in this clip calls for a closer look. It stays as it is.",
    ],
    [
      { alone: 4, restless: 3 },
      "Nothing in these clips calls for a closer look. They stay as they are.",
    ],
    [
      { alone: 1, restless: 1 },
      "This picture never stands still, like that of a camera. Zooming in by itself is for recorded screens.",
    ],
    [
      { alone: 2, restless: 2 },
      "These pictures never stand still, like those of a camera. Zooming in by itself is for recorded screens.",
    ],
    [
      { alone: 1, zoomed: 1 },
      "This clip zooms in where something happens already.",
    ],
    [
      { alone: 3, zoomed: 2 },
      "These clips zoom in where something happens already. Nothing calls for a closer look in the others.",
    ],
  ])("has an answer for whoever waited: %o", (work, said) => {
    expect(describeOutcome({ ...nothing, ...work }, asked)).toBe(said);
    // Nobody else needs to know that nothing has happened.
    expect(
      describeOutcome(
        { ...nothing, ...work },
        { changed: false, asked: false },
      ),
    ).toBeUndefined();
  });

  it("is nothing about clips that are gone", () => {
    expect(describeOutcome(nothing, asked)).toBeUndefined();
  });
});
