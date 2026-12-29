import { describe, expect, it } from "vitest";
import { projectForClip } from "@/lib/appearance";
import { captionSpan } from "@/lib/caption-render";
import { clipInShape } from "@/lib/export-shapes";
import { headlineSpan } from "@/lib/overlay-render";
import {
  cardPosition,
  cardSize,
  coveredArea,
  frameBackground,
  isBeside,
  pictureArea,
  pictureRatio,
  hasCrop,
  showsAll,
  textColumn,
} from "@/lib/picture-area";
import { moveCard } from "@/lib/reframe";
import { STYLE_TEMPLATES } from "@/lib/style-templates";
import {
  ASPECTS,
  createProject,
  type Aspect,
  type CardShape,
  type Project,
} from "@/lib/types";
import { waveArea } from "@/lib/wave-render";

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

  it("keeps title, card, wave and captions apart in every template", () => {
    const cues = [{ id: "a", start: 0, end: 9, text: "Good evening" }];
    for (const { id, style } of STYLE_TEMPLATES)
      for (const audioOnly of [true, undefined])
        for (const aspect of SHAPES) {
          const project = card({ ...style, audioOnly, cues });
          project.width = project.height = 1080;
          const clip = { id: "c", title: "", start: 0, end: 9 };
          const shown = projectForClip(
            project,
            clipInShape(project, clip, aspect),
          );
          const width = ASPECTS[aspect] * HEIGHT;
          const reach = ({ y, height }: { y: number; height: number }) => [
            y / 10,
            (y + height) / 10,
          ];
          const picture = reach(pictureArea(shown, width, HEIGHT));
          const wave = waveArea(shown, width, HEIGHT);
          const rows = [headlineSpan(shown), captionSpan(shown)!];
          if (audioOnly) rows.push([reach(wave)[0], reach(wave)[1]]);
          // In a wide frame, the card is on the other side.
          if (!isBeside(shown)) rows.push([picture[0], picture[1]]);
          rows.sort(([a], [b]) => a - b);
          const what = `${id} in ${aspect}, ${audioOnly ? "with" : "no"} wave`;
          for (const [index, [from]] of rows.slice(1).entries())
            expect(rows[index][1], what).toBeLessThan(from + 0.35);
          expect(rows.at(-1)![1], what).toBeLessThan(100);
          // It is still big enough to see what is on it.
          expect(picture[1] - picture[0], what).toBeGreaterThan(24);
        }
  });

  it("has captions on top of a card that they would leave no room for", () => {
    const usual = areaOf(card({ cardShape: "1:1", captionStyle: "none" }));
    const middle = card({ cardShape: "1:1", captionPosition: 45 });
    expect(areaOf(middle)).toEqual(usual);
    // Below them there is enough room again.
    const high = card({ cardShape: "1:1", captionPosition: 24 });
    const { y, height } = areaOf(high);
    expect(y / 10).toBeGreaterThan(captionSpan(high)![1] - 0.5);
    expect((y + height) / 10).toBeLessThan(63);
  });

  it("puts the words of a wide video next to its card", () => {
    const width = ASPECTS["16:9"] * HEIGHT;
    const cues = [{ id: "a", start: 0, end: 9, text: "Good evening" }];
    for (const cardShape of ["source", ...SHAPES] as CardShape[])
      for (const size of [50, 100, 160]) {
        const project = card({ aspect: "16:9", cardShape, cues });
        project.cardSize = size;
        const what = `${cardShape} at ${size} %`;
        const area = areaOf(project);
        const words = textColumn(project, width, HEIGHT);
        const ratio = cardShape === "source" ? 16 / 9 : ASPECTS[cardShape];
        expect(area.width / area.height, what).toBeCloseTo(ratio, 1);
        expect(words.x, what).toBeGreaterThan(area.x + area.width + 50);
        expect(words.width / width, what).toBeGreaterThan(0.355);
        // Both together are in the middle of the frame.
        const [left, right] = [area.x, width - words.x - words.width];
        expect(left, what).toBeGreaterThan(80);
        expect(Math.abs(left - right), what).toBeLessThan(2);
        expect((area.y + area.height / 2) / 10, what).toBeCloseTo(50, 0);
      }
    // All of the frame is for the words elsewhere, or for the card alone.
    const everywhere = { x: 0, width };
    for (const changes of [
      { aspect: "16:9", frameMode: "fill", cues },
      { aspect: "16:9", cues: [] },
      { aspect: "16:9", cues, captionStyle: "none" },
      { aspect: "1:1", cues },
    ] as Partial<Project>[])
      expect(textColumn(card(changes), width, HEIGHT)).toEqual(everywhere);
    const alone = areaOf(card({ aspect: "16:9" }));
    expect(alone.x * 2 + alone.width).toBeCloseTo(width, -1);
    const wave = card({ aspect: "16:9", waveStyle: "bars" });
    expect(textColumn(wave, width, HEIGHT).x).toBeGreaterThan(width / 2 - 1);
  });

  it("keeps the size of a card that somebody moved, whatever moves then", () => {
    const small = card({ cardShape: "1:1", captionPosition: 60 });
    expect(cardSize(small)).toBeLessThan(90);
    const moved = { ...small, ...moveCard(small, 30) };
    expect(areaOf(moved)).toMatchObject({
      width: areaOf(small).width,
      height: areaOf(small).height,
    });
    const lower = { ...moved, captionPosition: 80 };
    expect(areaOf(lower)).toEqual(areaOf(moved));
    // Until it is told to look for a place by itself again.
    const back = { ...lower, cardPosition: "auto", cardSize: "auto" } as const;
    expect(areaOf(back)).toEqual(areaOf({ ...small, captionPosition: 80 }));
    expect(areaOf(back).width).toBeGreaterThan(areaOf(moved).width);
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
    expect(cardPosition(card())).toBeLessThan(
      cardPosition(card({ aspect: "1:1" })),
    );
    expect(cardPosition(card({ cardPosition: 70 }))).toBe(70);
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

  it("knows whether there is a crop to aim", () => {
    expect(hasCrop(talk({ aspect: "9:16" }))).toBe(true);
    expect(hasCrop(talk({ aspect: "16:9" }))).toBe(false);
    expect(hasCrop(talk({ aspect: "16:9", cropZoom: 120 }))).toBe(true);
    expect(hasCrop(card())).toBe(false);
    expect(hasCrop(card({ cardShape: "1:1" }))).toBe(true);
    // Here, nothing is cut off, or two views cut it differently.
    for (const frameMode of ["fit", "split"] as const)
      expect(hasCrop(talk({ frameMode, cropZoom: 120 }))).toBe(false);
    expect(hasCrop(talk({ demo: true }))).toBe(false);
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
