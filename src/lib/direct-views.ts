import { applyAppearance, projectForClip } from "./appearance";
import {
  heardIn,
  momentsOf,
  normalizeCuts,
  outputClock,
  sourceClock,
} from "./cuts";
import { directScreen, type ScreenMoment } from "./direct-screen";
import { directTalk } from "./direct-talk";
import { followAgain, followFaces, seenIn } from "./follow-faces";
import { median, type Look, type Person } from "./face-tracks";
import { connected } from "./moves";
import type { People } from "./people";
import { pictureAt } from "./pictures";
import { isPlanned, markPlanned } from "./planned-tracks";
import { PROJECT_LIMITS } from "./project-limits";
import { CAMERA_AIM } from "./recorded-project";
import { saidIn, shared } from "./said";
import { begin, scenesOf, tidyScenes, withScenes, type View } from "./scenes";
import type { Screen } from "./screen";
import { neverRests } from "./screen-news";
import { hasScreen, showAllOfIt } from "./screen-recordings";
import { aimed, stageAlone, stageOf } from "./screen-stage";
import { speechIn, whoTalks } from "./speaker-framing";
import { isShared, standingView } from "./split-view";
import type { Clip, Project, Scene } from "./types";

type Range = { start: number; end: number };
/** What is known about a video. */
export type Seen = {
  /** Absent if faces cannot be looked for. Then somebody is always there. */
  people?: Pick<People, "knows" | "sights">;
  /** Of the picture of the screen, if a camera has another one next to it. */
  screen?: Pick<Screen, "knows" | "changes">;
};

/** Why nobody can decide for somebody what a clip shows when, or nothing. */
export function cannotDirect(
  project: Project,
  clip: Clip | undefined,
  hasSource: boolean,
): string | undefined {
  if (project.demo)
    return "The sample is always seen the same way. Import a video first.";
  const styled = projectForClip(project, clip);
  const split = hasTwoViews(styled);
  if (!clip && !project.audioOnly)
    return `Select a clip first, then ${split ? "its views can be switched" : "it can zoom in by itself"}.`;
  const nothing = nothingToDirect(styled);
  if (nothing || hasSource) return nothing;
  return `Reattach the source video first. ${split ? "Views are switched" : "Closer looks are chosen"} by what happens in it.`;
}
/** Why there is nothing to choose from in the layout of a clip, if so. */
export function nothingToDirect(styled: Project): string | undefined {
  if (styled.audioOnly)
    return "A recording without a video has nothing to look closer at.";
  if (styled.cameraAt === undefined) return;
  if (hasTwoViews(styled))
    return viewsOf(styled)
      ? undefined
      : "Both views show the same picture. Let one of them show the screen, and the other one the camera.";
  if (styled.frameMode === "fit")
    return "This layout shows the screen and the camera side by side. Choose another one first.";
  if (!showsScreen(styled))
    return "Only the camera is seen here. Let the screen fill the picture first.";
}
/** Clips with one view zoom in by themselves, others switch between both. */
export const hasTwoViews = ({ frameMode }: Pick<Project, "frameMode">) =>
  frameMode === "split";
/** Whether the only view of a layout has the screen of a recording with both. */
const showsScreen = ({ cropX = 50 }: Project) => pictureAt(cropX) === "screen";
type Directed = {
  project: Project;
  switched: number;
  zoomed: number;
  /** So many clips never stand still, so nothing in them stands out. */
  restless: number;
};
/**
 * Lets some clips switch between their views, or zoom in where something
 * happens, and counts those that do. The project stays the same if all of them
 * did just that before.
 */
