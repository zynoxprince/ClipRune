import { describe, expect, it } from "vitest";
import { frameRect, SAFE_ZONE } from "../src/lib/framing";
import { splitPanels } from "../src/lib/split-panels";
import {
  canReframe,
  cardPlace,
  movePicture,
  isAim,
  panelAt,
  panelZoom,
  placeAnywhere,
  placeText,
  stopFollowing,
  swapViews,
  zoomPanel,
  zoomPicture,
  zoomTo,
} from "../src/lib/reframe";
import { projectForClip } from "../src/lib/appearance";
import { cropFocusAtTime } from "../src/lib/crop-motion";
import { splitPlaces, splitViewAt } from "../src/lib/split-view";
import {
  createProject,
  type Aspect,
  type Project,
  type SplitKeyframe,
  type SplitPart,
} from "../src/lib/types";

const wide = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
  ...changes,
});
/** Where a source pixel appears in the frame, as a share of its width. */
const seenAt = (project: Project, sourceX: number, time = 0) => {
  const focus = cropFocusAtTime(project, time);
  const rect = frameRect(
    1920,
    1080,
    562.5,
    1000,
    "fill",
    focus.x,
    focus.y,
    (project.cropZoom ?? 100) / 100,
  );
  return (sourceX - rect.sx) / rect.sw;
};

describe("dragging the picture", () => {
  it("keeps what was grabbed under the pointer", () => {
    for (const cropZoom of [100, 180]) {
      const project = wide({ cropX: 50, cropY: 50, cropZoom });
      const before = seenAt(project, 960);
      const changes = movePicture(project, { time: 0 }, { x: 0.2, y: 0 });
      expect(seenAt({ ...project, ...changes }, 960) - before).toBeCloseTo(
        0.2,
        2,
      );
    }
  });
  it("stops at the edges of the video and leaves a locked direction alone", () => {
    const project = wide({ cropX: 40, cropY: 30 });
    expect(movePicture(project, { time: 0 }, { x: 5, y: 5 })).toEqual({
      cropX: 0,
      cropY: 30,
    });
    expect(movePicture(project, { time: 0 }, { x: -5, y: 0 }).cropX).toBe(100);
  });
  it("moves with the pointer while the picture pushes in", () => {
    const clip = { id: "c", title: "", start: 0, end: 10 };
    const project = wide({ motion: "push" });
    const start = movePicture(project, { time: 0, clip }, { x: 0.1, y: 0 });
    const end = movePicture(project, { time: 10, clip }, { x: 0.1, y: 0 });
    // Closer in, the same distance on screen is less of the source.
    expect(50 - end.cropX!).toBeLessThan(50 - start.cropX!);
  });
  it("edits the focus point at the playhead when the crop already moves", () => {
    const cropKeyframes = [
      { time: 0, x: 20, y: 50 },
      { time: 10, x: 80, y: 50 },
    ];
    const project = wide({ cropKeyframes });
    const { cropKeyframes: next, ...rest } = movePicture(
      project,
      { time: 5 },
      { x: 0, y: 0 },
    );
    expect(rest).toEqual({});
    expect(next).toEqual([
      cropKeyframes[0],
      { time: 5, x: 50, y: 50 },
      cropKeyframes[1],
    ]);
    expect(project.cropKeyframes).toBe(cropKeyframes);
  });
  it("moves all of a stretch where the crop stands still", () => {
    const cropKeyframes = [
      { time: 0, x: 20, y: 50 },
      { time: 4, x: 20, y: 50 },
      { time: 4.0002, x: 80, y: 50 },
      { time: 9, x: 80, y: 50 },
    ];
    const project = wide({ cropKeyframes });
    const { cropKeyframes: next } = movePicture(
      project,
      { time: 6 },
      { x: 0.1, y: 0 },
    );
    expect(next?.slice(0, 2)).toEqual(cropKeyframes.slice(0, 2));
    expect(next?.map(({ time }) => time)).toEqual([0, 4, 4.0002, 9]);
    expect(next?.[2].x).toBeLessThan(80);
    expect(next?.[3].x).toBe(next?.[2].x);
    // A point under the playhead is meant on its own.
    const { cropKeyframes: single } = movePicture(
      project,
      { time: 9 },
      { x: 0.1, y: 0 },
    );
    expect(single?.slice(0, 3)).toEqual(cropKeyframes.slice(0, 3));
    expect(single?.[3].x).toBeLessThan(80);
  });
  it("aims each half of a split screen on its own", () => {
    const project = wide({ frameMode: "split" });
    expect(panelAt(project, { x: 0.5, y: 0.2 })).toBe(0);
    expect(panelAt(project, { x: 0.5, y: 0.8 })).toBe(1);
    const landscape = wide({ frameMode: "split", aspect: "16:9" });
    expect(panelAt(landscape, { x: 0.2, y: 0.8 })).toBe(0);
    expect(panelAt(landscape, { x: 0.8, y: 0.2 })).toBe(1);

    const top = movePicture(project, { time: 0, panel: 0 }, { x: 0.1, y: 0 });
    const bottom = movePicture(
      project,
      { time: 0, panel: 1 },
      { x: 0.1, y: 0 },
    );
    expect(Object.keys(top)).toEqual(["splitX", "splitY"]);
    expect(Object.keys(bottom)).toEqual(["splitX2", "splitY2"]);
    const [panel] = splitPanels(562.5, 1000);
    const rect = frameRect(1920, 1080, panel.width, panel.height, "fill", 20);
    expect(top.splitX).toBeCloseTo(
      20 - ((0.1 * rect.sw) / (1920 - rect.sw)) * 100,
      0,
    );
  });
  it("knows when there is nothing to move", () => {
    expect(canReframe(wide(), { time: 0 })).toBe(true);
    expect(canReframe(wide({ aspect: "16:9" }), { time: 0 })).toBe(false);
    expect(
      canReframe(wide({ aspect: "16:9", cropZoom: 120 }), { time: 0 }),
    ).toBe(true);
    expect(canReframe(wide({ frameMode: "fit" }), { time: 0 })).toBe(false);
    expect(canReframe(wide({ demo: true }), { time: 0 })).toBe(false);
  });
  it("zooms within its limits", () => {
    expect(zoomPicture(wide(), 1.5)).toEqual({ cropZoom: 150 });
    expect(zoomPicture(wide(), 0.2)).toEqual({ cropZoom: 100 });
    expect(zoomPicture(wide({ cropZoom: 280 }), 2)).toEqual({ cropZoom: 300 });
  });
});

