import type { Moves } from "./moves";
import { PROJECT_LIMITS } from "./project-limits";
import { movedResults } from "./rearrange";
import {
  revise,
  type Bleep,
  type Broll,
  type Chapter,
  type Clip,
  type ClipSound,
  type ClipWords,
  type CropKeyframe,
  type Cue,
  type Project,
  type SpeakerInfo,
  type SplitKeyframe,
  type Scene,
  type TextOverlay,
  type VisualSettings,
} from "./types";

/** A project before an edit, and the clip that was selected at the time. */
export type HistoryEntry = {
  project: Project;
  selectedId: string | null;
  /** Its videos, if they are others than those of the state next to it. */
  source?: {
    media: Blob;
    /** Where everything goes on the way there. */
    moves: Moves;
  };
};

/** The same list with what has been added to another one since. */
const withNew = <T extends { id: string }>(own?: T[], others: T[] = []) => {
  const added = others.filter(({ id }) => !own?.some((one) => one.id === id));
  return added.length ? [...(own ?? []), ...added] : own;
};
/**
 * The project that undo or redo leads to. What is known about its source is
 * never undone, and neither is anything that AI has found.
 */
export function stepTo(
  { project, source }: HistoryEntry,
  here: Project,
): Project {
  const { script } = here;
  if (source) {
    const since = movedResults(here, source.moves);
    return revise(project, {
      analyses: withNew(project.analyses, since.analyses),
      translations: withNew(project.translations, since.translations)?.slice(
        -PROJECT_LIMITS.translationRuns,
      ),
      script,
    });
  }
  const { fileName, duration, parts, demo, waveform } = here;
  const { voiceOver, separateSound } = here;
  const { analyses, translations, width, height } = here;
  return revise(project, {
    // Those of a recording belong to its cover art, which is an edit.
    ...(!here.audioOnly && { width, height }),
    ...{ fileName, duration, parts, demo, waveform },
    ...((voiceOver || project.voiceOver) && { voiceOver }),
    ...((separateSound || project.separateSound) && { separateSound }),
    ...{ analyses, translations, script },
  });
}

/** Videos that undo can bring back take up room for as long as that. */
const KEPT_BYTES = 2 * 1024 ** 3;
/** Steps back, without those that would need too many other videos. */
export function withinReach(history: readonly HistoryEntry[]): HistoryEntry[] {
  let [count, bytes] = [0, 0];
  const last = history.findLastIndex(({ source }) => {
    if (!source) return false;
    bytes += source.media.size;
    // The latest change can always be taken back.
    return ++count > 1 && bytes > KEPT_BYTES;
  });
  return history.slice(last + 1);
}

const hasClip = (project: Project, id: string | null): id is string =>
  project.clips.some((clip) => clip.id === id);

/** The clip to select when undo or redo leads from one state to another. */
export function selectionAfter(
  from: HistoryEntry,
  to: HistoryEntry,
  time: number,
): string | null {
  const remembered = hasClip(to.project, to.selectedId) ? to.selectedId : null;
  // A clip that comes back is what this step was about.
  if (remembered && !hasClip(from.project, remembered)) return remembered;
  if (hasClip(to.project, from.selectedId)) return from.selectedId;
  const { clips } = to.project;
  return (
    remembered ??
    (clips.find((clip) => time >= clip.start && time <= clip.end) ?? clips[0])
      ?.id ??
    null
  );
}

/** Edits closer together than this can belong to one drag or typing burst. */
export const EDIT_BURST_MS = 800;

