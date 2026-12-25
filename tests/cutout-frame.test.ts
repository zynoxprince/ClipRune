import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cutout } from "../src/lib/cutout-protocol";
import { whereabouts, type Area } from "../src/lib/cutout-people";
import { clearPicture, setPicture } from "../src/lib/picture-registry";
import { drawFrame } from "../src/lib/render";
import {
  createProject,
  type Broll,
  type Clip,
  type Project,
  type TextOverlay,
} from "../src/lib/types";
import { recorded } from "./helpers/two-pictures";
import {
  bitmap,
  SmallCanvas,
  stubCanvases,
  type Point,
} from "./helpers/small-canvas";

const [WIDTH, HEIGHT] = [90, 160];
const WALL: Point = [200, 160, 120, 255];
const SHIRT: Point = [40, 80, 160, 255];
const GREEN: Point = [0, 177, 64, 255];
const WHITE: Point = [255, 255, 255, 255];
const SCREEN: Point = [90, 90, 90, 255];
const COLOR = { behindPeople: "color", behindColor: "#00b140" } as const;

/** Somebody in the middle of a video of this size, in the camera's part. */
function film(width: number, height: number, area: Area) {
  const isPerson = (x: number, y: number) => {
    const across = (x / width - area.x) / area.width;
    return across > 0.4 && across < 0.6 && y > height * 0.3;
  };
  const video = bitmap(width, height, (x, y) =>
    isPerson(x, y) ? SHIRT : x / width < area.x ? SCREEN : WALL,
  );
  const [wide, high] = [width * area.width, height * area.height];
  const size = { width: Math.ceil(wide), height: Math.ceil(high) };
  const at = (x: number, y: number) => +isPerson(x + area.x * width, y);
  const cutout: Cutout = {
    area,
    people: whereabouts(
      Float32Array.from({ length: size.width * size.height }, (_, i) =>
        at(i % size.width, Math.floor(i / size.width)),
      ),
      size,
    ),
    mask: bitmap(size.width, size.height, (x, y) => [
      ...([0, 0, 0] as const),
      255 * at(x, y),
    ]),
  };
  return { video, cutout };
}
const ALL: Area = { x: 0, y: 0, width: 1, height: 1 };
const talk = film(320, 180, ALL);

const clip = (...texts: TextOverlay[]): Clip => ({
  ...{ id: "a", title: "", start: 0, end: 30, texts },
});
const project = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Talk", 60, "talk.mp4", 320, 180),
  ...{ captionStyle: "none", ...changes },
});
const letters = (changes: Partial<TextOverlay> = {}): TextOverlay => ({
  ...{ id: "t", start: 0, end: 9, text: "Hello", x: 50, y: 60, size: 10 },
  ...{ style: "shadow", color: "#ffffff", animation: "none", ...changes },
});

/** What a frame looks like, and the letters in it as white rows. */
function paint(
  changed: Project,
  {
    video = talk.video,
    cutout = talk.cutout,
    isKnown = true,
    texts = [] as TextOverlay[],
    cuts = [] as NonNullable<Clip["cuts"]>,
    time = 1,
  } = {},
) {
  const canvas = new SmallCanvas(WIDTH, HEIGHT);
  const context = canvas.getContext();
  const own: Record<string, unknown> = {
    canvas,
    measureText: (text: string) => ({ width: text.length * 5 }),
    // Letters are as wide as the frame here, so that they cross everybody.
    fillText(_: string, x: number, y: number) {
      context.save();
      context.fillStyle = "#ffffff";
      context.fillRect(-500, y - 6, 1_000, 12);
      context.restore();
    },
  };
  const ctx = new Proxy(context, {
    get(target, key) {
      const value =
        own[key as string] ?? Reflect.get(target, key, target) ?? undefined;
      if (typeof value === "function") return value.bind(target);
      return value ?? (() => ({ addColorStop() {} }));
    },
    set: (target, key, value) => Reflect.set(target, key, value, target),
  });
  drawFrame(
    ctx as unknown as CanvasRenderingContext2D,
    video,
    changed,
    time,
    WIDTH,
    HEIGHT,
    { ...clip(...texts), cuts },
    { cutout: isKnown ? cutout : undefined },
  );
  return (x: number, y: number) => canvas.pointAt(x * WIDTH, y * HEIGHT);
}

beforeEach(() => void stubCanvases());
afterEach(() => {
  clearPicture("bread");
  vi.unstubAllGlobals();
});

