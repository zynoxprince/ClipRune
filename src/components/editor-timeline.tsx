"use client";
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from "react";
import {
  AudioLines,
  ListVideo,
  LoaderCircle,
  Minus,
  MoveHorizontal,
  Plus,
  Scissors,
  Volume2,
  VolumeX,
} from "lucide-react";
import { projectForClip } from "@/lib/appearance";
import { dragHidden } from "@/lib/bleep-edits";
import type { Hidden } from "@/lib/bleep-times";
import {
  chapterAt,
  chaptersOf,
  moveChapter,
  nameOfChapter,
} from "@/lib/chapters";
import { canSplit } from "@/lib/clip-edits";
import { clipIn, shownLanguage } from "@/lib/clip-languages";
import { outputDuration, speedLabel, speedOf } from "@/lib/cuts";
import { beginAt, dragCutaway } from "@/lib/cutaways";
import { extentOf, soundName } from "@/lib/effect-sounds";
import type { OwnSound } from "@/lib/music-store";
import { filesIn } from "@/lib/parts";
import {
  moveScene,
  moveStretch,
  scenesOf,
  stretchesOf,
  type Stretch,
} from "@/lib/scenes";
import { FRAME_STEP } from "@/lib/shortcuts";
import {
  dragSound,
  soundBlocks,
  soundSpans,
  type SoundBlock,
} from "@/lib/sound-edits";
import { speakerColor, speakersIn } from "@/lib/speakers";
import {
  dragText,
  followEdges,
  rowsOf,
  seenIn,
  visibleTexts,
} from "@/lib/text-overlays";
import {
  clampView,
  clipEdge,
  clipView,
  followView,
  isWholeView,
  moveRange,
  rangesPath,
  revealClip,
  rulerTicks,
  snapStart,
  snapTargets,
  snapTime,
  waveformPath,
  zoomView,
  type TimelineView,
} from "@/lib/timeline";
import { formatTime } from "@/lib/transcript";
import { shotsOf } from "@/lib/transitions";
import {
  sourceWord,
  type Broll,
  type Chapter,
  type Clip,
  type ClipSound,
  type Project,
  type Scene,
  type TextOverlay,
} from "@/lib/types";
import { Thumb } from "./broll-panel";
import { SecondsField } from "./controls";
import { FilmStrip } from "./film-strip";
import { followPointer } from "./follow-pointer";
import { WhyNotHeard, type Hearing } from "./not-heard";
import type { WrittenTexts } from "./preview-handles";
import { useInView } from "./problem";
import { stretchName } from "./scene-controls";
import { useShortcutHint } from "./shortcut-keys";
import { bleepKey, bleepName } from "./use-bleeps";
import type { Listening } from "./use-listening";
import { describePreparation } from "./use-preparing";
import { useWheel, wheelZoom } from "./use-wheel";
import { useWidth } from "./use-width";
import styles from "./editor-timeline.module.css";

export type TimelineHandle = {
  zoomIn: () => void;
  zoomOut: () => void;
  toggleFit: () => void;
};
type ClipRange = { start: number; end: number };
type Edge = keyof ClipRange;

/** Vertical layout below the film: audio on top, captions underneath. */
const AUDIO = { center: 17, reach: 15 };
const CAPTIONS = { top: 34, height: 15 };
/** A line below a caption has the color of whoever says it. */
const SPEAKER_LINE = 3;
const PICTURE_HEIGHT = 51;
const ZOOM_STEP = 1.6;
/** How close, in pixels, a dragged edge jumps to a word or caption. */
const SNAP_PIXELS = 8;
/** More labels than this are too small to read and slow to draw. */
const MAX_LABELS = 160;
/** Narrower blocks can only be moved: their edges would cover them. */
const MIN_EDGES_WIDTH = 28;
/** Less of a word than fits in here says nothing. */
const MIN_WORD_WIDTH = 46;
/** Nobody sees less than that, and hours of a talk have thousands of cuts. */
const MIN_CUT_WIDTH = 0.5;
/** Texts at the same time have rows of their own, but not without an end. */
const MAX_TEXT_ROWS = 3;
/** The same for sounds. Most of them are over before the next one comes. */
const MAX_SOUND_ROWS = 2;
/** A letter or two of a title only look like a mistake. */
const MIN_TITLE_WIDTH = 24;

/** Shows what is dragged where it will be; null returns to what is saved. */
type Draft<T> = { onDraft: (items: T[] | null) => void };
/** What the timeline does with the pictures over the video. */
export type CutawayTools = Draft<Broll> & {
  /** Changes with every picture that has come or gone. */
  version: number;
  opened?: string;
  onOpen: (id: string) => void;
  /** Called once per finished drag. */
  onChange: (items: Broll[]) => void;
};
/** The same for the changes of what is seen, like a closer look. */
export type ViewTools = Draft<Scene> & {
  /** With the clip's own settings applied, and with a drag in progress. */
  project: Project;
  /** The change that is marked. */
  opened?: number;
  onOpen: (stretch: Stretch) => void;
  /** Called once per finished drag, with the change that was moved. */
  onChange: (scenes: Scene[], index: number) => void;
};

/** And for the sounds over the clip. */
export type SoundTrack = Draft<ClipSound> & {
  /** With the clip's own settings applied, and with a drag in progress. */
  project: Project;
  /** What somebody has added, to know how long each of these files is. */
  own?: readonly OwnSound[];
  opened?: string;
  /** Without an id, it is about those that come by themselves. */
  onOpen: (id?: string) => void;
  /** Called once per finished drag. */
  onChange: (items: ClipSound[]) => void;
};

