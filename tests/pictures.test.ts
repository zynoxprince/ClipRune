import { describe, expect, it } from "vitest";
import { projectForClip } from "../src/lib/appearance";
import { cropFocusAtTime } from "../src/lib/crop-motion";
import { videosOf } from "../src/lib/export-shapes";
import {
  cannotFollow,
  describeFraming,
  followFaces,
  framingFor,
} from "../src/lib/follow-faces";
import { frameRect } from "../src/lib/framing";
import { croppedPictures } from "../src/lib/picture-area";
import {
  across,
  cropRect,
  moveWithin,
  pictureAt,
  pictureSpan,
  within,
} from "../src/lib/pictures";
import { recordedProject } from "../src/lib/recorded-project";
import {
  canReframe,
  keepAims,
  movePicture,
  swapViews,
  waysToMove,
  zoomPanel,
} from "../src/lib/reframe";
import { smallOne, splitPanels } from "../src/lib/split-panels";
import { splitPlaces, splitViewAt } from "../src/lib/split-view";
import { ASPECTS, type Aspect, type Project } from "../src/lib/types";
import { looksAt, type Seen } from "./helpers/people";

/** 1600 pixels of a screen, and then 900 of a camera. */
const CAMERA_AT = 0.64;
const both = (changes: Partial<Project> = {}): Project => ({
  ...recordedProject(
    { duration: 60, width: 2500, height: 900 },
    {
      kind: "both",
      name: "Tutorial",
      cameraAt: CAMERA_AT,
      file: { name: "Tutorial.webm" },
    },
  ),
  ...changes,
});
const SHAPES: Aspect[] = ["9:16", "4:5", "1:1", "16:9"];
const frame = (aspect: Aspect) => ({
  width: ASPECTS[aspect] * 900,
  height: 900,
});

describe("positions in a video with two pictures", () => {
  const pictures = { cameraAt: CAMERA_AT };
  it("belong to the screen up to the middle, and then to the camera", () => {
    expect([0, 25, 49.9].map(pictureAt)).toEqual(Array(3).fill("screen"));
    expect([50, 75, 100].map(pictureAt)).toEqual(Array(3).fill("camera"));
    expect([0, 25, 50, 75, 100].map((x) => within(pictures, x))).toEqual([
      0, 50, 0, 50, 100,
    ]);
  });

  it("never leave their picture, however far they go", () => {
    for (const x of [0, 12, 49.9, 50, 80, 100])
      for (const percent of [0, 0.1, 50, 99.9, 100]) {
        const moved = moveWithin(pictures, x, () => percent);
        expect(pictureAt(moved)).toBe(pictureAt(x));
        expect(within(pictures, moved)).toBeCloseTo(percent, 0);
      }
    expect(pictureAt(across("screen", 100))).toBe("screen");
  });

  it("mean the same as ever in any other video", () => {
    expect(within({}, 30)).toBe(30);
    expect(moveWithin({}, 30, (x) => x + 50)).toBe(80);
    expect(pictureSpan({}, 1920, 80)).toEqual({ left: 0, width: 1920 });
    const [video, view] = [
      { width: 1920, height: 1080 },
      { width: 405, height: 720 },
    ];
    expect(cropRect({}, video, view, { x: 20, y: 70 }, 1.4)).toEqual(
      frameRect(1920, 1080, 405, 720, "fill", 20, 70, 1.4),
    );
  });
});

