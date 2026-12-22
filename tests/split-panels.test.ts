import { describe, expect, it } from "vitest";
import { SAFE_ZONE } from "../src/lib/framing";
import {
  dividedAt,
  firstShare,
  LEAST_ROOM,
  shapedOne,
  smallOne,
  splitPanels,
  usualCorner,
  type SplitRoom,
} from "../src/lib/split-panels";

const FRAMES: [name: string, width: number, height: number][] = [
  ["9:16", 720, 1280],
  ["1:1", 1080, 1080],
  ["4:5", 1080, 1350],
  ["16:9", 1920, 1080],
  ["odd pixels", 721, 1281],
];
const UPRIGHT = FRAMES.filter(([, width, height]) => width <= height);
const WIDE = 16 / 9;

describe("dividing the frame between two views", () => {
  it.each(FRAMES)("leaves no gap in %s", (_, width, height) => {
    const rooms: SplitRoom[] = [
      {},
      { splitShape: 0, splitShape2: 0 },
      { splitShape: 0.9 },
      { splitShape2: 1.1 },
      { splitShape: 1.3 },
      { splitShape: 10 },
      { splitShape2: 0.01 },
    ];
    for (const room of rooms) {
      const panels = splitPanels(width, height, room);
      if (smallOne(panels) !== undefined) continue;
      const [first, second] = panels;
      expect(first.width * first.height + second.width * second.height).toBe(
        width * height,
      );
      if (width > height) expect(second.x).toBe(first.width);
      else expect(second.y).toBe(first.height);
      for (const { x, y, width, height } of panels)
        for (const value of [x, y, width, height])
          expect(Number.isInteger(value)).toBe(true);
    }
  });

  it("gives both of them half of it unless one has a shape", () => {
    for (const [, width, height] of FRAMES) {
      const halves = splitPanels(width, height);
      expect(firstShare(width, height, {})).toBeCloseTo(50, 0);
      expect(splitPanels(width, height, { splitShape: 0 })).toEqual(halves);
    }
    expect(shapedOne({})).toBeUndefined();
    expect(shapedOne({ splitShape: 0, splitShape2: 0 })).toBeUndefined();
    expect(shapedOne({ splitShape: 1.5, splitShape2: 0 })).toBe(0);
    expect(shapedOne({ splitShape: 0, splitShape2: "frame" })).toBe(1);
  });

  it.each(UPRIGHT)("shows all of a screen in %s", (_, width, height) => {
    const [top, below] = splitPanels(width, height, { splitShape: WIDE });
    // Never narrower than the screen by more than the last pixel.
    expect(top.width / (top.height - 1)).toBeGreaterThanOrEqual(WIDE);
    expect(top.width / top.height).toBeLessThanOrEqual(WIDE + 1e-9);
    const [above, bottom] = splitPanels(width, height, { splitShape2: WIDE });
    expect(bottom.height).toBe(top.height);
    expect(above.height).toBe(below.height);
  });

  it("leaves each of them a quarter of the frame at least", () => {
    for (const [, width, height] of FRAMES)
      for (const shape of [0.02, 0.5, 0.8, 1.2, 1.6, 3, 9])
        for (const room of [{ splitShape: shape }, { splitShape2: shape }]) {
          if (smallOne(splitPanels(width, height, room)) !== undefined)
            continue;
          const share = firstShare(width, height, room);
          expect(Math.abs(share - 50)).toBeLessThan(50 - LEAST_ROOM + 0.1);
        }
  });
});

