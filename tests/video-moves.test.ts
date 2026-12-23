import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  arrival,
  goesFurther,
  goStraight,
  moveTo,
} from "../src/lib/video-moves";

/** A video that takes its time to get anywhere. */
class SlowVideo extends EventTarget {
  currentSrc = "blob:first";
  seeking = false;
  /** Everywhere it was sent. */
  sent: number[] = [];
  set currentTime(time: number) {
    this.seeking = true;
    this.sent.push(time);
  }
  arrive() {
    this.seeking = false;
    this.dispatchEvent(new Event("seeked"));
  }
}

describe("moving a video", () => {
  let frames: (() => void)[];
  let slow: SlowVideo;
  let video: HTMLVideoElement;
  /** What was asked for the next picture of the screen happens. */
  const nextFrame = () => frames.splice(0).forEach((happen) => happen());
  beforeEach(() => {
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (happen: () => void) =>
      frames.push(happen),
    );
    slow = new SlowVideo();
    video = slow as unknown as HTMLVideoElement;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("lets it arrive, and then goes to where it is wanted by now", () => {
    for (const time of [1, 2, 3, 4]) moveTo(video, time);
    expect(slow.sent).toEqual([1]);
    expect(goesFurther(video)).toBe(true);
    slow.arrive();
    // What has arrived is seen before it goes on.
    expect(slow.sent).toEqual([1]);
    expect(goesFurther(video)).toBe(true);
    // However often it was sent somewhere else, it only goes on once.
    expect(frames).toHaveLength(1);
    nextFrame();
    expect(slow.sent).toEqual([1, 4]);
    expect(goesFurther(video)).toBe(false);
    moveTo(video, 5);
    slow.arrive();
    nextFrame();
    slow.arrive();
    nextFrame();
    expect(slow.sent).toEqual([1, 4, 5]);
    expect(frames).toEqual([]);
  });

  it("forgets older wishes when it can go right away", () => {
    moveTo(video, 1);
    moveTo(video, 2);
    slow.arrive();
    moveTo(video, 3);
    expect(goesFurther(video)).toBe(false);
    slow.arrive();
    nextFrame();
    expect(slow.sent).toEqual([1, 3]);
  });

  it("does not go to a moment of another video", () => {
    moveTo(video, 1);
    moveTo(video, 2);
    // Another project has been opened, which begins somewhere else.
    slow.currentSrc = "blob:second";
    expect(goesFurther(video)).toBe(false);
    slow.seeking = false;
    moveTo(video, 7);
    slow.arrive();
    nextFrame();
    expect(slow.sent).toEqual([1, 7]);
    // Wishes for the new one still count.
    moveTo(video, 8);
    moveTo(video, 9);
    slow.arrive();
    nextFrame();
    expect(slow.sent).toEqual([1, 7, 8, 9]);
  });

  it("goes straight to where it is about to play", () => {
    goStraight(video);
    moveTo(video, 1);
    goStraight(video);
    expect(slow.sent).toEqual([1]);
    moveTo(video, 2);
    moveTo(video, 3);
    goStraight(video);
    expect(slow.sent).toEqual([1, 3]);
    slow.arrive();
    nextFrame();
    expect(slow.sent).toEqual([1, 3]);
  });

  it("says when it is where it was sent last", async () => {
    const { signal } = new AbortController();
    await arrival(video, signal);
    moveTo(video, 1);
    moveTo(video, 2);
    const arrived = vi.fn();
    const waiting = arrival(video, signal).then(arrived);
    slow.arrive();
    await Promise.resolve();
    await Promise.resolve();
    expect(arrived).not.toHaveBeenCalled();
    nextFrame();
    slow.arrive();
    await waiting;
    expect(arrived).toHaveBeenCalled();
    expect(slow.sent).toEqual([1, 2]);
  });
});