describe("a crop of a video with two pictures", () => {
  it("shows one of them and never a piece of both", () => {
    const video = { width: 2500, height: 900 };
    for (const aspect of SHAPES)
      for (let x = 0; x <= 100; x += 2.5)
        for (const zoom of [1, 1.7, 3]) {
          const view = frame(aspect);
          const crop = cropRect(both(), video, view, { x, y: 50 }, zoom);
          const [from, to] = x < 50 ? [0, 1600] : [1600, 2500];
          expect(crop.sx).toBeGreaterThanOrEqual(from);
          expect(crop.sx + crop.sw).toBeLessThanOrEqual(to + 1e-9);
          // Where they meet, a pixel or two can have a color of both.
          if (x < 50) expect(crop.sx + crop.sw).toBeLessThanOrEqual(1599);
          else expect(crop.sx).toBeGreaterThanOrEqual(1601);
          expect(crop.sw / crop.sh).toBeCloseTo(view.width / view.height, 6);
        }
  });

  it("is the same in a small copy of the video", () => {
    const view = frame("9:16");
    const focus = { x: 80, y: 40 };
    const large = cropRect(both(), { width: 2500, height: 900 }, view, focus);
    const small = cropRect(both(), { width: 500, height: 180 }, view, focus);
    for (const key of ["sx", "sy", "sw", "sh"] as const)
      expect(small[key] * 5).toBeCloseTo(large[key], 6);
  });

  it("has both of them in a card with the shape of the video", () => {
    const card = both({ frameMode: "card" });
    expect(croppedPictures(card)).toEqual({});
    expect(croppedPictures({ ...card, cardShape: "1:1" }).cameraAt).toBe(
      CAMERA_AT,
    );
    // The half next to a picture is no card.
    expect(croppedPictures(card, true).cameraAt).toBe(CAMERA_AT);
  });

  it("jumps from one to the other instead of moving across the border", () => {
    const moving = both({
      frameMode: "fill",
      cropKeyframes: [
        { time: 0, x: 10, y: 50 },
        { time: 2, x: 30, y: 50 },
        { time: 4, x: 75, y: 30 },
        { time: 6, x: 95, y: 30 },
      ],
    });
    const at = (time: number) => cropFocusAtTime(moving, time).x;
    expect(at(1)).toBeCloseTo(20, 5);
    // It has come to rest there, and waits for the other picture.
    expect([2, 2.5, 3.99].map(at)).toEqual([30, 30, 30]);
    expect(at(4)).toBe(75);
    expect(at(5)).toBeCloseTo(85, 5);
    const passed = Array.from({ length: 601 }, (_, tick) => at(tick / 100));
    expect(passed.filter((x) => x > 30 && x < 75)).toEqual([]);
    // Without a second picture it is a way like any other.
    const plain = { ...moving, cameraAt: undefined };
    expect(cropFocusAtTime(plain, 3).x).toBeGreaterThan(40);
  });

  it("jumps in one view of a split screen as well", () => {
    const track = [
      {
        time: 0,
        parts: [
          { x: 25, y: 50 },
          { x: 75, y: 30 },
        ],
      },
      {
        time: 4,
        parts: [
          { x: 75, y: 30 },
          { x: 95, y: 30 },
        ],
      },
    ] satisfies Project["splitKeyframes"];
    const [first, second] = splitViewAt(both({ splitKeyframes: track }), 2);
    expect(first.x).toBe(25);
    expect(second!.x).toBeCloseTo(85, 5);
  });
});

describe("a recording of a screen and a camera", () => {
  /** What each view shows, in pixels of the video. */
  const viewsOf = (project: Project) => {
    const { width, height } = frame(project.aspect);
    return splitPlaces(project, 0, width, height).map(
      ({ place, focus, zoom }) => ({
        place,
        crop: cropRect(project, project, place, focus, zoom),
      }),
    );
  };

  it.each(SHAPES)("shows both of them in %s", (aspect) => {
    const [screen, camera] = viewsOf(both({ aspect }));
    expect(screen.crop.sx + screen.crop.sw).toBeLessThan(1600);
    expect(camera.crop.sx).toBeGreaterThan(1600);
    // All of the screen is there, but for what rounding takes.
    expect(screen.crop.sw).toBeGreaterThan(1580);
    expect(screen.crop.sh).toBeGreaterThan(885);
    const { width, height } = frame(aspect);
    const small = smallOne([screen.place, camera.place]);
    expect(small).toBe(aspect === "16:9" ? 1 : undefined);
    if (small === undefined)
      expect(screen.place.height + camera.place.height).toBe(height);
    else expect(screen.place).toMatchObject({ width, height });
  });

  it.each([
    [1440, 1.6, 90],
    [1386, 1.54, 86],
    [2096, 2.3289, 76],
  ])("keeps the shape of a screen %i pixels wide", (screen, shape, least) => {
    const width = screen + 900;
    const project = recordedProject(
      { duration: 60, width, height: 900 },
      {
        kind: "both",
        name: "x",
        cameraAt: screen / width,
        file: { name: "x.webm" },
      },
    );
    expect(project.splitShape).toBeCloseTo(shape, 3);
    for (const aspect of SHAPES) {
      const [{ crop }] = viewsOf({ ...project, aspect });
      // In a wide frame it fills all of it, and loses a little for that.
      const share = ((crop.sw * crop.sh) / (screen * 900)) * 100;
      // Even a very wide one gets a quarter of the others.
      expect(share, aspect).toBeGreaterThan(aspect === "16:9" ? least - 1 : 96);
    }
  });

  it("can swap them, zoom in, and be dragged within each picture", () => {
    const project = both();
    // All of the screen is there already, so nothing can move.
    expect(waysToMove(project, { time: 0, panel: 0 })).toEqual({
      x: false,
      y: false,
    });
    expect(canReframe(project, { time: 0, panel: 1 })).toBe(true);
    const far = { x: 5, y: 0 };
    expect(movePicture(project, { time: 0, panel: 1 }, far).splitX2).toBe(50);
    const back = movePicture(project, { time: 0, panel: 1 }, { x: -5, y: 0 });
    expect(back.splitX2).toBe(100);
    const closer = { ...project, ...zoomPanel(project, 0, 200) };
    expect(closer.splitX).toBe(25);
    const dragged = movePicture(closer, { time: 0, panel: 0 }, { x: -9, y: 0 });
    expect(dragged.splitX).toBe(49.9);
    const swapped = swapViews(project);
    expect(swapped).toMatchObject({ splitX: 75, splitX2: 25, splitShape: 0 });
    expect(swapped.splitShape2).toBe(project.splitShape);
  });

  it("keeps what is in the middle there when the shape changes", () => {
    const before = both({ frameMode: "fill", cropX: 60 });
    const middle = (project: Project) => {
      const view = frame(project.aspect);
      const { sx, sw } = cropRect(project, project, view, {
        x: project.cropX,
        y: 50,
      });
      return sx + sw / 2;
    };
    const after = keepAims(before, { ...before, aspect: "4:5" });
    expect(middle(after)).toBeCloseTo(
      Math.max(middle(before), 1602 + (900 * 0.8) / 2),
      0,
    );
    expect(pictureAt(after.cropX)).toBe("camera");
  });
});

