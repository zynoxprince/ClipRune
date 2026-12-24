import { describe, expect, it } from "vitest";
import { amplitude } from "../src/lib/loudness";
import {
  describeFits,
  describeRest,
  gainsFor,
  heardLater,
  leftOf,
  placedAt,
  plannedFor,
  SOUND_WISHES,
  withoutGaps,
  type Recording,
} from "../src/lib/separate-sound";
import type { Fit } from "../src/lib/sound-fit";
import type { Waveform } from "../src/lib/waveform";

const fit = (start: number, end: number, from: number, pace = 1): Fit => ({
  ...{ start, end, from, pace },
});
/** Rounded, so that they can be compared. */
const rounded = (fits: readonly (readonly Fit[])[]) =>
  fits.map((own) =>
    own.map(({ start, end, from }) =>
      [start, end, from].map((value) => Math.round(value * 1e6) / 1e6 + 0),
    ),
  );

describe("what is left of a video's own sound", () => {
  it("is nothing, unless somebody wants to keep it", () => {
    expect(leftOf(SOUND_WISHES)).toBe(0);
    expect(leftOf({ ...SOUND_WISHES, own: "quieter" })).toBe(0.2);
    expect(leftOf({ ...SOUND_WISHES, own: "quieter", left: 45 })).toBe(0.45);
    expect(leftOf({ ...SOUND_WISHES, own: "keep" })).toBe(1);
  });
});

describe("a recording that is moved by hand", () => {
  it("is heard later or earlier, by the time of the video", () => {
    const fits = [fit(10, 20, 5), fit(30, 40, 26, 2)];
    expect(heardLater(fits, 40)).toEqual([
      fit(10, 20, 4.96),
      fit(30, 40, 25.92, 2),
    ]);
    expect(heardLater(fits, -100)[0].from).toBeCloseTo(5.1, 9);
    expect(heardLater(fits, 0)).toEqual(fits);
  });
  it("can begin before the video, and end after it", () => {
    const lengths = { duration: 100, seconds: 60 };
    expect(placedAt(-30, lengths)).toEqual([fit(0, 60, 30)]);
    expect(placedAt(20, lengths)).toEqual([fit(20, 60, 0)]);
    expect(placedAt(20, { duration: 15, seconds: 60 })).toEqual([
      fit(20, 35, 0),
    ]);
    // Not even its last moment is in there.
    expect(placedAt(-100, lengths)).toEqual([]);
    expect(placedAt(60, lengths)).toEqual([]);
  });
});