/** Settings changed by dragging, typing or picking a color. */
const CONTINUOUS_STYLE: ReadonlySet<string> = new Set<keyof VisualSettings>([
  "accent",
  "backgroundColor",
  "behindColor",
  "behindStrength",
  "bleepList",
  "brightness",
  "captionColor",
  "captionOutline",
  "captionPosition",
  "captionSecondColor",
  "captionSecondSize",
  "captionWordLimit",
  "cardPosition",
  "cardSize",
  "contrast",
  "cropX",
  "cropY",
  "cropZoom",
  "fontSize",
  "handle",
  "musicDucking",
  "musicStart",
  "musicVolume",
  "headlinePosition",
  "headlineSize",
  "logoOpacity",
  "logoSize",
  "saturation",
  "soundVolume",
  "splitCornerSize",
  "splitShape",
  "splitShape2",
  "splitX",
  "splitX2",
  "splitZoom",
  "splitZoom2",
  "splitY",
  "splitY2",
  "vignette",
  "volume",
  "waveColor",
  "wavePosition",
  "waveSize",
]);
const CONTINUOUS_CLIP: ReadonlySet<string> = new Set<keyof Clip>([
  "end",
  "headline",
  "post",
  "speed",
  "start",
  "title",
]);
const CONTINUOUS_CUE: ReadonlySet<string> = new Set<keyof Cue>([
  "end",
  "start",
  "text",
  "translated",
]);
const CONTINUOUS_BROLL: ReadonlySet<string> = new Set<keyof Broll>([
  "end",
  "film",
  "x",
  "y",
]);

const CONTINUOUS_BLEEP: ReadonlySet<string> = new Set<keyof Bleep>([
  "end",
  "of",
  "start",
]);
const CONTINUOUS_CHAPTER: ReadonlySet<string> = new Set<keyof Chapter>([
  "title",
]);
const CONTINUOUS_SOUND: ReadonlySet<string> = new Set<keyof ClipSound>([
  "seconds",
  "time",
  "volume",
]);
const CONTINUOUS_TEXT: ReadonlySet<string> = new Set<keyof TextOverlay>([
  "angle",
  "color",
  "end",
  "size",
  "text",
  "x",
  "y",
]);

function changedKeys<T extends object>(before: T, after: T): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((key) => {
    const a = before[key as keyof T],
      b = after[key as keyof T];
    // An empty list and a missing one mean the same to these comparisons.
    return a !== b && !(isEmptyList(a) && isEmptyList(b));
  });
}
const isEmptyList = (value: unknown) =>
  value === undefined || (Array.isArray(value) && !value.length);

/** The one entry that differs, or undefined when more than that changed. */
function onlyChange<T extends { id: string }>(
  before: readonly T[],
  after: readonly T[],
): { before: T; after: T } | undefined {
  if (before.length !== after.length) return;
  let found: { before: T; after: T } | undefined;
  for (let i = 0; i < after.length; i++) {
    if (before[i] === after[i]) continue;
    if (found || before[i].id !== after[i].id) return;
    found = { before: before[i], after: after[i] };
  }
  return found;
}

/**
 * Moving the focus at one moment adds a point there, then keeps editing it.
 * Where the crop stands still, all points of that stretch move together.
 */
function focusPointEdit(
  before: readonly CropKeyframe[] = [],
  after: readonly CropKeyframe[] = [],
): string | null {
  const was = new Map(before.map((point) => [point.time, point]));
  const edited = after.filter(({ time, x, y }) => {
    const old = was.get(time);
    return old?.x !== x || old.y !== y;
  });
  const [first] = edited;
  const kept = after.filter(({ time }) => was.has(time)).length;
  if (!first || kept < before.length) return null;
  const from = was.get(first.time);
  const together = edited.every(({ time, x, y }) => {
    const old = was.get(time);
    return (
      x === first.x && y === first.y && old?.x === from?.x && old?.y === from?.y
    );
  });
  if (edited.length > 1 && !(from && together)) return null;
  return `focus@${edited.map(({ time }) => time).join()}`;
}

/** The same for one half of a split screen. A new point always has both. */
function splitPointEdit(
  before: readonly SplitKeyframe[] = [],
  after: readonly SplitKeyframe[] = [],
): string | null {
  const edits = [0, 1].flatMap((view) => {
    const [was, is] = [before, after].map((track) =>
      track.flatMap(({ time, parts }) => {
        const part = parts[view];
        return part ? [{ time, x: part.x, y: part.y }] : [];
      }),
    );
    const same = JSON.stringify(was) === JSON.stringify(is);
    return same ? [] : [focusPointEdit(was, is)];
  });
  return new Set(edits).size === 1 ? edits[0] : null;
}