/** What nobody gets to hear, over the sound that it covers. */
export type BleepTrack = {
  hidden: readonly Hidden[];
  /** Its key. */
  opened?: string;
  onOpen: (item: Hidden) => void;
  /** Called once per finished drag. */
  onChange: (item: Hidden, range: ClipRange) => void;
};
/** What the whole video is about from when on. */
export type ChapterTrack = {
  /** Lets somebody change what one of them is called. */
  onWrite: (id: string) => void;
  /** Called once per finished drag. */
  onChange: (chapters: Chapter[]) => void;
};

export function EditorTimeline({
  ref,
  project,
  selected,
  focusPoints,
  time,
  playing,
  now,
  seek,
  sourceUrl,
  busy,
  media,
  onSelect,
  onResize,
  onEdgeHere,
  onSplit,
  onVideos,
  cutaways,
  texts,
  views,
  sounds,
  bleeps,
  chapters: chapterTrack,
  listening,
  blocked = false,
}: {
  ref?: Ref<TimelineHandle>;
  project: Project;
  selected?: Clip;
  /** Moments where the selected clip's framing changes. */
  focusPoints?: readonly { time: number }[];
  time: number;
  playing: boolean;
  /** The exact playhead between updates of `time`. */
  now: () => number;
  seek: (time: number) => void;
  sourceUrl?: string;
  /** Something else needs the video, so its pictures have to wait. */
  busy: boolean;
  media?: Blob;
  onSelect: (clip: Clip) => void;
  /** Called once per finished drag. */
  onResize: (range: Partial<ClipRange>) => void;
  onEdgeHere: (edge: Edge) => void;
  onSplit: () => void;
  /** Absent without a source that others can be added to. */
  onVideos?: () => void;
  cutaways: CutawayTools;
  texts: WrittenTexts & Draft<TextOverlay>;
  /** Absent without a clip, and for the sample. */
  views?: ViewTools;
  sounds: SoundTrack;
  bleeps: BleepTrack;
  chapters: ChapterTrack;
  listening: Hearing;
  blocked?: boolean;
}) {
  const { accent, clips, cues, duration, parts, speakers } = project;
  const root = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const width = useWidth(track);
  const hint = useShortcutHint();
  const [view, setView] = useState<TimelineView>(() => {
    const whole = { start: 0, end: duration };
    return selected ? revealClip(whole, selected, duration) : whole;
  });
  /** Scrolled away from the playhead on purpose. */
  const [away, setAway] = useState(false);
  const [drag, setDrag] = useState<ClipRange | null>(null);
  /** What is left out in another place, until it is let go there. */
  const [movedBleep, setMovedBleep] = useState<
    (ClipRange & { key: string }) | null
  >(null);
  /** The same for where chapters begin. */
  const [movedChapters, setMovedChapters] = useState<Chapter[] | null>(null);
  const length = view.end - view.start;
  const whole = isWholeView(view, duration);
  const contains = (range: TimelineView, at: number) =>
    at >= range.start && at <= range.end;

  // Follow a newly selected clip or a moving playhead while rendering, so the
  // timeline never paints one frame at the old place.
  const [seen, setSeen] = useState({ clip: selected?.id, time });
  if (seen.clip !== selected?.id || seen.time !== time) {
    setSeen({ clip: selected?.id, time });
    let next = clampView(view, duration);
    if (selected && seen.clip !== selected.id)
      next = revealClip(next, selected, duration);
    const jumped = Math.abs(time - seen.time) > 1;
    if (contains(next, time)) setAway(false);
    else if (!away || jumped) next = followView(next, time, duration);
    setView(next);
  }
  function show(next: TimelineView) {
    const clamped = clampView(next, duration);
    setView(clamped);
    setAway(!contains(clamped, time));
  }
  /** Zoom around the playhead when it is visible, otherwise the middle. */
  const zoom = (factor: number) =>
    show(
      zoomView(
        view,
        factor,
        contains(view, time) ? time : (view.start + view.end) / 2,
        duration,
      ),
    );
  const toggleFit = () =>
    show(
      whole && selected
        ? clipView(selected, duration)
        : { start: 0, end: duration },
    );
  useImperativeHandle(ref, () => ({
    zoomIn: () => zoom(ZOOM_STEP),
    zoomOut: () => zoom(1 / ZOOM_STEP),
    toggleFit,
  }));

  const percent = (at: number) => ((at - view.start) / length) * 100;
  /** The moment under the pointer, never outside of what is visible. */
  const timeAt = (clientX: number) => {
    const box = track.current?.getBoundingClientRect();
    if (!box?.width) return view.start;
    const share = Math.max(0, Math.min(1, (clientX - box.left) / box.width));
    return view.start + share * length;
  };

  useWheel(root, (event) => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const middle = timeAt(event.clientX);
      show(zoomView(view, wheelZoom(event), middle, duration));
    } else if (
      event.shiftKey ||
      Math.abs(event.deltaX) > Math.abs(event.deltaY)
    ) {
      event.preventDefault();
      const moved =
        ((event.deltaX || event.deltaY) / Math.max(1, width)) * length;
      show({ start: view.start + moved, end: view.end + moved });
    }
  });

  // Ten updates a second look jerky when zoomed in, so the line moves itself.
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function move() {
      if (playhead.current)
        playhead.current.style.left = `${((now() - view.start) / length) * 100}%`;
      frame = requestAnimationFrame(move);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, now, view.start, length]);

  function scrub(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    seek(timeAt(event.clientX));
    followPointer(event, {
      threshold: 0,
      move: (pointer) => seek(timeAt(pointer.clientX)),
    });
  }
  function dragClip(
    event: ReactPointerEvent<HTMLElement>,
    clip: Clip,
    part: Edge | "whole",
  ) {
    event.stopPropagation();
    if (event.button !== 0) return;
    const grabbed =
      timeAt(event.clientX) - (part === "end" ? clip.end : clip.start);
    const targets = snapTargets(project, clip.id, time);
    const reach = (SNAP_PIXELS / Math.max(1, width)) * length;
    let range: ClipRange = { start: clip.start, end: clip.end };
    const place = (at: number, snap: boolean): ClipRange => {
      if (part !== "whole") {
        const target = snap ? snapTime(at, targets, reach) : at;
        return { ...range, [part]: clipEdge(clip, part, target, duration) };
      }
      const size = clip.end - clip.start;
      const to = snap ? snapStart(at, size, targets, reach) : at;
      return moveRange(clip, to, duration);
    };
    followPointer(event, {
      move: (pointer) => {
        range = place(timeAt(pointer.clientX) - grabbed, !pointer.altKey);
        setDrag(range);
        // Show the picture at the edge being moved: the last one that stays.
        seek(
          part === "end"
            ? Math.max(range.start, range.end - FRAME_STEP)
            : range.start,
        );
      },
      done: (dragged) => {
        setDrag(null);
        if (!dragged) seek(part === "end" ? clip.end : clip.start);
        else if (part !== "whole") onResize({ [part]: range[part] });
        else onResize(range);
      },
      cancel: () => {
        setDrag(null);
        seek(time);
      },
    });
  }
  /** Drags something that is seen for a while, or one of its edges. */
  function dragBlock<T>(
    event: ReactPointerEvent<HTMLElement>,
    part: Edge | "whole",
    {
      seen,
      targets = snapTargets(project, "", time),
      move,
      onDraft,
      onOpen,
      onChange,
    }: Draft<T> & {
      /** The part of it that can be grabbed. */
      seen: ClipRange;
      /** Moments to land on, unless it is all those of the project. */
      targets?: number[];
      /** All that are there, and where this one is after it has moved. */
      move: (to: number) => { items: T[]; range: ClipRange };
      onOpen: () => void;
      onChange: (items: T[]) => void;
    },
  ) {
    event.stopPropagation();
    if (event.button !== 0) return;
    const size = seen.end - seen.start;
    const grabbed =
      timeAt(event.clientX) - (part === "end" ? seen.end : seen.start);
    const reach = (SNAP_PIXELS / Math.max(1, width)) * length;
    let moved: T[] = [];
    followPointer(event, {
      move: (pointer) => {
        const at = timeAt(pointer.clientX) - grabbed;
        const to = pointer.altKey
          ? at
          : part === "whole"
            ? snapStart(at, size, targets, reach)
            : snapTime(at, targets, reach);
        const { items, range } = move(to);
        moved = items;
        onDraft(moved);
        // Show it, and what is said when it comes or goes.
        seek(
          part === "end"
            ? range.end - FRAME_STEP
            : Math.min(range.start + 0.25, range.end - FRAME_STEP),
        );
      },
      done: (dragged) => {
        onDraft(null);
        if (dragged) onChange(moved);
        else onOpen();
      },
      cancel: () => {
        onDraft(null);
        seek(time);
      },
    });
  }
  function dragPicture(
    event: ReactPointerEvent<HTMLElement>,
    item: Broll,
    part: Edge | "whole",
  ) {
    const items = project.broll ?? [];
    dragBlock(event, part, {
      ...cutaways,
      onOpen: () => cutaways.onOpen(item.id),
      seen: item,
      move: (to) => {
        const range = dragCutaway(items, item.id, part, to, duration);
        if (part !== "start") return placed(items, item, range);
        return placed(items, item, beginAt(item, range.start, selected));
      },
    });
  }
  function dragWords(
    event: ReactPointerEvent<HTMLElement>,
    item: TextOverlay,
    part: Edge | "whole",
    clip: Clip,
  ) {
    const items = clip.texts ?? [];
    dragBlock(event, part, {
      ...texts,
      onOpen: () => texts.onOpen(item.id),
      seen: seenIn(item, clip),
      targets: [
        ...snapTargets(project, "", time),
        ...items
          .filter(({ id }) => id !== item.id)
          .flatMap(({ start, end }) => [start, end]),
      ],
      move: (to) => placed(items, item, dragText(item, part, to, clip)),
    });
  }
  function dragSoundBlock(
    event: ReactPointerEvent<HTMLElement>,
    { item, ...block }: SoundBlock,
    part: "whole" | "end",
    clip: Clip,
  ) {
    const extent = extentOf(item.sound, sounds.own);
    const spans = soundSpans(clip);
    dragBlock(event, part, {
      ...sounds,
      onOpen: () => sounds.onOpen(item.id),
      // What counts is the moment of a sound, and not when it can be heard.
      seen: part === "end" ? block : { start: item.time, end: item.time },
      targets: [
        ...snapTargets(project, "", time),
        ...soundMoments(sounds.project, clip),
      ],
      move: (to) => {
        const next = dragSound(item, part, to, clip, extent);
        const { start, end } =
          part === "end"
            ? spans(next, extent)
            : { start: next.time, end: next.time + FRAME_STEP };
        return {
          items: (clip.sounds ?? []).map((other) =>
            other.id === item.id ? next : other,
          ),
          range: { start, end },
        };
      },
    });
  }
  /** Leaves something out at another time, or for longer. */
  function dragBleep(
    event: ReactPointerEvent<HTMLElement>,
    item: Hidden,
    part: Edge | "whole",
    clip: Clip,
  ) {
    dragBlock<ClipRange>(event, part, {
      seen: item,
      // Words have a little room around them. Only the playhead is worth more.
      targets: [time],
      onOpen: () => bleeps.onOpen(item),
      onDraft: (moved) =>
        setMovedBleep(moved && { key: bleepKey(item), ...moved[0] }),
      onChange: ([range]) => bleeps.onChange(item, range),
      move: (to) => {
        const range = dragHidden(item, part, to, clip);
        return { items: [range], range };
      },
    });
  }
  /** Lets a chapter begin at another moment. */
  function dragBeginning(
    event: ReactPointerEvent<HTMLElement>,
    { id, ...seen }: ClipRange & { id: string },
  ) {
    dragBlock<Chapter>(event, "start", {
      seen,
      onDraft: setMovedChapters,
      onOpen: () => seek(seen.start),
      onChange: chapterTrack.onChange,
      move: (to) => {
        const items = moveChapter(project, id, to);
        const start = items.find((chapter) => chapter.id === id)?.time ?? to;
        return { items, range: { start, end: seen.end } };
      },
    });
  }
  /**
   * Lets views change at another moment. What is seen in between stays as long
   * as it is when all of it is dragged.
   */
  function dragView(
    event: ReactPointerEvent<HTMLElement>,
    stretch: Stretch,
    part: Edge | "whole",
    clip: Clip,
    { project, ...tools }: ViewTools,
  ) {
    const scenes = scenesOf(project) ?? [];
    const next = (stretch.index ?? -1) + 1;
    const index = part === "end" ? next : stretch.index!;
    const change = part === "whole" ? moveStretch : moveScene;
    const moves = stretch.start > clip.start && stretch.end < clip.end;
    const onOpen = () => tools.onOpen(stretch);
    if (part === "whole" && !moves) {
      event.stopPropagation();
      return followPointer(event, { move: () => undefined, done: onOpen });
    }
    dragBlock(event, part, {
      onDraft: tools.onDraft,
      onOpen,
      onChange: (items) => tools.onChange(items, index),
      seen: stretch,
      move: (to) => {
        const items = change(scenes, index, to, clip);
        return {
          items,
          range: {
            start: part === "end" ? stretch.start : items[index].time,
            end: Math.min(clip.end, items[next]?.time ?? clip.end),
          },
        };
      },
    });
  }
  function nudge(event: ReactKeyboardEvent, clip: Clip, edge: Edge) {
    const step =
      { ArrowLeft: -0.1, ArrowRight: 0.1, PageDown: -1, PageUp: 1 }[
        event.key
      ] ?? 0;
    if (!step) return;
    event.preventDefault();
    const amount = event.shiftKey ? step * 10 : step;
    const next = clipEdge(clip, edge, clip[edge] + amount, duration);
    onResize({ [edge]: next });
    seek(next);
  }
  function pan(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    const strip = event.currentTarget.getBoundingClientRect();
    const at = (clientX: number) =>
      ((clientX - strip.left) / strip.width) * duration;
    const middle = (view.start + view.end) / 2;
    const pressed = at(event.clientX);
    // Grab the visible part where it is, or bring it to the pointer.
    const offset = contains(view, pressed) ? pressed - middle : 0;
    const center = (clientX: number) => {
      const from = at(clientX) - offset - length / 2;
      show({ start: from, end: from + length });
    };
    center(event.clientX);
    followPointer(event, {
      threshold: 0,
      move: (pointer) => center(pointer.clientX),
    });
  }

  const captions = useMemo(
    () => rangesPath(cues, CAPTIONS.top, CAPTIONS.height),
    [cues],
  );
  const turns = useMemo(() => {
    const talking = speakersIn(cues);
    // Whoever is alone needs no color to be told apart.
    if (talking.length < 2) return [];
    return talking.map((speaker) => ({
      speaker,
      color: speakerColor({ accent, speakers }, speaker),
      path: rangesPath(
        cues.filter((cue) => cue.speaker === speaker),
        CAPTIONS.top + CAPTIONS.height - SPEAKER_LINE,
        SPEAKER_LINE,
      ),
    }));
  }, [accent, cues, speakers]);
  const waveform = useMemo(
    () =>
      project.waveform
        ? waveformPath(project.waveform, AUDIO.center, AUDIO.reach)
        : "",
    [project.waveform],
  );
  const labels = useMemo(() => {
    const visible = cues.filter(
      (cue) => cue.end > view.start && cue.start < view.end,
    );
    if (visible.length > MAX_LABELS) return [];
    return visible.filter(
      (cue) => ((cue.end - cue.start) / length) * width > 34,
    );
  }, [cues, view.start, view.end, length, width]);
  const files = useMemo(
    () => filesIn({ clips, duration, parts }),
    [clips, duration, parts],
  );
  const ticks = useMemo(() => rulerTicks(view, width), [view, width]);
  const chapters = movedChapters ?? chaptersOf(project);
  const currentChapter = chapterAt(chapters, time);
  const filmed = project.demo || (!!sourceUrl && !project.audioOnly);
  // The rows of what is saved, so none of them jumps while one is dragged. As
  // many as any clip needs, so choosing another one never moves the preview.
  const rows = useMemo(() => {
    const clips = new Map(
      project.clips.map((clip) => [clip.id, rowsOf(visibleTexts(clip))]),
    );
    const most = Math.max(0, ...[...clips.values()].map(({ count }) => count));
    return { clips, count: Math.min(most, MAX_TEXT_ROWS) };
  }, [project.clips]);
  // The same for what is seen when, which has one row.
  const hasViews = project.clips.some(
    (clip) => scenesOf(projectForClip(project, clip))?.length,
  );
  // And for sounds, whether somebody has put them there or not.
  const { own } = sounds;
  const soundRows = useMemo(() => {
    const styled = project.clips.map((clip) => projectForClip(project, clip));
    const count = Math.max(
      Number(styled.some(({ soundFor }) => soundFor?.length)),
      ...project.clips.map((clip) => rowsOf(soundBlocks(clip, own)).count),
    );
    const index = project.clips.findIndex(({ id }) => id === selected?.id);
    const { rows } = rowsOf(
      index < 0 ? [] : soundBlocks(project.clips[index], own, styled[index]),
    );
    return { rows, count: Math.min(count, MAX_SOUND_ROWS) };
  }, [project, own, selected?.id]);
  const shown = selected && {
    ...selected,
    ...drag,
    ...(drag && {
      texts: followEdges(selected.texts, selected, { ...selected, ...drag }),
    }),
  };
  /** What its texts say in the language in which it is seen. */
  const said = new Map(
    shown &&
      clipIn(shown, shownLanguage(project, shown)).texts?.map(
        ({ id, text }) => [id, text.trim()],
      ),
  );
  const inView = ({ start, end }: ClipRange) =>
    end > view.start && start < view.end;
  /** Position of a time range, cut off at the edges of the view. */
  const place = (range: ClipRange) => {
    const left = Math.max(0, percent(range.start));
    return {
      left: `${left}%`,
      width: `${Math.min(100, percent(range.end)) - left}%`,
    };
  };

  const isNarrow = ({ start, end }: ClipRange, least = MIN_EDGES_WIDTH) =>
    ((end - start) / length) * width < least;

  return (
    <section
      ref={root}
      className={`${styles.timeline} ${filmed ? styles.filmed : ""}`}
      style={
        {
          "--rows": rows.count + Number(hasViews) + soundRows.count,
        } as CSSProperties
      }
      aria-label="Timeline"
    >
      <div className={styles.toolbar}>
        {shown ? (
          <div className={styles.trim}>
            <label>
              In
              <SecondsField
                key={selected.id}
                label="Clip start seconds"
                value={shown.start}
                min={0}
                max={shown.end - 0.1}
                valid={(next) => next >= 0 && next < shown.end}
                onChange={(start) => onResize({ start })}
              />
            </label>
            <button
              className="text-link"
              title={hint("Start the clip at the playhead", "set-in")}
              onClick={() => onEdgeHere("start")}
            >
              Set in
            </button>
            <span className={styles.length}>
              {formatTime(outputDuration(shown), true)}
              {speedOf(shown) !== 1 && ` · ${speedLabel(speedOf(shown))}`}
            </span>
            <button
              className="text-link"
              title={hint("End the clip at the playhead", "set-out")}
              onClick={() => onEdgeHere("end")}
            >
              Set out
            </button>
            <label>
              Out
              <SecondsField
                key={selected.id}
                label="Clip end seconds"
                value={shown.end}
                min={shown.start + 0.1}
                max={duration}
                valid={(next) => next > shown.start && next <= duration}
                onChange={(end) => onResize({ end })}
              />
            </label>
            <button
              className={styles.tool}
              disabled={!canSplit(selected, time)}
              title={hint("Split the clip at the playhead", "split")}
              onClick={onSplit}
            >
              <Scissors size={14} aria-hidden="true" /> Split
            </button>
          </div>
        ) : (
          <p className={styles.note}>
            Select or create a clip to trim it here.
          </p>
        )}
        <div className={styles.zoom}>
          {onVideos && (
            <button
              className={`${styles.tool} ${styles.videos}`}
              title={`Add ${sourceWord(project)}s to this project, or change their order`}
              onClick={onVideos}
            >
              <ListVideo size={14} aria-hidden="true" /> Add{" "}
              {sourceWord(project)}s
            </button>
          )}
          {media && !project.waveform && (
            <WaveformButton listening={listening} blocked={blocked} />
          )}
          <div className={styles.scale}>
            <button
              className="icon-button"
              aria-label="Zoom timeline out"
              title={hint("Zoom out", "zoom-out")}
              disabled={whole}
              onClick={() => zoom(1 / ZOOM_STEP)}
            >
              <Minus size={15} />
            </button>
            <button
              className="icon-button"
              aria-label="Zoom timeline in"
              title={hint("Zoom in", "zoom-in")}
              onClick={() => zoom(ZOOM_STEP)}
            >
              <Plus size={15} />
            </button>
            <button
              className={styles.tool}
              disabled={whole && !selected}
              title={hint(
                `Switch between the clip and the ${sourceWord(project)}`,
                "zoom-clip",
              )}
              onClick={toggleFit}
            >
              <MoveHorizontal size={14} aria-hidden="true" />
              {whole ? "Fit clip" : `Whole ${sourceWord(project)}`}
            </button>
          </div>
        </div>
        {media && !project.waveform && <SoundNews listening={listening} />}
      </div>
      {/* All of this is in the list of chapters, too, for every keyboard. */}
      {!!chapters.length && (
        <div className={styles.chapters} aria-hidden="true">
          {chapters
            .map(({ id, time: start, title }, index) => ({
              id,
              start,
              end: chapters[index + 1]?.time ?? duration,
              name: nameOfChapter(title, index),
              index,
            }))
            .filter(inView)
            .map(({ index, name, ...chapter }) => (
              <div
                key={chapter.id}
                className={`${styles.block} ${styles.chapter} ${index === currentChapter ? styles.now : ""} ${isNarrow(chapter) ? styles.narrow : ""}`}
                style={place(chapter)}
                title={`${name}: click to go there, double-click to change its title`}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  followPointer(event, {
                    move: () => undefined,
                    done: () => seek(chapter.start),
                  });
                }}
                onDoubleClick={() => chapterTrack.onWrite(chapter.id)}
              >
                {!isNarrow(chapter, MIN_TITLE_WIDTH) && (
                  <span dir="auto">{name}</span>
                )}
                {/* The first one always begins with the video. */}
                {index > 0 && chapter.start >= view.start && (
                  <i
                    data-edge="start"
                    title={`Drag to where “${name}” begins`}
                    onPointerDown={(event) => dragBeginning(event, chapter)}
                  />
                )}
              </div>
            ))}
        </div>
      )}
      <div className={styles.ruler} aria-hidden="true" onPointerDown={scrub}>
        {ticks.times.map((at) => (
          <span key={at} style={{ left: `${percent(at)}%` }}>
            {formatTime(at, ticks.step < 1)}
          </span>
        ))}
      </div>
      <div ref={track} className={styles.track} onPointerDown={scrub}>
        {filmed && (
          <FilmStrip
            project={project}
            sourceUrl={sourceUrl}
            view={view}
            track={track}
            paused={playing || busy}
          />
        )}
        <div className={styles.picture} aria-hidden="true">
          <svg
            viewBox={`${view.start} 0 ${length} ${PICTURE_HEIGHT}`}
            preserveAspectRatio="none"
          >
            {waveform && <path d={waveform} className="audio-peaks" />}
            <path d={captions} className="caption-regions" />
            {turns.map(({ speaker, color, path }) => (
              <path key={speaker} d={path} fill={color} />
            ))}
          </svg>
          {files.filter(inView).map((file) => (
            <div
              key={file.start}
              className={`${styles.file} ${file.start > view.start ? styles.begins : ""}`}
              style={place(file)}
            >
              {file.name && <span>{file.name}</span>}
            </div>
          ))}
          {labels.map((cue) => (
            <span key={cue.id} className={styles.cue} style={place(cue)}>
              {cue.text}
            </span>
          ))}
          {shown?.cuts
            ?.filter((cut) => inView(cut) && !isNarrow(cut, MIN_CUT_WIDTH))
            .map((cut) => (
              <i key={cut.start} className={styles.cut} style={place(cut)} />
            ))}
          {selected &&
            bleeps.hidden
              .map((item) => ({ item, key: bleepKey(item) }))
              .map(({ item, key }) => ({
                ...{ item, key },
                heard: movedBleep?.key === key ? movedBleep : item,
              }))
              .filter(({ heard }) => inView(heard))
              .map(({ item, key, heard }, index) => (
                <div
                  key={`${key} ${index}`}
                  className={`${styles.block} ${styles.bleep} ${bleeps.opened === key ? styles.opened : ""} ${isNarrow(heard) ? styles.narrow : ""}`}
                  style={place(heard)}
                  title={`${item.text ? `“${bleepName(item)}”` : "This moment"} is bleeped: drag to move, click to change`}
                  onPointerDown={(event) =>
                    dragBleep(event, item, "whole", selected)
                  }
                >
                  {isNarrow(heard, MIN_WORD_WIDTH) ? (
                    <VolumeX size={11} />
                  ) : (
                    <span dir="auto">{bleepName(item)}</span>
                  )}
                  {(["start", "end"] as const).map((edge) => (
                    <i
                      key={edge}
                      data-edge={edge}
                      onPointerDown={(event) =>
                        dragBleep(event, item, edge, selected)
                      }
                    />
                  ))}
                </div>
              ))}
          {focusPoints
            ?.filter((point) => contains(view, point.time))
            .map((point) => (
              <i
                key={point.time}
                className={styles.focus}
                style={{ left: `${percent(point.time)}%` }}
              />
            ))}
          {project.clips
            .filter((clip) => clip.id !== selected?.id && inView(clip))
            .map((clip) => (
              <div
                key={clip.id}
                className={styles.clip}
                style={place(clip)}
                title={clip.title}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => onSelect(clip)}
              >
                {clip.title}
              </div>
            ))}
          {project.broll?.filter(inView).map((item) => (
            <div
              key={item.id}
              className={`${styles.block} ${styles.cutaway} ${cutaways.opened === item.id ? styles.opened : ""} ${isNarrow(item) ? styles.narrow : ""}`}
              style={place(item)}
              title={`${item.prompt || "Picture"}: drag to move, click to change`}
              onPointerDown={(event) => dragPicture(event, item, "whole")}
            >
              <Thumb
                id={item.id}
                version={cutaways.version}
                isFilm={!!item.film}
              />
              <span>{item.prompt}</span>
              {!!item.film?.volume && <Volume2 size={12} />}
              {(["start", "end"] as const).map((edge) => (
                <i
                  key={edge}
                  data-edge={edge}
                  onPointerDown={(event) => dragPicture(event, item, edge)}
                />
              ))}
            </div>
          ))}
        </div>
        {shown && inView(shown) && (
          <div className={styles.selection} style={place(shown)}>
            <div
              className={styles.grip}
              aria-hidden="true"
              title="Drag to move the clip"
              onPointerDown={(event) => dragClip(event, selected, "whole")}
            >
              {shown.title}
            </div>
            {(["start", "end"] as const).map(
              (edge) =>
                contains(view, shown[edge]) && (
                  <div
                    key={edge}
                    role="slider"
                    tabIndex={0}
                    aria-label={`Trim clip ${edge}`}
                    aria-valuemin={edge === "start" ? 0 : selected.start}
                    aria-valuemax={edge === "start" ? selected.end : duration}
                    aria-valuenow={shown[edge]}
                    aria-valuetext={formatTime(shown[edge], true)}
                    className={`${styles.handle} ${styles[edge]}`}
                    onPointerDown={(event) => dragClip(event, selected, edge)}
                    onKeyDown={(event) => nudge(event, selected, edge)}
                  />
                ),
            )}
          </div>
        )}
        {selected && shown && (
          <div className={styles.texts} aria-hidden="true">
            {hasViews &&
              views &&
              stretchesOf(scenesOf(views.project), shown)
                .filter(inView)
                .map((stretch) => (
                  <ViewBlock
                    key={stretch.index ?? "first"}
                    stretch={stretch}
                    name={stretchName(views.project, stretch)}
                    clip={shown}
                    marked={
                      stretch.index !== undefined &&
                      stretch.index === views.opened
                    }
                    narrow={isNarrow(stretch)}
                    style={
                      {
                        ...place(stretch),
                        "--row": rows.count,
                      } as CSSProperties
                    }
                    onDrag={(event, part) =>
                      dragView(event, stretch, part, selected, views)
                    }
                  />
                ))}
            {soundRows.count > 0 &&
              soundBlocks(shown, own, sounds.project)
                .filter(inView)
                .map((block) => (
                  <SoundMark
                    key={block.id}
                    block={block}
                    lead={extentOf(block.item.sound, own).lead}
                    opened={sounds.opened === block.id}
                    narrow={isNarrow(block)}
                    style={
                      {
                        ...place(block),
                        "--row":
                          rows.count +
                          Number(hasViews) +
                          Math.min(
                            soundRows.rows.get(block.id) ?? 0,
                            soundRows.count - 1,
                          ),
                      } as CSSProperties
                    }
                    onOpen={() => sounds.onOpen()}
                    onDrag={(event, part) =>
                      dragSoundBlock(event, block, part, selected)
                    }
                  />
                ))}
            {visibleTexts(shown)
              .map((item) => ({ item, seen: seenIn(item, shown) }))
              .filter(({ seen }) => inView(seen))
              .map(({ item, seen }) => (
                <div
                  key={item.id}
                  className={`${styles.block} ${styles.words} ${texts.opened === item.id ? styles.opened : ""} ${isNarrow(seen) ? styles.narrow : ""}`}
                  style={
                    {
                      ...place(seen),
                      "--row": Math.min(
                        rows.clips.get(selected.id)?.rows.get(item.id) ?? 0,
                        MAX_TEXT_ROWS - 1,
                      ),
                    } as CSSProperties
                  }
                  title={`${said.get(item.id) || "No words yet"}: drag to move, click to change`}
                  onPointerDown={(event) =>
                    dragWords(event, item, "whole", selected)
                  }
                  onDoubleClick={() => texts.onWrite(item.id)}
                >
                  <span dir="auto">{said.get(item.id)}</span>
                  {(["start", "end"] as const).map((edge) => (
                    <i
                      key={edge}
                      data-edge={edge}
                      onPointerDown={(event) =>
                        dragWords(event, item, edge, selected)
                      }
                    />
                  ))}
                </div>
              ))}
          </div>
        )}
        <input
          type="range"
          aria-label="Video playhead"
          aria-valuetext={formatTime(time, true)}
          min={0}
          max={duration}
          step={0.05}
          value={Math.min(time, duration)}
          onChange={(event) => seek(Number(event.target.value))}
        />
        {contains(view, time) && (
          <div
            ref={playhead}
            className={styles.playhead}
            style={{ left: `${percent(time)}%` }}
          />
        )}
      </div>
      <div className={styles.footer}>
        {whole ? (
          <p className={styles.note}>
            {waveform && "Relative audio level · captions below"}
            <span>
              {selected
                ? "Drag a clip’s edges to trim it"
                : "Click anywhere to move the playhead"}
            </span>
          </p>
        ) : (
          <div
            className={styles.overview}
            aria-hidden="true"
            onPointerDown={pan}
          >
            {project.clips.map((clip) => (
              <i
                key={clip.id}
                className={clip.id === selected?.id ? styles.current : ""}
                style={{
                  left: `${(clip.start / duration) * 100}%`,
                  width: `${((clip.end - clip.start) / duration) * 100}%`,
                }}
              />
            ))}
            <b style={{ left: `${(time / duration) * 100}%` }} />
            <span
              style={{
                left: `${(view.start / duration) * 100}%`,
                width: `${(length / duration) * 100}%`,
              }}
            />
          </div>
        )}
      </div>
    </section>
  );
}

