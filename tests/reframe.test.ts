import { describe, expect, it } from "vitest";
import { frameRect, splitPanels } from "../src/lib/framing";
import {
  canReframe,
  cardPlace,
  movePicture,
  panelAt,
  placeText,
  SAFE_ZONE,
  zoomPicture,
  zoomTo,
} from "../src/lib/reframe";
import { cropFocusAtTime } from "../src/lib/crop-motion";
import { createProject, type Project } from "../src/lib/types";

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
});
