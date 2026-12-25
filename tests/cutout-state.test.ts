import { afterEach, describe, expect, it, vi } from "vitest";
import type { CutPicture } from "../src/lib/cutout-protocol";
import {
  cutoutNews,
  endCutoutNews,
  NO_NEWS,
  onCutoutNews,
  onCutoutProblem,
  restingCut,
  tellCutoutNews,
  tellResting,
} from "../src/lib/cutout-state";

const video = {} as HTMLVideoElement;
const cutAt = (pictureTime: number, width = 64) =>
  ({
    pictureTime,
    picture: {},
    cutout: { mask: { width } },
  }) as unknown as CutPicture;
afterEach(endCutoutNews);

describe("news about people", () => {
  it("are told to everybody, but only if they are news", () => {
    const listener = vi.fn();
    const stop = onCutoutNews(listener);
    tellCutoutNews({ isLoading: true });
    tellCutoutNews({ isLoading: true, problem: undefined });
    expect(listener).toHaveBeenCalledOnce();
    expect(cutoutNews()).toMatchObject({ isLoading: true });
    endCutoutNews();
    endCutoutNews();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(cutoutNews()).toBe(NO_NEWS);
    stop();
    tellCutoutNews({ isLoading: true });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("have every problem once, and again if it comes back", () => {
    const tell = vi.fn();
    const stop = onCutoutProblem(tell);
    const retry = vi.fn();
    tellCutoutNews({ isLoading: true, retry });
    tellCutoutNews({ isLoading: false, problem: "Offline" });
    tellCutoutNews({ resting: { ...cutAt(1), video } });
    expect(tell.mock.calls).toEqual([["Offline", retry]]);
    tellCutoutNews({ isLoading: true, problem: undefined });
    tellCutoutNews({ isLoading: false, problem: "Offline" });
    expect(tell).toHaveBeenCalledTimes(2);
    stop();
  });
});

describe("who is in the picture that rests", () => {
  it("is known to whoever shows about the same moment", () => {
    const cut = cutAt(4.9);
    tellResting(video, cut);
    expect(restingCut(cutoutNews(), video, 5)).toMatchObject(cut);
    expect(restingCut(cutoutNews(), video, 5.3)).toBeUndefined();
    expect(restingCut(cutoutNews(), {} as HTMLVideoElement, 5)).toBeUndefined();
    expect(restingCut(cutoutNews(), null, 5)).toBeUndefined();
  });

  it("is only told once, and is gone together with its pictures", () => {
    const listener = vi.fn();
    const stop = onCutoutNews(listener);
    const cut = cutAt(4.9);
    tellResting(video, cut);
    tellResting(video, { ...cut });
    expect(listener).toHaveBeenCalledOnce();
    // A closed picture has no size anymore.
    (cut.cutout.mask as { width: number }).width = 0;
    expect(restingCut(cutoutNews(), video, 5)).toBeUndefined();
    tellResting(video, undefined);
    expect(cutoutNews().resting).toBeUndefined();
    stop();
  });
});
