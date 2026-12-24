import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const files = vi.hoisted(() => new Map<string, Blob>());
vi.mock("../src/lib/broll-store", () => ({
  findBrollFile: async (_: string, id: string) => files.get(id),
}));

import {
  createFilmPlayer,
  type FilmMoment,
  type FilmPlayer,
} from "../src/lib/film-player";
import { announcePictures } from "../src/lib/picture-registry";
import type { Broll } from "../src/lib/types";

/** A video that only gets somewhere when it is told to. */
class SlowVideo extends EventTarget {
  style = {};
  videoWidth = 640;
  videoHeight = 360;
  readyState = 0;
  seeking = false;
  paused = true;
  ended = false;
  playbackRate = 1;
  muted = false;
  isOpen = true;
  /** Everywhere it was sent. */
  sent: number[] = [];
  #time = 0;
  get currentTime() {
    return this.#time;
  }
  set currentTime(time: number) {
    this.#time = time;
    this.sent.push(time);
    this.seeking = true;
    this.ended = false;
  }
  play = async () => void (this.paused = false);
  pause = () => void (this.paused = true);
  setAttribute() {}
  removeAttribute() {}
  load() {}
  remove() {
    this.isOpen = false;
  }
  tell = (event: string) => this.dispatchEvent(new Event(event));
  /** The file says how long it is, and then it has its first picture. */
  begin() {
    this.readyState = 1;
    this.tell("loadedmetadata");
    this.readyState = 4;
    this.tell("loadeddata");
  }
  arrive() {
    this.seeking = false;
    this.readyState = 4;
    this.tell("seeked");
  }
  /** Goes on by itself. */
  playTo(time: number) {
    this.#time = time;
  }
}

const cutaway = (
  id: string,
  start: number,
  end: number,
  from?: number,
): Broll => ({
  ...{ id, start, end, prompt: id },
  film: { seconds: 60, ...(from !== undefined && { from }) },
});
const settle = () => vi.advanceTimersByTimeAsync(0);