describe("recordings that follow each other", () => {
  const closed = (
    recordings: Parameters<typeof withoutGaps>[0],
    seconds = 100,
  ) => rounded(withoutGaps(recordings, seconds));

  it("meet where the first of two files has ended", () => {
    // The first one goes on for 0.4 seconds, the second one began right then.
    const files = [
      { duration: 60, fits: [fit(0, 49.6, 10)] },
      { duration: 60, fits: [fit(50.1, 100, 0.1)] },
    ];
    expect(closed(files)).toEqual([[[0, 50, 10]], [[50, 100, 0]]]);
    // Nobody has to choose them in their order.
    expect(closed(files.toReversed())).toEqual([[[50, 100, 0]], [[0, 50, 10]]]);
  });
  it("meet in the middle if both of them have it", () => {
    expect(
      closed([
        { duration: 60, fits: [fit(0, 49.6, 0)] },
        { duration: 60, fits: [fit(50.2, 100, 5, 1.001)] },
      ]),
    ).toEqual([[[0, 49.9, 0]], [[49.9, 100, 4.6997]]]);
  });
  it("go on as far as they can if they do not reach each other", () => {
    expect(
      closed([
        { duration: 49.7, fits: [fit(0, 49.6, 0)] },
        { duration: 60, fits: [fit(50.2, 100, 0.2)] },
      ]),
    ).toEqual([[[0, 49.7, 0]], [[50, 100, 0]]]);
  });
  it("stay apart if there really is a break", () => {
    const recordings = [
      { duration: 60, fits: [fit(1.5, 40, 5)] },
      { duration: 60, fits: [fit(41.1, 98, 0.1)] },
    ];
    expect(closed(recordings)).toEqual(
      rounded(recordings.map(({ fits }) => fits)),
    );
  });
  it("go by the clocks of their recorders", () => {
    // These two run at half and at twice the speed, so that it shows.
    const slow = fit(1, 49.6, 0.3, 0.5);
    const fast = fit(50.2, 99, 0.8, 2);
    expect(
      closed([
        // It has 0.6 seconds before, and is over 0.2 seconds later.
        { duration: 24.7, fits: [slow] },
        // This one began 0.4 seconds earlier, and is over in another 0.1.
        { duration: 98.6, fits: [fast] },
      ]),
    ).toEqual([[[0.4, 49.8, 0]], [[49.8, 99.1, 0]]]);
  });
  it("begin and end with the video", () => {
    const fits = [fit(0.7, 99.4, 3)];
    expect(closed([{ duration: 200, fits }])).toEqual([[[0, 100, 2.3]]]);
    // As far as they reach
    expect(closed([{ duration: 98.9, fits: [fit(0.7, 99.4, 0.1)] }])).toEqual([
      [[0.6, 99.5, 0]],
    ]);
  });
  it("never repeat what another stretch of them has", () => {
    // The recorder was off for half a second, so it has nothing in between.
    const paused = [fit(0, 50, 0), fit(50.5, 100, 50)];
    expect(closed([{ duration: 99.5, fits: paused }])).toEqual(
      rounded([paused]),
    );
    const nearly = [fit(0, 50, 0), fit(50.5, 100, 49.98)];
    expect(closed([{ duration: 99.5, fits: nearly }])).toEqual(
      rounded([nearly]),
    );
    // Another take of a video can go back to what was heard before.
    const again = [fit(0, 50, 20), fit(50.4, 100, 30)];
    expect(closed([{ duration: 200, fits: again }])).toEqual([
      [
        [0, 50.2, 20],
        [50.2, 100, 29.8],
      ],
    ]);
  });
  it("may be heard at the same time", () => {
    const recordings = [
      { duration: 100, fits: [fit(0, 60, 0)] },
      { duration: 100, fits: [fit(20, 40, 0)] },
      { duration: 100, fits: [fit(60.5, 100, 60)] },
    ];
    expect(closed(recordings)).toEqual([
      [[0, 60.25, 0]],
      [[20, 40, 0]],
      [[60.25, 100, 59.75]],
    ]);
  });
  it("do not change those that were given", () => {
    const fits = [fit(0.5, 99.5, 3)];
    withoutGaps([{ duration: 200, fits }], 100);
    expect(fits).toEqual([fit(0.5, 99.5, 3)]);
    expect(withoutGaps([{ duration: 9, fits: [] }], 100)).toEqual([[]]);
  });
});

describe("how loud a recording gets", () => {
  /** As loud as it says, for each second. */
  const waveform = (...loudness: number[]): Waveform => ({
    ...{ peaks: [], duration: loudness.length },
    loudness: loudness.map((level) => -level),
  });
  const steady = (level: number, seconds = 60) =>
    waveform(...Array<number>(seconds).fill(level));
  const gain = (own: Waveform | undefined, recorded: Waveform | undefined) =>
    gainsFor([{ fits: [fit(0, 60, 0)], waveform: recorded }], own)[0];

  it("is that of the video, if that is louder", () => {
    expect(gain(steady(-18), steady(-30))).toBeCloseTo(amplitude(12), 6);
    expect(gain(steady(-18), steady(-16))).toBe(1);
  });
  it("is neither too quiet nor too loud", () => {
    expect(gain(steady(-40), steady(-35))).toBeCloseTo(amplitude(12), 6);
    expect(gain(steady(-9), steady(-30))).toBeCloseTo(amplitude(16), 6);
    expect(gain(steady(-30), steady(-8))).toBeCloseTo(amplitude(-6), 6);
    // Nobody wants to hear all the noise of a room.
    expect(gain(steady(-14), steady(-60))).toBeCloseTo(amplitude(30), 6);
  });
  it("only counts what is heard of both", () => {
    const own = waveform(...Array(50).fill(-10), ...Array(50).fill(-20));
    const recorded = waveform(...Array(30).fill(-26), ...Array(50).fill(-12));
    const fits = [fit(60, 90, 0)];
    expect(gainsFor([{ fits, waveform: recorded }], own)[0]).toBeCloseTo(
      amplitude(6),
      6,
    );
    // Several stretches count together, also in another order.
    const louder = waveform(...Array(15).fill(-32), ...Array(65).fill(-26));
    const together = [fit(60, 90, 0)];
    const several = [fit(60, 75, 15), fit(75, 90, 0)];
    const [once, apart] = [together, several].map(
      (fits) => gainsFor([{ fits, waveform: louder }], own)[0],
    );
    expect(once).toBeGreaterThan(amplitude(7));
    expect(once).toBeLessThan(amplitude(9));
    expect(apart).toBeCloseTo(once, 6);
  });
  it("is the same for all of them", () => {
    const recordings = [steady(-28), steady(-20), steady(-24)].map(
      (waveform) => ({ fits: [fit(0, 60, 0)], waveform }),
    );
    const gains = gainsFor(recordings, steady(-35));
    for (const [index, decibels] of [8, 0, 4].entries())
      expect(gains[index]).toBeCloseTo(amplitude(decibels), 6);
  });
  it("does not change if nobody knows it", () => {
    expect(gain(steady(-18), undefined)).toBe(1);
    expect(gain(steady(-18), steady(-100))).toBe(1);
    expect(gain(undefined, steady(-30))).toBeCloseTo(amplitude(7), 6);
    expect(gainsFor([{ fits: [], waveform: steady(-30) }], undefined)).toEqual([
      1,
    ]);
    expect(gainsFor([], steady(-20))).toEqual([]);
  });
});