/** What a clip shows of a split screen for a while. */
function ViewBlock({
  stretch: { start, end, only },
  name,
  clip,
  marked,
  narrow,
  style,
  onDrag,
}: {
  stretch: Stretch;
  name: string;
  clip: ClipRange;
  marked: boolean;
  narrow: boolean;
  style: CSSProperties;
  onDrag: (event: ReactPointerEvent<HTMLElement>, part: Edge | "whole") => void;
}) {
  // Where the clip itself begins or ends, there is nothing to change.
  const fixed = { start: start <= clip.start, end: end >= clip.end };
  const moves = !fixed.start && !fixed.end;
  return (
    <div
      className={`${styles.block} ${styles.view} ${only === undefined ? styles.both : ""} ${marked ? styles.opened : ""} ${narrow ? styles.narrow : ""} ${moves ? "" : styles.fixed}`}
      style={style}
      title={`${name}: ${moves ? "drag to move, " : ""}click to change`}
      onPointerDown={(event) => onDrag(event, "whole")}
    >
      <span>{name}</span>
      {/* Both stay there, or a drag would end where one is not needed. */}
      {(["start", "end"] as const).map((edge) => (
        <i
          key={edge}
          data-edge={edge}
          data-fixed={fixed[edge] || undefined}
          onPointerDown={(event) => onDrag(event, edge)}
        />
      ))}
    </div>
  );
}

