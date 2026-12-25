import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  backgroundOf,
  canShowPeople,
  cutoutAt,
  cutoutSoon,
  hasStrength,
  loadBackground,
  needsCutouts,
  peopleArea,
} from "../src/lib/behind-people";
import {
  clearPicture,
  getPicture,
  setPicture,
} from "../src/lib/picture-registry";
import {
  createProject,
  type Broll,
  type Clip,
  type Project,
  type TextOverlay,
} from "../src/lib/types";
import { recorded } from "./helpers/two-pictures";

const PICTURE = "data:image/jpeg;base64,AAAA";
const project = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
  accent: "#ff8800",
  ...changes,
});
const text = (start: number, end: number, behind?: true): TextOverlay => ({
  ...{ id: `${start}`, start, end, text: "Hello", x: 50, y: 50, size: 10 },
  ...{ style: "shadow", color: "accent", animation: "none", behind },
});
const clip = (...texts: TextOverlay[]): Clip => ({
  ...{ id: "a", title: "", start: 0, end: 30, texts },
});

describe("what is behind people", () => {
  it("is what was recorded, unless somebody wants something else", () => {
    expect(backgroundOf(project())).toBeUndefined();
    expect(backgroundOf(project({ behindPeople: "keep" }))).toBeUndefined();
    // Nobody is seen in the sample, or in a video without a picture.
    for (const changes of [{ demo: true }, { audioOnly: true }]) {
      const other = project({ behindPeople: "color", ...changes });
      expect(backgroundOf(other)).toBeUndefined();
      expect(canShowPeople(other)).toBe(false);
      expect(needsCutouts(other, clip(text(0, 5, true)))).toBe(false);
      expect(cutoutAt(other, clip(text(0, 5, true)), 1)).toBeUndefined();
    }
  });

  it("is blurred so much that every step makes the same difference", () => {
    const spreads = [10, 40, 70, 100].map((behindStrength) => {
      const blurred = backgroundOf(
        project({ behindPeople: "blur", behindStrength }),
      );
      return blurred?.kind === "blur" ? blurred.spread : 0;
    });
    const steps = [1, 2, 3].map((i) => spreads[i] / spreads[i - 1]);
    expect(steps[0]).toBeGreaterThan(1.5);
    for (const step of steps) expect(step).toBeCloseTo(steps[0]);
    // Even the most is no plain color.
    expect(spreads[3]).toBeLessThan(0.05);
    const usual = backgroundOf(project({ behindPeople: "blur" }));
    expect(usual).toMatchObject({ kind: "blur", always: false });
  });

  it("stays between the least and the most that make sense", () => {
    const darkness = (behindStrength?: number) =>
      backgroundOf(project({ behindPeople: "dark", behindStrength }));
    expect(darkness(0)).toMatchObject({ darkness: 0.1 });
    expect(darkness()).toMatchObject({ darkness: 0.6 });
    expect(darkness(100)).toMatchObject({ darkness: 1 });
    expect(["blur", "dark", "mono", "color"].map(hasStrength as never)).toEqual(
      [true, true, false, false],
    );
  });

  it("can have the color of the captions, or its own", () => {
    const colored = (changes: Partial<Project>) =>
      backgroundOf(project({ behindPeople: "color", ...changes }));
    expect(colored({})).toMatchObject({ color: "#ff8800" });
    expect(colored({ behindColor: "accent" })).toMatchObject({
      color: "#ff8800",
    });
    expect(
      colored({ behindColor: "#00b140", behindAlways: true }),
    ).toMatchObject({ color: "#00b140", always: true });
  });

  it("can be a picture, and stays as it was recorded without one", () => {
    const behind = project({ behindPeople: "picture" });
    expect(backgroundOf(behind)).toBeUndefined();
    expect(needsCutouts(behind)).toBe(false);
    expect(backgroundOf({ ...behind, behindPicture: "" })).toBeUndefined();
    expect(backgroundOf({ ...behind, behindPicture: PICTURE })).toMatchObject({
      url: PICTURE,
    });
  });
});