export function directClips(
  project: Project,
  clips: readonly Clip[],
  seen: Seen,
): Directed {
  const { people } = seen;
  const count = { switched: 0, zoomed: 0, restless: 0 };
  const next = clips.reduce((before, { id }) => {
    const clip = clipIn(before, id);
    if (!clip) return before;
    const styled = projectForClip(before, clip);
    const split = hasTwoViews(styled);
    // Whoever has aimed the views by hand knows better.
    const follow =
      people && split && isUntouched(styled)
        ? (project: Project) =>
            followFaces(project, [clipIn(project, id)!], people).project
        : undefined;
    // Each view gets one person before anybody chooses between them.
    const framed =
      follow && project.cameraAt === undefined ? follow(before) : before;
    const plan = directViews(framed, clipIn(framed, id)!, seen);
    if (!plan && !split) count.restless++;
    const scenes = plan ?? [];
    const now = scenesOf(styled);
    if (scenes.length) count[split ? "switched" : "zoomed"]++;
    // Without a reason to switch, only an earlier plan has to go.
    else if (!now?.length || !isPlanned(now)) return before;
    if (now && isLike(now, scenes)) {
      markPlanned(now);
      return before;
    }
    markPlanned(scenes);
    const after = applyAppearance(framed, withScenes(styled, scenes), id);
    // Whoever is seen alone stays in the picture, like in both views.
    return follow ? follow(after) : followAgain(framed, after, people);
  }, project);
  return { project: next, ...count };
}

/**
 * Does the same for somebody who has asked for it. To let any other video zoom
 * in is to say that it is a recorded screen. It is one from then on, as long as
 * there is something to look closer at.
 */
export function directAsked(
  project: Project,
  clips: readonly Clip[],
  seen: Seen,
): Directed {
  if (hasScreen(project)) return directClips(project, clips, seen);
  const { project: next, ...counts } = directClips(
    showAllOfIt(project),
    clips,
    seen,
  );
  return counts.zoomed
    ? { ...counts, project: { ...next, screenOnly: true } }
    : directClips(project, clips, seen);
}

/**
 * Keeps faces in their views, and views on what happens, when the layout or
 * the shape of a clip has changed. What somebody has done by hand stays.
 */
export function planAgain(
  before: Project,
  after: Project,
  seen: Seen,
): Project {
  const { people, screen } = seen;
  const followed = followAgain(before, after, people);
  const earlier = new Map(before.clips.map((clip) => [clip.id, clip]));
  const clips = followed.clips.filter((clip) => {
    const was = projectForClip(before, earlier.get(clip.id));
    const is = projectForClip(followed, clip);
    if (!isPlanned(scenesOf(is)) || cannotDirect(followed, clip, true))
      return false;
    const ranges = momentsOf(clip);
    const wanted = neededFor(is);
    const knows =
      (!wanted.screen || screen?.knows([ranges])) &&
      (!wanted.people || (people ? people.knows(ranges) : wanted.screen));
    return knows && basisOf(was, clip) !== basisOf(is, clip);
  });
  return directClips(followed, clips, seen).project;
}
/** What has to be known about a video before somebody can decide for a clip. */
export const neededFor = (styled: Project) => ({
  /** Without a way to look for faces, somebody always is at the camera. */
  people: hasTwoViews(styled),
  screen: !hasTwoViews(styled) || styled.cameraAt !== undefined,
});
/**
 * What a plan depends on, apart from what happens in the video. It makes a
 * difference whether there are captions, and who is heard when. But nobody who
 * moves them, or tries other sizes, wants to see something else behind them.
 */
function basisOf(styled: Project, clip: Clip): string {
  const views = viewsOf(styled);
  return JSON.stringify([
    isCaptioned(styled, clip),
    !hasTwoViews(styled)
      ? stageAlone(styled)
      : views
        ? [views, stageOf(styled, views.screen)]
        : styled.splitKeyframes,
  ]);
}
const isCaptioned = ({ captionStyle, cues }: Project, clip: Clip) =>
  captionStyle !== "none" && cues.some(heardIn(clip));

const clipIn = ({ clips }: Project, id: string) =>
  clips.find((clip) => clip.id === id);
/** Whether the views are as they were at first, and follow nobody yet. */
function isUntouched(styled: Project): boolean {
  if (styled.splitKeyframes !== undefined) return false;
  const views = viewsOf(styled);
  if (!views) return AIMS.every((aim) => styled[aim] === undefined);
  const { x, y, zoom } = standingView(styled)[views.camera];
  return x === CAMERA_AIM.x && y === CAMERA_AIM.y && zoom === 100;
}
const AIMS = [
  "splitX",
  "splitY",
  "splitZoom",
  "splitX2",
  "splitY2",
  "splitZoom2",
] as const;

/** What was seen when. The points of faces that are followed are no choice. */
const choicesOf = (scenes: readonly Scene[]) =>
  scenes.map(({ time, only, closer, zoom, points, follows }) => [
    ...[time, only, closer, zoom],
    follows ? undefined : points,
  ]);