describe("a split screen that follows two people", () => {
  const together = (time: number, a: SplitPart, b: SplitPart) =>
    ({ time, parts: [a, b] }) satisfies SplitKeyframe;
  const one = { x: 20, y: 40, zoom: 200 };
  const other = { x: 80, y: 40, zoom: 200 };
  const alone = { time: 10, parts: [{ x: 60, y: 50 }] } satisfies SplitKeyframe;
  const project = wide({
    frameMode: "split",
    splitKeyframes: [
      together(0, one, other),
      together(9, one, other),
      alone,
      together(20, other, one),
    ],
  });
  /** The middle of each view, in pixels of the source. */
  const middles = (project: Project, time: number) =>
    splitPlaces(project, time, 562.5, 1000).map(({ place, focus, zoom }) => {
      const { sx, sw, sy, sh } = frameRect(
        ...([1920, 1080, place.width, place.height] as const),
        ...(["fill", focus.x, focus.y, zoom] as const),
      );
      return { x: sx + sw / 2, y: sy + sh / 2, width: sw };
    });

  it("lets each half be dragged, as long as somebody has it", () => {
    const drag = (time: number, panel: 0 | 1) =>
      movePicture(project, { time, panel }, { x: 0.1, y: 0 });
    expect(Object.keys(drag(5, 1))).toEqual(["splitKeyframes"]);
    const { splitKeyframes: moved } = drag(5, 1);
    expect(moved?.[0].parts[0]).toEqual(one);
    expect(moved?.[1].parts[1]?.x).toBeLessThan(80);
    expect(moved?.slice(2)).toEqual(project.splitKeyframes?.slice(2));
    // What was grabbed stays under the pointer.
    const [was, is] = [project, { ...project, ...drag(5, 1) }].map(
      (settings) => middles(settings, 5)[1],
    );
    expect(was.x - is.x).toBeCloseTo(was.width * 0.1, 0);
    // The lower half belongs to the same view while somebody is alone.
    for (const panel of [0, 1] as const)
      expect(drag(12, panel).splitKeyframes?.[2].parts).toEqual([
        { x: expect.any(Number), y: 50 },
      ]);
  });

  it("keeps everybody in the middle when all of it is zoomed", () => {
    expect(zoomPicture(project, 1.2)).toEqual({ cropZoom: 120 });
    const closer = zoomTo(project, 140);
    for (const time of [5, 12, 30])
      middles(closer, time).forEach(({ x, width }, index) => {
        const before = middles(project, time)[index];
        expect(x).toBeCloseTo(before.x, 0);
        expect(width).toBeLessThan(before.width);
      });
  });

  it("can be aimed by hand from there on", () => {
    const by = (time: number) => {
      const settings = { ...project, ...stopFollowing(project, time) };
      expect(settings.splitKeyframes).toEqual([]);
      return splitViewAt(settings, 0);
    };
    expect(by(5)).toEqual([one, other]);
    expect(by(30)).toEqual([other, one]);
    // The closest moment at which both have a half, if one is alone now.
    expect(by(12)).toEqual([one, other]);
    expect(by(18)).toEqual([other, one]);
  });

  it("changes places at every moment", () => {
    const swapped = swapViews(project);
    for (const time of [0, 5, 20])
      expect(splitViewAt(swapped, time)).toEqual(
        [...splitViewAt(project, time)].reverse(),
      );
    expect(splitViewAt(swapped, 12)).toEqual(alone.parts);
    expect(swapViews(swapped).splitKeyframes).toEqual(project.splitKeyframes);
  });

  it("changes places for one clip, or for all of them", () => {
    const clip = (id: string, appearance?: Partial<Project>) => ({
      ...{ id, title: id, start: 0, end: 10 },
      ...(appearance && { appearance }),
    });
    const both = {
      ...project,
      splitX: 10,
      splitZoom: 150,
      splitKeyframes: undefined,
      clips: [
        clip("plain"),
        clip("aimed", { splitX2: 95 }),
        clip("followed", { splitKeyframes: project.splitKeyframes }),
      ],
    };
    const views = (project: Project) =>
      project.clips.map((clip) =>
        splitViewAt(projectForClip(project, clip), 5).map(({ x }) => x),
      );
    expect(views(both)).toEqual([
      [10, 80],
      [10, 95],
      [20, 80],
    ]);
    const all = swapViews(both);
    expect(views(all)).toEqual([
      [80, 10],
      [95, 10],
      [80, 20],
    ]);
    expect(all.clips[0]).toBe(both.clips[0]);
    expect(splitViewAt(all, 0)[1]).toEqual({ x: 10, y: 50, zoom: 150 });
    const single = swapViews(both, "aimed");
    expect(views(single)).toEqual([
      [10, 80],
      [95, 10],
      [20, 80],
    ]);
    expect(single.splitX).toBe(10);
  });
});

