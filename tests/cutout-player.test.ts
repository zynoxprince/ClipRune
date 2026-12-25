import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeCutter, isOpen, settled } from "./helpers/fake-cutter";
import {
  SmallVideo,
  stubCanvases,
  type Drawable,
} from "./helpers/small-canvas";

vi.mock("../src/lib/cutout", () => ({ openCutter: () => new FakeCutter() }));

import {
  createCutoutPlayer,
  type CutoutPlayer,
} from "../src/lib/cutout-player";
import type { CutoutWishes, CutPicture } from "../src/lib/cutout-protocol";

const area = { x: 0, y: 0, width: 1, height: 1 };
/** Every tenth of a second has a color of its own. */
const colorOf = (time: number) => Math.round(time * 10);
const film = () =>
  new SmallVideo(64, 36, (_, __, time) => [
    ...([colorOf(time), 0, 0, 255] as const),
  ]);

let video: SmallVideo;
let player: CutoutPlayer;
const onPicture = vi.fn();
const onState = vi.fn();
/** Looks at a moment, like whoever draws it would. */
function look(
  time: number,
  {
    wishes = {},
    isResting = false,
    isThere = true,
  }: { wishes?: CutoutWishes; isResting?: boolean; isThere?: boolean } = {},
) {
  video.currentTime = time;
  return player.follow(video as unknown as HTMLVideoElement, {
    ...{ wishes, area, isThere, isResting },
  });
}
const rest = (time: number, wishes?: CutoutWishes) =>
  look(time, { wishes, isResting: true });
const ignore = (time: number, isResting = true) => {
  video.currentTime = time;
  return player.follow(video as unknown as HTMLVideoElement, {
    ...{ wishes: undefined, area, isThere: true, isResting },
  });
};
const cutter = () => FakeCutter.last;
/** Which moment a picture shows. */
const shown = (cut: CutPicture | undefined) =>
  cut && (cut.picture as unknown as Drawable).pointAt(5, 5)[0];

