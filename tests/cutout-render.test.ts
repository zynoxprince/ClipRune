import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cutout } from "../src/lib/cutout-protocol";
import {
  drawBehindPeople,
  stagingOf,
  type Crop,
  type Layer,
} from "../src/lib/cutout-render";
import { whereabouts, type Area } from "../src/lib/cutout-people";
import { clearPicture, setPicture } from "../src/lib/picture-registry";
import { createProject, type Project } from "../src/lib/types";
import {
  bitmap,
  SmallCanvas,
  stubCanvases,
  type Point,
} from "./helpers/small-canvas";

const WIDTH = 160;
const HEIGHT = 80;
const WALL: Point = [200, 160, 120, 255];
const SHIRT: Point = [40, 80, 160, 255];
const GREEN: Point = [0, 177, 64, 255];
const source = { width: WIDTH, height: HEIGHT };
const ALL: Area = { x: 0, y: 0, width: 1, height: 1 };
const WHOLE: Crop = { sx: 0, sy: 0, sw: WIDTH, sh: HEIGHT };

/** Whether somebody is there: from a quarter to the middle, by default. */
type Who = (x: number, y: number) => number;
const oneThere: Who = (x) => +(x >= 40 && x < 80);
/** What is known about people in a part of the picture. */
function cutoutOf(who: Who, area = ALL, extra: Partial<Cutout> = {}): Cutout {
  const [width, height] = [WIDTH * area.width, HEIGHT * area.height];
  const at = (x: number, y: number) =>
    who(x + area.x * WIDTH, y + area.y * HEIGHT);
  const shares = Float32Array.from({ length: width * height }, (_, i) =>
    at(i % width, Math.floor(i / width)),
  );
  return {
    area,
    people: whereabouts(shares, { width, height }),
    mask: bitmap(width, height, (x, y) => [0, 0, 0, 255 * at(x, y)]),
    ...extra,
  };
}
const video = (who: Who = oneThere) =>
  bitmap(WIDTH, HEIGHT, (x, y) => (who(x, y) ? SHIRT : WALL));
const project = (changes: Partial<Project>): Project => ({
  ...createProject("Talk", 60, "talk.mp4", WIDTH, HEIGHT),
  ...changes,
});
/** The picture that is seen instead, with a row through its middle. */
function stage(
  changes: Partial<Project>,
  {
    who = oneThere,
    cutout = cutoutOf(who),
    crop = WHOLE,
    size = { width: WIDTH, height: HEIGHT },
  }: { who?: Who; cutout?: Cutout; crop?: Crop; size?: typeof source } = {},
) {
  const staging = stagingOf(project(changes), {
    ...{ video: video(who), source, cutout },
  });
  const staged = staging?.(crop, size) as unknown as SmallCanvas | undefined;
  return (
    staged && {
      ...{ width: staged.width, height: staged.height },
      at: (x: number, y = staged.height / 2) => staged.pointAt(x, y),
    }
  );
}
const COLOR = { behindPeople: "color", behindColor: "#00b140" } as const;

beforeEach(() => void stubCanvases());
afterEach(() => {
  clearPicture("beach");
  vi.unstubAllGlobals();
});