/** A sound over the clip, from when to when it is heard. */
function SoundMark({
  block: { item, start, end, byItself },
  lead,
  opened,
  narrow,
  style,
  onOpen,
  onDrag,
}: {
  block: SoundBlock;
  /** Seconds before its moment, which is marked then. */
  lead: number;
  opened: boolean;
  narrow: boolean;
  style: CSSProperties;
  /** Goes to where sounds are switched on that come by themselves. */
  onOpen: () => void;
  onDrag: (
    event: ReactPointerEvent<HTMLElement>,
    part: "whole" | "end",
  ) => void;
}) {
  const name = soundName(item.sound);
  const peak = `${((item.time - start) / (end - start)) * 100}%`;
  return (
    <div
      className={`${styles.block} ${styles.sound} ${byItself ? styles.byItself : ""} ${lead ? styles.peaks : ""} ${opened ? styles.opened : ""} ${narrow ? styles.narrow : ""}`}
      style={{ ...style, "--peak": peak } as CSSProperties}
      title={
        byItself
          ? `${name}, by itself: click to change`
          : `${name}: drag to move, click to change`
      }
      onPointerDown={(event) => {
        if (!byItself) return onDrag(event, "whole");
        event.stopPropagation();
        followPointer(event, { move: () => undefined, done: onOpen });
      }}
    >
      {/* Most sounds are too short for their names, and a letter says little. */}
      {narrow ? <Volume2 size={11} /> : <span>{name}</span>}
      {!byItself && (
        <i data-edge="end" onPointerDown={(event) => onDrag(event, "end")} />
      )}
    </div>
  );
}
/** Where something happens in the picture that a sound could be for. */
const soundMoments = (project: Project, clip: Clip) => [
  ...shotsOf(clip, project.parts).map(({ start }) => start),
  ...(scenesOf(project) ?? []).map(({ time }) => time),
  ...(clip.texts ?? []).map(({ start }) => start),
];

