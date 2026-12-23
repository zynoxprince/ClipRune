import { pointBefore } from "./crop-motion";
import type { Scene, VisualSettings } from "./types";

type Scenes = readonly Scene[];
type Range = { start: number; end: number };
export type View = 0 | 1;

/** Settings that say what is seen when. They always belong to one clip. */
export const SCENE_KEYS = [
  "splitScenes",
  "cropScenes",
] as const satisfies readonly (keyof VisualSettings)[];
type SceneKey = (typeof SCENE_KEYS)[number];
type Layout = Pick<VisualSettings, "frameMode">;
/** The one of them that counts in a layout. */
export const scenesKey = ({ frameMode }: Layout): SceneKey =>
  frameMode === "split" ? "splitScenes" : "cropScenes";
/** What is seen when in the layout of these settings. */
export const scenesOf = (
  settings: Layout & Pick<VisualSettings, SceneKey>,
): Scene[] | undefined => settings[scenesKey(settings)];
/** Settings that change it. */
export const withScenes = (
  settings: Layout,
  scenes: Scene[],
): Pick<VisualSettings, SceneKey> => ({ [scenesKey(settings)]: scenes });

/** Two views that share the frame, as long as nobody wants to see only one. */
export const BOTH_VIEWS: Scene = { time: 0 };
/** Something that is seen for a shorter time, in seconds, only flickers. */
export const LEAST_SCENE = 0.2;

/** What was chosen last at some moment. Nothing means both views, as usual. */
export const sceneAt = (
  scenes: Scenes | undefined,
  time: number,
): Scene | undefined => scenes?.[pointBefore(scenes, time)];

/**
 * Rounded down to milliseconds, or something would not have begun yet at the
 * very moment that was meant. A tiny part more is a mistake in the numbers.
 */
export const begin = (time: number) => Math.floor(time * 1000 + 1e-6) / 1000;

/** Whether everything in it looks as usual. */
const isPlain = ({ zoom, points }: Scene) =>
  zoom === undefined && !points?.length;
/** Leaves out every change after which nothing is different. */
export const tidyScenes = (scenes: Scenes): Scene[] =>
  scenes.filter((scene, index) => {
    const before = scenes[index - 1] ?? BOTH_VIEWS;
    return before.only !== scene.only || !(isPlain(before) && isPlain(scene));
  });

/**
 * Changes what is seen from a moment on, until the next change. What was chosen
 * for about this moment before is replaced.
 */
export function changeFrom(
  scenes: Scenes = [],
  time: number,
  look: Omit<Scene, "time">,
  { start }: Pick<Range, "start">,
): Scene[] {
  const near = scenes.findLast(
    (scene) => scene.time <= time && time - scene.time < LEAST_SCENE,
  );
  const at =
    time - start < LEAST_SCENE ? begin(start) : (near?.time ?? begin(time));
  return [
    ...scenes.filter(({ time }) => time < at),
    { time: at, ...look },
    ...scenes.filter(({ time }) => time >= at + LEAST_SCENE),
  ];
}
/** Shows only one view from a moment on as usual, or both without one. */
export const showFrom = (
  scenes: Scenes | undefined,
  time: number,
  only: View | undefined,
  range: Pick<Range, "start">,
): Scene[] =>
  tidyScenes(
    changeFrom(scenes, time, only === undefined ? {} : { only }, range),
  );

/** Takes one change back: what was seen before it goes on. */
export const withoutScene = (scenes: Scenes, index: number): Scene[] =>
  tidyScenes(scenes.filter((_, other) => other !== index));

/** Lets changes happen earlier or later, but not beyond the ones next to them. */
function shift(
  scenes: Scenes,
  [first, last]: [number, number],
  to: number,
  { start, end }: Range,
): Scene[] {
  const length = scenes[last].time - scenes[first].time;
  const earliest = Math.max(
    start,
    (scenes[first - 1]?.time ?? -Infinity) + LEAST_SCENE,
  );
  const latest =
    Math.min(end, scenes[last + 1]?.time ?? end) - LEAST_SCENE - length;
  if (latest < earliest) return [...scenes];
  const by = Math.max(earliest, Math.min(latest, to)) - scenes[first].time;
  return scenes.map((scene, index) =>
    index >= first && index <= last
      ? { ...scene, time: begin(scene.time + by) }
      : scene,
  );
}
/** One of them on its own, */
export const moveScene = (
  scenes: Scenes,
  index: number,
  to: number,
  clip: Range,
) => shift(scenes, [index, index], to, clip);
/** or together with the next one, so that what is seen stays as long. */
export const moveStretch = (
  scenes: Scenes,
  index: number,
  to: number,
  clip: Range,
) => shift(scenes, [index, index + 1], to, clip);

/** For how long something is seen in a clip. */
export type Stretch = Range & {
  only?: View;
  /** The change that it begins with. The first one may begin with none. */
  index?: number;
};
/** What a clip shows, one after the other. */
export function stretchesOf(
  scenes: Scenes = [],
  { start, end }: Range,
): Stretch[] {
  const first = pointBefore(scenes, start);
  const later = scenes.flatMap(({ time }, index) =>
    index > first && time < end ? [index] : [],
  );
  return [first, ...later].map((index, position) => {
    const scene = scenes[index];
    const next = later[position];
    return {
      start: Math.max(start, scene?.time ?? start),
      end: next === undefined ? end : scenes[next].time,
      ...(scene?.only !== undefined && { only: scene.only }),
      ...(scene && { index }),
    };
  });
}
