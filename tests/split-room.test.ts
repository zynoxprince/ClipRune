import { describe, expect, it } from "vitest";
import { projectForClip } from "../src/lib/appearance";
import { frameRect } from "../src/lib/framing";
import { isPlanned, markPlanned } from "../src/lib/planned-tracks";
import {
  aimAgain,
  cornerRoom,
  cornerView,
  divideAt,
  HALVES,
  isReshaped,
  keepAims,
  movePicture,
  panelAt,
  placeDivider,
  roomOf,
  swapViews,
  WIDE_FIRST,
  WIDE_SECOND,
  WIDE_SHAPE,
} from "../src/lib/reframe";
import { splitPlaces } from "../src/lib/split-view";
import {
  ASPECTS,
  createProject,
  type Aspect,
  type Project,
  type SplitKeyframe,
  type VisualSettings,
} from "../src/lib/types";

const split = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Two views", 60, "talk.mp4", 1920, 1080),
  frameMode: "split",
  ...changes,
});
/** What each view shows, in pixels of the source. */
const views = (project: Project, time = 0) =>
  splitPlaces(project, time, ASPECTS[project.aspect] * 1000, 1000).map(
    ({ place, focus, zoom }) => {
      const { sx, sy, sw, sh } = frameRect(
        ...([1920, 1080, place.width, place.height] as const),
        ...(["fill", focus.x, focus.y, zoom] as const),
      );
      return { x: sx + sw / 2, y: sy + sh / 2, width: sw, height: sh };
    },
  );
const corner = { splitShape: "frame", splitShape2: 0 } as const;

describe("the view under the pointer", () => {
  it("is the one with this part of the frame", () => {
    const project = split(WIDE_FIRST);
    expect(panelAt(project, { x: 0.5, y: 0.3 })).toBe(0);
    expect(panelAt(project, { x: 0.5, y: 0.35 })).toBe(1);
    expect(panelAt(split(), { x: 0.5, y: 0.35 })).toBe(0);
  });
  it("is the small one where it lies on the other", () => {
    const project = split({ ...corner, aspect: "16:9" });
    expect(cornerView(project)).toBe(1);
    expect(panelAt(project, { x: 0.9, y: 0.8 })).toBe(1);
    for (const [x, y] of [
      [0.5, 0.5],
      [0.1, 0.8],
      [0.99, 0.99],
    ])
      expect(panelAt(project, { x, y })).toBe(0);
    const other = split({ ...cornerRoom(WIDE_SECOND), aspect: "16:9" });
    expect(cornerView(other)).toBe(0);
    expect(panelAt(other, { x: 0.9, y: 0.8 })).toBe(0);
    expect(panelAt(other, { x: 0.5, y: 0.5 })).toBe(1);
  });
  it("moves with the pointer, however small it is", () => {
    const project = split({ ...corner, aspect: "16:9", splitX2: 60 });
    const by = { x: 0.05, y: 0 };
    const moved = movePicture(project, { time: 0, panel: 1 }, by);
    expect(Object.keys(moved)).toEqual(["splitX2", "splitY2"]);
    const [was, is] = [project, { ...project, ...moved }].map(
      (settings) => views(settings)[1],
    );
    // A twentieth of the frame is a quarter of what is in the corner.
    const share = (0.05 * ASPECTS["16:9"]) / 0.36;
    expect(was.x - is.x).toBeCloseTo(was.width * share, -1);
  });
});