describe("loading that picture", () => {
  const decode = vi.fn();
  beforeEach(() => {
    decode.mockReset().mockResolvedValue({ close: vi.fn() });
    vi.stubGlobal("createImageBitmap", decode);
  });
  afterEach(() => {
    clearPicture(PICTURE);
    vi.unstubAllGlobals();
  });

  it("only happens if it is seen", async () => {
    await loadBackground(
      project({ behindPeople: "blur", behindPicture: PICTURE }),
    );
    expect(decode).not.toHaveBeenCalled();
    await loadBackground(
      project({ behindPeople: "picture", behindPicture: PICTURE }),
    );
    expect(getPicture(PICTURE)).toBe(await decode.mock.results[0].value);
  });

  it("tells what to do if it cannot be read", async () => {
    decode.mockRejectedValue(new Error("no picture"));
    await expect(
      loadBackground(
        project({ behindPeople: "picture", behindPicture: PICTURE }),
      ),
    ).rejects.toThrow("Choose its file again under Effects.");
  });
});

describe("whether people have to be found", () => {
  it("depends on whether anything goes by them at that moment", () => {
    const plain = project();
    const texts = clip(text(5, 8, true), text(10, 12));
    expect(cutoutAt(plain, texts, 6)).toEqual({ rim: false });
    expect(cutoutAt(plain, texts, 11)).toBeUndefined();
    expect(cutoutAt(plain, texts, 3)).toBeUndefined();
    expect(needsCutouts(plain, texts)).toBe(true);
    expect(needsCutouts(plain, clip(text(10, 12)))).toBe(false);
    expect(needsCutouts(plain)).toBe(false);
  });

  it("goes for every moment in front of another background", () => {
    const colored = project({ behindPeople: "color" });
    expect(cutoutAt(colored, undefined, 6)).toEqual({ rim: true });
    const blurred = project({ behindPeople: "blur" });
    expect(cutoutAt(blurred, undefined, 6)?.blur).toBeGreaterThan(0);
    // With a blurred room, its colors at their outline fit.
    expect(cutoutAt(blurred, undefined, 6)?.rim).toBeUndefined();
  });

  it("is known a bit before a text appears", () => {
    const texts = clip(text(5, 8, true));
    expect(cutoutSoon(project(), texts, 4.5)).toBeUndefined();
    expect(cutoutSoon(project(), texts, 4.8)).toEqual({ rim: false });
    expect(cutoutSoon(project(), texts, 7.9)).toEqual({ rim: false });
  });

  it("is not the case while a picture covers the video", () => {
    const broll: Broll[] = [{ id: "b", start: 10, end: 14, prompt: "Bread" }];
    setPicture("b", { close: vi.fn() } as unknown as ImageBitmap);
    const covered = project({ behindPeople: "color", broll });
    expect(cutoutAt(covered, undefined, 12)).toBeUndefined();
    expect(cutoutAt(covered, undefined, 9)).toBeDefined();
    // It can still be seen while that fades in, and next to it.
    expect(cutoutAt(covered, undefined, 10.02)).toBeDefined();
    const beside = { ...covered, broll: [{ ...broll[0], fit: "half" }] };
    expect(cutoutAt(beside as Project, undefined, 12)).toBeDefined();
    clearPicture("b");
    // Without the picture on this device, the video is all there is.
    expect(cutoutAt(covered, undefined, 12)).toBeDefined();
  });
});

describe("where people are looked for", () => {
  it("is the whole video, or the camera next to a recorded screen", () => {
    expect(peopleArea(project())).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    const { cameraAt = 0, ...others } = recorded();
    const area = peopleArea({ ...others, cameraAt });
    expect(area.x).toBeGreaterThan(cameraAt);
    expect(area.x).toBeLessThan(cameraAt + 0.01);
    expect(area.x + area.width).toBeCloseTo(1);
  });
});
