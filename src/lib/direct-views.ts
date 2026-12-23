import { applyAppearance, projectForClip } from "./appearance";
import { momentsOf, normalizeCuts, outputClock, sourceClock } from "./cuts";
import { directScreen, type Part, type Stage } from "./direct-screen";
import { directTalk } from "./direct-talk";
import { followAgain, followFaces, seenIn } from "./follow-faces";
import { median, type Look, type Person } from "./face-tracks";
import type { People } from "./people";
import { across, cropRect, pictureAt, pictureSpan } from "./pictures";
import { isPlanned, markPlanned } from "./planned-tracks";
import { PROJECT_LIMITS } from "./project-limits";
import { CAMERA_AIM } from "./recorded-project";
import { frameSize } from "./reframe";
import { begin, tidyScenes, type View } from "./scenes";
import type { Screen } from "./screen";
import { speechIn, whoTalks } from "./speaker-framing";
import { splitPanels } from "./split-panels";
import { closeness, isShared, standingView } from "./split-view";
import type { Clip, Project, SplitScene } from "./types";

type Range = { start: number; end: number };
/** What is known about a video. */
export type Seen = {
  /** Absent if faces cannot be looked for. Then somebody is always there. */
  people?: Pick<People, "knows" | "sights">;
  /** Only of recordings with a screen next to the camera. */
  screen?: Pick<Screen, "knows" | "changes">;
};

/** Why the views of a clip cannot be switched for somebody, or nothing. */
export function cannotDirect(
  project: Project,
  clip: Clip | undefined,
  hasSource: boolean,
): string | undefined {
  if (project.demo)
    return "The sample has only one view. Import a video to split the screen.";
  if (!clip) return "Select a clip first, then its views can be switched.";
  const styled = projectForClip(project, clip);
  if (styled.frameMode !== "split")
    return "Choose the split screen in Layout first.";
  if (styled.cameraAt !== undefined && !viewsOf(styled))
    return "Both views show the same picture. Let one of them show the screen, and the other one the camera.";
  if (!hasSource)
    return "Reattach the source video first. Views are switched by what happens in it.";
}

/**
 * Lets some clips switch between their views, and counts those that do. The
 * project stays the same if all of them did just that before.
 */
export function directClips(
  project: Project,
  clips: readonly Clip[],
  seen: Seen,
): { project: Project; directed: number } {
  const { people } = seen;
  let directed = 0;
  const next = clips.reduce((before, { id }) => {
    const clip = clipIn(before, id);
    if (!clip) return before;
    // Whoever has aimed the views by hand knows better.
    const follow =
      people && isUntouched(projectForClip(before, clip))
        ? (project: Project) =>
            followFaces(project, [clipIn(project, id)!], people).project
        : undefined;
    // Each view gets one person before anybody chooses between them.
    const framed =
      follow && project.cameraAt === undefined ? follow(before) : before;
    const scenes = directViews(framed, clipIn(framed, id)!, seen) ?? [];
    const now = projectForClip(before, clip).splitScenes;
    if (scenes.length) directed++;
    // Without a reason to switch, only an earlier plan has to go.
    else if (!now?.length || !isPlanned(now)) return before;
    if (now && isLike(now, scenes)) {
      markPlanned(now);
      return before;
    }
    markPlanned(scenes);
    const after = applyAppearance(framed, { splitScenes: scenes }, id);
    // Whoever is seen alone stays in the picture, like in both views.
    return follow ? follow(after) : followAgain(framed, after, people);
  }, project);
  return { project: next, directed };
}

/**
 * Keeps faces in their views, and views on what happens, when the layout or
 * the shape of a clip has changed. What somebody has done by hand stays.
 */
