import { describe, expect, it } from "vitest";
import {
  cardPosition,
  coveredArea,
  frameBackground,
  pictureArea,
  pictureRatio,
  showsAll,
} from "@/lib/picture-area";
import {
  ASPECTS,
  createProject,
  type Aspect,
  type CardShape,
  type Project,
} from "@/lib/types";

const SHAPES = Object.keys(ASPECTS) as Aspect[];
const talk = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
  ...changes,
});
const card = (changes: Partial<Project> = {}) =>
  talk({ frameMode: "card", ...changes });
const HEIGHT = 1000;
const areaOf = (project: Project) =>
  pictureArea(project, ASPECTS[project.aspect] * HEIGHT, HEIGHT);

describe("where the picture is", () => {
  it("is everywhere unless it is a card", () => {
    for (const frameMode of [undefined, "fill", "fit", "split"] as const)
      expect(pictureArea(talk({ frameMode }), 720, 1280)).toEqual({
        x: 0,
        y: 0,
        width: 720,
        height: 1280,
      });
  });

  it("leaves room for a title above a card and for captions below", () => {
    for (const aspect of SHAPES)
      for (const cardShape of ["source", ...SHAPES] as CardShape[]) {
        const area = areaOf(card({ aspect, cardShape }));
        const width = ASPECTS[aspect] * HEIGHT;
        const what = `${cardShape} in ${aspect}`;
        // Its middle is a whole percentage, for the slider that moves it.
        expect(area.y, what).toBeGreaterThanOrEqual(235);
        expect(area.y + area.height, what).toBeLessThanOrEqual(
          aspect === "9:16" ? 625 : 675,
        );
        expect(area.x, what).toBeGreaterThanOrEqual(width * 0.06 - 1);
        expect(area.x * 2 + area.width, what).toBeCloseTo(width, -1);
        const ratio = cardShape === "source" ? 16 / 9 : ASPECTS[cardShape];
        expect(area.width / area.height, what).toBeCloseTo(ratio, 1);
      }
  });

  it("follows somebody who moves or resizes a card, inside the frame", () => {
    const usual = areaOf(card({ cardShape: "1:1" }));
    const small = areaOf(card({ cardShape: "1:1", cardSize: 50 }));
    expect(small.width / usual.width).toBeCloseTo(0.5, 2);
    const middle = ({ y, height }: typeof small) => (y + height / 2) / 10;
    expect(middle(small)).toBeCloseTo(middle(usual), 0);
    const moved = card({ cardShape: "1:1", cardPosition: 60 });
    expect(middle(areaOf(moved))).toBeCloseTo(60, 0);
    for (const aspect of SHAPES)
      for (const cardShape of SHAPES)
        for (const at of [0, 100]) {
          const { x, y, width, height } = areaOf(
            card({ aspect, cardShape, cardSize: 200, cardPosition: at }),
          );
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x + width).toBeLessThanOrEqual(ASPECTS[aspect] * HEIGHT + 1);
          expect(at ? y + height : y).toBe(at ? HEIGHT : 0);
        }
  });

  it("puts a card higher where apps cover the end of a video", () => {
    expect(cardPosition({ aspect: "9:16" })).toBeLessThan(
      cardPosition({ aspect: "1:1" }),
    );
    expect(cardPosition({ aspect: "9:16", cardPosition: 70 })).toBe(70);
  });

  it("knows whether anything is cut off", () => {
    expect(showsAll(talk({ aspect: "9:16" }))).toBe(false);
    expect(showsAll(talk({ aspect: "16:9" }))).toBe(true);
    expect(showsAll(card({ aspect: "9:16" }))).toBe(true);
    expect(showsAll(card({ cardShape: "1:1" }))).toBe(false);
    expect(showsAll(card({ cardShape: "16:9" }))).toBe(true);
    expect(pictureRatio(card({ cardShape: "4:5" }))).toBe(0.8);
    expect(pictureRatio(card())).toBeCloseTo(16 / 9);
  });

  it("covers only the middle when all of it is fitted in", () => {
    const fitted = coveredArea(talk({ frameMode: "fit" }), 720, 1280);
    expect(fitted).toEqual({ x: 0, y: 437.5, width: 720, height: 405 });
    const upright = talk({ frameMode: "fit", width: 1080, height: 1920 });
    expect(coveredArea(upright, 1920, 1080)).toMatchObject({
      y: 0,
      height: 1080,
      width: 607.5,
    });
    expect(coveredArea(talk(), 720, 1280)).toMatchObject({ y: 0, x: 0 });
  });

  it("has something calm behind cards and cover art", () => {
    expect(frameBackground({ frameMode: "fit" })).toBe("solid");
    expect(frameBackground({ frameMode: "card" })).toBe("blur");
    expect(frameBackground({ frameMode: "fit", audioOnly: true })).toBe("blur");
    const plain = { frameMode: "card", frameBackground: "solid" } as const;
    expect(frameBackground(plain)).toBe("solid");
  });
});
