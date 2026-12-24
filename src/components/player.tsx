"use client";
import type {
  CSSProperties,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  RefObject,
} from "react";
import { Pause, Play } from "lucide-react";
import { waveformPath, type TimelineView } from "@/lib/timeline";
import { formatTime } from "@/lib/transcript";
import { ASPECTS, type Clip, type Project } from "@/lib/types";
import { followPointer } from "./follow-pointer";
import { Preview } from "./preview";
import type { Playback } from "./use-playback";
import styles from "./player.module.css";

/** What a dialog needs to show the picture of the editor's video. */
export type Screen = {
  playback: Playback;
  videoRef: RefObject<HTMLVideoElement | null>;
  mediaFrame: number;
};

/** The picture of what plays, with something on top of it. */
export function Picture({
  project,
  clip,
  screen: { playback, videoRef, mediaFrame },
  className = "",
  children,
}: {
  project: Project;
  clip?: Clip;
  screen: Screen;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`${styles.picture} ${className}`}
      style={{ "--ratio": ASPECTS[project.aspect] } as CSSProperties}
    >
      <Preview
        project={project}
        clip={clip}
        time={playback.time}
        videoRef={videoRef}
        playing={playback.playing}
        speed={playback.speed}
        mediaFrame={mediaFrame}
      />
      {children}
    </div>
  );
}

/** Every column of a wave is about two pixels wide. */
export const COLUMNS = 320;
/** The height of a wave, in units of its own. */
export const WAVE_HEIGHT = 20;
/** Draws a wave with one unit for each of its columns. */
export const pathOf = (peaks: readonly number[]) =>
  waveformPath(
    { peaks, duration: peaks.length },
    WAVE_HEIGHT / 2,
    WAVE_HEIGHT / 2 - 0.5,
  );

/** The second under the pointer, in what can be seen. */
export function timeAt(
  track: HTMLElement | null,
  { clientX }: Pick<PointerEvent, "clientX">,
  { start, end }: TimelineView,
): number {
  if (!track) return start;
  const { left, width } = track.getBoundingClientRect();
  const share = Math.min(1, Math.max(0, (clientX - left) / width));
  return start + share * (end - start);
}
/** Where that is which begins and ends at some moments. */
export function placeIn(
  { start, end }: TimelineView,
  from: number,
  to: number,
): CSSProperties {
  const share = (seconds: number) => `${(seconds / (end - start)) * 100}%`;
  return { left: share(from - start), width: share(to - from) };
}

/** Time from the left to the right, with a playhead that can be moved. */
export function Strip({
  track,
  label,
  view,
  duration,
  time,
  rows = 1,
  resting,
  onSeek,
  children,
}: {
  /** The box with all of it, to find out what is under a pointer. */
  track: RefObject<HTMLDivElement | null>;
  label: string;
  /** The part of it that can be seen. */
  view: TimelineView;
  duration: number;
  time: number;
  /** How many lanes there are above the lowest one. */
  rows?: number;
  /** Nothing can be moved right now. */
  resting: boolean;
  onSeek: (time: number) => void;
  children: ReactNode;
}) {
  const goTo = (pointer: Pick<PointerEvent, "clientX">) =>
    onSeek(timeAt(track.current, pointer, view));
  function scrub(event: ReactPointerEvent<HTMLElement>) {
    if (resting || event.button) return;
    goTo(event);
    followPointer(event, { threshold: 0, move: goTo });
  }
  return (
    <div
      ref={track}
      className={`${styles.track} ${resting ? styles.resting : ""}`}
      style={{ "--rows": rows } as CSSProperties}
      onPointerDown={scrub}
    >
      <div className={styles.lanes} aria-hidden="true">
        {children}
      </div>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={formatTime(time, true)}
        min={0}
        max={duration}
        step={0.05}
        value={Math.min(time, duration)}
        disabled={resting}
        onChange={(event) => onSeek(Number(event.target.value))}
      />
      <i
        className={styles.playhead}
        style={{ left: placeIn(view, time, time).left }}
      />
    </div>
  );
}

/** Lets something play, and says where it is. */
export function Transport({
  playing,
  time,
  duration,
  disabled,
  className = "",
  onToggle,
  children,
}: {
  playing: boolean;
  time: number;
  duration: number;
  disabled: boolean;
  className?: string;
  onToggle: () => void;
  children?: ReactNode;
}) {
  const Icon = playing ? Pause : Play;
  return (
    <div className={`${styles.transport} ${className}`}>
      <button
        className="icon-button"
        aria-label={playing ? "Pause" : "Play"}
        disabled={disabled}
        onClick={onToggle}
      >
        <Icon size={18} fill="currentColor" />
      </button>
      <span className={styles.time}>
        {formatTime(time, true)} <span>/ {formatTime(duration, true)}</span>
      </span>
      {children}
    </div>
  );
}