export function planAgain(
  before: Project,
  after: Project,
  { people, screen }: Seen,
): Project {
  const followed = followAgain(before, after, people);
  const earlier = new Map(before.clips.map((clip) => [clip.id, clip]));
  const clips = followed.clips.filter((clip) => {
    const was = projectForClip(before, earlier.get(clip.id));
    const is = projectForClip(followed, clip);
    if (!isPlanned(is.splitScenes) || cannotDirect(followed, clip, true))
      return false;
    const ranges = momentsOf(clip);
    const knows =
      is.cameraAt === undefined
        ? people?.knows(ranges)
        : screen?.knows([ranges]) && (!people || people.knows(ranges));
    return knows && basisOf(was) !== basisOf(is);
  });
  return directClips(followed, clips, { people, screen }).project;
}
/** What a plan depends on, apart from what happens in the video. */
function basisOf(styled: Project): string {
  if (styled.frameMode !== "split") return "";
  const views = viewsOf(styled);
  return JSON.stringify(
    views ? [views, stageOf(styled, views.screen)] : styled.splitKeyframes,
  );
}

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
const choicesOf = (scenes: readonly SplitScene[]) =>
  scenes.map(({ time, only, closer, zoom, points, follows }) => [
    ...[time, only, closer, zoom],
    follows ? undefined : points,
  ]);
const isLike = (a: readonly SplitScene[], b: readonly SplitScene[]) =>
  JSON.stringify(choicesOf(a)) === JSON.stringify(choicesOf(b));

/**
 * Decides which views a clip shows when. There is no answer if one of them
 * shows nobody, so that there is nothing to choose from.
 */
export function directViews(
  project: Project,
  clip: Clip,
  seen: Seen,
): SplitScene[] | undefined {
  const styled = { ...projectForClip(project, clip), splitScenes: [] };
  const direct =
    styled.cameraAt === undefined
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
type Direct = (calm: number) => SplitScene[];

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
  const moments = withoutCuts(clip, screen.changes(ranges)).map(
    ({ time, changed }) => ({
      time: clock(time),
      changed,
      talks: isSpoken(time) && (isThere?.(time) ?? true),
    }),
  );
  const stage = stageOf(styled, views.screen);
  const starts = speechIn(styled, clip).starts.map(clock);
  const source = inSource(clip);
  return (calm) =>
    directScreen(moments, stage, starts, calm).map((view): SplitScene => {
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
function spokenIn(
  { words, cues, waveform }: Project,
  { start, end }: Range,
): (time: number) => boolean {
  const spoken = (words?.length ? words : cues).filter(
    (part) => part.end > start && part.start < end,
  );
  const silences: Range[] = spoken.length
    ? [...spoken, { start: end, end }].map((part, index) => ({
        start: spoken[index - 1]?.end ?? start,
        end: part.start,
      }))
    : (waveform?.quiet ?? []).map(([start, end]) => ({ start, end }));
  const long = silences.filter(({ start, end }) => end - start > SILENCE);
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

/** A closer look has to show this many pixels of the video across. */
const SHARP = 560;
const CLOSEST = 2.4;
/** What the view of a screen shows of it, and what is in front of that. */
function stageOf(styled: Project, view: View): Stage {
  const { width, height } = frameSize(styled);
  const panels = splitPanels(width, height, styled);
  const place = panels[view];
  const other = panels[1 - view];
  const focus = standingView(styled)[view];
  const span = pictureSpan(styled, styled.width, focus.x);
  const seenAt = (zoom: number) => {
    const { sx, sy, sw, sh } = cropRect(styled, styled, place, focus, zoom);
    return {
      x: (sx - span.left) / span.width,
      y: sy / styled.height,
      width: sw / span.width,
      height: sh / styled.height,
    };
  };
  const most = seenAt(1);
  return {
    usual: seenAt(closeness(styled, focus)),
    most,
    closest: Math.max(1, Math.min(CLOSEST, (most.width * span.width) / SHARP)),
    ...(other.radius && {
      covered: {
        x: (other.x - place.x) / place.width,
        y: (other.y - place.y) / place.height,
        width: other.width / place.width,
        height: other.height / place.height,
      },
    }),
  };
}
/** How a scene looks at a part of the screen. */
function aimed(part: Part, { most }: Stage, time: number) {
  const round = (value: number) => Math.round(value * 100) / 100;
  /** Positions are shares of the way that a view can go. */
  const position = (start: number, size: number) =>
    size < 1 ? round((start / (1 - size)) * 100) : 50;
  const x = round(across("screen", position(part.x, part.width)));
  const y = position(part.y, part.height);
  return {
    zoom: round((100 * most.width) / part.width),
    points: [{ time, x, y }],
  };
}
