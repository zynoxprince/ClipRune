import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  arrival,
  goesFurther,
  goStraight,
  isLate,
  itsPicture,
  moveTo,
  sendTo,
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

/** A video that has arrived before its picture is there. */
class LateVideo extends EventTarget {
  currentSrc = "blob:first";
  videoWidth = 640;
  seeking = false;
  sent: number[] = [];
  #time = 0;
  #waiting: ((now: number, picture: { mediaTime: number }) => void)[] = [];
  get currentTime() {
    return this.#time;
  }
  set currentTime(time: number) {
    this.seeking = true;
    this.#time = time;
    this.sent.push(time);
  }
  /** Goes on by itself. */
  playTo(time: number) {
    this.#time = time;
  }
  requestVideoFrameCallback(
    happen: (now: number, picture: { mediaTime: number }) => void,
  ) {
    return this.#waiting.push(happen);
  }
  arrive() {
    this.seeking = false;
    this.dispatchEvent(new Event("seeked"));
  }
  show(mediaTime = this.#time) {
    for (const happen of this.#waiting.splice(0)) happen(0, { mediaTime });
  }
}

describe("the picture of a video that has moved", () => {
  let late: LateVideo;
  let video: HTMLVideoElement;
  let page: { visibilityState: string };
  /** Whether somebody who waits for the picture can have it by now. */
  const waiting = (wait: Promise<void>) => {
    const state = { over: false };
    void wait.then(() => (state.over = true));
    return state;
  };
  const after = (milliseconds: number) =>
    vi.advanceTimersByTimeAsync(milliseconds);
  beforeEach(() => {
    vi.useFakeTimers();
    page = { visibilityState: "visible" };
    vi.stubGlobal("document", page);
    vi.stubGlobal("requestAnimationFrame", (happen: () => void) =>
      setTimeout(happen, 16),
    );
    late = new LateVideo();
    video = late as unknown as HTMLVideoElement;
  });
  afterEach(() => {
    // Whatever a test has made of it, this browser does say something.
    sendTo(video, 1000);
    late.show();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("is waited for", async () => {
    sendTo(video, 4);
    expect(isLate(video)).toBe(false);
    late.arrive();
    expect(isLate(video)).toBe(true);
    const picture = waiting(itsPicture(video));
    await after(200);
    expect(picture.over).toBe(false);
    late.show(3.97);
    expect(isLate(video)).toBe(false);
    await after(0);
    expect(picture.over).toBe(true);
  });

  it("can be there before the video says so", async () => {
    sendTo(video, 4);
    late.show();
    late.arrive();
    expect(isLate(video)).toBe(false);
    await itsPicture(video);
  });

  it("is not one from before", async () => {
    late.playTo(2);
    sendTo(video, 5);
    // It was playing, and had this one ready.
    late.show(2.03);
    late.arrive();
    expect(isLate(video)).toBe(true);
    const picture = waiting(itsPicture(video));
    await after(20);
    expect(picture.over).toBe(false);
    late.show(4.98);
    await after(0);
    expect(picture.over).toBe(true);
    expect(isLate(video)).toBe(false);
    // The same on the way back, as when a clip starts over.
    sendTo(video, 1);
    late.show(5.01);
    late.arrive();
    expect(isLate(video)).toBe(true);
    late.show(0.99);
    expect(isLate(video)).toBe(false);
  });

  it("can be the same as before, where nothing moves", async () => {
    late.playTo(6);
    sendTo(video, 9);
    late.show(2);
    late.arrive();
    const picture = waiting(itsPicture(video));
    await after(40);
    expect(picture.over).toBe(false);
    await after(20);
    expect(picture.over).toBe(true);
    expect(isLate(video)).toBe(false);
    // That does not mean that there will be none next time.
    sendTo(video, 12);
    late.arrive();
    expect(isLate(video)).toBe(true);
    late.show();
  });

  it("is not waited for much longer once another one has come", async () => {
    late.playTo(2);
    sendTo(video, 5);
    late.arrive();
    const picture = waiting(itsPicture(video));
    await after(30);
    late.show(2.03);
    await after(10);
    expect(picture.over).toBe(false);
    await after(15);
    expect(picture.over).toBe(true);
  });

  it("is not waited for in browsers that never say when it comes", async () => {
    sendTo(video, 4);
    late.arrive();
    const picture = waiting(itsPicture(video));
    await after(240);
    expect(picture.over).toBe(false);
    await after(20);
    expect(picture.over).toBe(true);
    const other = new LateVideo() as unknown as HTMLVideoElement;
    for (const next of [video, other]) {
      sendTo(next, 8);
      (next as unknown as LateVideo).arrive();
      expect(isLate(next)).toBe(false);
    }
    // It was only slow.
    late.show();
    sendTo(video, 12);
    late.arrive();
    expect(isLate(video)).toBe(true);
  });

  it("is only waited for where there can be one", () => {
    sendTo(video, 4);
    late.arrive();
    expect(isLate(video)).toBe(true);
    page.visibilityState = "hidden";
    expect(isLate(video)).toBe(false);
    page.visibilityState = "visible";
    late.videoWidth = 0;
    expect(isLate(video)).toBe(false);
    late.videoWidth = 640;
    late.currentSrc = "blob:second";
    expect(isLate(video)).toBe(false);
  });

  it("is there already if the video does not move", () => {
    late.playTo(3);
    sendTo(video, 3.0004);
    late.arrive();
    expect(isLate(video)).toBe(false);
    // Unless it is still to come.
    sendTo(video, 6);
    late.arrive();
    sendTo(video, 6);
    late.arrive();
    expect(isLate(video)).toBe(true);
    late.show();
    expect(isLate(video)).toBe(false);
  });

  it("has its time again when a video is sent there again", async () => {
    sendTo(video, 6);
    late.arrive();
    expect(isLate(video)).toBe(true);
    await after(200);
    sendTo(video, 6);
    await after(200);
    late.arrive();
    expect(isLate(video)).toBe(true);
    await after(240);
    expect(isLate(video)).toBe(true);
    late.show();
    expect(isLate(video)).toBe(false);
  });

  it("is not the one of a move that was given up", () => {
    sendTo(video, 5);
    sendTo(video, 9);
    // The first one was ready already.
    late.show(4.99);
    late.arrive();
    expect(isLate(video)).toBe(true);
    late.show(8.98);
    expect(isLate(video)).toBe(false);
  });

  it("is seen before the video goes on", async () => {
    moveTo(video, 1);
    late.arrive();
    moveTo(video, 2);
    moveTo(video, 3);
    expect(goesFurther(video)).toBe(true);
    await after(50);
    expect(late.sent).toEqual([1]);
    late.show();
    await after(16);
    expect(late.sent).toEqual([1, 3]);
    // The same if somebody has asked for more while it was on its way.
    moveTo(video, 4);
    late.arrive();
    await after(50);
    expect(late.sent).toEqual([1, 3]);
    late.show();
    await after(16);
    expect(late.sent).toEqual([1, 3, 4]);
    late.show();
    late.arrive();
    moveTo(video, 5);
    expect(late.sent).toEqual([1, 3, 4, 5]);
  });

  it("goes further even if it was sent somewhere else meanwhile", async () => {
    moveTo(video, 1);
    moveTo(video, 2);
    late.show();
    late.arrive();
    // Somebody does not ask before the next picture of the screen.
    sendTo(video, 7);
    await after(16);
    expect(late.sent).toEqual([1, 7]);
    late.show();
    late.arrive();
    await after(16);
    expect(late.sent).toEqual([1, 7, 2]);
  });

  it("belongs to the arrival", async () => {
    moveTo(video, 1);
    moveTo(video, 2);
    const there = waiting(arrival(video, new AbortController().signal));
    late.arrive();
    late.show();
    await after(16);
    expect(late.sent).toEqual([1, 2]);
    late.arrive();
    await after(100);
    expect(there.over).toBe(false);
    late.show();
    await after(0);
    expect(there.over).toBe(true);
  });
});