describe("a small view in a corner", () => {
  it.each(FRAMES)("lies on one that fills all of %s", (_, width, height) => {
    const [large, small] = splitPanels(width, height, { splitShape: "frame" });
    expect(large).toEqual({ x: 0, y: 0, width, height });
    expect(small.width).toBe(small.height);
    expect(small.width).toBe(Math.round(Math.min(width, height) * 0.36));
    expect(small.radius).toBeGreaterThan(0);
    expect(smallOne([large, small])).toBe(1);
    const other = splitPanels(width, height, { splitShape2: "frame" });
    expect(other).toEqual([small, large]);
    expect(smallOne(other)).toBe(0);
  });

  it("is what remains beside a screen in a frame of the same shape", () => {
    const [screen, camera] = splitPanels(1920, 1080, { splitShape: WIDE });
    expect(screen).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
    expect(camera.radius).toBeGreaterThan(0);
    // The screens of laptops would lose their sides next to another view.
    for (const shape of [1.7, 1.6, 1.5, 1.35])
      expect(
        smallOne(splitPanels(1920, 1080, { splitShape: shape })),
        `${shape}`,
      ).toBe(1);
    for (const shape of [1.3333, 1, 0.5625])
      expect(
        smallOne(splitPanels(1920, 1080, { splitShape: shape })),
        `${shape}`,
      ).toBe(undefined);
  });

  it("goes to every corner, at the same distance from the edges", () => {
    const at = (splitCorner: SplitRoom["splitCorner"]) => {
      const room = { splitShape: "frame", splitCorner } as const;
      const [, { x, y, width, height }] = splitPanels(1920, 1080, room);
      return [x, y, 1920 - x - width, 1080 - y - height];
    };
    const near = Math.round(1080 * 0.045);
    expect(at("top-left").slice(0, 2)).toEqual([near, near]);
    expect(at("top-right").slice(1, 3)).toEqual([near, near]);
    expect([at("bottom-left")[0], at("bottom-left")[3]]).toEqual([near, near]);
    expect(at("bottom-right").slice(2)).toEqual([near, near]);
    expect(usualCorner(1920, 1080)).toBe("bottom-right");
    expect(at(undefined)).toEqual(at("bottom-right"));
  });

  it("stays clear of what apps cover in upright videos", () => {
    const at = (splitCorner: SplitRoom["splitCorner"]) => {
      const room = { splitShape: "frame", splitCorner } as const;
      const [, { y, height }] = splitPanels(720, 1280, room);
      return { top: (y / 1280) * 100, bottom: ((y + height) / 1280) * 100 };
    };
    expect(at("top-left").top).toBeCloseTo(SAFE_ZONE.top, 0);
    expect(at("bottom-right").bottom).toBeCloseTo(100 - SAFE_ZONE.bottom, 0);
    expect(at(undefined)).toEqual(at("top-right"));
  });

  it("can be bigger, and round", () => {
    const [, small] = splitPanels(1080, 1080, {
      splitShape: "frame",
      splitCornerSize: 50,
      splitCornerShape: "circle",
    });
    expect(small.width).toBe(540);
    expect(small.radius).toBe(270);
  });
});

describe("settings for a share of the frame", () => {
  it.each(FRAMES)("come back to that share in %s", (_, width, height) => {
    for (let percent = LEAST_ROOM; percent <= 75; percent += 2.5) {
      const room = dividedAt(width, height, percent);
      expect(firstShare(width, height, room)).toBeCloseTo(percent, 0);
      expect([room.splitShape, room.splitShape2].filter(Boolean).length).toBe(
        percent === 50 ? 0 : 1,
      );
    }
  });

  it("stay within the limits, and are equal in the middle", () => {
    const [, width, height] = FRAMES[0];
    expect(dividedAt(width, height, 3)).toEqual(dividedAt(width, height, 25));
    expect(dividedAt(width, height, 99)).toEqual(dividedAt(width, height, 75));
    for (const middle of [49.7, 50, 50.4])
      expect(dividedAt(width, height, middle)).toEqual({
        splitShape: 0,
        splitShape2: 0,
      });
  });

  it("keep the wider view as it is when the frame changes", () => {
    // A third of an upright frame, which shows a whole screen.
    const room = dividedAt(720, 1280, 31.64);
    expect(room.splitShape).toBeCloseTo(WIDE, 2);
    expect(room.splitShape2).toBe(0);
    const [top] = splitPanels(1080, 1350, room);
    expect(top.width / top.height).toBeCloseTo(WIDE, 2);
    const lower = dividedAt(720, 1280, 68.36);
    expect(lower).toEqual({ splitShape: 0, splitShape2: room.splitShape });
  });
});