describe("the zoom of each half", () => {
  const project = wide({ frameMode: "split", cropZoom: 120 });

  it("is on top of what the whole picture has", () => {
    expect(panelZoom(project, 0)).toBe(120);
    const closer = { ...project, ...zoomPanel(project, 0, 240) };
    expect(closer.splitZoom).toBe(200);
    expect(closer.splitZoom2).toBeUndefined();
    expect([0, 1].map((panel) => panelZoom(closer, panel as 0 | 1))).toEqual([
      240, 120,
    ]);
  });

  it("keeps the middle of that half, and comes back to it", () => {
    const middle = (settings: Project) => {
      const { place, focus, zoom } = splitPlaces(settings, 0, 562.5, 1000)[1];
      const { sx, sw } = frameRect(
        ...([1920, 1080, place.width, place.height] as const),
        ...(["fill", focus.x, focus.y, zoom] as const),
      );
      return sx + sw / 2;
    };
    const start = { ...project, splitX2: 60 };
    const closer = { ...start, ...zoomPanel(start, 1, 300) };
    expect(middle(closer)).toBeCloseTo(middle(start), 0);
    const back = { ...closer, ...zoomPanel(closer, 1, 120) };
    expect(back.splitX2).toBeCloseTo(60, 0);
  });

  it("stays within its limits, with the wheel as well", () => {
    expect(zoomPanel(wide(), 1, 900).splitZoom2).toBe(400);
    expect(zoomPanel(wide(), 1, 20).splitZoom2).toBe(100);
    const wheel = zoomPicture(project, 1.5, 1);
    expect(Object.keys(wheel)).toEqual(["splitX2", "splitY2", "splitZoom2"]);
    expect(panelZoom({ ...project, ...wheel }, 1)).toBe(180);
  });

  it("aims the picture, like everything that says where to look", () => {
    expect(isAim(zoomPanel(project, 0, 200))).toBe(true);
    expect(isAim({ cropX: 5 })).toBe(true);
    expect(isAim({ splitKeyframes: [] })).toBe(true);
    expect(isAim({ cropZoom: 120, headlinePosition: 5 })).toBe(false);
  });
});