/** Aiming the view that one scene is about, or changing how close it is. */
function sceneEdit(
  before: readonly Scene[] = [],
  after: readonly Scene[] = [],
): string | null {
  if (before.length !== after.length) return null;
  const edited = after.flatMap((scene, index) => {
    const was = before[index];
    const keys = changedKeys(was, scene);
    return keys.length ? [{ was, scene, keys }] : [];
  });
  if (edited.length !== 1) return null;
  const [{ was, scene, keys }] = edited;
  if (keys.some((key) => ["time", "only", "closer"].includes(key))) return null;
  // Zooming keeps what it is aimed at.
  if (keys.includes("zoom")) return `scene@${scene.time}:zoom`;
  const [from, to] = [was, scene].map(({ points = [] }) => points);
  const single = from.length < 2 && to.length === 1;
  const aim = single ? "aim" : focusPointEdit(from, to);
  return aim && `scene@${scene.time}:${aim}`;
}

type Settings = readonly (keyof VisualSettings)[];
const SPLIT_AIMS: Settings = [
  "splitKeyframes",
  "splitScenes",
  "splitX",
  "splitX2",
  "splitY",
  "splitY2",
];
/** Settings that others take along, which is no edit of its own. */
const TAKEN_ALONG: [by: keyof VisualSettings, Settings][] = [
  // Zooming keeps what the picture is aimed at.
  [
    "cropZoom",
    ["cropKeyframes", "cropScenes", "cropX", "cropY", ...SPLIT_AIMS],
  ],
  ["splitZoom", ["splitX", "splitY"]],
  ["splitZoom2", ["splitX2", "splitY2"]],
  // So does moving the line between two views. Only one of them has a shape.
  ["splitShape", ["splitShape2", ...SPLIT_AIMS]],
  ["splitShape2", ["splitShape", ...SPLIT_AIMS]],
  // The first step also keeps the size that a card has by itself.
  ["cardPosition", ["cardSize"]],
];

function styleSignature(
  before: Partial<VisualSettings>,
  after: Partial<VisualSettings>,
  changed: string[],
): string | null {
  const along = TAKEN_ALONG.flatMap(([by, settings]): readonly string[] =>
    changed.includes(by) ? settings : [],
  );
  const keys = changed.filter((key) => !along.includes(key));
  const names = keys.map((key) =>
    key === "cropKeyframes"
      ? focusPointEdit(before.cropKeyframes, after.cropKeyframes)
      : key === "splitKeyframes"
        ? splitPointEdit(before.splitKeyframes, after.splitKeyframes)
        : key === "splitScenes" || key === "cropScenes"
          ? sceneEdit(before[key], after[key])
          : CONTINUOUS_STYLE.has(key)
            ? key
            : null,
  );
  return names.length && names.every((name) => name !== null)
    ? names.sort().join()
    : null;
}

/** Typing the name of somebody who talks, or trying colors for them. */
function speakerEdit(
  before: readonly SpeakerInfo[] = [],
  after: readonly SpeakerInfo[] = [],
): string | null {
  const longer = before.length > after.length ? before : after;
  const edits = longer.flatMap((_, speaker) =>
    changedKeys(before[speaker] ?? {}, after[speaker] ?? {}).map(
      (field) => `speaker:${speaker}:${field}`,
    ),
  );
  return edits.length === 1 ? edits[0] : null;
}

/**
 * Moving the edges of what is left out. If a list has found the word, its first
 * step writes down where it is, and all the others only change that.
 */
function bleepEdit(
  before: readonly Bleep[] = [],
  after: readonly Bleep[] = [],
): string | null {
  const last = after.at(-1);
  const isFirst =
    last?.of &&
    after.length === before.length + 1 &&
    before.every((bleep, index) => bleep === after[index]);
  if (isFirst) return `bleep:${last.id}`;
  const entry = onlyChange(before, after);
  if (!entry) return null;
  return changedKeys(entry.before, entry.after).every((field) =>
    CONTINUOUS_BLEEP.has(field),
  )
    ? `bleep:${entry.after.id}`
    : null;
}

/** One entry of a list that changes little by little. */
function entrySignature<T extends { id: string }>(
  kind: string,
  before: readonly T[] = [],
  after: readonly T[] = [],
  continuous: ReadonlySet<string>,
): string | null {
  const entry = onlyChange(before, after);
  if (!entry) return null;
  const fields = changedKeys(entry.before, entry.after);
  return fields.length && fields.every((field) => continuous.has(field))
    ? `${kind}:${entry.after.id}:${fields.sort()}`
    : null;
}

