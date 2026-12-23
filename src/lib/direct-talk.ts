import { bestPath } from "./best-path";
import type { View } from "./scenes";
import { inTurns, lastingOf } from "./view-timing";

/** One moment of a finished clip in which two people share the frame. */
export type TalkMoment = {
  time: number;
  /** The view of whoever talks. Nobody does in a longer silence. */
  talks?: View;
  /** The views in which somebody can be seen. */
  there: readonly View[];
};
/** Which view is seen from some moment on. Without one, both are. */
export type TalkView = { time: number; only?: View };

/** What it costs to change the view, in what a good one gains in a second. */
const SWITCH = 1.4;
/** What it gains to see whoever talks bigger. Five seconds are worth it. */
const BIGGER = 0.55;
/** What it costs not to see somebody who says something in between, */
const UNSEEN = 1.5;
/** and to show nobody at all. */
const NOBODY = 8;
/** Somebody alone, and a look at both of them in between, in seconds. */
const ALONE = { usual: 14, between: 3.5 };
/** A view changes this long before somebody begins to speak, in seconds. */
const LEAD = 0.1;
/** The beginning that a change belongs to is at most this far away. */
const EARLIER = 0.8;
const LATER = 0.6;
/** Nothing is seen for a shorter time because of that. */
const LEAST = 1;

/**
 * Decides whom to show in a conversation: whoever talks for a while, and both
 * of them while they talk to each other.
 */
export function directTalk(
  moments: readonly TalkMoment[],
  /** When somebody begins to speak. */
  starts: readonly number[] = [],
  /** More than 1 changes less often. */
  calm = 1,
): TalkView[] {
  if (!moments.length) return [];
  const lasting = lastingOf(moments);
  const worth = (moment: number, only: View) => {
    const { talks, there } = moments[moment];
    if (!there.includes(only)) return -NOBODY;
    if (talks === undefined) return 0;
    return talks === only ? BIGGER : -UNSEEN;
  };
  const choose = (gain: (moment: number, only: View) => number) =>
    bestPath(
      3,
      moments.length,
      (moment, choice) =>
        choice ? lasting[moment] * gain(moment, (choice - 1) as View) : 0,
      () => calm * SWITCH,
    );
  const talking = choose(worth);
  // Whoever listens for long is worth a look as well.
  const alone = ([0, 1] as const).map((only) =>
    inTurns(
      moments,
      talking.map((choice) => choice === only + 1),
      { ...ALONE, usual: calm * ALONE.usual },
    ),
  );
  const path = talking.map((choice, moment) =>
    choice && alone[choice - 1][moment] ? choice : 0,
  );
  return path
    .flatMap((choice, moment): TalkView[] => {
      if (moment && path[moment - 1] === choice) return [];
      const only = choice ? ((choice - 1) as View) : undefined;
      const { time } = moments[moment];
      return [{ time, ...(only !== undefined && { only }) }];
    })
    .reduce<TalkView[]>((placed, view) => {
      const before = placed.at(-1);
      if (!before) return [view];
      const { time } = view;
      const [near] = starts
        .map((start) => start - LEAD)
        .filter((at) => at >= time - EARLIER && at <= time + LATER)
        .filter((at) => at >= before.time + LEAST)
        .sort((a, b) => Math.abs(a - time) - Math.abs(b - time));
      return [...placed, { ...view, time: near ?? time }];
    }, []);
}