describe("a frame with something else behind people", () => {
  it("shows it everywhere but where they are", () => {
    const at = paint(project(COLOR));
    expect(at(0.05, 0.7)).toEqual(GREEN);
    expect(at(0.5, 0.1)).toEqual(GREEN);
    expect(at(0.5, 0.7)).toEqual(SHIRT);
  });

  it("is what was recorded as long as nobody is known", () => {
    const at = paint(project(COLOR), { isKnown: false });
    expect(at(0.05, 0.7)).toEqual(WALL);
    expect(at(0.5, 0.7)).toEqual(SHIRT);
  });

  it("does not show the old room around a video that is seen whole", () => {
    const at = paint(
      project({ ...COLOR, frameMode: "fit", frameBackground: "blur" }),
    );
    expect(at(0.02, 0.5)).toEqual(GREEN);
    // Above and below the video is a darker and soft copy of it.
    for (const y of [0.05, 0.95]) {
      const [r, g] = at(0.02, y);
      expect(r).toBe(0);
      expect(g).toBeGreaterThan(100);
    }
    expect(at(0.5, 0.5)).toEqual(SHIRT);
  });

  it("changes the camera and never the screen that was recorded with it", () => {
    const { cameraAt = 0, ...others } = recorded({ captionStyle: "none" });
    const width = 1 - cameraAt;
    const both = film(1_000, 360, { x: cameraAt, y: 0, width, height: 1 });
    const at = paint({ ...others, cameraAt, ...COLOR }, both);
    const row = (y: number) =>
      Array.from({ length: 20 }, (_, i) => String(at((i + 0.5) / 20, y)));
    const seen = Array.from({ length: 30 }, (_, i) => row((i + 0.5) / 30));
    const all = new Set(seen.flat());
    expect(all).toContain(String(GREEN));
    expect(all).toContain(String(SHIRT));
    expect(all).toContain(String(SCREEN));
    expect(all).not.toContain(String(WALL));
  });
});

describe("a text behind people", () => {
  it("is covered by them, and others are not", () => {
    const at = paint(project(), { texts: [letters({ behind: true })] });
    expect(at(0.05, 0.6)).toEqual(WHITE);
    expect(at(0.5, 0.6)).toEqual(SHIRT);
    const before = paint(project(), { texts: [letters()] });
    expect(before(0.5, 0.6)).toEqual(WHITE);
  });

  it("goes together with another background", () => {
    const texts = [letters({ behind: true })];
    const at = paint(project(COLOR), { texts });
    expect(at(0.05, 0.6)).toEqual(WHITE);
    expect(at(0.5, 0.6)).toEqual(SHIRT);
    expect(at(0.05, 0.9)).toEqual(GREEN);
  });

  it("is below every other text, whatever their order", () => {
    const front = letters({ id: "f", y: 60 });
    const at = paint(project(), {
      texts: [front, letters({ behind: true, y: 60 })],
    });
    expect(at(0.5, 0.6)).toEqual(WHITE);
  });

  it("is in front of a picture that covers the video, and of nobody", () => {
    setPicture(
      "bread",
      bitmap(90, 160, () => [120, 60, 10, 255]),
    );
    const broll: Broll[] = [{ id: "bread", start: 0, end: 9, prompt: "" }];
    const texts = [letters({ behind: true })];
    const at = paint(project({ broll }), { texts, time: 4 });
    expect(at(0.5, 0.6)).toEqual(WHITE);
    expect(at(0.5, 0.8)).toEqual([120, 60, 10, 255]);
  });

  it("stays behind them beside a picture that has the other half", () => {
    setPicture(
      "bread",
      bitmap(90, 80, () => [120, 60, 10, 255]),
    );
    const broll: Broll[] = [
      { id: "bread", start: 0, end: 9, prompt: "", fit: "half" },
    ];
    const below = [letters({ behind: true, y: 80 })];
    const at = paint(project({ broll }), { texts: below, time: 4 });
    expect(at(0.5, 0.2)).toEqual([120, 60, 10, 255]);
    expect(at(0.05, 0.8)).toEqual(WHITE);
    expect(at(0.5, 0.8)).toEqual(SHIRT);
    const above = [letters({ behind: true, y: 20 })];
    const other = paint(project({ broll }), { texts: above, time: 4 });
    expect(other(0.5, 0.2)).toEqual(WHITE);
  });

  it("stays behind them while the next moment slides in", () => {
    const at = paint(project({ transition: "slide" }), {
      texts: [letters({ behind: true, end: 30 })],
      ...{ cuts: [{ start: 4, end: 8, kind: "manual" }], time: 8.118 },
    });
    // Everybody is a quarter of the frame further to the right than usual.
    expect(at(0.3, 0.6)).toEqual(WHITE);
    expect(at(0.6, 0.6)).toEqual(SHIRT);
    expect(at(0.95, 0.6)).toEqual(SHIRT);
  });

  it("is in front of a video in which nobody is known", () => {
    const at = paint(project(), {
      ...{ texts: [letters({ behind: true })], isKnown: false },
    });
    expect(at(0.5, 0.6)).toEqual(WHITE);
  });
});