/**
 * Names an edit that arrives in many tiny steps, such as one slider or one
 * caption's text, so undo can take back the whole gesture at once. Returns
 * null for edits that always deserve their own undo step.
 */
export function editSignature(before: Project, after: Project): string | null {
  const keys = changedKeys(before, after).filter((key) => key !== "updatedAt");
  const own = keys.filter((key) => key !== "clips" && key !== "cues");
  if (own.length) {
    if (keys.includes("cues")) return null;
    if (own.length === 1 && own[0] === "name") return "name";
    if (own.length === 1 && own[0] === "speakers")
      return speakerEdit(before.speakers, after.speakers);
    if (own.length === 1 && own[0] === "broll")
      return entrySignature(
        "broll",
        before.broll,
        after.broll,
        CONTINUOUS_BROLL,
      );
    if (own.length === 1 && own[0] === "bleeps")
      return bleepEdit(before.bleeps, after.bleeps);
    if (own.length === 1 && own[0] === "chapters")
      return entrySignature(
        "chapter",
        before.chapters,
        after.chapters,
        CONTINUOUS_CHAPTER,
      );
    // A project-wide style change also clears that setting from single clips.
    if (before.clips.length !== after.clips.length) return null;
    return styleSignature(before, after, own);
  }
  if (keys.length !== 1) return null;
  if (keys[0] === "cues")
    return entrySignature("cue", before.cues, after.cues, CONTINUOUS_CUE);
  const clip = onlyChange(before.clips, after.clips);
  if (!clip) return null;
  let fields = changedKeys(clip.before, clip.after);
  if (fields.length === 1 && fields[0] === "appearance") {
    const from = clip.before.appearance ?? {},
      to = clip.after.appearance ?? {};
    const style = styleSignature(from, to, changedKeys(from, to));
    return style && `clip:${clip.after.id}:${style}`;
  }
  if (fields.length === 1 && fields[0] === "texts")
    return entrySignature(
      "text",
      clip.before.texts,
      clip.after.texts,
      CONTINUOUS_TEXT,
    );
  if (fields.length === 1 && fields[0] === "sounds")
    return entrySignature(
      "sound",
      clip.before.sounds,
      clip.after.sounds,
      CONTINUOUS_SOUND,
    );
  if (fields.length === 1 && fields[0] === "translated")
    return wordsEdit(clip.before, clip.after);
  // What follows the clip's edges is a part of moving them.
  if (fields.includes("start") || fields.includes("end"))
    fields = fields.filter((field) => field !== "cuts" && field !== "texts");
  return fields.length && fields.every((field) => CONTINUOUS_CLIP.has(field))
    ? `clip:${clip.after.id}:${fields.sort()}`
    : null;
}

/** All that a clip says in a language, each under a name of its own. */
const wordsBy = ({ headline, texts, post }: ClipWords = {}) => ({
  headline,
  ...prefixed("text", texts),
  ...prefixed("post", post),
});
const prefixed = (prefix: string, words: object = {}) =>
  Object.fromEntries(
    Object.entries(words).map(([key, value]) => [`${prefix}:${key}`, value]),
  );
/** Typing into one of them, in one language. */
function wordsEdit(before: Clip, after: Clip): string | null {
  const [from, to]: Record<string, ClipWords | undefined>[] = [
    before.translated ?? {},
    after.translated ?? {},
  ];
  const [language, ...others] = changedKeys(from, to);
  if (others.length) return null;
  const fields = changedKeys(wordsBy(from[language]), wordsBy(to[language]));
  return fields.length === 1
    ? `clip:${after.id}:${language}:${fields[0]}`
    : null;
}

export type EditMark = { signature: string; at: number };
/** Whether this edit continues the previous one instead of starting anew. */
export function continuesEdit(
  previous: EditMark | null,
  signature: string | null,
  now: number,
): boolean {
  return (
    signature !== null &&
    previous?.signature === signature &&
    now - previous.at < EDIT_BURST_MS
  );
}
