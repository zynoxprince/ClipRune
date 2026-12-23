import { describe, expect, it } from "vitest";
import { movedTracks } from "../src/lib/moved-tracks";
import { movesFor, type Arrangement, type Place } from "../src/lib/moves";
import { isPlanned, markPlanned } from "../src/lib/planned-tracks";
import {
  createProject,
  type CropKeyframe,
  type Project,
  type Scene,
  type SplitPart,
} from "../src/lib/types";

/** Three videos of ten seconds each. */
const source = {
  parts: [0, 10, 20].map((start) => ({ name: `${start}.mp4`, start })),
  duration: 30,
};
const [A, B, C] = [0, 1, 2];
const fresh = (duration: number) => ({ name: "new.mp4", duration });
/** Only one of them is seen, by where it was before. */
const only =
  (start: number) =>
  ({ from }: Place) =>
    from?.start === start;

function moved(
  own: Partial<Project>,
  order: Arrangement,
  {
    seen = () => true,
    ...settings
  }: Partial<Project> & { seen?: unknown } = {},
) {
  const project = {
    ...createProject("Film", 30, "film.mp4", 1920, 1080),
    ...source,
    ...settings,
    ...own,
  };
  const moves = movesFor(source, order);
  return movedTracks(own, project, moves, seen as () => boolean);
}

describe("a movement whose videos have changed places", () => {
  const points = (...track: [number, number, number?][]): CropKeyframe[] =>
    track.map(([time, x, y = 50]) => ({ time, x, y }));
  /** The same as [time, x, y], rounded. */
  const after = (...details: Parameters<typeof moved>) =>
    moved(...details).cropKeyframes!.map(({ time, x, y }) => [
      time,
      Math.round(x),
      Math.round(y),
    ]);

  it("has a point on both sides wherever it is parted", () => {
    const cropKeyframes = points([5, 0, 10], [15, 100, 90]);
    expect(after({ cropKeyframes }, [B, A])).toEqual([
      // Half of the way was over when the second video began.
      [0, 50, 50],
      [5, 100, 90],
      [9.999, 100, 90],
      [10, 0, 10],
      [15, 0, 10],
      [20, 50, 50],
    ]);
  });

  it("also jumps if it only goes up and down", () => {
    const cropKeyframes = points([5, 50, 10], [15, 50, 90]);
    expect(after({ cropKeyframes }, [B, A])).toHaveLength(6);
  });

  it("needs no point where it stands still anyway", () => {
    const cropKeyframes = points([2, 30], [8, 70]);
    expect(after({ cropKeyframes }, [A, C, B])).toEqual([
      [2, 30, 50],
      [8, 70, 50],
    ]);
    // Somebody has made this one, whatever it is good for.
    const same = points([2, 30], [5, 30], [12, 30]);
    expect(after({ cropKeyframes: same }, [B, A])).toEqual([
      [2, 30, 50],
      [12, 30, 50],
      [15, 30, 50],
    ]);
  });

  it("stays where it was when all of its points are gone", () => {
    const cropKeyframes = points([5, 80, 20]);
    expect(after({ cropKeyframes }, [C])).toEqual([[0, 80, 20]]);
  });

  it("is where the crop usually is in a video that has come in", () => {
    const cropKeyframes = points([5, 80, 20]);
    expect(
      after({ cropKeyframes }, [A, fresh(4), B, C], { cropX: 30, cropY: 60 }),
    ).toEqual([
      [5, 80, 20],
      [9.999, 80, 20],
      [10, 30, 60],
      [13.999, 30, 60],
      [14, 80, 20],
    ]);
  });

  it("does not care about what nobody sees", () => {
    const cropKeyframes = points([12, 20], [18, 80]);
    const seen = only(10);
    for (const [order, start] of [
      [[B, A, C], 0],
      [[A, C, B], 20],
      [[C, B, A], 10],
    ] as const)
      expect(after({ cropKeyframes }, order, { seen })).toEqual([
        [start + 2, 20, 50],
        [start + 8, 80, 50],
      ]);
  });

  it("does not leave too early for a place that nobody sees", () => {
    const cropKeyframes = points([5, 0], [15, 100], [25, 0]);
    expect(after({ cropKeyframes }, [B, A, C], { seen: only(10) })).toEqual([
      [0, 50, 50],
      [5, 100, 50],
      // There it still is, until the video is over.
      [9.999, 50, 50],
      [10, 0, 50],
      [15, 0, 50],
      [25, 0, 50],
    ]);
    // The same the other way round.
    expect(after({ cropKeyframes }, [A, C, B], { seen: only(10) })).toEqual([
      [5, 0, 50],
      [15, 0, 50],
      [19.999, 0, 50],
      [20, 50, 50],
      [25, 100, 50],
      [30, 50, 50],
    ]);
  });

  it("keeps all of its points if there is no room for more", () => {
    const cropKeyframes = Array.from({ length: 2000 }, (_, index) => ({
      time: index / 200,
      x: (index % 2) * 100,
      y: 50,
    }));
    const { cropKeyframes: track } = moved({ cropKeyframes }, [B, A, fresh(4)]);
    expect(track).toHaveLength(2000);
    expect(track!.at(-1)!.time).toBe(19.995);
  });

  it("is the very same if nothing about it changes", () => {
    const cropKeyframes = points([5, 0], [15, 100]);
    expect(moved({ cropKeyframes }, [A, B, C]).cropKeyframes).toBe(
      cropKeyframes,
    );
    // No points at all is what a clip can want in spite of its project.
    const none: CropKeyframe[] = [];
    expect(moved({ cropKeyframes: none }, [B, A]).cropKeyframes).toBe(none);
    expect(moved({}, [B, A])).toEqual({});
  });

  it("is still nothing that was made by hand, if it never was", () => {
    const cropKeyframes = points([5, 0], [15, 100]);
    const again = () => moved({ cropKeyframes }, [B, A]).cropKeyframes;
    expect(isPlanned(again())).toBe(false);
    markPlanned(cropKeyframes);
    expect(isPlanned(again())).toBe(true);
  });

  it("does the same for both views of a split screen", () => {
    const pair = (x: number): [SplitPart, SplitPart] => [
      { x, y: 40, zoom: 120 },
      { x: 100 - x, y: 60, zoom: 100 },
    ];
    const splitKeyframes = [{ time: 5, parts: pair(10) }];
    const usual = { splitX: 22, splitY: 33, splitX2: 77, splitY2: 44 };
    const { splitKeyframes: track } = moved(
      { splitKeyframes },
      [A, fresh(4), B],
      { ...usual, frameMode: "split" },
    );
    const standing = [
      { x: 22, y: 33, zoom: 100 },
      { x: 77, y: 44, zoom: 100 },
    ];
    expect(track).toEqual([
      { time: 5, parts: pair(10) },
      { time: 9.999, parts: pair(10) },
      { time: 10, parts: standing },
      { time: 13.999, parts: standing },
      { time: 14, parts: pair(10) },
    ]);
  });
});