let videos: SlowVideo[];
let player: FilmPlayer;
const onPicture = vi.fn();
const open = () => videos.filter(({ isOpen }) => isOpen);
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "performance"],
  });
  videos = [];
  onPicture.mockReset();
  files.clear();
  for (const id of ["one", "two", "three"]) files.set(id, new Blob([id]));
  vi.stubGlobal("HTMLMediaElement", { HAVE_METADATA: 1, HAVE_CURRENT_DATA: 2 });
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => run());
  vi.stubGlobal("document", {
    visibilityState: "visible",
    body: { append: () => undefined },
    createElement: (tag: string) => {
      if (tag !== "video")
        return {
          ...{ width: 0, height: 0, tag },
          getContext: () => ({ drawImage: () => undefined }),
        };
      const video = new SlowVideo();
      videos.push(video);
      return video;
    },
  });
  player = createFilmPlayer("project", onPicture);
});
afterEach(() => {
  player.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Follows some cutaways from moment to moment. */
const along =
  (items: readonly Broll[], clip?: FilmMoment["clip"]) =>
  (time: number, speed = 0) =>
    player.follow({ items, clip, time, speed });

describe("videos over a video that rests", () => {
  it("show the moment that they are at", async () => {
    const [item] = [cutaway("one", 4, 9, 2)];
    along([item])(5.5);
    await settle();
    const [video] = videos;
    // There is nothing to see of it yet.
    expect(player.picture(item)).toBeUndefined();
    expect(player.isUnderway()).toBe(true);
    video.begin();
    expect(video.sent).toEqual([3.5]);
    video.arrive();
    await settle();
    expect(player.picture(item)).toBe(video);
    expect(player.isUnderway()).toBe(false);
    expect(onPicture).toHaveBeenCalled();
    // It is not sent there again with every picture that is drawn.
    along([item])(5.5);
    expect(video.sent).toEqual([3.5]);
    expect(video.paused).toBe(true);
  });

  it("wait for the moment that somebody has gone to by then", async () => {
    // It only goes further with the next picture of the page.
    vi.stubGlobal("requestAnimationFrame", (run: () => void) =>
      setTimeout(run, 16),
    );
    const item = cutaway("one", 0, 9);
    const go = along([item]);
    go(1);
    await settle();
    const [video] = videos;
    video.begin();
    go(2);
    go(3);
    const isThere = vi.fn();
    const ready = player.ready().then(isThere);
    video.arrive();
    await settle();
    expect(isThere).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(16);
    expect(isThere).not.toHaveBeenCalled();
    video.arrive();
    await ready;
    expect(video.sent).toEqual([1, 3]);
  });

  it("do not keep anybody waiting for long", async () => {
    const item = cutaway("one", 0, 9);
    along([item])(1);
    await settle();
    expect(player.isUnderway()).toBe(true);
    onPicture.mockReset();
    await vi.advanceTimersByTimeAsync(500);
    // How it begins is better than what was there before.
    expect(player.isUnderway()).toBe(false);
    expect(onPicture).toHaveBeenCalled();
    const isThere = vi.fn();
    void player.ready().then(isThere);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(isThere).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(isThere).toHaveBeenCalled();
  });

  it("have as much time as others that were waited for before", async () => {
    const go = along([cutaway("one", 0, 4), cutaway("two", 4, 9)]);
    go(1);
    await vi.advanceTimersByTimeAsync(400);
    go(5);
    await vi.advanceTimersByTimeAsync(400);
    expect(player.isUnderway()).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(player.isUnderway()).toBe(false);
  });

  it("are nothing to wait for where there is only a picture", async () => {
    const picture: Broll = { id: "p", start: 0, end: 5, prompt: "p" };
    along([picture, cutaway("one", 6, 9)])(1);
    expect(player.isUnderway()).toBe(false);
    await player.ready();
    expect(player.picture(picture)).toBeUndefined();
  });
});

describe("videos over a video that plays", () => {
  const item = cutaway("one", 4, 20, 1);
  /** Playing for a while already. */
  async function playing(speed = 1, clip?: FilmMoment["clip"]) {
    const go = along([item], clip);
    go(5, 0);
    await settle();
    const [video] = videos;
    video.begin();
    video.arrive();
    await settle();
    video.sent = [];
    go(5, speed);
    return { go, video };
  }

  it("go on by themselves", async () => {
    const { go, video } = await playing();
    expect(video.paused).toBe(false);
    for (const time of [5.5, 6, 9]) {
      video.playTo(time - 4 + 1);
      go(time, 1);
    }
    expect(video.sent).toEqual([]);
    expect(video.playbackRate).toBe(1);
    go(9, 0);
    expect(video.paused).toBe(true);
    expect(video.sent).toEqual([6]);
  });

  it("go back to where they have rested before", async () => {
    const { go, video } = await playing();
    video.playTo(6);
    go(9, 1);
    go(5, 0);
    expect(video.sent).toEqual([2]);
  });

  it("are not heard, and never hold up what plays", async () => {
    along([item])(5, 1);
    await settle();
    expect(videos[0].muted).toBe(true);
    // Until it has a picture, others are seen.
    expect(player.picture(item)).toBeUndefined();
    expect(player.isUnderway()).toBe(false);
  });

  it("go as fast as the finished clip goes by", async () => {
    const clip = { start: 0, end: 60, speed: 2 };
    const { go, video } = await playing(1.5, clip);
    expect(video.playbackRate).toBe(1.5);
    video.playTo(1 + 2);
    go(8, 1.5);
    expect(video.sent).toEqual([]);
  });

  it("catch up quietly, and jump where that takes too long", async () => {
    const { go, video } = await playing();
    const rateAt = (time: number, place: number) => {
      video.playTo(place);
      go(time, 1);
      return video.playbackRate;
    };
    // The more is missing, the more they hurry, within limits.
    expect(rateAt(6, 3.01)).toBe(1);
    expect(rateAt(6, 2.95)).toBeCloseTo(1.15);
    expect(rateAt(6, 2.8)).toBeCloseTo(1.25);
    expect(rateAt(6, 3.05)).toBeCloseTo(0.85);
    expect(rateAt(6, 3.2)).toBeCloseTo(0.75);
    expect(video.sent).toEqual([]);
    rateAt(8, 3);
    expect(video.sent).toEqual([5]);
    expect(video.paused).toBe(false);
  });

  it.each([1, 2])(
    "are in time soon, and stay so without another speed all the time, at %f×",
    async (speed) => {
      const { go, video } = await playing(speed);
      let [time, place] = [5, 2 - 0.12];
      const rates: number[] = [];
      const late: number[] = [];
      for (let frame = 0; frame < 180; frame++) {
        time += speed / 60;
        place += video.playbackRate / 60;
        video.playTo(place);
        go(time, speed);
        rates.push(video.playbackRate / speed);
        late.push(time - 4 + 1 - place);
      }
      expect(video.sent).toEqual([]);
      expect(Math.max(...rates)).toBeCloseTo(1.25);
      expect(Math.min(...rates)).toBe(1);
      for (const seconds of late.slice(90))
        expect(Math.abs(seconds)).toBeLessThan(0.006);
      const changes = rates.filter((rate, at) => at && rate !== rates[at - 1]);
      expect(changes.length).toBeLessThan(10);
    },
  );

  it("get going a moment before they are seen", async () => {
    const go = along([item], { start: 0, end: 60, speed: 2 });
    go(3, 0);
    await settle();
    const [video] = videos;
    video.begin();
    video.arrive();
    expect(video.sent).toEqual([1]);
    go(3.9, 1);
    expect(video.paused).toBe(true);
    go(3.95, 1);
    expect(video.paused).toBe(false);
    expect(player.picture(item)).toBe(video);
    // Somebody stops right there, so it goes back to how it begins.
    video.playTo(1.03);
    go(3.99, 0);
    expect(video.paused).toBe(true);
    expect(video.sent).toEqual([1, 1]);
  });

  it("wait where they begin as soon as they have been seen", async () => {
    const { go, video } = await playing();
    video.playTo(17);
    go(20.1, 1);
    expect(video.sent).toEqual([1]);
    video.arrive();
    go(20.2, 1);
    expect(video.paused).toBe(true);
    expect(video.sent).toEqual([1]);
  });

  it("show where they were until they have got somewhere else", async () => {
    const { go, video } = await playing();
    expect(player.picture(item)).toBe(video);
    go(9, 1);
    video.readyState = 1;
    const still = player.picture(item);
    expect(still).toMatchObject({ tag: "canvas", width: 640, height: 360 });
    // It is not sent anywhere else on its way, however long that takes.
    go(9.9, 1);
    expect(video.sent).toEqual([6]);
    video.arrive();
    expect(player.picture(item)).toBe(video);
  });

  it("start over when they are over", async () => {
    const short: Broll = { ...item, film: { seconds: 3, from: 1 } };
    const go = along([short]);
    go(4, 0);
    await settle();
    const [video] = videos;
    video.begin();
    video.arrive();
    await settle();
    go(4, 1);
    video.sent = [];
    video.playTo(3);
    // It has stopped by itself, a moment before it has to start over.
    video.paused = video.ended = true;
    go(5.98, 1);
    expect(video.sent).toEqual([]);
    expect(video.paused).toBe(true);
    go(6.01, 1);
    expect(video.sent).toEqual([expect.closeTo(1.01)]);
    expect(video.paused).toBe(false);
  });

  it("stand still while something else is looked for", async () => {
    const { video } = await playing();
    player.pause();
    expect(video.paused).toBe(true);
  });
});

describe("several videos over a video", () => {
  const items = [
    cutaway("one", 0, 5),
    cutaway("two", 8, 12, 3),
    cutaway("three", 40, 45),
  ];

  it("are only open while they are needed", async () => {
    const go = along(items);
    go(1);
    expect(open()).toHaveLength(2);
    await settle();
    // The next one rests where it begins.
    videos[1].begin();
    expect(videos[1].sent).toEqual([3]);
    // Somebody can go back a little without opening anything again.
    for (const time of [6, 13, 2, 9]) go(time);
    expect(videos).toHaveLength(2);
    go(32);
    expect(open()).toHaveLength(2);
    expect(videos).toHaveLength(3);
    player.close();
    expect(open()).toEqual([]);
  });

  it("are there in time, in whichever order they are known", async () => {
    const [last, first, next] = [
      cutaway("one", 8, 9, 30),
      cutaway("two", 0, 5, 10),
      cutaway("three", 5, 8, 20),
    ];
    along([last, first, next])(1);
    await settle();
    for (const video of videos) video.begin();
    expect(videos.map(({ sent }) => sent[0])).toEqual([11, 20]);
  });

  it("begin without another jump", async () => {
    const go = along(items);
    go(7);
    await settle();
    const next = videos.find((video) => (video.begin(), video.sent[0] === 3))!;
    next.arrive();
    go(8, 1);
    expect(next.sent).toEqual([3]);
    expect(next.paused).toBe(false);
    expect(player.picture(items[1])).toBe(next);
  });

  it("go when they are taken out of the project", () => {
    along(items)(1);
    along([items[1]])(1);
    expect(open()).toHaveLength(1);
    along([])(1);
    expect(open()).toEqual([]);
  });
});

describe("a video that cannot be seen", () => {
  const item = cutaway("lost", 0, 9);

  it("is nothing to wait for, until its file is found", async () => {
    const go = along([item]);
    go(1);
    await settle();
    expect(player.isUnderway()).toBe(false);
    await player.ready();
    expect(player.picture(item)).toBeUndefined();
    go(2);
    expect(videos).toHaveLength(1);
    // Somebody chooses it again.
    files.set("lost", new Blob(["found"]));
    announcePictures();
    go(2);
    await settle();
    expect(open()).toHaveLength(1);
    const video = videos.at(-1)!;
    video.begin();
    video.arrive();
    await settle();
    expect(video.sent).toEqual([2]);
    expect(player.picture(item)).toBe(video);
  });

  it("does not come back when it breaks", async () => {
    files.set("lost", new Blob(["broken"]));
    const go = along([item]);
    go(1);
    await settle();
    videos[0].begin();
    videos[0].arrive();
    await settle();
    expect(player.picture(item)).toBe(videos[0]);
    videos[0].tell("error");
    go(1);
    expect(player.picture(item)).toBeUndefined();
    expect(player.isUnderway()).toBe(false);
    expect(videos).toHaveLength(1);
  });

  it("is forgotten when nobody looks anymore", async () => {
    files.set("lost", new Blob(["slow"]));
    along([item])(1);
    const waiting = player.ready();
    player.close();
    await waiting;
    onPicture.mockReset();
    await settle();
    videos[0].begin();
    await settle();
    expect(onPicture).not.toHaveBeenCalled();
    expect(open()).toEqual([]);
  });

  it("does not leave anything of its file behind", async () => {
    const urls = new Set<string>();
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
      urls.add("blob:one");
      return "blob:one";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(
      (url) => void urls.delete(url),
    );
    const go = along([cutaway("one", 0, 9)]);
    go(1);
    await settle();
    expect(urls.size).toBe(1);
    player.close();
    expect(urls.size).toBe(0);
    // Somebody leaves before the file is there.
    go(1);
    player.close();
    await settle();
    expect(urls.size).toBe(0);
    vi.restoreAllMocks();
  });
});
