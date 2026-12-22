"use client";
import { useEffect, useMemo, useRef } from "react";
import { Check, Download, LoaderCircle, Share2 } from "lucide-react";
import { projectForClip } from "@/lib/appearance";
import { outputDuration } from "@/lib/cuts";
import { exportSize, type ExportResolution } from "@/lib/export-settings";
import {
  shapeChoices,
  type BatchVideo,
  type ShapeChoice,
} from "@/lib/export-shapes";
import { formatTime } from "@/lib/transcript";
import {
  ASPECTS,
  isDrawn,
  type Aspect,
  type Clip,
  type Project,
} from "@/lib/types";
import { FrameThumb } from "./frame-thumb";
import { stillTime } from "./use-source-stills";
import styles from "./batch-export-dialog.module.css";

const ratio = (aspect: Aspect) => aspect.replace(":", "/");

/** The shapes that a batch makes of every clip. */
export function ShapePicker({
  project,
  shapes,
  disabled,
  needed,
  onChange,
}: {
  project: Project;
  shapes: readonly ShapeChoice[];
  disabled: boolean;
  /** Finished videos have this shape, so it cannot be left out any more. */
  needed: (shape: ShapeChoice) => boolean;
  onChange: (shapes: ShapeChoice[]) => void;
}) {
  const { own, others } = useMemo(
    () => shapeChoices(project, project.clips),
    [project],
  );
  const toggle = (shape: ShapeChoice) => ({
    "aria-pressed": shapes.includes(shape),
    disabled: disabled || (shapes.includes(shape) && needed(shape)),
    onClick: () =>
      onChange(
        shapes.includes(shape)
          ? shapes.filter((other) => other !== shape)
          : [...shapes, shape],
      ),
  });
  return (
    <div className={styles.shapes} role="group" aria-label="Shapes">
      <button {...toggle("own")}>
        {own && <i style={{ aspectRatio: ratio(own) }} />}
        <span>
          <strong>As edited</strong>
          {own ?? "Each in its own shape"}
        </span>
      </button>
      {others.map(({ aspect, label }) => (
        <button key={aspect} {...toggle(aspect)}>
          <i style={{ aspectRatio: ratio(aspect) }} />
          <span>
            <strong>{aspect}</strong> {label}
          </span>
        </button>
      ))}
    </div>
  );
}

/** One frame of a video, drawn by the renderer that will export it. */
function VideoThumb({
  project,
  video,
  still,
}: {
  project: Project;
  video: BatchVideo;
  still?: HTMLCanvasElement | null;
}) {
  const styled = useMemo(
    () => projectForClip(project, video.clip),
    [project, video.clip],
  );
  return (
    <span
      className={styles.picture}
      style={{ aspectRatio: ratio(video.aspect) }}
    >
      {(still || isDrawn(project)) && (
        <FrameThumb
          project={styled}
          clip={video.clip}
          time={stillTime(video.clip)}
          picture={still}
          height={ASPECTS[video.aspect] > 1 ? 144 : 216}
        />
      )}
    </span>
  );
}

export type VideoState = {
  /** Between 0 and 1 while it is being made. */
  progress?: number;
  /** It is in a folder, and there is nothing left to do with it. */
  saved?: boolean;
  onDownload?: () => void;
  onShare?: () => void;
};

/** What became of a video so far, and what to do with it. */
function VideoTools({
  name,
  state: { progress, saved, onDownload, onShare },
}: {
  name: string;
  state: VideoState;
}) {
  if (progress !== undefined)
    return (
      <span className="batch-status">
        <LoaderCircle size={14} className="spin" aria-hidden="true" />
        {Math.round(progress * 100)}%
      </span>
    );
  if (saved)
    return (
      <span className="batch-status">
        <Check size={14} aria-hidden="true" /> Saved
      </span>
    );
  if (!onDownload) return null;
  return (
    <>
      {onShare && (
        <button
          className="icon-button"
          aria-label={`Share ${name}`}
          onClick={onShare}
        >
          <Share2 size={16} />
        </button>
      )}
      <button
        className="icon-button"
        aria-label={`Download ${name}`}
        onClick={onDownload}
      >
        <Download size={16} />
      </button>
    </>
  );
}

/** A clip in the list of a batch, with every video that it becomes. */
export function BatchClip({
  project,
  clip,
  videos,
  resolution,
  checked,
  disabled,
  several,
  still,
  stateOf,
  onToggle,
}: {
  project: Project;
  clip: Clip;
  /** What it becomes, or would become if it was chosen. */
  videos: BatchVideo[];
  resolution: ExportResolution;
  checked: boolean;
  disabled: boolean;
  /** The batch makes more than one shape, so each video says which it is. */
  several: boolean;
  still?: HTMLCanvasElement | null;
  stateOf: (video: BatchVideo) => VideoState;
  onToggle: (checked: boolean) => void;
}) {
  const [only] = videos;
  const states = videos.map(stateOf);
  const active = states.some(({ progress }) => progress !== undefined);
  const done =
    states.length > 0 &&
    states.every(({ onDownload, saved }) => onDownload || saved);
  const size = only && exportSize(only.aspect, resolution);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (active) void row.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <li
      ref={row}
      className={`batch-item ${styles.clip} ${active ? "batch-active" : ""} ${checked ? "" : styles.left}`}
    >
      <label>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onToggle(event.target.checked)}
        />
        {!several && only && (
          <VideoThumb project={project} video={only} still={still} />
        )}
        <span>
          <strong>{clip.title}</strong>
          <small>
            {formatTime(clip.start)} – {formatTime(clip.end)}
            {!several && size && ` · ${size.width} × ${size.height}`}
          </small>
        </span>
      </label>
      {done && !states[0].saved && <Check size={16} aria-label="Finished" />}
      {!several && only && (done || active) ? (
        <VideoTools name={clip.title} state={states[0]} />
      ) : (
        !done && (
          <span className="batch-status">
            {formatTime(outputDuration(clip))}
          </span>
        )
      )}
      {several && checked && (
        <ul className={styles.videos} aria-label={`Videos of ${clip.title}`}>
          {videos.map((video, index) => (
            <li key={video.key}>
              <VideoThumb project={project} video={video} still={still} />
              <span className={styles.tools}>
                <span>{video.aspect}</span>
                <VideoTools
                  name={`${clip.title}, ${video.aspect}`}
                  state={states[index]}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
