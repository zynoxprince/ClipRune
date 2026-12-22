import { describe, expect, it } from "vitest";
import { projectForClip } from "@/lib/appearance";
import { demoProject } from "@/lib/demo";
import { clipInShape, shapeChoices, videosOf } from "@/lib/export-shapes";
import { cardSize } from "@/lib/picture-area";
import { projectSchema } from "@/lib/project-schema";
import { moveCard } from "@/lib/reframe";
import { frameRect } from "@/lib/framing";
import { splitPlaces } from "@/lib/split-view";
import { ASPECTS, type Aspect, type Clip, type Project } from "@/lib/types";

const project: Project = { ...demoProject(), aspect: "9:16", fontSize: 6 };
const clip: Clip = {
  ...project.clips[0],
  appearance: { captionStyle: "clean", headlineSize: 5 },
};
const inShape = (aspect: Aspect, own = clip) =>
  projectForClip(project, clipInShape(project, own, aspect));

describe("a clip in other shapes", () => {
  it("is the very same clip in its own shape", () => {
    expect(clipInShape(project, clip, "9:16")).toBe(clip);
    const square = { ...clip, appearance: { aspect: "1:1" } } as Clip;
    expect(clipInShape(project, square, "1:1")).toBe(square);
  });

  it("keeps everything else that was decided for it", () => {
    expect(inShape("1:1")).toMatchObject({
      aspect: "1:1",
      captionStyle: "clean",
      headlineSize: 5,
      fontSize: 6,
    });
    expect(clip.appearance).toEqual({ captionStyle: "clean", headlineSize: 5 });
  });

  it("has smaller text in a wide video, and back again", () => {
    const wide = inShape("16:9");
    expect(wide.fontSize).toBeCloseTo(3.6);
    expect(wide.headlineSize).toBe(3);
    const landscape = { ...project, aspect: "16:9", fontSize: 4 } as Project;
    const tall = clipInShape(landscape, project.clips[0], "9:16");
    expect(tall.appearance?.fontSize).toBeCloseTo(6.7);
    expect(tall.appearance?.headlineSize).toBeCloseTo(10);
  });

  it("keeps what is in the middle of the picture there", () => {
    const wide = { ...project, demo: false, width: 1920, height: 1080 };
    const aimed = { ...clip, appearance: { cropX: 25 } } as Clip;
    const middle = (own: Clip) => {
      const { cropX, aspect } = projectForClip(wide, own);
      const width = 1000 * ASPECTS[aspect];
      const { sx, sw } = frameRect(1920, 1080, width, 1000, "fill", cropX);
      return sx + sw / 2;
    };
    expect(middle(clipInShape(wide, aimed, "1:1"))).toBeCloseTo(
      middle(aimed),
      -1,
    );
    // The wide view of a split screen shows as much of a game as before.
    const split = { frameMode: "split", splitShape: 1.7778, splitX2: 70 };
    const game = { ...clip, appearance: split } as Clip;
    const places = (own: Clip) => {
      const styled = projectForClip(wide, own);
      const width = 1000 * ASPECTS[styled.aspect];
      return splitPlaces(styled, 0, width, 1000).map(
        ({ place }) => place.width / place.height,
      );
    };
    for (const aspect of ["1:1", "4:5", "16:9"] as const)
      expect(places(clipInShape(wide, game, aspect))[0]).toBeCloseTo(16 / 9, 1);
  });

  it("finds a new place for a card and a wave that somebody moved", () => {
    const moved = { ...clip, appearance: { wavePosition: 40 } } as Clip;
    const podcast: Project = {
      ...project,
      frameMode: "card",
      captionPosition: 66,
    };
    const placed: Project = { ...podcast, cardPosition: 30 };
    const square = projectForClip(placed, clipInShape(placed, moved, "1:1"));
    expect(square).toMatchObject({
      frameMode: "card",
      cardPosition: "auto",
      wavePosition: "auto",
    });
    expect(clipInShape(placed, moved, "9:16")).toBe(moved);
    expect(inShape("1:1")).not.toHaveProperty("cardPosition");
  });

  it("has a card that is as much bigger as somebody made it", () => {
    const podcast: Project = {
      ...project,
      frameMode: "card",
      captionPosition: 66,
    };
    const byItself = (settings: Project) =>
      cardSize({ ...settings, cardSize: "auto" });
    const inSquare = (from: Project) =>
      projectForClip(from, clipInShape(from, clip, "1:1"));
    // Captions need more of a square, so its cards are smaller by themselves.
    const usual = byItself(inSquare(podcast));
    expect(usual).toBeLessThan(byItself(projectForClip(podcast, clip)));
    // Just moving one does not make it bigger or smaller.
    const moved = {
      ...podcast,
      ...moveCard(projectForClip(podcast, clip), 40),
    };
    expect(typeof moved.cardSize).toBe("number");
    expect(inSquare(moved).cardSize).toBe(usual);
    const twice = inSquare({
      ...podcast,
      cardSize: byItself(projectForClip(podcast, clip)) * 1.5,
    });
    expect(Number(twice.cardSize) / usual).toBeCloseTo(1.5, 1);
    // And never more than a project may contain.
    expect(inSquare({ ...podcast, cardSize: 40 }).cardSize).toBe(40);
  });

  it("stays within what a project may contain", () => {
    for (const fontSize of [3, 12])
      for (const aspect of ["9:16", "16:9"] as const) {
        const extreme = { ...project, aspect, fontSize, headlineSize: 12 };
        const other = aspect === "9:16" ? "16:9" : "9:16";
        const clips = [clipInShape(extreme, project.clips[0], other)];
        expect(projectSchema.safeParse({ ...extreme, clips }).success).toBe(
          true,
        );
      }
  });
});