describe("following somebody next to a screen", () => {
  /** A face in the video call on the screen, and the one of the camera. */
  const seen = (time: number): Seen[] => [
    { x: 400, y: 400 },
    { x: time < 30 ? 1_900 : 2_250, y: 300 },
  ];
  const people = {
    knows: () => true,
    sights: (ranges: readonly { start: number; end: number }[]) =>
      ranges.map(({ start, end }) => ({
        start,
        end,
        looks: looksAt(start, end, seen),
        cuts: [],
      })),
  };
  const aimedAt = (project: Project, time: number, view = 1) => {
    const styled = projectForClip(project, project.clips[0]);
    const { width, height } = frame(styled.aspect);
    const places =
      styled.frameMode === "split"
        ? splitPlaces(styled, time, width, height)
        : [
            {
              place: { width, height },
              focus: cropFocusAtTime(styled, time),
              zoom: 1,
            },
          ];
    const { place, focus, zoom } = places[Math.min(view, places.length - 1)];
    const { sx, sw, sy, sh } = cropRect(styled, styled, place, focus, zoom);
    return { left: sx, right: sx + sw, top: sy, bottom: sy + sh };
  };

  it.each(SHAPES)("keeps the face of the camera in view in %s", (aspect) => {
    const project = both({ aspect });
    expect(cannotFollow(project, project.clips[0], true)).toBeUndefined();
    const { project: framed, followed } = followFaces(
      project,
      project.clips,
      people,
    );
    expect(followed).toBe(1);
    for (const [time, x] of [
      [10, 1_900],
      [50, 2_250],
    ]) {
      const camera = aimedAt(framed, time);
      expect(camera.left).toBeGreaterThan(1600);
      expect(camera.left).toBeLessThan(x - 60);
      expect(camera.right).toBeGreaterThan(x + 60);
      expect(camera.top).toBeLessThan(240);
      expect(camera.bottom).toBeGreaterThan(360);
      // The screen does not move with it.
      expect(aimedAt(framed, time, 0)).toEqual(aimedAt(project, time, 0));
    }
  });

  it("does so when only one of them fills the frame", () => {
    const project = both({ frameMode: "fill" });
    const { project: framed } = followFaces(project, project.clips, people);
    for (const [time, x] of [
      [10, 1_900],
      [50, 2_250],
    ]) {
      const { left, right } = aimedAt(framed, time);
      expect(left).toBeGreaterThan(1600);
      expect(left).toBeLessThan(x - 60);
      expect(right).toBeGreaterThan(x + 60);
    }
  });

  it("finds the face again in videos of other shapes", () => {
    const { project } = followFaces(both(), both().clips, people);
    const [clip] = project.clips;
    for (const video of videosOf(project, clip, ["own", ...SHAPES], {
      people,
    })) {
      const shaped = { ...project, clips: [video.clip] };
      const { left, right, top } = aimedAt(shaped, 50);
      expect(left, video.aspect).toBeLessThan(2_190);
      expect(right, video.aspect).toBeGreaterThan(2_310);
      expect(top, video.aspect).toBeLessThan(240);
    }
  });

  it("says what it does, and why it cannot", () => {
    const project = both();
    const plan = framingFor(project, project.clips[0], people)!;
    expect(plan.people).toBe(1);
    expect(describeFraming(plan)).toEqual([
      "The crop stays with whoever is there, and follows along.",
    ]);
    const screens = both({ splitX2: 25 });
    expect(cannotFollow(screens, screens.clips[0], true)).toMatch(
      /^Neither view shows the camera/,
    );
  });

  it("shares the frame between two people everywhere else", () => {
    const panels = splitPanels(1080, 1920);
    expect(panels[0].height).toBe(960);
    const plain = both({ cameraAt: undefined, splitShape: 0 });
    const plan = framingFor(plain, plain.clips[0], people)!;
    expect(plan.people).toBe(2);
    expect(plan.shared).toBeGreaterThan(50);
  });
});
