import { brollAlpha } from "./broll";
import { sharesFrame, shownCutaway } from "./broll-render";
import type { Area } from "./cutout-people";
import type { CutoutWishes } from "./cutout-protocol";
import { loadDataPicture } from "./data-picture";
import { pictureSpan } from "./pictures";
import { textsAt } from "./text-render";
import type { BehindPeople, Clip, Project } from "./types";

/** In percent. Less than the least could not be seen. */
export const STRENGTH = { least: 10, most: 100, usual: 60 } as const;
/** The color that captions have, too, and that is there if nobody chooses. */
export const ACCENT = "accent";
/**
 * So much of the longest side runs together where the picture is blurred, at
 * the least strength and at the most. Each step makes as much of a difference.
 */
const BLUR = [0.0072, 0.045] as const;

/** What people are in front of. */
export type Background = {
  /** Also where nobody is seen, so that no room is shown by accident. */
  always: boolean;
} & (
  | { kind: "blur"; spread: number }
  /** From 0 for as it is to 1 for black. */
  | { kind: "dark"; darkness: number }
  | { kind: "mono" }
  | { kind: "color"; color: string }
  | { kind: "picture"; url: string }
);
type Settings = Pick<
  Project,
  | "accent"
  | "behindPeople"
  | "behindStrength"
  | "behindColor"
  | "behindPicture"
  | "behindAlways"
>;

/** Whether a video has a picture that could show somebody. */
export const canShowPeople = ({
  audioOnly,
  demo,
}: Pick<Project, "audioOnly" | "demo">) => !audioOnly && !demo;

/** What is behind people instead of what was recorded, or nothing else. */
export function backgroundOf(
  project: Settings & Pick<Project, "audioOnly" | "demo">,
): Background | undefined {
  if (!canShowPeople(project)) return;
  const { behindPeople: kind = "keep", behindAlways: always = false } = project;
  const { least, most, usual } = STRENGTH;
  const strength = Math.max(
    least,
    Math.min(most, project.behindStrength ?? usual),
  );
  switch (kind) {
    case "blur": {
      const share = (strength - least) / (most - least);
      const [weak, strong] = BLUR;
      return { kind, always, spread: weak * (strong / weak) ** share };
    }
    case "dark":
      return { kind, always, darkness: strength / 100 };
    case "mono":
      return { kind, always };
    case "color":
      return { kind, always, color: backgroundColor(project) };
    case "picture": {
      const { behindPicture: url } = project;
      return url ? { kind, always, url } : undefined;
    }
  }
}
export const backgroundColor = ({
  behindColor = ACCENT,
  accent,
}: Pick<Project, "behindColor" | "accent">) =>
  behindColor === ACCENT ? accent : behindColor;
/** Whether it can be stronger or weaker. */
export const hasStrength = (kind: BehindPeople | undefined) =>
  kind === "blur" || kind === "dark";

/** Decodes a picture to be drawn behind people. */
export const loadBehindPicture = (url: string | undefined) =>
  loadDataPicture(
    url,
    "The picture behind people could not be read. Choose its file again under Effects.",
  );
/** The same, if a video shows one. */
export function loadBackground(
  project: Settings & Pick<Project, "audioOnly" | "demo">,
) {
  const background = backgroundOf(project);
  return loadBehindPicture(
    background?.kind === "picture" ? background.url : undefined,
  );
}

/**
 * What has to be known about the picture of a moment: where people are in it,
 * and what is needed to put something else behind them. Nothing for most.
 */
export function cutoutAt(
  project: Project,
  clip: Clip | undefined,
  time: number,
): CutoutWishes | undefined {
  if (!canShowPeople(project)) return;
  const background = backgroundOf(project);
  const isBehind = !!clip && hasTextBehind(clip, time);
  if (!background && !isBehind) return;
  const cutaway = shownCutaway(project, time);
  // Nobody sees the video behind it, and texts are on top of that.
  if (cutaway && !sharesFrame(cutaway) && brollAlpha(cutaway.item, time) >= 1)
    return;
  if (background?.kind === "blur") return { blur: background.spread };
  return { rim: !!background };
}
/** The same while a video plays, so that it is known in time. */
export const cutoutSoon = (
  project: Project,
  clip: Clip | undefined,
  time: number,
) => cutoutAt(project, clip, time) ?? cutoutAt(project, clip, time + LEAD);
/** Finding people takes less than this, in seconds. */
const LEAD = 0.25;
const hasTextBehind = (clip: Clip, time: number) =>
  textsAt(clip.texts, clip, time).some(({ behind }) => behind);

/** Whether anything in a clip needs to know where people are. */
export const needsCutouts = (project: Project, clip?: Clip): boolean =>
  canShowPeople(project) &&
  (!!backgroundOf(project) || !!clip?.texts?.some(({ behind }) => behind));

/**
 * The part of a video in which people are looked for. Next to a recorded screen
 * that is the camera, as nothing on a screen should ever change.
 */
export function peopleArea(project: Pick<Project, "cameraAt">): Area {
  const { left, width } = pictureSpan(project, 1, 50);
  return { x: left, y: 0, width, height: 1 };
}