describe("what is seen from some moment on, in another order", () => {
  const closer = (time: number, more: Partial<Scene> = {}): Scene => ({
    time,
    zoom: 200,
    ...more,
  });
  const after = (
    cropScenes: Scene[],
    order: Arrangement,
    more?: Parameters<typeof moved>[2],
  ) => moved({ cropScenes }, order, more).cropScenes;

  it("goes on through the videos that still follow, and nowhere else", () => {
    expect(after([closer(5)], [A, B, fresh(4), C])).toEqual([
      closer(5),
      { time: 20 },
      closer(24),
    ]);
    // It counted from the first video on.
    expect(after([closer(5)], [B, A])).toEqual([
      closer(0),
      { time: 10 },
      closer(15),
    ]);
  });

  it("says nothing twice", () => {
    // The third one begins the way in which the first one ends.
    expect(after([closer(5)], [B, A, C])).toEqual([
      closer(0),
      { time: 10 },
      closer(15),
    ]);
    expect(after([closer(5)], [fresh(4), A, B, C])).toEqual([closer(9)]);
    // A change at the very beginning is there already.
    expect(after([closer(10)], [B, A])).toEqual([closer(0), { time: 10 }]);
    const other = closer(12, { zoom: 150 });
    expect(after([closer(5), other], [A, C])).toEqual([
      closer(5),
      closer(10, { zoom: 150 }),
    ]);
  });

  it("does not change for a video that is not seen", () => {
    expect(after([closer(5)], [B, A], { seen: only(10) })).toEqual([
      closer(0),
      closer(15),
    ]);
  });

  it("needs no way back from something that is gone", () => {
    const scenes = [closer(5), { time: 12 }];
    expect(after(scenes, [C, B], { seen: only(20) })).toEqual([]);
  });

  it("is aimed at the same things", () => {
    const points = [
      { time: 6, x: 10, y: 50 },
      { time: 14, x: 90, y: 50 },
    ];
    expect(after([closer(5, { points })], [B, A])).toEqual([
      closer(0, {
        points: [
          { time: 0, x: 50, y: 50 },
          { time: 4, x: 90, y: 50 },
        ],
      }),
      { time: 10 },
      closer(15, {
        points: [
          { time: 16, x: 10, y: 50 },
          { time: 20, x: expect.closeTo(50, 1), y: 50 },
        ],
      }),
    ]);
  });

  it("never has more changes than a clip can have", () => {
    const many = Array.from({ length: 500 }, (_, index) =>
      closer(index / 50, { zoom: 150 + (index % 2) }),
    );
    expect(after(many, [A, fresh(4), B])).toHaveLength(500);
  });

  it("works for the views of a split screen, too", () => {
    const splitScenes: Scene[] = [{ time: 5, only: 1 }];
    expect(
      moved({ splitScenes }, [B, A], { frameMode: "split" }).splitScenes,
    ).toEqual([{ time: 0, only: 1 }, { time: 10 }, { time: 15, only: 1 }]);
  });
});