const isLike = (a: readonly Scene[], b: readonly Scene[]) =>
  JSON.stringify(choicesOf(a)) === JSON.stringify(choicesOf(b));

/**
 * Decides what a clip shows when. There is no answer if one of two views shows
 * nobody, or if a picture never stands still, so that there is nothing to
 * choose from.
 */
export function directViews(
  project: Project,
  clip: Clip,
  seen: Seen,
): Scene[] | undefined {
  const styled = projectForClip(project, clip);
  const direct = !hasTwoViews(styled)
    ? screenAlone(styled, clip, seen)
    : styled.cameraAt === undefined
      ? conversation(styled, clip, seen)
      : tutorial(styled, clip, seen);
  if (!direct) return;
  const most = PROJECT_LIMITS.scenesPerClip;
  // Long and hectic videos get calmer until all of it can be stored.
  for (let calm = 1; ;) {
    const scenes = tidyScenes(direct(calm));
    if (scenes.length <= most) return scenes;
    calm *= Math.max(1.6, scenes.length / most);
  }
}
type Direct = (calm: number) => Scene[];

/** Which view shows the screen, and which one the camera, if both are seen. */
function viewsOf(styled: Project) {
  if (styled.cameraAt === undefined) return;
  const shown = standingView(styled).map(({ x }) => pictureAt(x));
  const [screen, camera] = [shown.indexOf("screen"), shown.indexOf("camera")];
  if (screen < 0 || camera < 0) return;
  return { screen: screen as View, camera: camera as View };
}

/** A recording of a screen, and of whoever talks about it. */
function tutorial(
  styled: Project,
  clip: Clip,
  { people, screen }: Seen,
): Direct | undefined {
  const views = viewsOf(styled);
  if (!views || !screen) return;
  const ranges = momentsOf(clip);
  const isSpoken = spokenIn(styled, clip);
  const faces =
    people &&
    seenIn(styled, views.camera, people.sights(ranges)).flatMap(looksOf);
  const isThere = faces && presence(faces);
  const clock = outputClock(clip);
  const moments = momentsOn(
    screen,
    clip,
    (time) => isSpoken(time) && (isThere?.(time) ?? true),
  );
  const stage = stageOf(styled, views.screen, isCaptioned(styled, clip));
  const starts = speechIn(styled, clip).starts.map(clock);
  const source = inSource(clip);
  return (calm) =>
    directScreen(moments, stage, starts, calm).map((view): Scene => {
      const time = source(view.time);
      if (view.show === "both") return { time };
      if (view.show === "camera") return { time, only: views.camera };
      const { show, part } = view;
      return {
        time,
        ...{ [show === "screen" ? "only" : "closer"]: views.screen },
        ...(part && aimed(part, stage, time)),
      };
    });
}

/** What changes on a screen, in seconds of the finished clip. */
function momentsOn(
  screen: NonNullable<Seen["screen"]>,
  clip: Clip,
  talks: (time: number) => boolean,
): ScreenMoment[] {
  const clock = outputClock(clip);
  return withoutCuts(clip, screen.changes(momentsOf(clip))).map(
    ({ time, changed }) => ({
      time: clock(time),
      changed,
      talks: talks(time),
    }),
  );
}

/** A screen that has the frame for itself. */
function screenAlone(
  styled: Project,
  clip: Clip,
  { screen }: Seen,
): Direct | undefined {
  if (!screen) return;
  const moments = momentsOn(screen, clip, () => false);
  if (!hasScreen(styled) && neverRests(moments)) return;
  const stage = stageAlone(styled, isCaptioned(styled, clip));
  const source = inSource(clip);
  return (calm) => {
    const views = directScreen(moments, stage, [], calm);
    // All of the screen for all of the time is no reason to change anything.
    if (!views.some((view) => "part" in view)) return [];
    return views.map((view): Scene => {
      const time = source(view.time);
      return {
        time,
        ...("part" in view &&
          view.part && { only: 0, ...aimed(view.part, stage, time) }),
      };
    });
  };
}