describe("something else behind people", () => {
  it("covers the room and nobody in it", () => {
    const seen = stage(COLOR)!;
    expect(seen.at(20)).toEqual(GREEN);
    expect(seen.at(100)).toEqual(GREEN);
    expect(seen.at(60)).toEqual(SHIRT);
  });

  it("is not there where nobody wants it, or nobody is known", () => {
    expect(stage({})).toBeUndefined();
    expect(stage({ behindPeople: "keep" })).toBeUndefined();
    expect(
      stagingOf(project(COLOR), { video: video(), source }),
    ).toBeUndefined();
  });

  it("darkens, takes away the colors, or blurs", () => {
    const dark = stage({ behindPeople: "dark", behindStrength: 50 })!;
    expect(dark.at(20)).toEqual([100, 80, 60, 255]);
    expect(dark.at(60)).toEqual(SHIRT);
    const [r, g, b] = stage({ behindPeople: "mono" })!.at(20);
    expect([r, g, b]).toEqual([168, 168, 168]);
    expect(stage({ behindPeople: "mono" })!.at(60)).toEqual(SHIRT);
    const soft: Point = [190, 150, 110, 255];
    const behind = bitmap(16, 8, () => soft);
    const blurred = stage(
      { behindPeople: "blur" },
      { cutout: cutoutOf(oneThere, ALL, { behind }) },
    )!;
    expect(blurred.at(20)).toEqual(soft);
    expect(blurred.at(60)).toEqual(SHIRT);
  });

  it("can be a picture that fills all of it, once that is there", () => {
    const beach = { behindPeople: "picture", behindPicture: "beach" } as const;
    // Until then, everything stays as it was recorded.
    expect(stage(beach)!.at(20)).toEqual(WALL);
    // It is as high as wide, so its upper and lower quarter are not seen.
    setPicture(
      "beach",
      bitmap(40, 40, (x, y) => [x * 6, y < 10 || y >= 30 ? 255 : 0, 9, 255]),
    );
    const seen = stage(beach)!;
    for (const y of [0, HEIGHT - 1]) expect(seen.at(0, y)[1]).toBe(0);
    expect(seen.at(0)[0]).toBeLessThan(6);
    expect(seen.at(WIDTH - 1)[0]).toBeGreaterThan(230);
    expect(seen.at(60)).toEqual(SHIRT);
  });

  it("shows nothing of the old room at the outline of people", () => {
    const rim = bitmap(80, 40, (x) => [41, 81, 161, x < 25 ? 255 : 0]);
    const seen = stage(COLOR, { cutout: cutoutOf(oneThere, ALL, { rim }) })!;
    expect(seen.at(45)).toEqual([41, 81, 161, 255]);
    expect(seen.at(60)).toEqual(SHIRT);
    expect(seen.at(20)).toEqual(GREEN);
  });

  it("fits what a crop shows, in whatever size that is", () => {
    const crop = { sx: 60, sy: 20, sw: 40, sh: 40 };
    const seen = stage(COLOR, { crop, size: { width: 20, height: 20 } })!;
    expect([seen.width, seen.height]).toEqual([20, 20]);
    expect(seen.at(4)).toEqual(SHIRT);
    expect(seen.at(9)).toEqual(SHIRT);
    expect(seen.at(11)).toEqual(GREEN);
  });

  it("leaves everything as it is where nobody is seen", () => {
    const right = { sx: 100, sy: 0, sw: 60, sh: HEIGHT };
    expect(stage(COLOR, { crop: right })).toBeUndefined();
    // Unless nobody should ever see that room.
    const never = { ...COLOR, behindAlways: true };
    expect(stage(never, { crop: right })!.at(20)).toEqual(GREEN);
    expect(stage(never, { who: () => 0 })!.at(20)).toEqual(GREEN);
  });

  it("goes little by little when somebody leaves", () => {
    // So few points are seen of them that nobody could tell who it is.
    const barely: Who = (x, y) => +(x < 10 && y < 10);
    const [r, g] = stage(COLOR, { who: barely })!.at(100);
    expect(r).toBeGreaterThan(20);
    expect(r).toBeLessThan(180);
    expect(g).toBeGreaterThan(161);
    expect(g).toBeLessThan(177);
  });

  it("never changes a screen that was recorded next to a camera", () => {
    const camera: Area = { x: 0.5, y: 0, width: 0.5, height: 1 };
    const inCamera: Who = (x) => +(x >= 100 && x < 130);
    const cutout = cutoutOf(inCamera, camera);
    const options = { who: inCamera, cutout };
    const screen = { sx: 0, sy: 0, sw: 80, sh: HEIGHT };
    for (const changes of [COLOR, { ...COLOR, behindAlways: true }])
      expect(stage(changes, { ...options, crop: screen })).toBeUndefined();
    const both = stage(COLOR, options)!;
    expect(both.at(40)).toEqual(WALL);
    expect(both.at(90)).toEqual(GREEN);
    expect(both.at(110)).toEqual(SHIRT);
    const one = stage(COLOR, {
      ...options,
      crop: { sx: 80, sy: 0, sw: 80, sh: HEIGHT },
      size: { width: 80, height: HEIGHT },
    })!;
    expect(one.at(5)).toEqual(GREEN);
    expect(one.at(35)).toEqual(SHIRT);
  });
});