describe("a picture on a card", () => {
  const card = (changes: Partial<Project> = {}) =>
    wide({ frameMode: "card", cardShape: "1:1", ...changes });
  it("can only be aimed where the card cuts something off", () => {
    expect(canReframe(card(), { time: 0 })).toBe(true);
    const whole = card({ cardShape: "source" });
    expect(canReframe(whole, { time: 0 })).toBe(false);
    expect(canReframe({ ...whole, cropZoom: 150 }, { time: 0 })).toBe(true);
    // The shape of the video itself has nothing to do with it.
    const same = card({ aspect: "16:9" });
    expect(canReframe(same, { time: 0 })).toBe(true);
  });
  it("stays under the pointer, as big as the card is", () => {
    const share = { x: 0.1, y: 0 };
    const travel = (cardSize: number) =>
      50 - movePicture(card({ cardSize }), { time: 0 }, share).cropX!;
    expect(travel(50) / travel(100)).toBeCloseTo(2, 1);
  });
  it("keeps its middle when it is zoomed", () => {
    const place = (project: Project) => {
      const { sx, sw } = frameRect(
        ...([1920, 1080, 1000, 1000, "fill"] as const),
        project.cropX,
        project.cropY ?? 50,
        (project.cropZoom ?? 100) / 100,
      );
      return sx + sw / 2;
    };
    const before = card({ cropX: 30 });
    const closer = zoomTo(before, 180);
    expect(closer.cropX).not.toBe(30);
    expect(place(closer)).toBeCloseTo(place(before), -1);
  });
  it("knows where it is and how far it can go", () => {
    const place = cardPlace(card({ cardPosition: 40 }));
    expect(place.middle).toBeCloseTo(40, 0);
    // A square as wide as the frame, but for its margins.
    expect(place.height).toBeCloseTo(0.38 * 100, 0);
    expect(place.min).toBeCloseTo(place.height / 2, 5);
    expect(place.max).toBeCloseTo(100 - place.height / 2, 5);
    const lowest = cardPlace(card({ cardPosition: 100 }));
    expect(lowest.middle).toBeCloseTo(lowest.max, 5);
  });
});