describe("a clip of a video that was filmed upright", () => {
  const upright: Project = { ...project, width: 1080, height: 1920 };
  const looks = (aspect: Aspect, changes: Partial<Project> = {}) => {
    const styled = { ...upright, ...changes };
    return projectForClip(styled, clipInShape(styled, clip, aspect));
  };

  it("is shown whole in a wide frame", () => {
    const whole = { frameMode: "fit", frameBackground: "blur" };
    expect(looks("16:9")).toMatchObject(whole);
    expect(inShape("16:9").frameMode).toBe(project.frameMode);
  });

  it("keeps the head in the others, unless somebody aimed them", () => {
    for (const aspect of ["1:1", "4:5"] as const) {
      expect(looks(aspect)).toMatchObject({ cropY: 30 });
      expect(looks(aspect).frameMode).toBe(upright.frameMode);
      expect(looks(aspect, { cropY: 60 }).cropY).toBe(60);
    }
    const cropKeyframes = [{ time: 0, x: 50, y: 40 }];
    expect(looks("1:1", { cropKeyframes }).cropY).toBeUndefined();
    // Nothing is cut off above or below here.
    const square = { aspect: "1:1" } as const;
    expect(looks("9:16", square).cropY).toBeUndefined();
    expect(inShape("1:1").cropY).toBeUndefined();
  });

  it("keeps a frame that somebody chose", () => {
    const split = looks("16:9", { frameMode: "split" });
    expect(split.frameMode).toBe("split");
    const plain = { frameMode: "fit", frameBackground: "solid" } as const;
    expect(looks("16:9", plain)).toMatchObject(plain);
  });
});

describe("the videos of a batch", () => {
  const square = {
    ...clip,
    id: "square",
    appearance: { aspect: "1:1" },
  } as Clip;
  const shapes = (own: Clip, choice: Parameters<typeof videosOf>[2]) =>
    videosOf(project, own, choice).map(({ aspect }) => aspect);

  it("are the clips as they were edited", () => {
    expect(videosOf(project, clip, ["own"])).toEqual([
      { key: `${clip.id} 9:16`, clip, aspect: "9:16" },
    ]);
    expect(shapes(square, ["own"])).toEqual(["1:1"]);
  });

  it("start with the shape of the clip and never repeat it", () => {
    expect(shapes(clip, ["16:9", "9:16", "own", "1:1"])).toEqual([
      "9:16",
      "1:1",
      "16:9",
    ]);
    expect(shapes(square, ["own", "1:1", "9:16"])).toEqual(["1:1", "9:16"]);
    const keys = videosOf(project, clip, ["own", "4:5", "1:1", "16:9"]);
    expect(new Set(keys.map(({ key }) => key)).size).toBe(4);
  });

  it("can do without the shape they were edited in", () => {
    expect(shapes(clip, ["16:9"])).toEqual(["16:9"]);
    expect(shapes(square, ["1:1"])).toEqual(["1:1"]);
    expect(shapes(clip, [])).toEqual([]);
  });

  it("offer only shapes that are new for a clip", () => {
    const { own, others } = shapeChoices(project, [clip]);
    expect(own).toBe("9:16");
    expect(others.map(({ aspect }) => aspect)).toEqual(["4:5", "1:1", "16:9"]);
    const mixed = shapeChoices(project, [clip, square]);
    expect(mixed.own).toBeUndefined();
    expect(mixed.others).toHaveLength(4);
  });
});