beforeEach(() => {
  FakeCutter.reset();
  onPicture.mockReset();
  onState.mockReset();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  stubCanvases();
  video = film();
  player = createCutoutPlayer({ onPicture, onState });
});
afterEach(() => {
  player.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("people in a picture that rests", () => {
  it("are found once, and then the picture is drawn again with them", async () => {
    expect(rest(2)).toBeUndefined();
    expect(onState).toHaveBeenLastCalledWith({ isLoading: true });
    expect(cutter().asked).toHaveLength(0);
    await cutter().load();
    expect(onState).toHaveBeenLastCalledWith({ isLoading: false });
    // Whoever draws is told, and asks again.
    expect(rest(2)).toBeUndefined();
    expect(player.isUnderway()).toBe(true);
    expect(cutter().asked).toHaveLength(1);
    onPicture.mockClear();
    const cutout = await cutter().asked[0].answer();
    expect(onPicture).toHaveBeenCalledOnce();
    expect(player.hasNews()).toBe(true);
    const cut = rest(2);
    expect(cut).toMatchObject({ cutout, pictureTime: 2 });
    expect(shown(cut)).toBe(20);
    expect([player.hasNews(), player.isUnderway()]).toEqual([false, false]);
    rest(2);
    expect(cutter().asked).toHaveLength(1);
  });

  it("belong to that picture, and never to the one before", async () => {
    rest(2);
    await cutter().load();
    rest(2);
    const first = await cutter().asked[0].answer();
    rest(2);
    expect(rest(7)).toBeUndefined();
    expect(player.isUnderway()).toBe(true);
    expect(cutter().asked[1].options.isNew).toBe(true);
    expect(isOpen(first)).toBe(true);
    const second = await cutter().asked[1].answer();
    expect(isOpen(first)).toBe(false);
    expect(shown(rest(7))).toBe(70);
    expect(isOpen(second)).toBe(true);
  });

  it("are shown while somebody drags the playhead, each as it is found", async () => {
    rest(1);
    await cutter().load();
    rest(1);
    // Other moments come sooner than the people in the first one.
    for (const time of [1.5, 2, 2.5, 3]) rest(time);
    expect(cutter().asked).toHaveLength(1);
    await cutter().asked[0].answer();
    expect(shown(rest(3))).toBe(10);
    // Only the latest one matters after that.
    expect(cutter().asked).toHaveLength(2);
    expect(rest(3)).toBeUndefined();
    await cutter().asked[1].answer();
    expect(shown(rest(3))).toBe(30);
  });

  it("are not waited for longer than half a second", async () => {
    rest(2);
    await cutter().load();
    rest(2);
    onPicture.mockClear();
    await vi.advanceTimersByTimeAsync(499);
    expect(onPicture).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    // Now it is time to draw the picture without them.
    expect(onPicture).toHaveBeenCalledOnce();
    expect(rest(2)).toBeUndefined();
    expect(player.isUnderway()).toBe(false);
  });

  it("are waited for anew at every moment somebody goes to", async () => {
    rest(2);
    await cutter().load();
    rest(2);
    await vi.advanceTimersByTimeAsync(400);
    rest(5);
    await vi.advanceTimersByTimeAsync(400);
    // That is too long for the first of them, but not for this one.
    rest(5);
    expect(player.isUnderway()).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(player.isUnderway()).toBe(false);
  });

  it("are found again if something else has to be known", async () => {
    FakeCutter.isQuick = true;
    rest(2, { rim: true });
    await settled();
    rest(2, { rim: true });
    await settled();
    expect(rest(2, { rim: true })?.cutout.rim).toBeDefined();
    // It would look as it was recorded, without what is blurred.
    expect(rest(2, { blur: 0.01 })).toBeUndefined();
    await settled();
    const weak = rest(2, { blur: 0.01 });
    expect(weak?.cutout.behind).toBeDefined();
    expect(cutter().asked.map(({ options }) => options.isNew)).toEqual([
      ...[true, false],
    ]);
    // A bit more or less blurred is better than nothing until then.
    expect(rest(2, { blur: 0.02 })?.cutout).toBe(weak!.cutout);
    await settled();
    expect(rest(2, { blur: 0.02 })?.cutout).not.toBe(weak!.cutout);
    expect(cutter().asked).toHaveLength(3);
  });

  it("wait until the video shows that moment", async () => {
    rest(2);
    await cutter().load();
    expect(look(2, { isResting: true, isThere: false })).toBeUndefined();
    expect(cutter().asked).toHaveLength(0);
    rest(2);
    expect(cutter().asked).toHaveLength(1);
  });
});

describe("people while a video plays", () => {
  /** Plays on, and shows whatever is known until then. */
  async function begin() {
    look(1);
    await cutter().load();
    look(1);
    await cutter().asked[0].answer();
  }

  it("are a bit late, but always in their own picture", async () => {
    await begin();
    expect(shown(look(1.1))).toBe(10);
    // It works on the next one already, and nothing else is asked until then.
    expect(shown(look(1.2))).toBe(10);
    expect(cutter().asked).toHaveLength(2);
    expect(cutter().asked[1].color[0]).toBe(11);
    expect(cutter().asked[1].options.isNew).toBe(false);
    await cutter().asked[1].answer();
    const cut = look(1.3);
    expect(shown(cut)).toBe(11);
    expect(cut?.pictureTime).toBeCloseTo(1.1);
    expect(cutter().asked[2].color[0]).toBe(13);
  });

  it("are gone after a cut, until they are found there", async () => {
    await begin();
    look(1.1);
    expect(look(5)).toBeUndefined();
    expect(player.isUnderway()).toBe(true);
    // What was still being worked on is from before that cut.
    await cutter().asked[1].answer();
    expect(look(5.1)).toBeUndefined();
    expect(cutter().asked[2].options.isNew).toBe(true);
    await cutter().asked[2].answer();
    expect(shown(look(5.2))).toBe(51);
  });

  it("do not hold up a video that shows something else", async () => {
    await begin();
    look(5);
    await vi.advanceTimersByTimeAsync(500);
    expect(look(5.5)).toBeUndefined();
    expect(player.isUnderway()).toBe(false);
  });

  it("stay where a lot is going on, however far it plays until then", async () => {
    await begin();
    expect(shown(look(1.1))).toBe(10);
    // Nothing was drawn for a second, and the video went on.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(shown(look(2.1))).toBe(10);
    video.playbackRate = 4;
    await vi.advanceTimersByTimeAsync(250);
    expect(shown(look(3.1))).toBe(10);
    // This is further than it could have played.
    await vi.advanceTimersByTimeAsync(250);
    expect(look(5)).toBeUndefined();
  });

  it("do not stay when nobody needs them for a while", async () => {
    await begin();
    expect(shown(look(1.1))).toBe(10);
    await cutter().asked[1].answer();
    expect(ignore(1.2, false)).toBeUndefined();
    expect(look(1.3)).toBeUndefined();
  });

  it("are in what another file shows as well", async () => {
    await begin();
    video.currentSrc = "other";
    expect(look(1.05)).toBeUndefined();
    expect(cutter().asked[1].options.isNew).toBe(true);
  });
});

describe("what finds people", () => {
  it("is only loaded if somebody could need it, and goes after a while", async () => {
    expect(ignore(1)).toBeUndefined();
    expect(FakeCutter.all).toHaveLength(0);
    // While it plays, somebody could at any moment.
    ignore(1, false);
    expect(FakeCutter.all).toHaveLength(1);
    await cutter().load();
    ignore(2);
    await vi.advanceTimersByTimeAsync(19_000);
    ignore(3);
    expect(cutter().close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(cutter().close).toHaveBeenCalledOnce();
    rest(3);
    expect(FakeCutter.all).toHaveLength(2);
  });

  it("stays if somebody comes back in time", async () => {
    rest(1);
    await cutter().load();
    ignore(1);
    await vi.advanceTimersByTimeAsync(15_000);
    rest(1);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(cutter().close).not.toHaveBeenCalled();
  });

  it("can fail, and then everything goes on without it", async () => {
    rest(2);
    cutter().fail(new Error("Offline."));
    await settled();
    expect(onState).toHaveBeenLastCalledWith({
      ...{ isLoading: false, problem: "Offline." },
    });
    expect(onPicture).toHaveBeenCalled();
    expect(rest(2)).toBeUndefined();
    expect(player.isUnderway()).toBe(false);
    expect(FakeCutter.all).toHaveLength(1);
    await expect(
      player.ready(video as never, { wishes: {}, area }),
    ).rejects.toThrow("Offline.");
    // Somebody is online again, and gives it another chance.
    player.retry();
    expect(onState).toHaveBeenLastCalledWith({
      ...{ isLoading: false, problem: undefined },
    });
    rest(2);
    expect(FakeCutter.all).toHaveLength(2);
    await cutter().load();
    rest(2);
    await cutter().asked[0].answer();
    expect(shown(rest(2))).toBe(20);
  });

  it("can fail in the middle, and before it begins", async () => {
    rest(2);
    await cutter().load();
    rest(2);
    const known = await cutter().asked[0].answer();
    rest(4);
    cutter().asked[1].fail(new Error("No memory."));
    await settled();
    expect(onState.mock.lastCall?.[0].problem).toBe("No memory.");
    expect(isOpen(known)).toBe(false);
    FakeCutter.problem = new Error("Too old.");
    player.retry();
    rest(4);
    expect(onState.mock.lastCall?.[0].problem).toBe("Too old.");
  });
});

describe("waiting for people", () => {
  const wait = (wishes: CutoutWishes | undefined) => {
    const done = vi.fn();
    void player.ready(video as never, { wishes, area }).then(done);
    return done;
  };

  it("takes until those in the picture are known", async () => {
    video.currentTime = 3;
    const done = wait({ rim: true });
    await cutter().load();
    expect(done).not.toHaveBeenCalled();
    await cutter().asked[0].answer();
    expect(done).toHaveBeenCalledOnce();
    expect(shown(rest(3, { rim: true }))).toBe(30);
    expect(cutter().asked).toHaveLength(1);
  });

  it("takes until they could be found, if they do not matter yet", async () => {
    const done = wait(undefined);
    await settled();
    expect(done).not.toHaveBeenCalled();
    await cutter().load();
    expect(done).toHaveBeenCalledOnce();
    expect(cutter().asked).toHaveLength(0);
  });

  it("ends when nobody needs them anymore", async () => {
    const done = wait({});
    player.close();
    await settled();
    expect(done).toHaveBeenCalledOnce();
  });
});

describe("closing it", () => {
  it("frees everything, and what comes later as well", async () => {
    const canvases = stubCanvases();
    const other = createCutoutPlayer({ longest: 32 });
    const follow = () =>
      other.follow(video as never, {
        ...{ wishes: {}, area, isThere: true, isResting: true },
      });
    follow();
    const user = cutter();
    await user.load();
    follow();
    // Pictures are only kept as big as somebody needs them.
    expect(user.asked[0].size).toEqual({ width: 32, height: 18 });
    const known = await user.asked[0].answer();
    video.currentTime = 9;
    follow();
    other.close();
    expect(user.close).toHaveBeenCalledOnce();
    expect(isOpen(known)).toBe(false);
    expect(canvases.map(({ width }) => width)).toEqual([1, 1]);
    expect(follow()).toBeUndefined();
    expect(FakeCutter.all).toHaveLength(1);
  });

  it("closes people who are found when nobody waits for them", async () => {
    rest(2);
    const user = cutter();
    await user.load();
    rest(2);
    // This one does not hear in time that it is over.
    user.close.mockImplementation(() => {});
    player.close();
    const late = await user.asked[0].answer();
    expect(isOpen(late)).toBe(false);
  });
});