describe("the line between two views", () => {
  const drop = (percent: number, aspect: Aspect = "9:16") => {
    const { room, snapped } = placeDivider(split({ aspect }), percent);
    return { snapped, share: roomOf(split({ aspect, ...room })), room };
  };
  it("lands in the middle, or where a whole screen fits", () => {
    expect(drop(51.2)).toMatchObject({ snapped: true, room: HALVES });
    expect(drop(33)).toMatchObject({ snapped: true, room: WIDE_FIRST });
    expect(drop(67.4)).toMatchObject({ snapped: true, room: WIDE_SECOND });
    expect(drop(33).share).toBeCloseTo(31.6, 0);
    // In a square, the other view is even wider than the screen.
    expect(drop(57, "1:1")).toMatchObject({ snapped: true, room: WIDE_FIRST });
    expect(drop(43, "1:1").room).toEqual(WIDE_SECOND);
  });
  it("stays where it is dropped anywhere else", () => {
    for (const percent of [27, 40, 46, 60, 73]) {
      const { snapped, share } = drop(percent);
      expect(snapped).toBe(false);
      expect(share).toBeCloseTo(percent, 0);
    }
    expect(drop(-40).share).toBeCloseTo(25, 0);
    expect(drop(140).share).toBeCloseTo(75, 0);
  });
  it("divides a wide frame from side to side", () => {
    expect(drop(49, "16:9")).toMatchObject({ snapped: true, room: HALVES });
    expect(drop(31.6, "16:9").snapped).toBe(false);
    expect(drop(62, "16:9").share).toBeCloseTo(62, 0);
  });
  it("leaves the view behind the small one the same", () => {
    expect(cornerRoom({})).toEqual(corner);
    expect(cornerRoom(WIDE_FIRST)).toEqual(corner);
    expect(cornerRoom(WIDE_SECOND)).toEqual({
      splitShape: 0,
      splitShape2: "frame",
    });
  });
});

describe("what is in the middle of a view", () => {
  const change = (
    project: Project,
    changes: Partial<VisualSettings>,
  ): Project => keepAims(project, { ...project, ...changes });

  it("stays there when the views divide the frame differently", () => {
    const project = split({
      splitX: 30,
      splitX2: 70,
      splitZoom: 150,
      splitZoom2: 220,
      splitY2: 40,
    });
    const rooms = [WIDE_FIRST, WIDE_SECOND, divideAt(project, 40), corner];
    for (const room of rooms) {
      const changed = change(project, room);
      views(changed).forEach(({ x }, index) =>
        // Up to a hundredth of the travel is lost to rounding.
        expect(Math.abs(x - views(project)[index].x)).toBeLessThan(3),
      );
      const back = change(changed, HALVES);
      expect(back.splitX).toBeCloseTo(30, 0);
      expect(back.splitX2).toBeCloseTo(70, 0);
    }
  });

  it("stays there in a frame of another shape", () => {
    const fill = split({ frameMode: "fill", cropX: 25 });
    const middle = ({ cropX, aspect }: Project) => {
      const width = ASPECTS[aspect] * 1000;
      const { sx, sw } = frameRect(1920, 1080, width, 1000, "fill", cropX);
      return sx + sw / 2;
    };
    const square = change(fill, { aspect: "1:1" });
    expect(square.cropX).not.toBe(25);
    expect(middle(square)).toBeCloseTo(middle(fill), -1);
    const project = split({ splitX2: 70, splitZoom2: 200, ...WIDE_FIRST });
    const portrait = change(project, { aspect: "4:5" });
    expect(views(portrait)[1].x).toBeCloseTo(views(project)[1].x, -1);
    // It goes as far as it can where it shows more than before.
    const wider = change(split(WIDE_FIRST), { aspect: "4:5" });
    expect(views(wider)[1].x + views(wider)[1].width / 2).toBeCloseTo(1920, 0);
  });

  it("follows somebody through every change, as planned", () => {
    const track: SplitKeyframe[] = [
      {
        time: 0,
        parts: [
          { x: 20, y: 50, zoom: 200 },
          { x: 80, y: 50, zoom: 200 },
        ],
      },
      { time: 10, parts: [{ x: 60, y: 50 }] },
    ];
    markPlanned(track);
    const project = split({ splitKeyframes: track });
    const changed = change(project, WIDE_FIRST);
    expect(changed.splitKeyframes).not.toBe(track);
    expect(isPlanned(changed.splitKeyframes)).toBe(true);
    [0, 1].forEach((index) =>
      expect(
        Math.abs(views(changed, 5)[index].x - views(project, 5)[index].x),
      ).toBeLessThan(3),
    );
    // Somebody alone has all of the frame before and after.
    expect(views(changed, 12)).toEqual(views(project, 12));
    const byHand = split({ splitKeyframes: [...track] });
    const again = change(byHand, WIDE_FIRST).splitKeyframes;
    expect(isPlanned(again)).toBe(false);
    // A track that stays the same is not a new one.
    expect(change(project, { splitCorner: "top-left" })).toEqual({
      ...project,
      splitCorner: "top-left",
    });
  });

  it("belongs to every clip that has aims of its own", () => {
    const clip = (id: string, appearance?: Partial<VisualSettings>) => ({
      ...{ id, title: id, start: 0, end: 10 },
      ...(appearance && { appearance }),
    });
    const project = split({
      clips: [
        clip("plain"),
        clip("aimed", { splitX: 40, splitZoom: 200 }),
        clip("whole", { frameMode: "fill", cropX: 30 }),
      ],
    });
    const all = change(project, WIDE_FIRST);
    expect(all.clips[0]).toBe(project.clips[0]);
    expect(Object.keys(all.clips[1].appearance!)).toEqual([
      "splitX",
      "splitZoom",
    ]);
    const [was, is] = [project, all].map(
      (settings) => views(projectForClip(settings, settings.clips[1]))[0],
    );
    expect(Math.abs(was.x - is.x)).toBeLessThan(3);
    expect(all.clips[2]).toBe(project.clips[2]);
    // Only one of them changes when only this one is meant.
    const next = {
      ...project,
      clips: project.clips.map((clip) =>
        clip.id === "aimed"
          ? { ...clip, appearance: { ...clip.appearance, ...WIDE_FIRST } }
          : clip,
      ),
    };
    const one = keepAims(project, next, "aimed");
    expect(one.splitX).toBeUndefined();
    expect(one.clips[1].appearance).toMatchObject(WIDE_FIRST);
    expect(one.clips[1].appearance?.splitX).not.toBe(40);
  });

  it("says nothing about another layout", () => {
    const project = split({ splitX: 30 });
    expect(aimAgain(project, { ...project, frameMode: "fill" })).toEqual({});
    expect(isReshaped({ splitShape: 0 })).toBe(true);
    expect(isReshaped({ aspect: "1:1" })).toBe(true);
    expect(isReshaped({ splitCorner: "top-left" })).toBe(false);
    // Aims that come with a new zoom are meant for it.
    expect(isReshaped({ cropZoom: 120, cropX: 10 })).toBe(false);
  });
});