describe("something that people are in front of", () => {
  const WHITE: Point = [255, 255, 255, 255];
  const frame = { width: WIDTH, height: HEIGHT };
  const whole: Layer = {
    ...{ place: { x: 0, y: 0, ...frame }, opacity: 1, crop: WHOLE },
  };
  /** Draws white letters over the whole width, in the middle of a frame. */
  function write(
    layers: Layer[],
    {
      who = oneThere,
      isKnown = true,
      before = () => {},
    }: {
      who?: Who;
      isKnown?: boolean;
      before?: (ctx: CanvasRenderingContext2D) => void;
    } = {},
  ) {
    const cutout = isKnown ? cutoutOf(who) : undefined;
    const canvas = new SmallCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext() as unknown as CanvasRenderingContext2D;
    ctx.drawImage(video(who), 0, 0);
    before(ctx);
    const letters = vi.fn(() => {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 30, WIDTH, 20);
      return "written";
    });
    expect(
      drawBehindPeople(ctx, letters, { source, cutout }, layers, frame),
    ).toBe("written");
    expect(letters).toHaveBeenCalledOnce();
    return (x: number, y = 40) => canvas.pointAt(x, y);
  }

  it("is covered by them, and by nothing else", () => {
    const at = write([whole]);
    expect(at(20)).toEqual(WHITE);
    expect(at(60)).toEqual(SHIRT);
    expect(at(100)).toEqual(WHITE);
    expect(at(20, 10)).toEqual(WALL);
  });

  it("is on top of everything where nobody is, or nobody is known", () => {
    expect(write([whole], { who: () => 0 })(60)).toEqual(WHITE);
    expect(write([whole], { isKnown: false })(60)).toEqual(WHITE);
  });

  it("is behind people wherever a view shows them", () => {
    // This one shows them on the right, twice as wide as they are.
    const crop = { sx: 40, sy: 0, sw: 40, sh: HEIGHT };
    const place = { x: 80, y: 0, width: 80, height: HEIGHT };
    const at = write([{ place, opacity: 1, crop }], {
      before(ctx) {
        ctx.fillStyle = "#101010";
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
        ctx.fillStyle = "#2850a0";
        ctx.fillRect(80, 0, 80, HEIGHT);
      },
    });
    expect(at(60)).toEqual(WHITE);
    expect(at(120)).toEqual(SHIRT);
  });

  it("is on top of a picture that covers them", () => {
    const place = { x: 40, y: 0, width: 20, height: HEIGHT };
    const at = write([whole, { place, opacity: 1 }]);
    expect(at(50)).toEqual(WHITE);
    expect(at(70)).toEqual(SHIRT);
    // While that is still fading in, a bit of both is seen.
    const [r] = write([whole, { place, opacity: 0.5 }])(50);
    expect(r).toBeGreaterThan(SHIRT[0] + 60);
    expect(r).toBeLessThan(195);
  });

  it("is hardly covered by people in a view that is only just coming", () => {
    const [r] = write([{ ...whole, opacity: 0.25 }])(60);
    expect(r).toBeGreaterThan(195);
    expect(r).toBeLessThan(WHITE[0]);
  });

  it("does not mind a view that is too small to be seen", () => {
    const place = { x: 0, y: 0, width: 0.4, height: 0 };
    const at = write([whole, { place, opacity: 1, crop: WHOLE }]);
    expect(at(60)).toEqual(SHIRT);
  });
});