/** Two people who talk to each other. */
function conversation(
  styled: Project,
  clip: Clip,
  { people }: Seen,
): Direct | undefined {
  if (!people) return;
  const sights = people.sights(momentsOf(clip));
  const looks = sights.flatMap(looksOf);
  const [first, second] = ([0, 1] as const).map((view) =>
    seenIn(styled, view, sights).flatMap(looksOf),
  );
  const shared = looks.map(({ time }) => isShared(styled, time));
  const pairs = looks.filter(
    (_, look) =>
      shared[look] &&
      first[look].faces.length &&
      second[look].faces.length &&
      first[look].faces[0] !== second[look].faces[0],
  );
  if (pairs.length < looks.length * TOGETHER) return;
  const persons = [first, second].map(somebody);
  const talks = whoTalks(persons, looks, speechIn(styled, clip));
  const isSpoken = spokenIn(styled, clip);
  const isThere = [first, second].map(presence);
  const clock = outputClock(clip);
  const moments = withoutCuts(
    clip,
    looks.map(({ time }, look) => ({
      time,
      talks: isSpoken(time) ? (talks[look] as View) : undefined,
      there: ([0, 1] as const).filter(
        (view) => shared[look] && isThere[view](time),
      ),
    })),
  ).map((moment) => ({ ...moment, time: clock(moment.time) }));
  const starts = speechIn(styled, clip).starts.map(clock);
  const source = inSource(clip);
  return (calm) =>
    directTalk(moments, starts, calm).map(({ time, only }) => ({
      time: source(time),
      ...(only !== undefined && { only }),
    }));
}
/** Two people have to be seen for this share of a clip. */
const TOGETHER = 0.2;
const looksOf = ({ looks }: { looks: readonly Look[] }) => looks;
const somebody = (looks: readonly Look[]): Person => {
  const seen = new Map(
    looks.flatMap(({ faces }, look) =>
      faces.length ? [[look, faces[0]] as const] : [],
    ),
  );
  return { seen, width: median([...seen.values()].map(({ width }) => width)) };
};

/** Somebody who turns away for this long is still there, in seconds. */
const TURNED_AWAY = 1.5;
/** Tells whether somebody is there at the time of a look. */
function presence(looks: readonly Look[]): (time: number) => boolean {
  const there = new Set<number>();
  const pass = (looks: readonly Look[]) => {
    let last = NaN;
    for (const { time, faces } of looks) {
      if (faces.length) last = time;
      if (Math.abs(time - last) <= TURNED_AWAY) there.add(time);
    }
  };
  pass(looks);
  pass([...looks].reverse());
  return (time) => there.has(time);
}

/** Nobody waits for the next word longer than this, in seconds. */
const SILENCE = 2;
/** Tells whether somebody talks at some moment, give or take a pause. */
function spokenIn(project: Project, range: Range): (time: number) => boolean {
  const { quiet = [] } = project.waveform ?? {};
  const silences = saidIn(project, range).flatMap(({ said, ...video }) => {
    const { start, end } = video;
    return said.length
      ? [...said, { start: end, end }].map((part, index) => ({
          start: said[index - 1]?.end ?? start,
          end: part.start,
        }))
      : quiet.flatMap(([start, end]) => shared({ start, end }, video) ?? []);
  });
  // The silence at the end of one video can go on in the next one.
  const long = connected(
    silences.filter(({ start, end }) => end > start),
  ).filter(({ start, end }) => end - start > SILENCE);
  return (time) => !long.some(({ start, end }) => time > start && time < end);
}

/**
 * Leaves out what a clip leaves out for a moment. What changes on a screen in
 * the meantime is new to people right afterwards.
 */
function withoutCuts<T extends { time: number; changed?: readonly number[] }>(
  clip: Clip,
  looks: readonly T[],
): T[] {
  const cuts = normalizeCuts(clip.cuts ?? [], clip);
  const kept: T[] = [];
  const missed = new Set<number>();
  let next = 0;
  for (const look of looks) {
    const { time, changed = [] } = look;
    while (cuts[next]?.end <= time) next++;
    if (cuts[next] && time >= cuts[next].start)
      for (const field of changed) missed.add(field);
    else if (missed.size) {
      kept.push({ ...look, changed: [...new Set([...missed, ...changed])] });
      missed.clear();
    } else kept.push(look);
  }
  return kept;
}

/** Where moments of the finished clip are in the video, as scenes say it. */
function inSource(clip: Clip) {
  const clock = sourceClock(clip);
  return (time: number) => begin(clock(time));
}