describe("swapping two views of different sizes", () => {
  const aims = { splitX: 10, splitZoom: 150, splitX2: 90 };
  it("takes their room along when they are next to each other", () => {
    const project = split({ ...aims, ...WIDE_FIRST });
    const swapped = swapViews(project);
    expect(swapped).toMatchObject({ splitX: 90, splitX2: 10, splitZoom2: 150 });
    expect(swapped).toMatchObject(WIDE_SECOND);
    expect(views(swapped)).toEqual([...views(project)].reverse());
    expect(swapViews(swapped)).toMatchObject(WIDE_FIRST);
  });
  it("puts the other one into the corner", () => {
    const project = split({ ...aims, ...corner });
    const swapped = swapViews(project);
    expect(swapped).toMatchObject({ splitX: 90, splitX2: 10, ...corner });
    // The same in a frame that has no room beside a screen.
    const wide = split({ ...aims, ...WIDE_FIRST, aspect: "16:9" });
    expect(swapViews(wide)).toMatchObject({ splitX: 90, ...WIDE_FIRST });
  });
  it("leaves clips alone that share nothing of it", () => {
    const own = { splitShape: 0, splitShape2: WIDE_SHAPE };
    const clip = { id: "own", title: "Own", start: 0, end: 5 };
    const project = split({
      ...WIDE_FIRST,
      clips: [
        { ...clip, appearance: own },
        { ...clip, id: "plain" },
      ],
    });
    const swapped = swapViews(project);
    expect(swapped.clips[0].appearance).toMatchObject(WIDE_FIRST);
    expect(swapped.clips[1]).toBe(project.clips[1]);
    const one = swapViews(project, "plain");
    expect(one.clips[1].appearance).toMatchObject(WIDE_SECOND);
    expect(one).toMatchObject(WIDE_FIRST);
  });
});