describe("zooming around the middle of the picture", () => {
  const middleAt = (project: Project, time = 0) => {
    const at = (x: number) => seenAt(project, x, time);
    return (0.5 - at(0)) / (at(1) - at(0));
  };
  it("keeps what is there, and comes back to it", () => {
    for (const cropX of [12, 30, 50, 88]) {
      const project = wide({ cropX });
      const closer = zoomTo(project, 180);
      expect(closer.cropZoom).toBe(180);
      expect(middleAt(closer)).toBeCloseTo(middleAt(project), 0);
      const back = zoomTo(closer, 100);
      expect(back.cropX).toBeCloseTo(cropX, 1);
    }
  });
  it("stays at an edge, where the subject may be", () => {
    const left = zoomTo(wide({ cropX: 0 }), 200);
    expect(left.cropX).toBe(0);
    expect(zoomTo(wide({ cropX: 100 }), 200).cropX).toBe(100);
    // Close to an edge it goes a part of the way, without any leap.
    const all = Array.from(
      { length: 101 },
      (_, cropX) => zoomTo(wide({ cropX }), 200).cropX,
    );
    all.slice(1).forEach((cropX, index) => {
      expect(cropX).toBeGreaterThan(all[index]);
      expect(cropX - all[index]).toBeLessThan(4);
    });
  });
  it("leaves positions alone that say nothing", () => {
    // All of the height is visible before, so nobody chose a part of it.
    expect(zoomTo(wide({ cropY: 20 }), 150).cropY).toBe(20);
    const half = wide({ aspect: "16:9", cropZoom: 150, cropX: 40, cropY: 60 });
    expect(zoomTo(half, 100)).toMatchObject({ cropX: 40, cropY: 60 });
    const project = wide();
    expect(zoomTo(project, 150)).toEqual({ ...project, cropZoom: 150 });
  });
  it("takes a moving crop along", () => {
    const project = wide({
      cropKeyframes: [
        { time: 1, x: 20, y: 50 },
        { time: 3, x: 20, y: 50 },
        { time: 3.0002, x: 70, y: 50 },
      ],
    });
    const closer = zoomTo(project, 200);
    expect(closer.cropX).toBe(50);
    expect(closer.cropKeyframes?.map(({ time }) => time)).toEqual([
      1, 3, 3.0002,
    ]);
    for (const time of [2, 5])
      expect(middleAt(closer, time)).toBeCloseTo(middleAt(project, time), 0);
    expect(closer.cropKeyframes?.[0].x).toBe(closer.cropKeyframes?.[1].x);
  });
  it("aims both halves of a split screen again", () => {
    const project = wide({ frameMode: "split", splitX: 30 });
    const closer = zoomTo(project, 150);
    expect(closer.cropX).toBe(50);
    expect(closer.splitX).not.toBe(30);
    expect(closer.splitX2).toBeDefined();
    expect(zoomTo(closer, 100).splitX).toBeCloseTo(30, 1);
  });
  it("knows what each clip decides for itself", () => {
    const clip = (id: string, appearance?: Partial<Project>) => ({
      ...{ id, title: id, start: 0, end: 10 },
      ...(appearance && { appearance }),
    });
    const points = [{ time: 2, x: 30, y: 50 }];
    const project = wide({
      cropX: 20,
      clips: [
        clip("plain"),
        clip("aimed", { cropX: 80, cropZoom: 120 }),
        clip("moving", { cropKeyframes: points, fontSize: 7 }),
      ],
    });
    const all = zoomTo(project, 160);
    expect(all.clips[0]).toEqual(project.clips[0]);
    expect(all.clips[1].appearance).toEqual({ cropX: expect.any(Number) });
    expect(all.clips[1].appearance?.cropX).toBeGreaterThan(80 - 5);
    expect(all.clips[2].appearance).toEqual({
      fontSize: 7,
      cropKeyframes: [{ time: 2, x: expect.any(Number), y: 50 }],
    });
    const one = zoomTo(project, 160, "plain");
    expect(one.cropZoom).toBeUndefined();
    expect(one.clips[0].appearance).toEqual({
      cropZoom: 160,
      cropX: zoomTo(wide({ cropX: 20 }), 160).cropX,
    });
    expect(one.clips.slice(1)).toEqual(project.clips.slice(1));
  });
});

describe("dragging text", () => {
  const caption = { vertical: true, min: 10, max: 90 };
  it("snaps to the middle and to the edges of the safe area", () => {
    expect(placeText(50.9, 8, caption)).toEqual({ position: 50, guide: 50 });
    expect(placeText(75.2, 10, caption)).toEqual({
      position: 75,
      guide: 100 - SAFE_ZONE.bottom,
    });
    expect(placeText(17, 10, caption)).toEqual({
      position: 17,
      guide: SAFE_ZONE.top,
    });
  });
  it("moves freely elsewhere and stays within its limits", () => {
    expect(placeText(63.27, 8, caption)).toEqual({ position: 63.3 });
    expect(placeText(-20, 8, caption)).toEqual({ position: 10 });
    expect(placeText(130, 8, caption)).toEqual({ position: 90 });
  });
  it("ignores app buttons in other shapes", () => {
    expect(placeText(75.2, 10, { ...caption, vertical: false })).toEqual({
      position: 75.2,
    });
  });
  it("can go anywhere, and lands on lines in both directions", () => {
    const size = { width: 30, height: 10 };
    const place = (x: number, y: number, aspect: Aspect = "9:16") =>
      placeAnywhere({ x, y }, size, aspect);
    expect(place(51, 49.2)).toEqual({
      ...{ x: 50, y: 50 },
      guides: { x: 50, y: 50 },
    });
    // Its left edge on one side of the safe area, its right one on the other.
    expect(place(SAFE_ZONE.left + 15.5, 33)).toEqual({
      ...{ x: SAFE_ZONE.left + 15, y: 33 },
      guides: { x: SAFE_ZONE.left },
    });
    expect(place(100 - SAFE_ZONE.right - 14.2, 33).guides).toEqual({
      x: 100 - SAFE_ZONE.right,
    });
    expect(place(SAFE_ZONE.left + 15.5, 33, "1:1").guides).toEqual({});
    expect(place(27.77, 66.66).guides).toEqual({});
    expect(place(-10, 130)).toMatchObject({ x: 0, y: 100 });
  });
});