describe("what people read about a recording", () => {
  const told = (...fits: [number, number][]) =>
    describeFits(
      fits.map(([start, end]) => ({ start, end })),
      754.3,
      "video",
    );
  it("is where it fits", () => {
    expect(told()).toBe("Nothing in it sounds like this video.");
    expect(told([0, 754.3])).toBe("Fits the whole video.");
    expect(told([0.4, 753.9])).toBe("Fits the whole video.");
    expect(told([0.6, 754.3])).toBe("Fits from 00:00.6 to 12:34.3.");
    expect(told([0, 753.7])).toBe("Fits from 00:00.0 to 12:33.7.");
    expect(told([12, 200], [220, 300], [610, 754.3])).toBe(
      "Fits in 3 places between 00:12.0 and 12:34.3.",
    );
  });

  it("is how much of the video goes without it", () => {
    const rest = (...recordings: [number, number][][]) =>
      describeRest(
        recordings.map((fits) => ({
          fits: fits.map(([start, end]) => ({ start, end })),
        })),
        600,
        false,
      );
    expect(rest()).toBeUndefined();
    expect(rest([[0, 600]])).toBeUndefined();
    expect(rest([[0.2, 599.8]])).toBeUndefined();
    expect(rest([[60, 599.7]])).toBe(
      "The new sound covers 08:59.7 of 10:00.0. The rest keeps its own.",
    );
    // Two microphones at the same time do not cover more than one.
    expect(
      rest(
        [[300, 500]],
        [
          [0, 100],
          [400, 540],
        ],
      ),
    ).toBe("The new sound covers 05:40.0 of 10:00.0. The rest keeps its own.");
    expect(describeRest([{ fits: [fit(0, 300, 0)] }], 600, true)).toBe(
      "The new sound covers 05:00.0 of 10:00.0. The rest stays silent.",
    );
  });
});

describe("the plan for several recordings", () => {
  it("puts together where each of them is heard, and how loud", () => {
    const level = (loudness: number, duration = 60): Waveform => ({
      ...{ peaks: [], duration },
      loudness: Array<number>(duration).fill(-loudness),
    });
    const recordings: Recording[] = [
      { fits: [fit(0, 29.8, 10)], duration: 40, waveform: level(-30, 40) },
      { fits: [fit(30.2, 60, 0.2)], duration: 90, waveform: level(-16, 90) },
    ];
    const wishes = { ...SOUND_WISHES, volume: 50, later: 100 };
    const planned = plannedFor(recordings, {
      ...{ wishes, seconds: 60, video: level(-20) },
    });
    // They meet at first, and both are moved then.
    expect(rounded(planned.map(({ fits }) => fits))).toEqual([
      [[0, 30, 9.9]],
      [[30, 60, -0.1]],
    ]);
    // As loud as the louder one of both, and then half as loud
    expect(planned[0].gain).toBeCloseTo(amplitude(14) / 2, 6);
    expect(planned[1].gain).toBeCloseTo(1 / 2, 6);
    // Nothing is known about how loud a video without sound is.
    const [alone] = plannedFor(recordings.slice(0, 1), {
      ...{ wishes: SOUND_WISHES, seconds: 60 },
    });
    expect(alone.gain).toBeCloseTo(amplitude(7), 6);
  });
});