/** All that there are, after one of them has moved. */
const placed = <T extends { id: string }>(
  items: readonly T[],
  item: T,
  range: ClipRange,
) => ({
  items: items.map((other) =>
    other.id === item.id ? { ...other, ...range } : other,
  ),
  range,
});

/** What is wrong with the sound of the source, or how far a better one is. */
function SoundNews({ listening }: { listening: Hearing }) {
  const { busy, failure, converting } = listening;
  const place = useInView<HTMLParagraphElement>(failure);
  if (converting?.preparation)
    return (
      <p className={styles.news} role="status">
        {describePreparation(converting.preparation)}{" "}
        <button className="text-link" onClick={converting.cancel}>
          Cancel
        </button>
      </p>
    );
  if (busy || !failure) return null;
  return (
    <p ref={place} className={`${styles.news} ${styles.error}`} role="alert">
      <WhyNotHeard listening={listening} />
    </p>
  );
}

function WaveformButton({
  listening: { busy, share, start },
  blocked,
}: {
  listening: Listening;
  blocked: boolean;
}) {
  return (
    <button
      className={styles.tool}
      disabled={busy || blocked}
      onClick={() => void start()}
    >
      {busy ? (
        <LoaderCircle size={14} className="spin" aria-hidden="true" />
      ) : (
        <AudioLines size={14} aria-hidden="true" />
      )}
      {busy ? (
        <span>
          Reading audio<span className={styles.where}> on this device</span>…{" "}
          {Math.round(share * 100)}%
        </span>
      ) : (
        "Show audio waveform"
      )}
    </button>
  );
}
