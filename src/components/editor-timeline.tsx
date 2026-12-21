"use client";
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from "react";
import {
  AudioLines,
  LoaderCircle,
  Minus,
  MoveHorizontal,
  Plus,
  Scissors,
} from "lucide-react";
import { canSplit } from "@/lib/clip-edits";
import { outputDuration } from "@/lib/cuts";
import { audioSamples } from "@/lib/media";
import { FRAME_STEP } from "@/lib/shortcuts";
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
  snapTargets,
  snapTime,
  waveformPath,
  zoomView,
  type TimelineView,
} from "@/lib/timeline";
import { formatTime } from "@/lib/transcript";
import type { Clip, CropKeyframe, Project } from "@/lib/types";
import { buildWaveform, type Waveform } from "@/lib/waveform";
import { SecondsField } from "./controls";
import { followPointer } from "./follow-pointer";
import { useShortcutHint } from "./shortcut-keys";
import styles from "./editor-timeline.module.css";

export type TimelineHandle = {
  zoomIn: () => void;
  zoomOut: () => void;
  toggleFit: () => void;
};
type ClipRange = { start: number; end: number };
type Edge = keyof ClipRange;

/** Vertical layout of the picture: audio on top, captions underneath. */
const AUDIO = { center: 22, reach: 20 };
const CAPTIONS = { top: 47, height: 15 };
const PICTURE_HEIGHT = 64;
const ZOOM_STEP = 1.6;
/** How close, in pixels, a dragged edge jumps to a word or caption. */
const SNAP_PIXELS = 8;
/** More labels than this are too small to read and slow to draw. */
const MAX_LABELS = 160;

export function EditorTimeline({
  ref,
  project,
  selected,
  focusPoints,
  time,
  playing,
  now,
  seek,
  media,
  onSelect,
  onResize,
  onEdgeHere,
  onSplit,
  onWaveform,
  onBusyChange,
  blocked = false,
}: {
  ref?: Ref<TimelineHandle>;
  project: Project;
  selected?: Clip;
  /** Moments where the selected clip's framing changes. */
  focusPoints?: readonly CropKeyframe[];
  time: number;
  playing: boolean;
  /** The exact playhead between updates of `time`. */
  now: () => number;
  seek: (time: number) => void;
  media?: Blob;
  onSelect: (clip: Clip) => void;
  /** Called once per finished drag. */
  onResize: (range: Partial<ClipRange>) => void;
  onEdgeHere: (edge: Edge) => void;
  onSplit: () => void;
  onWaveform: (waveform: Waveform, source?: Blob) => void;
  onBusyChange?: (busy: boolean) => void;
  blocked?: boolean;
}) {
  const { duration, cues } = project;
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

  // Pinching a trackpad arrives as a wheel event with Ctrl. The page would
  // zoom unless a listener that is not passive handles it.
  const onWheel = useRef<(event: WheelEvent) => void>(undefined);
  useEffect(() => {
    onWheel.current = (event) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const amount = Math.max(-50, Math.min(50, event.deltaY));
        const factor = Math.exp(-amount * 0.01);
        show(zoomView(view, factor, timeAt(event.clientX), duration));
      } else if (
        event.shiftKey ||
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
      ) {
        event.preventDefault();
        const moved =
          ((event.deltaX || event.deltaY) / Math.max(1, width)) * length;
        show({ start: view.start + moved, end: view.end + moved });
      }
    };
  });
  useEffect(() => {
    const element = root.current;
    const listen = (event: WheelEvent) => onWheel.current?.(event);
    element?.addEventListener("wheel", listen, { passive: false });
    return () => element?.removeEventListener("wheel", listen);
  }, []);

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
      const byStart = snap ? snapTime(at, targets, reach) : at;
      const byEnd = snap ? snapTime(at + size, targets, reach) - size : at;
      return moveRange(clip, byStart !== at ? byStart : byEnd, duration);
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
  const ticks = useMemo(() => rulerTicks(view, width), [view, width]);
  const shown = selected && { ...selected, ...drag };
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

  return (
    <section ref={root} className={styles.timeline} aria-label="Timeline">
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
          <WaveformButton
            project={project}
            media={media}
            blocked={blocked}
            onWaveform={onWaveform}
            onBusyChange={onBusyChange}
          />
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
            title={hint("Switch between the clip and the video", "zoom-clip")}
            onClick={toggleFit}
          >
            <MoveHorizontal size={14} aria-hidden="true" />
            {whole ? "Fit clip" : "Whole video"}
          </button>
        </div>
      </div>
      <div className={styles.ruler} aria-hidden="true" onPointerDown={scrub}>
        {ticks.times.map((at) => (
          <span key={at} style={{ left: `${percent(at)}%` }}>
            {formatTime(at, ticks.step < 1)}
          </span>
        ))}
      </div>
      <div ref={track} className={styles.track} onPointerDown={scrub}>
        <div className={styles.picture} aria-hidden="true">
          <svg
            viewBox={`${view.start} 0 ${length} ${PICTURE_HEIGHT}`}
            preserveAspectRatio="none"
          >
            {waveform && <path d={waveform} className="audio-peaks" />}
            <path d={captions} className="caption-regions" />
          </svg>
          {labels.map((cue) => (
            <span key={cue.id} className={styles.cue} style={place(cue)}>
              {cue.text}
            </span>
          ))}
          {project.broll?.filter(inView).map((item) => (
            <i key={item.id} className={styles.broll} style={place(item)} />
          ))}
          {shown?.cuts?.filter(inView).map((cut) => (
            <i key={cut.start} className={styles.cut} style={place(cut)} />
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

function useWidth(ref: { readonly current: HTMLElement | null }) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** Reads the audio on request; long or large sources are left out. */
function WaveformButton({
  project,
  media,
  blocked,
  onWaveform,
  onBusyChange,
}: {
  project: Project;
  media?: Blob;
  blocked: boolean;
  onWaveform: (waveform: Waveform, source?: Blob) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);
  const working = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), [media, project.id]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function generate() {
    if (!media || working.current || blocked) return;
    if (media.size > 100 * 1024 * 1024 || project.duration > 1200) {
      setError(
        "Waveform decoding is limited to sources under 100 MB and 20 minutes. Captions and video editing remain available.",
      );
      return;
    }
    working.current = true;
    onBusyChange?.(true);
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    try {
      const samples = await audioSamples(media, {
        duration: project.duration,
        signal: abort.signal,
      });
      if (alive.current && !abort.signal.aborted)
        onWaveform(buildWaveform(samples), media);
    } catch {
      if (alive.current && !abort.signal.aborted)
        setError(
          "This browser could not decode an audio track. Try an MP4 with AAC audio.",
        );
    } finally {
      working.current = false;
      onBusyChange?.(false);
      if (alive.current) setBusy(false);
    }
  }
  if (!media || project.waveform) return null;
  return (
    <>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <button
        className={styles.tool}
        disabled={busy || blocked}
        onClick={() => void generate()}
      >
        {busy ? (
          <LoaderCircle size={14} className="spin" aria-hidden="true" />
        ) : (
          <AudioLines size={14} aria-hidden="true" />
        )}
        {busy ? "Reading audio on this device…" : "Show audio waveform"}
      </button>
    </>
  );
}
